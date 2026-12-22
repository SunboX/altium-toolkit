// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbContourArcs } from './AltiumPcbContourArcs.mjs'

// Largest distance between an arc and the lines that stand for it, in mil.
const TOLERANCE = 0.1
// Largest angle that one of these lines covers, in degrees.
const LARGEST_STEP = 15
// Distance in mil. An arc that ends farther from its corner leaves a gap.
const LARGEST_GAP = 1
const HALF_TURN = 180

/**
 * A corner in mil, with `y` pointing down as in the native board.
 * @typedef {{ x: number, y: number }} Corner
 */

/**
 * Follows the outline of a board along its lines and arcs.
 */
export class AltiumPcbOutlinePath {
    /**
     * Lists the corners of an outline, with further ones along its arcs. Arcs
     * that do not meet their corners count as straight lines.
     * @param {Record<string, any>[]} segments Segments of the native outline.
     * @returns {Corner[]} Corners, up to the end of the last segment.
     */
    static corners(segments) {
        const stated = AltiumPcbContourArcs.segments(segments)
        const last = stated.at(-1)
        if (!last) return []

        return [
            ...stated.flatMap((segment) => [
                { x: segment.x1, y: segment.y1 },
                ...AltiumPcbOutlinePath.#between(segment)
            ]),
            { x: last.x2, y: last.y2 }
        ]
    }

    /**
     * Returns whether every arc of an outline runs from its corner to the next.
     * @param {Record<string, any>[]} segments Segments of the native outline.
     * @returns {boolean}
     */
    static isJoined(segments) {
        return AltiumPcbContourArcs.segments(segments).every(
            (segment) =>
                segment.type !== 'arc' || AltiumPcbOutlinePath.#meets(segment)
        )
    }

    /**
     * Measures the area inside of an outline.
     * @param {Record<string, any>[]} segments Segments of the native outline.
     * @returns {number} Area in square mil.
     */
    static area(segments) {
        const corners = AltiumPcbOutlinePath.corners(segments)
        // Small numbers keep the products exact on boards far from the origin.
        const [origin] = corners

        return Math.abs(
            corners.reduce((sum, corner, index) => {
                const next = corners[(index + 1) % corners.length]

                return (
                    sum +
                    ((corner.x - origin.x) * (next.y - origin.y) -
                        (next.x - origin.x) * (corner.y - origin.y)) /
                        2
                )
            }, 0)
        )
    }

    /**
     * Places corners along an arc, without its two ends.
     * @param {Record<string, any>} segment Segment whose angles tell its way.
     * @returns {Corner[]} No corners for lines.
     */
    static #between(segment) {
        if (segment.type !== 'arc' || !AltiumPcbOutlinePath.#meets(segment)) {
            return []
        }

        const { radius, startAngle, endAngle } = segment
        const sweep = endAngle - startAngle
        const step = Math.min(
            LARGEST_STEP,
            (Math.acos(Math.max(0, 1 - TOLERANCE / radius)) * 2 * HALF_TURN) /
                Math.PI
        )
        const count = Math.ceil(Math.abs(sweep) / step)

        return Array.from({ length: Math.max(0, count - 1) }, (_, index) =>
            AltiumPcbOutlinePath.#point(
                segment,
                startAngle + (sweep * (index + 1)) / count
            )
        )
    }

    /**
     * Returns whether the ends of an arc lie on the corners of its segment.
     * @param {Record<string, any>} segment Segment whose angles tell its way.
     * @returns {boolean}
     */
    static #meets(segment) {
        const { x1, y1, x2, y2, startAngle, endAngle } = segment

        return [
            [startAngle, x1, y1],
            [endAngle, x2, y2]
        ].every(([angle, x, y]) => {
            const point = AltiumPcbOutlinePath.#point(segment, angle)

            return Math.hypot(point.x - x, point.y - y) <= LARGEST_GAP
        })
    }

    /**
     * Finds the point of an arc at an angle.
     * @param {Record<string, any>} arc Arc segment.
     * @param {number} angle Angle in degrees.
     * @returns {Corner}
     */
    static #point({ cx, cy, radius }, angle) {
        const radians = (angle * Math.PI) / HALF_TURN

        return {
            x: cx + radius * Math.cos(radians),
            y: cy + radius * Math.sin(radians)
        }
    }
}

Object.freeze(AltiumPcbOutlinePath.prototype)
Object.freeze(AltiumPcbOutlinePath)
