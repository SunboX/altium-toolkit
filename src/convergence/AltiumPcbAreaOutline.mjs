// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * A corner of an outline.
 * @typedef {{ x: number, y: number }} Corner
 */

/**
 * Joins the outline of an area and its holes into one closed line. The rows of
 * drawings know a single line for each area, so every hole hangs on the
 * outline by a cut without width, as in the filled areas of KiCad.
 */
export class AltiumPcbAreaOutline {
    /**
     * Joins one area. The holes come from the left to the right, so a cut that
     * runs to the left ends at the outline or at a hole that hangs on it.
     * @param {Corner[]} outline Corners of the outline.
     * @param {Corner[][]} [holes] Corners of the holes.
     * @returns {Corner[]} Corners, the first one repeated at the end.
     */
    static join(outline, holes = []) {
        let line = AltiumPcbAreaOutline.#closed(outline)
        const isClockwise = AltiumPcbAreaOutline.#size(line) < 0
        const cuts = holes
            .filter((hole) => hole.length > 2)
            // A hole stays empty for every reader if it runs the other way.
            .map((hole) =>
                AltiumPcbAreaOutline.#size(hole) < 0 === isClockwise
                    ? [...hole].reverse()
                    : hole
            )
            .map((hole) => AltiumPcbAreaOutline.#fromLeft(hole))
            .sort((left, right) => left[0].x - right[0].x)
        for (const hole of cuts) {
            line = AltiumPcbAreaOutline.#cut(line, hole)
        }

        return line
    }

    /**
     * Hangs one hole on a closed line.
     * @param {Corner[]} line Closed line.
     * @param {Corner[]} hole Closed line of the hole, starting at its left end.
     * @returns {Corner[]} The line, or the same one for a hole outside of it.
     */
    static #cut(line, hole) {
        const { x, y } = hole[0]
        let place = -1
        let nearest = -Infinity
        for (let index = 1; index < line.length; index += 1) {
            const start = line[index - 1]
            const end = line[index]
            if (start.y === end.y || start.y > y === end.y > y) continue
            const cross =
                start.x +
                ((y - start.y) / (end.y - start.y)) * (end.x - start.x)
            if (cross <= x && cross > nearest) {
                nearest = cross
                place = index
            }
        }
        if (place < 0) return line
        const root = { x: nearest, y }

        return [
            ...line.slice(0, place),
            root,
            ...hole,
            root,
            ...line.slice(place)
        ]
    }

    /**
     * Measures an area. Its sign tells the direction of the line.
     * @param {Corner[]} corners Corners of a line.
     * @returns {number}
     */
    static #size(corners) {
        return corners.reduce((sum, { x, y }, index) => {
            const next = corners[(index + 1) % corners.length]

            return sum + (x * next.y - next.x * y) / 2
        }, 0)
    }

    /**
     * Closes a hole and lets it start at its left end.
     * @param {Corner[]} hole Corners of the hole.
     * @returns {Corner[]}
     */
    static #fromLeft(hole) {
        const corners = AltiumPcbAreaOutline.#closed(hole).slice(0, -1)
        let first = 0
        for (const [index, { x }] of corners.entries()) {
            if (x < corners[first].x) first = index
        }

        return AltiumPcbAreaOutline.#closed([
            ...corners.slice(first),
            ...corners.slice(0, first)
        ])
    }

    /**
     * Repeats the first corner at the end unless it already stands there.
     * @param {Corner[]} corners Corners of a line.
     * @returns {Corner[]}
     */
    static #closed(corners) {
        const [first] = corners
        const last = corners.at(-1)

        return first.x === last.x && first.y === last.y
            ? corners
            : [...corners, first]
    }
}

Object.freeze(AltiumPcbAreaOutline.prototype)
Object.freeze(AltiumPcbAreaOutline)
