// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'

const HALF_TURN = 180
// Smallest width and radius that the historical renderer draws, in mil.
const MINIMUM_WIDTH = 1
const MINIMUM_RADIUS = 0.8

/**
 * Describes the area that tracks, arcs, and fills cover as SVG paths.
 */
export class PcbPrimitiveOutline {
    /**
     * Surrounds a track with its round ends.
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number }} track Track primitive.
     * @returns {string} Path data.
     */
    static track({ x1, y1, x2, y2, width }) {
        const reach = PcbPrimitiveOutline.#width(width) / 2
        const length = Math.hypot(x2 - x1, y2 - y1)
        if (!length) return PcbPrimitiveOutline.#circle(x1, y1, reach)

        const x = (-(y2 - y1) / length) * reach
        const y = ((x2 - x1) / length) * reach

        return PcbPrimitiveOutline.#path([
            ['M', x1 + x, y1 + y],
            ['L', x2 + x, y2 + y],
            ['A', reach, reach, 0, 0, 0, x2 - x, y2 - y],
            ['L', x1 - x, y1 - y],
            ['A', reach, reach, 0, 0, 0, x1 + x, y1 + y],
            ['Z']
        ])
    }

    /**
     * Surrounds an arc with its round ends, or a circle on both sides.
     * @param {{ x: number, y: number, radius: number, startAngle?: number, endAngle?: number, width?: number }} arc Arc primitive.
     * @param {boolean} isMirrored Whether the board is seen from below. Arcs run against the clock when seen from the top.
     * @returns {string} Path data for the even-odd rule.
     */
    static arc({ x, y, radius, startAngle, endAngle, width }, isMirrored) {
        const middle = Math.max(Number(radius) || 0, MINIMUM_RADIUS)
        const reach = PcbPrimitiveOutline.#width(width) / 2
        const outer = middle + reach
        const inner = Math.max(middle - reach, 0)
        const start = Number(startAngle) || 0
        const end = Number(endAngle) || 0
        const sweep = AltiumPcbArcSweep.measure(
            { startAngle, endAngle },
            isMirrored
        )
        if (AltiumPcbArcSweep.isCircle(sweep)) {
            return [outer, inner]
                .filter(Boolean)
                .map((size) => PcbPrimitiveOutline.#circle(x, y, size))
                .join(' ')
        }

        const point = (angle, size) => {
            const radians = (angle * Math.PI) / HALF_TURN
            return [x + size * Math.cos(radians), y + size * Math.sin(radians)]
        }
        // Y counts down, so angles grow with the clock.
        const [from, to] = sweep > 0 ? [start, end] : [end, start]
        const isLarge = Number(AltiumPcbArcSweep.isLarge(sweep))

        return PcbPrimitiveOutline.#path([
            ['M', ...point(from, outer)],
            ['A', outer, outer, 0, isLarge, 1, ...point(to, outer)],
            ['A', reach, reach, 0, 0, 1, ...point(to, inner)],
            ['A', inner, inner, 0, isLarge, 0, ...point(from, inner)],
            ['A', reach, reach, 0, 0, 1, ...point(from, outer)],
            ['Z']
        ])
    }

    /**
     * Surrounds a fill. Fills at an angle list their corners.
     * @param {{ x1: number, y1: number, x2: number, y2: number, points?: { x: number, y: number }[] }} fill Fill primitive.
     * @returns {string} Path data.
     */
    static fill({ x1, y1, x2, y2, points }) {
        const corners = points?.length
            ? points.map(({ x, y }) => [x, y])
            : [
                  [x1, y1],
                  [x2, y1],
                  [x2, y2],
                  [x1, y2]
              ]

        return PcbPrimitiveOutline.#path([
            ...corners.map((corner, index) => [index ? 'L' : 'M', ...corner]),
            ['Z']
        ])
    }

    /**
     * Describes a circle.
     * @param {number} x Center.
     * @param {number} y Center.
     * @param {number} radius Radius.
     * @returns {string} Path data.
     */
    static #circle(x, y, radius) {
        return PcbPrimitiveOutline.#path([
            ['M', x - radius, y],
            ['A', radius, radius, 0, 1, 1, x + radius, y],
            ['A', radius, radius, 0, 1, 1, x - radius, y],
            ['Z']
        ])
    }

    /**
     * Returns the drawn width of a stroke.
     * @param {number | undefined} width Stated width.
     * @returns {number}
     */
    static #width(width) {
        return Math.max(Number(width) || 0, MINIMUM_WIDTH)
    }

    /**
     * Writes path commands.
     * @param {(string | number)[][]} commands Letters with their numbers.
     * @returns {string} Path data.
     */
    static #path(commands) {
        return commands
            .map(([letter, ...numbers]) =>
                [letter, ...numbers.map(SchematicSvgUtils.formatNumber)].join(
                    ' '
                )
            )
            .join(' ')
    }
}

Object.freeze(PcbPrimitiveOutline.prototype)
Object.freeze(PcbPrimitiveOutline)
