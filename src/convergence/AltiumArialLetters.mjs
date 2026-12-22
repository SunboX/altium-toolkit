// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Height of a capital letter as a part of the height that a text states. */
const CAPITAL_HEIGHT = 1467 / (1854 + 434)

/** Size of the font as a part of the height that a text states. */
const FONT_SIZE = 2048 / (1854 + 434)

/** Widths from the space up to the tilde, in thousandths of the font size. */
const WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
    278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
    584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
    833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
    278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
    500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
    500, 334, 260, 334, 584
]

/** Width of any other letter, in thousandths of the font size. */
const OTHER_WIDTH = 667

/**
 * Knows how large Altium Designer draws the letters of the font Arial. The
 * height of a text there reaches from the highest to the lowest letter of the
 * font, while the height in the stroke font is the one of capital letters.
 */
export class AltiumArialLetters {
    /**
     * Returns the height that a text states for capital letters of a height.
     * @param {number} capital Height of the capital letters.
     * @returns {number}
     */
    static heightFor(capital) {
        return capital / CAPITAL_HEIGHT
    }

    /**
     * Returns the height of the capital letters of a text.
     * @param {number} height Height that the text states.
     * @returns {number}
     */
    static capitalHeight(height) {
        return height * CAPITAL_HEIGHT
    }

    /**
     * Returns the width of a text.
     * @param {string} text Text in one line.
     * @param {number} height Height that the text states.
     * @returns {number}
     */
    static width(text, height) {
        const thousandths = [...text].reduce(
            (sum, letter) =>
                sum + (WIDTHS[letter.codePointAt(0) - 32] ?? OTHER_WIDTH),
            0
        )
        return (thousandths / 1000) * height * FONT_SIZE
    }
}

Object.freeze(AltiumArialLetters.prototype)
Object.freeze(AltiumArialLetters)
