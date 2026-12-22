// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'

const BOARD_STREAM = 'Board6/Data'
const NAMES = ['KIND', 'VX', 'VY', 'CX', 'CY', 'R', 'SA', 'EA']
const CORNER_FIELD = /^(?:KIND|VX|VY|CX|CY|R|SA|EA)\d+$/iu
const ARC = 1
const HALF_TURN = 180
const QUARTER_TURN = 90
const FULL_TURN = 360
// Distances in mil. An arc that reaches less far beyond the corners adds
// nothing but the rounding of the file.
const SMALLEST_REACH = 0.05
// A corner farther away does not belong to the stated arc.
const LARGEST_GAP = 1

/**
 * A corner of the outline by the names of its fields. Lines leave out the
 * fields of the arc.
 * @typedef {Record<string, number | null>} Corner
 */

/**
 * Gives the outline of a board corners where its arcs reach farthest. The
 * historical parser takes the size of a board from the corners of its outline
 * and leaves out the arcs, so a round board of two arcs had no height. It
 * turns the board over by this size, looks for the outline in it, and passes
 * it on to the rows, the statistics, and the scene. All of them agree when
 * the corners tell the size.
 */
export class AltiumPcbOutlineExtremes {
    /**
     * Divides the arcs of the outline that reach beyond all corners.
     * @param {{ fields: Record<string, string | string[]>, sourceStream?: string }[]} records Extracted records. The board record gets new fields if an arc is divided.
     * @returns {void}
     */
    static apply(records) {
        for (const record of records) {
            if (record.sourceStream !== BOARD_STREAM) continue

            const corners = AltiumPcbOutlineExtremes.#read(record.fields)
            const divided = AltiumPcbOutlineExtremes.#divide(corners)
            if (divided.length > corners.length) {
                record.fields = AltiumPcbOutlineExtremes.#write(
                    record.fields,
                    divided
                )
            }
        }
    }

    /**
     * Reads the corners of an outline.
     * @param {Record<string, string | string[]>} fields Fields of the board record.
     * @returns {Corner[]}
     */
    static #read(fields) {
        const corners = []
        for (;;) {
            const corner = Object.fromEntries(
                NAMES.map((name) => [
                    name,
                    ParserUtils.parseNumericField(fields, name + corners.length)
                ])
            )
            if ([corner.KIND, corner.VX, corner.VY].includes(null)) {
                return corners
            }
            corners.push(corner)
        }
    }

    /**
     * Writes the corners of an outline.
     * @param {Record<string, string | string[]>} fields Fields of the board record.
     * @param {Corner[]} corners New corners.
     * @returns {Record<string, string | string[]>}
     */
    static #write(fields, corners) {
        const others = Object.entries(fields).filter(
            ([name]) => !CORNER_FIELD.test(name)
        )
        const stated = corners.flatMap((corner, index) =>
            NAMES.filter((name) => corner[name] !== null).map((name) => [
                name + index,
                String(corner[name])
            ])
        )

        return Object.fromEntries([...others, ...stated])
    }

    /**
     * Divides the arcs that reach beyond the corners.
     * @param {Corner[]} corners Corners of the outline.
     * @returns {Corner[]}
     */
    static #divide(corners) {
        const xs = corners.map(({ VX }) => VX)
        const ys = corners.map(({ VY }) => VY)
        // Farthest corner to the right, the top, the left, and the bottom.
        const reach = [
            Math.max(...xs),
            Math.max(...ys),
            -Math.min(...xs),
            -Math.min(...ys)
        ]

        return corners.flatMap((corner, index) =>
            AltiumPcbOutlineExtremes.#pieces(
                corner,
                corners[(index + 1) % corners.length],
                reach
            )
        )
    }

    /**
     * Divides one arc at the points that lie beyond the corners.
     * @param {Corner} corner First corner of the arc, or of a line.
     * @param {Corner} next Corner behind it.
     * @param {number[]} reach Farthest corners by quarter turns.
     * @returns {Corner[]} The corner itself and the new ones behind it.
     */
    static #pieces(corner, next, reach) {
        const { KIND, CX, CY, R } = corner
        if (KIND !== ARC || !(R > 0) || CX === null || CY === null) {
            return [corner]
        }

        const start = corner.SA || 0
        const end = corner.EA || 0
        // The file counts Y up, so angles grow along the arc.
        const sweep = AltiumPcbArcSweep.measure(
            { startAngle: start, endAngle: end },
            true
        )
        const isForward = AltiumPcbOutlineExtremes.#joins(
            [corner, start],
            [next, end],
            corner
        )
        const isBackward = AltiumPcbOutlineExtremes.#joins(
            [corner, end],
            [next, start],
            corner
        )
        if (!isForward && !isBackward) return [corner]

        const places = [0, 1, 2, 3]
            .filter(
                (turn) =>
                    [CX, CY, -CX, -CY][turn] + R > reach[turn] + SMALLEST_REACH
            )
            .map((turn) => ({
                turn,
                way: AltiumPcbOutlineExtremes.#turn(turn * QUARTER_TURN - start)
            }))
            .filter(({ way }) => way > 0 && way < sweep)
            .toSorted((first, second) => first.way - second.way)
        const angles = places.map(({ turn }) => turn * QUARTER_TURN)
        const spans = [start, ...angles].map((angle, index) => ({
            SA: angle,
            EA: angles[index] ?? end
        }))
        const points = places.map(({ turn }) => ({
            VX: CX + [R, 0, -R, 0][turn],
            VY: CY + [0, R, 0, -R][turn]
        }))
        if (!isForward) {
            spans.reverse()
            points.reverse()
        }

        return spans.map((span, index) => ({
            ...corner,
            ...(index ? points[index - 1] : {}),
            ...(places.length ? span : {})
        }))
    }

    /**
     * Returns whether the ends of an arc lie on two corners.
     * @param {[Corner, number]} first First corner and the angle there.
     * @param {[Corner, number]} last Last corner and the angle there.
     * @param {Corner} arc Corner that states the arc.
     * @returns {boolean}
     */
    static #joins(first, last, { CX, CY, R }) {
        return [first, last].every(([{ VX, VY }, angle]) => {
            const radians = (angle * Math.PI) / HALF_TURN

            return (
                Math.hypot(
                    CX + R * Math.cos(radians) - VX,
                    CY + R * Math.sin(radians) - VY
                ) <= LARGEST_GAP
            )
        })
    }

    /**
     * Brings an angle into one turn.
     * @param {number} angle Angle in degrees.
     * @returns {number}
     */
    static #turn(angle) {
        return ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN
    }
}

Object.freeze(AltiumPcbOutlineExtremes.prototype)
Object.freeze(AltiumPcbOutlineExtremes)
