// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const NOTHING = 0xffff
const UNITS_PER_MIL = 10000

/**
 * An arc by its center and radius in mils, and by its first and last angle. It
 * runs counter-clockwise.
 * @typedef {{ circle: [number, number, number], angles: [number, number] }} Arc
 */

/**
 * Writes fake region records of binary boards and footprints.
 */
export class FakeRegions {
    /**
     * Places corners evenly on a circle.
     * @param {number} count Number of corners.
     * @param {number} [radius] Radius in mils.
     * @returns {{ x: number, y: number }[]} Corners in mils.
     */
    static ring(count, radius = 400) {
        return Array.from({ length: count }, (_, index) => {
            const angle = (2 * Math.PI * index) / count

            return {
                x: Math.round(500 + radius * Math.cos(angle)),
                y: Math.round(500 + radius * Math.sin(angle))
            }
        })
    }

    /**
     * Writes a record.
     * @param {{ x: number, y: number, arc?: Arc }[]} corners Corners of the contour in mils. Shape based records know arcs, which start at their corner.
     * @param {{ shapeBased?: boolean, firstArc?: boolean, counted?: boolean, zeros?: number, holes?: { x: number, y: number }[][], statedCorners?: number, tail?: number, net?: number, layer?: number, owner?: number, kind?: number, keepout?: boolean }} [options] `owner` is the index of the part, `counted` tells whether the length of the facts counts their last byte, `zeros` adds bytes in front of the contour, `statedCorners` replaces the count of corners, and `tail` adds bytes at the end.
     * @returns {Buffer}
     */
    static record(
        corners,
        {
            shapeBased = false,
            firstArc = false,
            counted = true,
            zeros = 0,
            holes = [],
            statedCorners = corners.length,
            tail = 0,
            net = NOTHING,
            layer = 1,
            owner = NOTHING,
            kind = 0,
            keepout = false
        } = {}
    ) {
        const facts = Buffer.from(
            'V7_LAYER=TOP|KIND=' + kind + (counted ? '\0' : '')
        )
        const head = Buffer.alloc(22)
        head[0] = layer
        head[2] = keepout ? 2 : 0
        head.writeUInt16LE(net, 3)
        head.writeUInt16LE(NOTHING, 5)
        head.writeUInt16LE(owner, 7)
        head.writeUInt16LE(holes.length, 14)
        head.writeUInt32LE(facts.length, 18)
        const contour = shapeBased
            ? [...corners, corners[0]].map((corner, index) =>
                  FakeRegions.#arcCorner(
                      corner,
                      firstArc && !index,
                      index < corners.length ? corner.arc : undefined
                  )
              )
            : corners.map((corner) => FakeRegions.#corner(corner))
        const content = Buffer.concat([
            head,
            facts,
            Buffer.alloc(zeros),
            FakeRegions.#uint32(statedCorners),
            ...contour,
            ...holes.flatMap((hole) => [
                FakeRegions.#uint32(hole.length),
                ...hole.map((corner) => FakeRegions.#corner(corner))
            ]),
            Buffer.alloc(tail, 0x55)
        ])

        return Buffer.concat([
            Buffer.from([11]),
            FakeRegions.#uint32(content.length),
            content
        ])
    }

    /**
     * Writes the streams of one kind of region.
     * @param {string} storage Storage name.
     * @param {Buffer[]} records Records in their order.
     * @returns {[string, Buffer][]}
     */
    static storage(storage, records) {
        return [
            [storage + '/Header', FakeRegions.#uint32(records.length)],
            [storage + '/Data', Buffer.concat(records)]
        ]
    }

    /**
     * Writes a corner between straight sides.
     * @param {{ x: number, y: number }} corner Corner in mils.
     * @returns {Buffer}
     */
    static #corner({ x, y }) {
        const bytes = Buffer.alloc(16)
        bytes.writeDoubleLE(x * UNITS_PER_MIL, 0)
        bytes.writeDoubleLE(y * UNITS_PER_MIL, 8)

        return bytes
    }

    /**
     * Writes a corner at which an arc may begin.
     * @param {{ x: number, y: number }} corner Corner in mils.
     * @param {boolean} marked Whether an arc begins here.
     * @param {Arc} [arc] The arc that begins here.
     * @returns {Buffer}
     */
    static #arcCorner({ x, y }, marked, arc) {
        const bytes = Buffer.alloc(37)
        bytes[0] = Number(marked || Boolean(arc))
        bytes.writeInt32LE(x * UNITS_PER_MIL, 1)
        bytes.writeInt32LE(y * UNITS_PER_MIL, 5)
        if (arc) {
            for (const [index, value] of arc.circle.entries()) {
                bytes.writeInt32LE(value * UNITS_PER_MIL, 9 + index * 4)
            }
            bytes.writeDoubleLE(arc.angles[0], 21)
            bytes.writeDoubleLE(arc.angles[1], 29)
        }

        return bytes
    }

    /**
     * Writes an unsigned number into four bytes.
     * @param {number} value Number to write.
     * @returns {Buffer}
     */
    static #uint32(value) {
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32LE(value)

        return bytes
    }
}
