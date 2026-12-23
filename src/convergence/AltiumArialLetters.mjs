// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Height of a capital letter as a part of the height that a text states. */
const CAPITAL_HEIGHT = 1467 / (1854 + 434)

/** Size of the font as a part of the height that a text states. */
const FONT_SIZE = 2048 / (1854 + 434)

/** Number of the first letter of the tables, the space. */
const FIRST = 32

/** Steps from the space up to the tilde to the next letter, in thousandths of the font size. */
const ADVANCES = {
    regular: [
        278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333,
        278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278,
        584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
        500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
        667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556,
        278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
        278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
    ],
    bold: [
        278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333,
        278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333,
        584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278,
        556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
        667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556,
        333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556,
        333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
    ]
}

/** Room before the same letters by the style of the font. Letters may reach out of it. */
const ROOM_BEFORE = {
    regular: [
        0, 86, 46, 10, 36, 58, 43, 44, 61, 61, 31, 56, 83, 32, 91, 0, 42, 109,
        29, 42, 13, 42, 38, 47, 41, 42, 90, 83, 55, 56, 55, 44, 54, -1, 73, 50,
        77, 79, 82, 53, 80, 93, 27, 73, 73, 74, 76, 48, 77, 43, 79, 45, 23, 79,
        4, 12, 4, 3, 20, 68, 0, 19, 26, -15, 43, 36, 65, 39, 34, 37, 9, 32, 66,
        66, -46, 66, 64, 66, 66, 33, 66, 35, 65, 31, 18, 64, 13, 3, 7, 16, 20,
        28, 92, 23, 42
    ],
    bold: [
        0, 90, 55, 9, 34, 43, 44, 45, 52, 33, 14, 42, 57, 32, 72, -1, 42, 79,
        25, 38, 19, 44, 42, 42, 41, 32, 98, 83, 46, 42, 46, 52, 30, 0, 73, 47,
        72, 73, 74, 48, 73, 68, 17, 75, 77, 71, 74, 43, 73, 43, 73, 36, 21, 72,
        0, 3, 0, -1, 11, 71, -1, 19, 56, -9, 21, 36, 66, 42, 41, 32, 12, 41, 71,
        72, -46, 67, 72, 62, 71, 40, 68, 44, 66, 23, 15, 69, 5, 4, 6, 7, 17, 29,
        86, 22, 33
    ],
    italic: [
        0, 56, 135, 46, 51, 97, 79, 127, 84, -53, 115, 90, 24, 46, 58, -51, 71,
        148, 59, 55, 45, 69, 83, 121, 75, 67, 57, 24, 90, 90, 90, 127, 54, -20,
        43, 91, 44, 45, 45, 97, 42, 57, 33, 44, 40, 44, 49, 91, 43, 92, 47, 70,
        125, 97, 124, 125, -32, 117, 24, 6, 85, -59, 70, -63, 146, 44, 33, 56,
        53, 52, 45, 26, 33, 30, -121, 34, 26, 33, 33, 49, -10, 51, 33, 38, 56,
        62, 79, 78, -1, 0, 20, 52, 92, -84, 80
    ],
    boldItalic: [
        0, 62, 151, 48, 44, 91, 83, 151, 66, -78, 98, 81, 10, 39, 44, -43, 64,
        119, 61, 51, 27, 63, 81, 104, 66, 63, 70, 41, 85, 81, 85, 123, 65, -11,
        40, 95, 43, 41, 39, 88, 43, 35, 29, 40, 45, 41, 45, 87, 41, 87, 44, 62,
        120, 91, 113, 117, -30, 115, 25, 10, 78, -56, 105, -9, 134, 45, 36, 60,
        59, 58, 54, 31, 42, 40, -109, 38, 39, 36, 42, 61, -5, 60, 32, 22, 75,
        70, 75, 72, -22, 6, 17, 42, 86, -85, 67
    ]
}

