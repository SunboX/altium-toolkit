// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// How far the text cell of the fonts schematics use most reaches above and
// below the baseline, as shares of the font size, by font family.
const CELLS = Object.freeze({
    'times new roman': Object.freeze({ ascent: 0.891, descent: 0.216 }),
    arial: Object.freeze({ ascent: 0.905, descent: 0.212 }),
    'courier new': Object.freeze({ ascent: 0.833, descent: 0.3 }),
    tahoma: Object.freeze({ ascent: 1, descent: 0.207 }),
    verdana: Object.freeze({ ascent: 1.005, descent: 0.21 })
})
// The font the native editor starts with stands in for every other one.
const DEFAULT_FAMILY = 'times new roman'

/**
 * Tells where the baseline runs through the text cell of a font. The native
 * editor places a text by its cell, an SVG text is placed by its baseline.
 */
export class SchematicFontMetrics {
    /**
     * Returns how far the text cell of one font family reaches above and
     * below the baseline.
     * @param {string | undefined} family Font family.
     * @returns {{ ascent: number, descent: number }} Shares of the font size.
     */
    static cell(family) {
        const name = String(family ?? '')
            .trim()
            .toLowerCase()

        return Object.hasOwn(CELLS, name) ? CELLS[name] : CELLS[DEFAULT_FAMILY]
    }
}

Object.freeze(SchematicFontMetrics.prototype)
Object.freeze(SchematicFontMetrics)
