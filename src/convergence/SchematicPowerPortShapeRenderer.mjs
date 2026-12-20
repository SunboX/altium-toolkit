// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicColorResolver } from '../ui/SchematicColorResolver.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'
import { AltiumSchematicPowerPortRecords } from './AltiumSchematicPowerPortRecords.mjs'
import { SchematicFontMetrics } from './SchematicFontMetrics.mjs'

const { getField, parseBoolean } = ParserUtils
const { createSvgText, escapeHtml, formatNumber, projectSchematicY } =
    SchematicSvgUtils

// The symbols the native editor draws, by stored style. A line leads from one
// point to another, and a point is given by two distances from the connection
// point: along the direction of the symbol, and to the left of it. The name
// of a symbol begins where the symbol ends, which is its reach.
const SHAPES = new Map([
    [
        0,
        {
            name: 'circle',
            reach: 10,
            lines: [[0, 0, 4, 0]],
            circle: { along: 7, radius: 3 }
        }
    ],
    [
        1,
        {
            name: 'arrow',
            reach: 10,
            lines: [
                [0, 0, 4, 0],
                [4, -3, 4, 3],
                [4, -3, 10, 0],
                [4, 3, 10, 0]
            ]
        }
    ],
    [
        2,
        {
            name: 'rail',
            reach: 10,
            lines: [
                [0, 0, 10, 0],
                [10, -5, 10, 5]
            ]
        }
    ],
    [
        4,
        {
            name: 'ground',
            reach: 20,
            lines: [
                [0, 0, 10, 0],
                [10, -10, 10, 10],
                [13, -7, 13, 7],
                [16, -4, 16, 4],
                [19, -1, 19, 1]
            ]
        }
    ],
    [
        5,
        {
            name: 'signal-ground',
            reach: 20,
            lines: [
                [0, 0, 10, 0],
                [10, -10, 10, 10],
                [10, -10, 20, 0],
                [10, 10, 20, 0]
            ]
        }
    ],
    [
        6,
        {
            name: 'earth',
            reach: 20,
            lines: [
                [0, 0, 10, 0],
                [10, -10, 10, 10],
                [10, 10, 20, 5],
                [10, 0, 20, -5],
                [10, -10, 20, -15]
            ]
        }
    ]
])
// Distance between a level symbol and its name. The name of an upright one
// touches it with its text cell.
const NAME_GAP = 2
// Fields that mark a power port record as an off-sheet connector.
const CONNECTOR_FIELDS = Object.freeze([
    'IsCrossSheetConnector',
    'CrossSheetConnector',
    'IsOffSheetConnector'
])
// One power port in the markup of the historical renderer. Its first line
// leads from the connection point into the symbol.
const POWER_PORT_GROUP =
    /(?<opening><g class="schematic-power-port )[^" ]+(?<attributes>"[^>]*>)(?<lines><line x1="(?<x1>[^"]*)" y1="(?<y1>[^"]*)" x2="(?<x2>[^"]*)" y2="(?<y2>[^"]*)".*?)(?:<text [^>]*>(?<name>[^<]*)<\/text>)?<\/g>/gsu

/**
 * Draws power ports in the shape their records store and leaves out the
 * names the native editor hides. The preserved historical renderer knows two
 * of the shapes and shows every name.
 */
export class SchematicPowerPortShapeRenderer {
    /**
     * Redraws the power ports in the markup of a schematic. Every symbol
     * keeps its connection point, its direction, and its place among the
     * other texts. The drawing stays as it is for a power port whose record
     * the model does not carry and for an off-sheet connector, and so does
     * the symbol of a style without a known shape.
     * @param {string} markup Historical schematic SVG markup.
     * @param {{ texts?: Record<string, any>[], ownership?: { records?: Record<string, any>[] } } | undefined} schematic Schematic model the markup was drawn from.
     * @param {number} sheetHeight Height that projects schematic Y coordinates into the drawing.
     * @returns {string} SVG markup with the stored power port shapes.
     */
    static apply(markup, schematic, sheetHeight) {
        const powerPorts = (schematic?.texts || []).filter(
            AltiumSchematicPowerPortRecords.isPowerPort
        )
        if (!powerPorts.length) return markup

        const stored = new AltiumSchematicPowerPortRecords(
            schematic.ownership?.records
        )
        const rows = SchematicPowerPortShapeRenderer.#rowsByDrawing(
            powerPorts,
            sheetHeight
        )

        return markup.replace(POWER_PORT_GROUP, (group, ...matches) => {
            const drawn = matches.at(-1)
            const row = rows
                .get(
                    SchematicPowerPortShapeRenderer.#drawingKey(
                        drawn.x1,
                        drawn.y1,
                        drawn.name
                    )
                )
                ?.shift()

            return row
                ? SchematicPowerPortShapeRenderer.#redraw(
                      group,
                      drawn,
                      row,
                      stored.of(row),
                      sheetHeight
                  )
                : group
        })
    }

    /**
     * Sorts the power port rows by what the historical renderer draws of
     * them. It leaves out some rows and draws those of a title block last,
     * so the order alone does not tell which row a symbol belongs to.
     * @param {Record<string, any>[]} powerPorts Power port rows.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @returns {Map<string, Record<string, any>[]>} Rows in model order by drawing key.
     */
    static #rowsByDrawing(powerPorts, sheetHeight) {
        const rows = new Map()

        for (const row of powerPorts) {
            const key = SchematicPowerPortShapeRenderer.#drawingKey(
                formatNumber(row.x),
                formatNumber(projectSchematicY(sheetHeight, row.y)),
                escapeHtml(row.text ?? '')
            )

            if (!rows.has(key)) rows.set(key, [])
            rows.get(key).push(row)
        }

        return rows
    }

    /**
     * Builds the key under which a row and its symbol in the markup meet.
     * @param {string} x Drawn X coordinate of the connection point.
     * @param {string} y Drawn Y coordinate of the connection point.
     * @param {string} [name] Drawn name, which an unnamed symbol lacks.
     * @returns {string}
     */
    static #drawingKey(x, y, name = '') {
        return JSON.stringify([x, y, name])
    }

    /**
     * Redraws one power port the way its record stores it.
     * @param {string} group Markup of the historical renderer.
     * @param {Record<string, string | undefined>} drawn Named parts of that markup.
     * @param {Record<string, any>} row Power port row.
     * @param {Record<string, string | string[]>[]} records Fields of the records the row can stand for.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @returns {string}
     */
    static #redraw(group, drawn, row, records, sheetHeight) {
        if (
            !records.length ||
            records.some(SchematicPowerPortShapeRenderer.#isConnector)
        ) {
            return group
        }

        const hidesName = records.every(
            SchematicPowerPortShapeRenderer.#hidesName
        )
        const shape = SHAPES.get(Number(row.style ?? 0))

        if (!shape) {
            return hidesName
                ? group.replace(/<text [^>]*>[^<]*<\/text>(?=<\/g>$)/u, '')
                : group
        }

        const symbol = {
            x: Number(row.x),
            y: projectSchematicY(sheetHeight, row.y),
            right: Math.sign(Number(drawn.x2) - Number(drawn.x1)),
            down: Math.sign(Number(drawn.y2) - Number(drawn.y1)),
            color: SchematicColorResolver.resolveNonTextColor(
                row.color,
                '--schematic-power-color'
            )
        }

        return (
            drawn.opening +
            'schematic-power-port--' +
            shape.name +
            drawn.attributes +
            SchematicPowerPortShapeRenderer.#strokes(symbol, shape) +
            (hidesName
                ? ''
                : SchematicPowerPortShapeRenderer.#name(symbol, shape, row)) +
            '</g>'
        )
    }

    /**
     * Builds the strokes of one symbol.
     * @param {{ x: number, y: number, right: number, down: number, color: string }} symbol Connection point, direction as a step in the drawing, and color.
     * @param {{ lines: number[][], circle?: { along: number, radius: number } }} shape Shape of the symbol.
     * @returns {string}
     */
    static #strokes(symbol, shape) {
        const stroke = '" stroke="' + escapeHtml(symbol.color) + '"'
        const x = (along, left) =>
            formatNumber(symbol.x + along * symbol.right + left * symbol.down)
        const y = (along, left) =>
            formatNumber(symbol.y + along * symbol.down - left * symbol.right)
        const lines = shape.lines.map(
            ([startAlong, startLeft, endAlong, endLeft]) =>
                '<line x1="' +
                x(startAlong, startLeft) +
                '" y1="' +
                y(startAlong, startLeft) +
                '" x2="' +
                x(endAlong, endLeft) +
                '" y2="' +
                y(endAlong, endLeft) +
                stroke +
                ' />'
        )

        if (shape.circle) {
            // The native editor draws this outline as a hairline, like the
            // markers of the pins, and every other stroke one unit wide.
            lines.push(
                '<circle cx="' +
                    x(shape.circle.along, 0) +
                    '" cy="' +
                    y(shape.circle.along, 0) +
                    '" r="' +
                    formatNumber(shape.circle.radius) +
                    '" fill="none' +
                    stroke +
                    ' stroke-width="0.75" vector-effect="non-scaling-stroke" />'
            )
        }

        return lines.join('')
    }

    /**
     * Builds the name of one symbol. It is always written level: centred on
     * the axis beside a level symbol, and above or below an upright one.
     * @param {{ x: number, y: number, right: number, down: number, color: string }} symbol Connection point, direction as a step in the drawing, and color.
     * @param {{ reach: number }} shape Shape of the symbol.
     * @param {Record<string, any>} row Power port row.
     * @returns {string}
     */
    static #name(symbol, shape, row) {
        const font = SchematicTypography.withViewerFontSize({
            fontSize: Number(row.fontSize || 10),
            fontFamily: row.fontFamily,
            fontWeight: row.fontWeight,
            fontStyle: row.fontStyle
        })
        const fontSize = Number(font.fontSize || 0)
        const { ascent, descent } = SchematicFontMetrics.cell(font.fontFamily)
        const isLevel = symbol.right !== 0
        const along = shape.reach + (isLevel ? NAME_GAP : 0)
        const baseline = isLevel
            ? (ascent - descent) / 2
            : symbol.down > 0
              ? ascent
              : -descent

        return createSvgText(
            'schematic-power-port-label',
            symbol.x + along * symbol.right,
            symbol.y + along * symbol.down + baseline * fontSize,
            row.text,
            symbol.color,
            isLevel ? (symbol.right > 0 ? 'start' : 'end') : 'middle',
            font
        )
    }

    /**
     * Returns true for the record of an off-sheet connector.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {boolean}
     */
    static #isConnector(fields) {
        return CONNECTOR_FIELDS.some((name) =>
            parseBoolean(getField(fields, name))
        )
    }

    /**
     * Returns true for a record that hides its name. A record that does not
     * say so shows it.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {boolean}
     */
    static #hidesName(fields) {
        const showsName = getField(fields, 'ShowNetName')

        return showsName !== '' && !parseBoolean(showsName)
    }
}

Object.freeze(SchematicPowerPortShapeRenderer.prototype)
Object.freeze(SchematicPowerPortShapeRenderer)
