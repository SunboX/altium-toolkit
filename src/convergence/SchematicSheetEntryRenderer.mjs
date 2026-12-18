// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicTextRunParser } from '../core/altium/SchematicTextRunParser.mjs'
import { SchematicColorResolver } from '../ui/SchematicColorResolver.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'

const { createSvgText, escapeHtml, formatNumber, projectSchematicY } =
    SchematicSvgUtils

// Depth of an entry body, measured from the outline of the sheet symbol
// into the symbol.
const BODY_DEPTH = 15
// Half of the extent of an entry body along the outline.
const HALF_WIDTH = 4
// Depth over which a pointed end of an entry body tapers.
const TIP_DEPTH = 4
// Depth at which the name begins behind the entry body.
const LABEL_DEPTH = 20
// Share of the font size by which a baseline lies below the middle of its
// text cell, so a name sits centred on the axis of its entry.
const BASELINE_SHARE = 0.36
// Direction that leads from the outline into the sheet symbol, per side, in
// schematic coordinates whose Y axis points up.
const INWARD = Object.freeze({
    left: Object.freeze({ x: 1, y: 0 }),
    right: Object.freeze({ x: -1, y: 0 }),
    top: Object.freeze({ x: 0, y: -1 }),
    bottom: Object.freeze({ x: 0, y: 1 })
})

/**
 * Draws sheet entries the way the native editor does: the body lies inside
 * the sheet symbol with one end on the symbol outline, and the name follows
 * behind the body, further inside the symbol.
 */
