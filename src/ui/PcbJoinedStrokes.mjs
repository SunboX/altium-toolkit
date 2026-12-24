// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

// More strokes hardly save anything, but browsers would paint far parts of a
// board for each small part of it that is in view.
const MOST_JOINED_STROKES = 16

/**
 * Writes neighboring tracks or arcs as one path when they have the same
 * attributes. Everything stays above and below the same objects.
 */
export class PcbJoinedStrokes {
    /**
     * Renders strokes, each group of equal neighbors as one element.
     * @param {object[]} strokes Tracks or arcs.
     * @param {(stroke: object) => string} attributesOf Returns the attributes that strokes may share, with a leading space.
     * @param {{ wayOf: (stroke: object) => string, renderSingle: (stroke: object, attributes: string) => string, isSeparate?: (stroke: object) => boolean }} shape Writes a stroke as a part of a path or as an element, and tells which ones need an element of their own.
     * @returns {string}
     */
    static render(
        strokes,
        attributesOf,
        { wayOf, renderSingle, isSeparate = () => false }
    ) {
        const elements = []
        let shared = ''
        let joined = []
        const finish = () => {
            if (joined.length === 1) {
                elements.push(renderSingle(joined[0], shared))
            } else if (joined.length) {
                elements.push(
                    '<path' +
                        shared +
                        ' fill="none" d="' +
                        joined.map(wayOf).join('') +
                        '" />'
                )
            }
            joined = []
        }

        for (const stroke of strokes) {
            const attributes = attributesOf(stroke)
            const isAlone = isSeparate(stroke)
            if (
                attributes !== shared ||
                isAlone ||
                joined.length === MOST_JOINED_STROKES
            ) {
                finish()
                shared = attributes
            }
            joined.push(stroke)
            if (isAlone) finish()
        }
        finish()

        return elements.join('')
    }
}
