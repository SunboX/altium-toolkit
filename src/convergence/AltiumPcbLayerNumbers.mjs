// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Numbers of the layers that exist once, by their words in text records. */
const LAYERS = new Map([
    ['TOP', 1],
    ['BOTTOM', 32],
    ['TOPOVERLAY', 33],
    ['BOTTOMOVERLAY', 34],
    ['TOPPASTE', 35],
    ['BOTTOMPASTE', 36],
    ['TOPSOLDER', 37],
    ['BOTTOMSOLDER', 38],
    ['DRILLGUIDE', 55],
    ['KEEPOUT', 56],
    ['KEEPOUTLAYER', 56],
    ['DRILLDRAWING', 73],
    ['MULTILAYER', 74]
])
/** Families of numbered layers: first layer number and number of layers. */
const LAYER_FAMILIES = new Map([
    ['MID', [2, 30]],
    ['MIDLAYER', [2, 30]],
    ['PLANE', [39, 16]],
    ['INTERNALPLANE', [39, 16]],
    ['MECHANICAL', [57, 16]]
])
const NUMBERED_LAYER = /^([A-Z]+)(\d+)$/u

/**
 * Numbers the layers that text records name with a word of the format, such as
 * `TOP` or `MID1`. These words stay the same, whatever the board calls its
 * layers. All records of a text file name their layer in this way, and so do
 * the poured areas of binary files.
 */
export class AltiumPcbLayerNumbers {
    /**
     * Returns the number of a layer.
     * @param {unknown} word Word of the format.
     * @returns {number} Layer number, or zero for an unknown word.
     */
    static of(word) {
        const key = String(word ?? '')
            .replace(/\s/gu, '')
            .toUpperCase()
        const known = LAYERS.get(key)
        if (known) return known

        const [family, number] = AltiumPcbLayerNumbers.split(key)
        const [first, count] = LAYER_FAMILIES.get(family) || []

        return first && number >= 1 && number <= count ? first + number - 1 : 0
    }

    /**
     * Splits the word of a numbered layer into its family and its number.
     * @param {string} word Word of the format.
     * @returns {[string, number]} Family in capitals and number, or an empty text and zero for other words.
     */
    static split(word) {
        const [, family = '', digits = 0] =
            NUMBERED_LAYER.exec(word.toUpperCase()) || []

        return [family, Number(digits)]
    }
}

Object.freeze(AltiumPcbLayerNumbers.prototype)
Object.freeze(AltiumPcbLayerNumbers)
