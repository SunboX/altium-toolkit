// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbInvertedTextLayout } from './PcbInvertedTextLayout.mjs'
import { SvgXmlCharacters } from './SvgXmlCharacters.mjs'

/**
 * Measures the lines of an inverted text and places its filled area. The
 * drawing of a board and its 3D scene both use it, so an area has the same
 * place in them.
 */
export class PcbInvertedTextArea {
    /**
     * Tells whether a text is a filled area with letters cut out of it.
     * Altium does so with outline fonts only.
     * @param {Record<string, any> | null | undefined} text Native text.
     * @returns {boolean}
     */
    static isFilled(text) {
        return Boolean(text?.isInverted && PcbInvertedTextArea.isOutline(text))
    }

    /**
     * Tells whether a text is written in an outline font.
     * @param {Record<string, any> | null | undefined} text Native text.
     * @returns {boolean}
     */
    static isOutline(text) {
        return (
            text?.isTrueType === true ||
            Number(text?.fontType) === 1 ||
            /truetype/iu.test(text?.fontTypeName)
        )
    }

    /**
     * Measures and places one text.
     * @param {Record<string, any>} text Native text.
     * @param {import('./PcbTextLetters.mjs').PcbTextLetters} letters Letters of the text.
     * @param {number} size Font size in mils.
     * @returns {{ lines: ({ text: string } & import('./PcbTextLetters.mjs').Edges)[], place: ReturnType<typeof PcbInvertedTextLayout.place> }} Characters and visible edges of the lines, and place of the area and its lines. All lengths are in mils.
     */
    static resolve(text, letters, size) {
        const lines = SvgXmlCharacters.clean(text.value ?? text.text ?? '')
            .split(/\r?\n/u)
            .map((line) => ({
                text: line,
                ...PcbInvertedTextArea.#scale(letters.measure(line), size)
            }))

        return {
            lines,
            place: PcbInvertedTextLayout.place(
                text,
                lines,
                PcbInvertedTextArea.#margin(text, size)
            )
        }
    }

    /**
     * Resolves the room around the letters.
     * @param {Record<string, any>} text Native text.
     * @param {number} size Font size.
     * @returns {number} Room in mils.
     */
    static #margin(text, size) {
        const margin = Number(text.marginBorderWidth ?? NaN)

        return margin >= 0 ? margin : Math.max(size * 0.14, 2)
    }

    /**
     * Converts edges from parts of the font size.
     * @param {import('./PcbTextLetters.mjs').Edges} edges Edges of a line.
     * @param {number} size Font size.
     * @returns {import('./PcbTextLetters.mjs').Edges} Edges in mils.
     */
    static #scale({ left, right, top, bottom }, size) {
        return {
            left: left * size,
            right: right * size,
            top: top * size,
            bottom: bottom * size
        }
    }
}

Object.freeze(PcbInvertedTextArea.prototype)
Object.freeze(PcbInvertedTextArea)
