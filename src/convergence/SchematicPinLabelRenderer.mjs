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

        const font = SchematicTypography.buildViewerSchematicFontOptions(
            schematic.sheet
        )
        let drawn = 0

        return markup.replace(PIN_GROUP, (group) => {
            const pin = pins[drawn++]

            return (
                SchematicPinLabelRenderer.#stroke(group, pin) +
                SchematicPinLabelRenderer.#labels(pin, sheetHeight, font)
            )
        })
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
     * @param {{ fontSize?: number, fontFamily: string, fontWeight: number, fontStyle?: string }} font Font of the labels.
     * @returns {string}
     */
    static #labels(pin, sheetHeight, font) {
        const labelMode = pin.labelMode || 'name-and-number'
        const outward = OUTWARD[pin.orientation]
        const { ascent, descent } = SchematicFontMetrics.cell(font.fontFamily)
        const fontSize = Number(font.fontSize || 0)
        const label = (className, text, along, below, segments) =>
            SchematicPinLabelRenderer.#label(
                { className, text, along, below, segments },
                pin,
                sheetHeight,
                font
            )

        return (
            (labelMode === 'number-only' || labelMode === 'name-and-number'
                ? // The text cell of the number stands on the pin.
                  label(
                      'schematic-pin-number',
                      pin.designator,
                      outward * NUMBER_GAP,
                      -fontSize * descent
                  )
                : '') +
            (labelMode === 'name-only' || labelMode === 'name-and-number'
                ? // The text cell of the name is centred on the axis.
                  label(
                      'schematic-pin-name',
                      pin.name,
                      -outward * NAME_GAP,
                      (fontSize * (ascent - descent)) / 2,
                      pin.nameSegments
                  )
                : '')
        )
    }

    /**
     * Builds one label of a pin, which extends away from the end of the pin
     * on its symbol.
     * @param {{ className: string, text: string | undefined, along: number, below: number, segments?: { text: string, overline: boolean }[] }} label Label with the place of its near edge along the reading direction and of its baseline below the axis of the pin.
     * @param {Record<string, any>} pin Pin row.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ fontSize?: number, fontFamily: string, fontWeight: number, fontStyle?: string }} font Font of the label.
     * @returns {string}
     */
    static #label(label, pin, sheetHeight, font) {
        const isUpright = UPRIGHT_SIDES.includes(pin.orientation)

        return createSvgText(
            label.className,
            pin.x + (isUpright ? label.below : label.along),
            projectSchematicY(
                sheetHeight,
                pin.y + (isUpright ? label.along : -label.below)
            ),
            label.text,
            SchematicColorResolver.resolveColor(
                pin.labelColor || pin.color,
                '--schematic-text-color'
            ),
            label.along > 0 ? 'start' : 'end',
            {
                ...font,
                ...(isUpright ? { rotation: -90 } : {}),
                segments: label.segments
            }
        )
    }
}

Object.freeze(SchematicPinLabelRenderer.prototype)
Object.freeze(SchematicPinLabelRenderer)
