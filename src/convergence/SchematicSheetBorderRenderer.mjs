// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicSheetZoneRenderer } from '../ui/SchematicSheetZoneRenderer.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { AltiumSchematicSheetFormat } from './AltiumSchematicSheetFormat.mjs'

const { createSvgText, formatNumber } = SchematicSvgUtils
// Distance from the middle of a zone to the baseline of its label. A number
// is centred in the border, a letter hangs below the middle of its zone.
const NUMBER_DROP = 3
const LETTER_DROP = 8
const FIRST_LETTER = 'A'.charCodeAt(0)
// Shortest side and narrowest margin the historical renderer draws.
const SHORTEST_SIDE = 100
const NARROWEST_MARGIN = 10
// The backdrop of the sheet, followed by the area that shows the content.
const CONTENT_AREA =
    /(<rect class="sheet-backdrop" x="0" y="0"( width="[^"]*" height="[^"]*")[^>]*><defs><clipPath id="[^"]*"><rect) x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*"/u

/**
 * Draws what lies between the frame and the edge of a sheet that its record
 * describes. The zones divide the whole sheet from edge to edge, while the
 * historical renderer divides the area inside the frame, so its separators
 * and labels drift towards the middle. Content shows up to the edge as well,
 * while the historical renderer cuts it off where the frame lies, even on a
 * sheet without a border.
 */
export class SchematicSheetBorderRenderer {
    /**
     * Replaces the border zones and the content area in the markup of one
     * sheet. A sheet of unknown size stays as the historical renderer draws
     * it.
     * @param {string} markup Historical schematic SVG markup.
     * @param {Record<string, any> | undefined} schematic Schematic the markup draws.
     * @param {'source' | 'empty'} [drawingSheet='source'] Whether the renderer drew border zones.
     * @returns {string} Markup with content and zones up to the edge of the sheet.
     */
    static apply(markup, schematic, drawingSheet = 'source') {
        const sheet = schematic?.sheet
        if (!sheet || !AltiumSchematicSheetFormat.ofSchematic(schematic)) {
            return markup
        }

        const opened = markup.replace(CONTENT_AREA, '$1 x="0" y="0"$2')
        if (!sheet.borderOn || drawingSheet === 'empty') return opened

        const drawn = {
            ...sheet,
            width: Math.max(sheet.width, SHORTEST_SIDE),
            height: Math.max(sheet.height, SHORTEST_SIDE),
            marginWidth: Math.max(sheet.marginWidth, NARROWEST_MARGIN)
        }

        return opened.replace(
            SchematicSheetZoneRenderer.buildMarkup(
                drawn.width,
                drawn.height,
                drawn.marginWidth,
                drawn
            ),
            SchematicSheetBorderRenderer.buildZones(drawn)
        )
    }

    /**
     * Builds the zone separators and labels of one sheet. Numbers count the
     * columns from the left, letters the rows from the top.
     * @param {{ width: number, height: number, marginWidth: number, xZones: number, yZones: number }} sheet Sheet in its drawn size.
     * @returns {string} Zone markup.
     */
    static buildZones({ width, height, marginWidth, xZones, yZones }) {
        const middle = marginWidth / 2
        let markup = ''

        for (let index = 0; index < xZones; index += 1) {
            const start = (width * index) / xZones
            const center = (width * (index + 0.5)) / xZones

            if (index) {
                markup +=
                    SchematicSheetBorderRenderer.#separator(
                        start,
                        0,
                        start,
                        marginWidth
                    ) +
                    SchematicSheetBorderRenderer.#separator(
                        start,
                        height - marginWidth,
                        start,
                        height
                    )
            }
            for (const y of [middle, height - middle]) {
                markup += SchematicSheetBorderRenderer.#label(
                    center,
                    y + NUMBER_DROP,
                    String(index + 1)
                )
            }
        }

        for (let index = 0; index < yZones; index += 1) {
            const start = (height * index) / yZones
            const center = (height * (index + 0.5)) / yZones

            if (index) {
                markup +=
                    SchematicSheetBorderRenderer.#separator(
                        0,
                        start,
                        marginWidth,
                        start
                    ) +
                    SchematicSheetBorderRenderer.#separator(
                        width - marginWidth,
                        start,
                        width,
                        start
                    )
            }
            for (const x of [middle, width - middle]) {
                markup += SchematicSheetBorderRenderer.#label(
                    x,
                    center + LETTER_DROP,
                    String.fromCharCode(FIRST_LETTER + index)
                )
            }
        }

        return markup
    }

    /**
     * Draws one line between two zones.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {string} Line markup.
     */
    static #separator(x1, y1, x2, y2) {
        return (
            '<line class="sheet-zone-separator" x1="' +
            formatNumber(x1) +
            '" y1="' +
            formatNumber(y1) +
            '" x2="' +
            formatNumber(x2) +
            '" y2="' +
            formatNumber(y2) +
            '" />'
        )
    }

    /**
     * Draws the label of one zone.
     * @param {number} x Horizontal middle of the label.
     * @param {number} y Baseline of the label.
     * @param {string} text Zone number or letter.
     * @returns {string} Text markup.
     */
    static #label(x, y, text) {
        return createSvgText(
            'sheet-zone-label',
            x,
            y,
            text,
            'var(--schematic-text-color)',
            'middle'
        )
    }
}

Object.freeze(SchematicSheetBorderRenderer.prototype)
Object.freeze(SchematicSheetBorderRenderer)