/** Room behind the same letters. */
const ROOM_BEHIND = {
    regular: [
        0, 83, 47, 13, 47, 62, 23, 47, 36, 36, 35, 56, 89, 31, 87, 0, 48, 184,
        53, 45, 48, 40, 46, 45, 44, 44, 87, 89, 55, 56, 55, 50, 36, -1, 53, 40,
        53, 54, 46, 62, 81, 90, 78, 2, 36, 76, 82, 45, 43, 37, 13, 52, 20, 81,
        8, 11, 6, 8, 25, 16, 0, 65, 26, -11, 106, 42, 41, 9, 72, 42, -35, 67,
        68, 68, 69, 4, 70, 64, 69, 37, 40, 72, -14, 39, 7, 72, 12, 8, 7, 9, 21,
        23, 91, 28, 42
    ],
    bold: [
        0, 95, 50, 12, 44, 47, 16, 43, 32, 52, 21, 42, 72, 32, 69, -1, 49, 163,
        50, 43, 23, 30, 36, 44, 45, 46, 98, 102, 47, 42, 46, 45, 3, 4, 49, 51,
        50, 50, 46, 61, 77, 65, 81, 2, 30, 71, 80, 40, 46, 13, 5, 49, 21, 80, 1,
        1, 1, -1, 19, 19, -1, 71, 57, -5, 91, 34, 39, 25, 63, 37, -29, 64, 67,
        69, 72, 10, 69, 65, 67, 36, 37, 63, -13, 48, 12, 70, 12, 0, 9, 16, 21,
        26, 85, 33, 33
    ],
    italic: [
        0, -26, -74, -23, -17, 37, 16, -68, -80, 58, -49, 21, 102, -1, 99, -133,
        -9, 77, -6, -1, 14, -16, -12, -39, -8, 5, 13, 16, 20, 21, 20, -4, 36,
        50, 12, -8, 10, -44, -49, 12, -32, -24, -36, -74, 32, -39, -35, 5, -31,
        4, -8, -4, -94, -32, -90, -118, -102, -106, -26, -113, 4, -51, -18, 37,
        23, 30, 21, -11, -42, 24, -130, -8, 27, -45, -45, -54, -42, 21, 28, 16,
        21, 4, -86, -1, -43, -1, -59, -55, -38, -61, -12, -111, 91, 25, 4
    ],
    boldItalic: [
        0, -20, -33, -27, -20, 25, 16, -91, -103, 42, -63, 3, 65, -6, 67, -131,
        -15, 45, -15, -4, -4, -21, -20, -46, -11, -2, 16, 13, 8, 3, 7, -7, -32,
        49, 12, -23, -2, -54, -79, -8, -42, -54, -43, -79, 29, -45, -41, -6,
        -35, -6, -19, -9, -98, -43, -126, -124, -117, -118, -57, -106, -9, -42,
        8, -5, 2, 23, 9, -8, -58, 1, -138, -12, 20, -52, -53, -58, -51, 21, 20,
        12, 5, -14, -85, 4, -58, -8, -62, -62, -56, -64, -19, -101, 85, 26, -1
    ]
}

/** The same lengths of any other letter. */
const OTHER = Object.freeze({ advance: 667, room: 45 })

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
     * Returns the width of the drawn letters of a text. Altium Designer places
     * a text by them, without the room before the first and behind the last one.
     * @param {string} text Text in one line.
     * @param {number} height Height that the text states.
     * @param {{ isBold?: boolean, isItalic?: boolean }} [style] Style of the font.
     * @returns {number}
     */
    static width(text, height, { isBold = false, isItalic = false } = {}) {
        const letters = [...text]
        if (!letters.length) return 0
        const weight = isBold ? 'bold' : 'regular'
        const style = isItalic ? (isBold ? 'boldItalic' : 'italic') : weight
        const read = (table, letter, other) =>
            table[letter.codePointAt(0) - FIRST] ?? other
        const thousandths = letters.reduce(
            (sum, letter) =>
                sum + read(ADVANCES[weight], letter, OTHER.advance),
            -read(ROOM_BEFORE[style], letters[0], OTHER.room) -
                read(ROOM_BEHIND[style], letters.at(-1), OTHER.room)
        )
        return (thousandths / 1000) * height * FONT_SIZE
    }
}

Object.freeze(AltiumArialLetters.prototype)
Object.freeze(AltiumArialLetters)
