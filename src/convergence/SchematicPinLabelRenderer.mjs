// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicColorResolver } from '../ui/SchematicColorResolver.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'
import { SchematicFontMetrics } from './SchematicFontMetrics.mjs'

const { createSvgText, projectSchematicY } = SchematicSvgUtils

// Distance between the end of a pin on its symbol and the near edge of its
// labels: the name stands inside the symbol and the number beside the pin.
const NAME_GAP = 7
const NUMBER_GAP = 8
// Whether a pin leads away from its symbol with (1) or against (-1) the
// direction its labels are read in. They read from left to right on a level
// pin and from bottom to top on an upright one.
const OUTWARD = Object.freeze({ left: -1, right: 1, bottom: -1, top: 1 })
const UPRIGHT_SIDES = Object.freeze(['top', 'bottom'])
// The line and the marker of one pin in the markup of the historical
// renderer, up to the end of the group that holds them.
const PIN_GROUP =
    /<g class="schematic-pin"[^>]*><line [^>]*>(?:<g class="schematic-pin-marker">.*?<\/g>)?(?=<\/g>)/gsu

/**
 * Writes the name and the number of every pin where the native editor writes
 * them. The preserved historical renderer moves them by the symbol and the
 * texts around a pin, and leaves some of them out.
 */
export class SchematicPinLabelRenderer {
    /**
     * Adds the labels of the pins to the markup of a schematic whose pins
     * were drawn without any. Every label joins the group of its pin.
     * @param {string} markup Historical schematic SVG markup with unlabelled pins.
     * @param {{ sheet?: object, pins?: Record<string, any>[] } | undefined} schematic Schematic model whose pins name in `labelMode` the labels to write.
     * @param {number} sheetHeight Height that projects schematic Y coordinates into the drawing.
     * @returns {string} SVG markup with pin labels.
     */
    static apply(markup, schematic, sheetHeight) {
        // The historical renderer draws the pins in their order and leaves
        // out a pin whose side it does not know.
        const pins = (schematic?.pins || []).filter((pin) =>
            Object.hasOwn(OUTWARD, pin?.orientation)
        )
        if (!pins.length) return markup

        const fonts = SchematicPinLabelRenderer.#fonts(schematic.sheet)
        let drawn = 0

        return markup.replace(PIN_GROUP, (group) => {
            const pin = pins[drawn++]

            return (
                SchematicPinLabelRenderer.#stroke(group, pin) +
                SchematicPinLabelRenderer.#labels(pin, sheetHeight, fonts)
            )
        })
    }

    /**
     * Resolves the sheet's fonts once for every pin in the drawing. A missing
     * reference uses the default font and the regular pin margins.
     * @param {{ fonts?: Record<string, object> }} sheet Sheet settings.
     * @returns {{ defaultFont: object, custom: Map<number, object> }} Viewer fonts.
     */
    static #fonts(sheet) {
        const defaultFont =
            SchematicTypography.buildViewerSchematicFontOptions(sheet)
        const custom = new Map()
        for (const [id, source] of Object.entries(sheet?.fonts ?? {})) {
            if (source) {
                custom.set(
                    Number(id),
                    SchematicTypography.buildViewerSchematicFontOptions({
                        fonts: { 1: source }
                    })
                )
            }
        }
        return { defaultFont, custom }
    }

    /**
     * Keeps the line of a pin out of sight when the pin has no length. The
     * group of the pins rounds the ends of their lines, and the rounded ends
     * of a line without a length are a dot.
     * @param {string} group Markup of the pin without its labels.
     * @param {Record<string, any>} pin Pin row.
     * @returns {string}
     */
    static #stroke(group, pin) {
        return pin.length === 0
            ? group.replace('<line ', '<line stroke-linecap="butt" ')
            : group
    }

    /**
     * Builds the labels one pin shows. A pin without a label mode shows
     * both, as in the historical renderer.
     * @param {Record<string, any>} pin Pin row.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ defaultFont: object, custom: Map<number, object> }} fonts Sheet fonts.
     * @returns {string}
     */
    static #labels(pin, sheetHeight, fonts) {
        const mode = pin.labelMode || 'name-and-number'
        const number = mode === 'number-only' || mode === 'name-and-number'
        const name = mode === 'name-only' || mode === 'name-and-number'
        return (
            (number
                ? SchematicPinLabelRenderer.#label(
                      pin,
                      sheetHeight,
                      fonts,
                      'number'
                  )
                : '') +
            (name
                ? SchematicPinLabelRenderer.#label(
                      pin,
                      sheetHeight,
                      fonts,
                      'name'
                  )
                : '')
        )
    }

    /**
     * Positions one label using its own font metrics. The number sits on the
     * pin and the name straddles the axis inside the symbol. The editor's
     * global margins are not in the file. Limit the viewer's standard gap
     * to one em for small custom faces so the gap does not dwarf the text.
     * @param {Record<string, any>} pin Pin row.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ defaultFont: object, custom: Map<number, object> }} fonts Sheet fonts.
     * @param {'name' | 'number'} kind Label to draw.
     * @returns {string}
     */
    static #label(pin, sheetHeight, fonts, kind) {
        const isName = kind === 'name'
        const custom = fonts.custom.get(
            isName ? pin.nameFontId : pin.designatorFontId
        )
        const font = custom ?? fonts.defaultFont
        const color = isName ? pin.nameColor : pin.designatorColor
        const { ascent, descent } = SchematicFontMetrics.cell(font.fontFamily)
        const size = Number(font.fontSize || 0)
        const gap = isName ? NAME_GAP : NUMBER_GAP
        const margin = custom ? Math.min(size, gap) : gap
        const along = OUTWARD[pin.orientation] * (isName ? -margin : margin)
        const below = isName ? (size * (ascent - descent)) / 2 : -size * descent
        const isUpright = UPRIGHT_SIDES.includes(pin.orientation)

        return createSvgText(
            'schematic-pin-' + kind,
            pin.x + (isUpright ? below : along),
            projectSchematicY(
                sheetHeight,
                pin.y + (isUpright ? along : -below)
            ),
            isName ? pin.name : pin.designator,
            SchematicColorResolver.resolveColor(
                color || pin.labelColor || pin.color,
                '--schematic-text-color',
                Boolean(color)
            ),
            along > 0 ? 'start' : 'end',
            {
                ...font,
                ...(isUpright ? { rotation: -90 } : {}),
                segments: isName ? pin.nameSegments : undefined
            }
        )
    }
}

Object.freeze(SchematicPinLabelRenderer.prototype)
Object.freeze(SchematicPinLabelRenderer)
