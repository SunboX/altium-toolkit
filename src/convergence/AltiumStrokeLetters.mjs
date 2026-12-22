// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Steps of the grid that the letters lie on, in one text height. */
const STEPS = 6

/** Steps from one letter to the next. */
const ADVANCE = 6

/** Steps from one of the narrow letters to the next letter. */
const NARROW_ADVANCE = 5

/** Letters that take less room than others. */
const NARROW = new Set('1Iiflt.()')

/** Steps between the pen of a letter and the next letter. */
const GAP = 2

/** Steps after a stem in the middle, which has short feet only. */
const STEM_GAP = 3

/** Letters that are only such a stem. */
const STEMS = new Set('1I')

/**
 * Knows how wide Altium Designer draws the letters of its default stroke font.
 * They lie on a grid of a sixth of the text height, whatever the pen is. The
 * first letter begins at the place of the text.
 */
export class AltiumStrokeLetters {
    /**
     * Returns the width of a text from the middle of its first line to the
     * middle of its last one, without the room after the last letter.
     * @param {string} text Text in one line.
     * @param {number} height Height of the text.
     * @returns {number}
     */
    static width(text, height) {
        const letters = [...text]
        const last = letters.at(-1)
        if (last === undefined) return 0
        const steps = letters.reduce(
            (sum, letter) =>
                sum + (NARROW.has(letter) ? NARROW_ADVANCE : ADVANCE),
            0
        )
        return ((steps - (STEMS.has(last) ? STEM_GAP : GAP)) / STEPS) * height
    }
}

Object.freeze(AltiumStrokeLetters.prototype)
Object.freeze(AltiumStrokeLetters)