export class SchematicSheetEntryRenderer {
    /**
     * Builds the markup of the sheet entries of one sheet.
     * @param {{ name?: string, side?: 'left' | 'right' | 'top' | 'bottom', direction?: 'unspecified' | 'output' | 'input' | 'bidirectional', style?: number, x: number, y: number, color?: string, fill?: string, textColor?: string, harnessType?: string }[] | undefined} sheetEntries Sheet entries with their connection point on the symbol outline.
     * @param {number} sheetHeight Height that projects schematic Y coordinates into the drawing.
     * @param {{ sheet?: { fonts?: Record<string, { size: number, family: string, bold: boolean, italic?: boolean }> }, fonts?: Map<object, { size: number, family: string, bold: boolean, italic?: boolean }> }} [options] Sheet whose first font is the default name font, and the font of the entries that name one.
     * @returns {string} Markup of all drawable entries.
     */
    static buildMarkup(sheetEntries, sheetHeight, options = {}) {
        return (Array.isArray(sheetEntries) ? sheetEntries : [])
            .filter(
                // An entry without a connection point has nowhere to be
                // drawn; a missing coordinate may arrive as null.
                (sheetEntry) =>
                    Number.isFinite(sheetEntry?.x) &&
                    Number.isFinite(sheetEntry?.y)
            )
            .map((sheetEntry) =>
                SchematicSheetEntryRenderer.#entryMarkup(
                    sheetEntry,
                    sheetHeight,
                    options
                )
            )
            .join('')
    }

    /**
     * Builds the body and the name of one sheet entry.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {string}
     */
    static #entryMarkup(sheetEntry, sheetHeight, options) {
        const points = SchematicSheetEntryRenderer.#outline(sheetEntry)
            .map(([depth, offset]) => {
                const point = SchematicSheetEntryRenderer.#point(
                    sheetEntry,
                    sheetHeight,
                    depth,
                    offset
                )

                return formatNumber(point.x) + ',' + formatNumber(point.y)
            })
            .join(' ')

        return (
            '<g class="schematic-sheet-entry">' +
            '<polygon class="schematic-sheet-entry-shape" points="' +
            escapeHtml(points) +
            '" fill="' +
            escapeHtml(
                SchematicColorResolver.resolveFill(
                    sheetEntry.fill,
                    '--schematic-fill-color'
                )
            ) +
            '" stroke="' +
            escapeHtml(
                SchematicColorResolver.resolveColor(
                    sheetEntry.color,
                    '--schematic-port-color'
                )
            ) +
            '" stroke-width="1" />' +
            SchematicSheetEntryRenderer.#labelMarkup(
                sheetEntry,
                sheetHeight,
                options
            ) +
            '</g>'
        )
    }

    /**
     * Lists the corners of one entry body as a depth into the symbol and an
     * offset along the outline. The connection point on the outline comes
     * first, so the first corner of a drawn body is the point a wire ends
     * on; on a blunt outer end it lies in the middle of that end.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @returns {[number, number][]} Corners in drawing order.
     */
    static #outline(sheetEntry) {
        const { outer, inner } =
            SchematicSheetEntryRenderer.#pointedEnds(sheetEntry)
        const outerDepth = outer ? TIP_DEPTH : 0
        const innerDepth = inner ? BODY_DEPTH - TIP_DEPTH : BODY_DEPTH

        return [
            [0, 0],
            [outerDepth, HALF_WIDTH],
            [innerDepth, HALF_WIDTH],
            ...(inner ? [[BODY_DEPTH, 0]] : []),
            [innerDepth, -HALF_WIDTH],
            [outerDepth, -HALF_WIDTH]
        ]
    }

    /**
     * Tells which ends of one entry body taper to a point. The signal
     * direction decides: an input points into the symbol, an output points
     * out of it, and a bidirectional entry points both ways. Without a
     * direction an entry of a signal harness points both ways, and any
     * other entry keeps the ends its stored arrow style names.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @returns {{ outer: boolean, inner: boolean }} Pointed end on the outline and pointed end inside the symbol.
     */
    static #pointedEnds(sheetEntry) {
        switch (sheetEntry.direction) {
            case 'input':
                return { outer: false, inner: true }
            case 'output':
                return { outer: true, inner: false }
            case 'bidirectional':
                return { outer: true, inner: true }
            default:
                return String(sheetEntry.harnessType || '').trim()
                    ? { outer: true, inner: true }
                    : SchematicSheetEntryRenderer.#styledEnds(sheetEntry)
        }
    }

    /**
     * Reads the pointed ends from the stored arrow style. The style names
     * the left or top end with its first bit and the right or bottom end
     * with its second bit; a further bit only repeats the axis, which the
     * side of the entry already settles.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @returns {{ outer: boolean, inner: boolean }} Pointed end on the outline and pointed end inside the symbol.
     */
    static #styledEnds(sheetEntry) {
        const style = Number(sheetEntry.style) || 0
        const leftOrTop = (style & 1) !== 0
        const rightOrBottom = (style & 2) !== 0
        // The outline is the left or top end of an entry on the left or
        // top side, and the right or bottom end on the other two sides.
        const outlineIsLeftOrTop =
            sheetEntry.side !== 'right' && sheetEntry.side !== 'bottom'

        return {
            outer: outlineIsLeftOrTop ? leftOrTop : rightOrBottom,
            inner: outlineIsLeftOrTop ? rightOrBottom : leftOrTop
        }
    }

    /**
     * Resolves the direction that leads from the outline into the symbol.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @returns {{ x: number, y: number }} Unit step in schematic coordinates.
     */
    static #inward(sheetEntry) {
        return INWARD[sheetEntry.side] || INWARD.left
    }

    /**
     * Projects one point of an entry into the drawing.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {number} depth Distance from the outline into the symbol.
     * @param {number} offset Distance along the outline from the connection point.
     * @returns {{ x: number, y: number }} Point in drawing coordinates.
     */
    static #point(sheetEntry, sheetHeight, depth, offset) {
        const inward = SchematicSheetEntryRenderer.#inward(sheetEntry)
        // The outline runs along X on the top and bottom side and along Y
        // on the left and right side.
        const runsAlongX = inward.x === 0

        return {
            x: sheetEntry.x + depth * inward.x + (runsAlongX ? offset : 0),
            y: projectSchematicY(
                sheetHeight,
                sheetEntry.y + depth * inward.y + (runsAlongX ? 0 : offset)
            )
        }
    }

    /**
     * Builds the name of one sheet entry behind its body. The name reads
     * from left to right on the left and right side and from bottom to top
     * on the top and bottom side, and always extends into the symbol.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {string}
     */
    static #labelMarkup(sheetEntry, sheetHeight, options) {
        const inward = SchematicSheetEntryRenderer.#inward(sheetEntry)
        const textOptions = SchematicSheetEntryRenderer.#textOptions(
            sheetEntry,
            options
        )
        const baselineShift = Number(textOptions.fontSize || 0) * BASELINE_SHARE
        const start = SchematicSheetEntryRenderer.#point(
            sheetEntry,
            sheetHeight,
            LABEL_DEPTH,
            0
        )
        const isUpright = inward.x === 0
        const name = SchematicSheetEntryRenderer.#nameRuns(sheetEntry.name)

        return createSvgText(
            'schematic-sheet-entry-label',
            // An upright name has its cell left of the baseline.
            start.x + (isUpright ? baselineShift : 0),
            start.y + (isUpright ? 0 : baselineShift),
            name.text,
            SchematicColorResolver.resolveColor(
                sheetEntry.textColor,
                '--schematic-text-color'
            ),
            // A name runs towards positive X or, upright, towards positive
            // schematic Y, so it starts at its anchor where that direction
            // leads into the symbol and ends there otherwise.
            inward.x + inward.y > 0 ? 'start' : 'end',
            {
                ...textOptions,
                rotation: isUpright ? -90 : 0,
                segments: name.segments
            }
        )
    }

    /**
     * Resolves the font of one entry name with the size reduction every
     * viewer text gets. The historical typography reads the first font of
     * a sheet, so the font an entry names is handed to it as that font.
     * @param {Record<string, any>} sheetEntry Sheet entry.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {{ fontSize?: number, fontFamily: string, fontWeight: number, fontStyle?: string }}
     */
    static #textOptions(sheetEntry, options) {
        const font = options.fonts?.get(sheetEntry)

        return SchematicTypography.buildViewerSchematicFontOptions(
            font ? { fonts: { 1: font } } : options.sheet
        )
    }

    /**
     * Splits one entry name into its text and its negated runs. A backslash
     * in front of a name negates the whole name; a backslash behind a
     * character negates that character.
     * @param {string | undefined} name Stored entry name.
     * @returns {{ text: string, segments?: { text: string, overline: boolean }[] }}
     */
    static #nameRuns(name) {
        const value = String(name ?? '').trim()

        if (!value.startsWith('\\')) {
            return SchematicTextRunParser.parseOptionalOverlineRuns(value)
        }

        const text = value.replaceAll('\\', '').trim()

        return {
            text,
            segments: text ? [{ text, overline: true }] : undefined
        }
    }
}

Object.freeze(SchematicSheetEntryRenderer.prototype)
Object.freeze(SchematicSheetEntryRenderer)
