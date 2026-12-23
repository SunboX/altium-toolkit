// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Steps of the grid that the letters lie on, in one text height. */
const STEPS = 6

/** Steps from one letter to the next. */
const ADVANCE = 6

/** These steps behind letters that are narrower or wider than others. */
const OTHER_ADVANCES = new Map([
    ['!', 2],
    ['|', 3],
    ...[..."'µÖß"].map((letter) => [letter, 4]),
    ...[...'1Iiltf().:;>[]'].map((letter) => [letter, 5]),
    ['%', 7],
    ...[...'"±'].map((letter) => [letter, 8]),
    ['°', 9]
])

/** Steps from the middle of the first line of a letter to that of its last. */
const WIDTH = 4

/** Steps between these lines in letters that are narrower or wider. */
const OTHER_WIDTHS = new Map([
    ...[...'!|'].map((letter) => [letter, 0]),
    ...[..."'.:;"].map((letter) => [letter, 1]),
    ...[...'1Iiltfj(),[]`µ'].map((letter) => [letter, 2]),
    ...[...'kr<>{}'].map((letter) => [letter, 3]),
    ...[...'"%'].map((letter) => [letter, 5]),
    ['±', 8],
    ['°', 9]
])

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
        const last = letters.pop()
        if (last === undefined) return 0
        const start = letters.reduce(
            (sum, letter) => sum + (OTHER_ADVANCES.get(letter) ?? ADVANCE),
            0
        )
        const steps = start + (OTHER_WIDTHS.get(last) ?? WIDTH)
        return (steps / STEPS) * height
    }
}

Object.freeze(AltiumStrokeLetters.prototype)
Object.freeze(AltiumStrokeLetters)
