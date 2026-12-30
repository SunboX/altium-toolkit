// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Number of the default font in the records of texts. */
const DEFAULT_FONT = 1

/** Number of the font Sans Serif in the records of texts. */
const SANS_SERIF = 2

/** Letters whose widths agree with drawings and files of Altium Designer. */
const PROVEN_LETTERS = new Map([
    [DEFAULT_FONT, /^[\w #()*+,\-./:=?@]*$/u],
    [SANS_SERIF, /^[A-Za-ik-z\d_ $()+,\-./:=]*$/u]
])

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

/** Steps of the grid that the letters of Sans Serif lie on. */
const SANS_STEPS = 21

/** The letters of Sans Serif stand this much further apart than drawn. */
const SANS_SPREAD = 1.1

/** Steps from one letter of Sans Serif to the next. */
const SANS_ADVANCES = [
    17,
    [4, 'Il'],
    [6, '.,:;'],
    [7, 'i'],
    [9, 'r'],
    [10, 'ft'],
    [12, '()'],
    [13, 'Lk'],
    [14, '1FJ/svxz'],
    [15, 'ETbcehnpuy '],
    [16, '6adgo'],
    [18, 'GHNU'],
    [19, 'ACOQw'],
    [20, 'M'],
    [22, 'W+-='],
    [26, 'm']
]

/** Steps between the first and the last line of a letter of Sans Serif. */
const SANS_WIDTHS = [
    14,
    [0, 'Il|'],
    [2, '.,:;'],
    [4, 'i'],
    [5, '1'],
    [6, 'j'],
    [7, '()'],
    [8, 'frt'],
    [10, 'J'],
    [11, 'hknsuxz'],
    [12, 'Labcdegpqv'],
    [13, '69EFoy'],
    [15, '4CG'],
    [16, 'AMOQVYw_'],
    [18, '+-='],
    [20, 'W'],
    [22, 'm']
]

/**
 * Knows how wide Altium Designer draws the letters of its stroke fonts. They
 * lie on a grid, which is a sixth of the text height for the default font and
 * a 21st of it for Sans Serif, whatever the pen is. The first letter begins at
 * the place of the text.
 */
export class AltiumStrokeLetters {
    /**
     * Tells whether the width of a text is certain. The other letters of a
     * font count as wide as most.
     * @param {string} text Text in one line.
     * @param {number} [font] Number of the stroke font in the record.
     * @returns {boolean}
     */
    static knows(text, font = DEFAULT_FONT) {
        return PROVEN_LETTERS.get(font)?.test(text) === true
    }

    /**
     * Returns the width of a text from the middle of its first line to the
     * middle of its last one, without the room after the last letter.
     * @param {string} text Text in one line.
     * @param {number} height Height of the text.
     * @param {number} [font] Number of the stroke font in the record.
     * @returns {number}
     */
    static width(text, height, font = DEFAULT_FONT) {
        const last = [...text].at(-1)
        if (last === undefined) return 0

        const start = AltiumStrokeLetters.starts(text, height, font).at(-1)
        const share =
            font === SANS_SERIF
                ? AltiumStrokeLetters.#steps(SANS_WIDTHS, last) / SANS_STEPS
                : (OTHER_WIDTHS.get(last) ?? WIDTH) / STEPS
        return start + share * height
    }

    /**
     * Returns where the letters of a text start.
     * @param {string} text Text in one line.
     * @param {number} height Height of the text.
     * @param {number} [font] Number of the stroke font in the record.
     * @returns {number[]} Distance from the start of the text per letter.
     */
    static starts(text, height, font = DEFAULT_FONT) {
        const isSans = font === SANS_SERIF
        const scale = height / (isSans ? SANS_STEPS : STEPS)
        let steps = 0
        return [...text].map((letter) => {
            const start = steps * scale
            steps += isSans
                ? AltiumStrokeLetters.#steps(SANS_ADVANCES, letter) *
                  SANS_SPREAD
                : (OTHER_ADVANCES.get(letter) ?? ADVANCE)
            return start
        })
    }

    /**
     * Looks up the steps of a letter.
     * @param {(number | [number, string])[]} table Usual steps, then the letters that have others.
     * @param {string} letter Letter.
     * @returns {number}
     */
    static #steps([usual, ...others], letter) {
        return (
            others.find(([, letters]) => letters.includes(letter))?.[0] ?? usual
        )
    }
}

Object.freeze(AltiumStrokeLetters.prototype)
Object.freeze(AltiumStrokeLetters)
