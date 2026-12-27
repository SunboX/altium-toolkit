// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const END = '\0'
const DEFAULT_FAMILY = 'Arial'

/**
 * Cleans the names of the fonts that texts of boards and footprints state. The
 * field of a name has a fixed length, and Altium writes a new name over the
 * last one. Behind the zero that ends a shorter name, the rest of the longer
 * one stays. The historical parser takes it for a part of the name. So it did
 * not find the font that comes with the board, and the letters got a size that
 * fits another font.
 */
export class AltiumPcbTextFonts {
    /**
     * Cuts the names of all texts at their end.
     * @param {Record<string, any>[] | null | undefined} texts Freshly decoded texts, which change in place.
     * @returns {void}
     */
    static apply(texts) {
        for (const text of texts || []) {
            // The family is the name, unless the field is empty.
            if (!String(text.fontFamily ?? '').includes(END)) continue

            const name = AltiumPcbTextFonts.#name(text.fontFamily)
            Object.assign(text, {
                fontName: name,
                fontFamily: name || DEFAULT_FAMILY
            })
        }
    }

    /**
     * Reads the name in front of the first zero.
     * @param {string} field Characters of the whole field.
     * @returns {string}
     */
    static #name(field) {
        return field.slice(0, field.indexOf(END)).trim()
    }
}

Object.freeze(AltiumPcbTextFonts.prototype)
Object.freeze(AltiumPcbTextFonts)
