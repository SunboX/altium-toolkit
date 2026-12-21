// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// How far apart two points may lie on each axis and still be one, in sheet
// units.
const REACH = 0.01
// Width of the strips that wires are filed under: the usual grid of a sheet.
const STRIP = 10
// A line that crosses more strips than this is compared with every point.
const MAX_STRIPS = 64

/**
 * Files objects under the strips of one axis that they reach into.
 */
class Strips {
    #everywhere = []
    #items = new Map()

    /**
     * Files one object.
     * @param {number} from First coordinate that it covers.
     * @param {number} to Last coordinate that it covers.
     * @param {unknown} item Object to file.
     * @returns {void}
     */
    add(from, to, item) {
        const first = Math.floor((from - REACH) / STRIP)
        const last = Math.floor((to + REACH) / STRIP)

        if (last - first >= MAX_STRIPS) {
            this.#everywhere.push(item)
            return
        }

        for (let strip = first; strip <= last; strip += 1) {
            if (!this.#items.has(strip)) this.#items.set(strip, [])
            this.#items.get(strip).push(item)
        }
    }

    /**
     * Lists the objects that may cover one coordinate.
     * @param {number} coordinate Coordinate.
     * @returns {unknown[]}
     */
    at(coordinate) {
        const items = this.#items.get(Math.floor(coordinate / STRIP)) || []

        return this.#everywhere.length ? [...this.#everywhere, ...items] : items
    }
}

/**
 * Finds the ends of wires and lines that touch another one between its ends
 * without a junction, by the rules of the historical connectivity report. The
 * report compares every end with every line; here the lines are filed by
 * their place.
 */
export class AltiumSchematicWireContacts {
    /**
     * Lists the contacts in the order of the lines.
     * @param {Record<string, any>[]} lines Line rows of the sheet.
     * @param {{ x: number, y: number }[]} junctions Authored junctions.
     * @returns {Record<string, any>[]} Findings of the connectivity report.
     */
    static findings(lines, junctions) {
        const segments = lines.map((line, index) =>
            AltiumSchematicWireContacts.#segment(line, index)
        )
        const rows = new Strips()
        const columns = new Strips()
        const junctionRows = new Strips()
        const findings = []

        for (const segment of segments) {
            if (!segment) continue

            const { minX, maxX, minY, maxY } = segment

            // Most lines run along one axis and stay within one strip.
            if (maxY - minY <= maxX - minX) rows.add(minY, maxY, segment)
            else columns.add(minX, maxX, segment)
        }
        for (const junction of junctions) {
            junctionRows.add(junction.y, junction.y, junction)
        }

        for (const segment of segments) {
            for (const point of segment?.ends || []) {
                if (
                    junctionRows
                        .at(point.y)
                        .some((junction) =>
                            AltiumSchematicWireContacts.#isSame(junction, point)
                        )
                ) {
                    continue
                }

                const touched = [...rows.at(point.y), ...columns.at(point.x)]
                    .filter(
                        (other) =>
                            other !== segment &&
                            AltiumSchematicWireContacts.#touches(other, point)
                    )
                    .sort((left, right) => left.index - right.index)

                for (const other of touched) {
                    findings.push({
                        code: 'schematic.connectivity.unjunctioned-tee-contact',
                        severity: 'warning',
                        x: point.x,
                        y: point.y,
                        segmentIndex: segment.index,
                        touchedSegmentIndex: other.index
                    })
                }
            }
        }

        return findings
    }

    /**
     * Reads the ends and the extent of one line.
     * @param {Record<string, any>} line Line row.
     * @param {number} index Place of the row.
     * @returns {{ index: number, ends: { x: number, y: number }[], minX: number, maxX: number, minY: number, maxY: number } | null} Null for a line without length or place.
     */
    static #segment(line, index) {
        const start = { x: Number(line?.x1), y: Number(line?.y1) }
        const end = { x: Number(line?.x2), y: Number(line?.y2) }

        if (
            ![start.x, start.y, end.x, end.y].every(Number.isFinite) ||
            AltiumSchematicWireContacts.#isSame(start, end)
        ) {
            return null
        }

        return {
            index,
            ends: [start, end],
            minX: Math.min(start.x, end.x),
            maxX: Math.max(start.x, end.x),
            minY: Math.min(start.y, end.y),
            maxY: Math.max(start.y, end.y)
        }
    }

    /**
     * Tells whether a point lies on a line between its ends.
     * @param {{ ends: { x: number, y: number }[], minX: number, maxX: number, minY: number, maxY: number }} segment Line.
     * @param {{ x: number, y: number }} point Point.
     * @returns {boolean}
     */
    static #touches({ ends: [start, end], minX, maxX, minY, maxY }, point) {
        const { x, y } = point

        return (
            x >= minX - REACH &&
            x <= maxX + REACH &&
            y >= minY - REACH &&
            y <= maxY + REACH &&
            Math.abs(
                (x - start.x) * (end.y - start.y) -
                    (y - start.y) * (end.x - start.x)
            ) <= REACH &&
            !AltiumSchematicWireContacts.#isSame(start, point) &&
            !AltiumSchematicWireContacts.#isSame(end, point)
        )
    }

    /**
     * Tells whether two points are one.
     * @param {{ x: number, y: number }} left Point.
     * @param {{ x: number, y: number }} right Point.
     * @returns {boolean}
     */
    static #isSame(left, right) {
        return (
            Math.abs(Number(left.x) - Number(right.x)) <= REACH &&
            Math.abs(Number(left.y) - Number(right.y)) <= REACH
        )
    }
}

Object.freeze(AltiumSchematicWireContacts.prototype)
Object.freeze(AltiumSchematicWireContacts)
