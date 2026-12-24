// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Number of contours and box, which stand before every outline. */
const HEAD_SIZE = 10

/** Marks of a point. A short step has a sign, others can be left out. */
const SHORT_X = 0x02
const SHORT_Y = 0x04
const REPEATED = 0x08
const SAME_X = 0x10
const SAME_Y = 0x20

/** Marks of a part, which can be moved, scaled, and turned. */
const HAS_WORDS = 0x01
const IS_MOVED = 0x02
const HAS_SCALE = 0x08
const HAS_MORE = 0x20
const HAS_TWO_SCALES = 0x40
const HAS_MATRIX = 0x80
const WHOLE_SCALE = 2 ** 14

/**
 * Reads the points of a letter from a TrueType font. Its curves stay inside
 * of these points.
 */
export class SfntOutline {
    /**
     * Lists the points of an outline.
     * @param {DataView} view Outline in the font file.
     * @param {(glyph: number) => [number, number][]} pointsOf Lists the points of another glyph, since an outline can consist of others.
     * @returns {[number, number][]} Places in units of the font, to the right and up.
     * @throws {Error} The outline cannot be read.
     */
    static points(view, pointsOf) {
        const contours = view.getInt16(0)

        return contours < 0
            ? SfntOutline.#composed(view, pointsOf)
            : SfntOutline.#drawn(view, contours)
    }

    /**
     * Lists the points of an outline that has contours of its own.
     * @param {DataView} view Outline in the font file.
     * @param {number} contours Number of contours.
     * @returns {[number, number][]}
     */
    static #drawn(view, contours) {
        if (!contours) return []

        const ends = HEAD_SIZE + contours * 2
        const count = view.getUint16(ends - 2) + 1
        // Instructions for the pixels of a screen come before the points.
        let place = ends + 2 + view.getUint16(ends)
        const marks = []
        while (marks.length < count) {
            const mark = view.getUint8(place)
            const isRepeated = mark & REPEATED
            const repeats = isRepeated ? view.getUint8(place + 1) : 0
            marks.push(...Array(repeats + 1).fill(mark))
            place += isRepeated ? 2 : 1
        }
        const read = (short, same) => {
            let value = 0
            return marks.slice(0, count).map((mark) => {
                if (mark & short) {
                    value += view.getUint8(place) * (mark & same ? 1 : -1)
                    place += 1
                } else if (!(mark & same)) {
                    value += view.getInt16(place)
                    place += 2
                }
                return value
            })
        }
        const across = read(SHORT_X, SAME_X)
        const up = read(SHORT_Y, SAME_Y)

        return across.map((x, index) => [x, up[index]])
    }

    /**
     * Lists the points of an outline that consists of other glyphs.
     * @param {DataView} view Outline in the font file.
     * @param {(glyph: number) => [number, number][]} pointsOf Lists the points of another glyph.
     * @returns {[number, number][]}
     * @throws {TypeError} A part is joined to a point instead of moved.
     */
    static #composed(view, pointsOf) {
        const points = []
        let place = HEAD_SIZE
        let marks = HAS_MORE
        while (marks & HAS_MORE) {
            marks = view.getUint16(place)
            if (!(marks & IS_MOVED)) {
                throw new TypeError('A part of the letter has no place.')
            }
            const part = pointsOf(view.getUint16(place + 2))
            const [right, up] = marks & HAS_WORDS ? [4, 6] : [4, 5]
            const read = marks & HAS_WORDS ? 'getInt16' : 'getInt8'
            const [dx, dy] = [view[read](place + right), view[read](place + up)]
            place += marks & HAS_WORDS ? 8 : 6

            const count = SfntOutline.#scaleCount(marks)
            const scales = Array.from(
                { length: count },
                (_, index) => view.getInt16(place + index * 2) / WHOLE_SCALE
            )
            place += count * 2
            const [xx, xy, yx, yy] =
                count === 4
                    ? scales
                    : [scales[0] ?? 1, 0, 0, scales[count - 1] ?? 1]
            points.push(
                ...part.map(([x, y]) => [
                    x * xx + y * yx + dx,
                    x * xy + y * yy + dy
                ])
            )
        }

        return points
    }

    /**
     * Counts the numbers that scale and turn a part.
     * @param {number} marks Marks of the part.
     * @returns {number}
     */
    static #scaleCount(marks) {
        if (marks & HAS_MATRIX) return 4
        if (marks & HAS_TWO_SCALES) return 2
        return marks & HAS_SCALE ? 1 : 0
    }
}

Object.freeze(SfntOutline.prototype)
Object.freeze(SfntOutline)
