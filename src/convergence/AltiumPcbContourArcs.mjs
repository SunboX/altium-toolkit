// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'

const FULL_TURN = 360
const HALF_TURN = FULL_TURN / 2
const LARGEST_PIECE = 90
const ANGLE_TOLERANCE = 0.001
// Distances in mil. Corners that lie this near are the same one.
const SAME_CORNER = 0.05
// A corner farther away does not belong to the stated arc.
const LARGEST_GAP = 1
const SMALLEST_CONTOUR = 3

/**
 * A corner or a center.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * The way of a contour along an arc.
 * @typedef {{ center: Point, radius: number, first: number, sweep: number }} Way
 */

/**
 * States the way of the arcs in the contours of outlines, copper polygons, and
 * regions. A contour may follow a stored arc from either end. Readers take the
 * shorter way between two corners, or the plain difference of the angles, so
 * every arc is stated from its first corner on, and one of half a circle or
 * more in pieces.
 */
export class AltiumPcbContourArcs {
    /**
     * States the arcs of a list of segments.
     * @param {Record<string, any>[]} segments Segments of the native model or of a view of it.
     * @param {boolean} [isMirrored] Whether the board is seen from below. Views from below keep the angles of segments.
     * @returns {Record<string, any>[]} Segments. Those whose angles tell their way stay as they are.
     */
    static segments(segments, isMirrored = false) {
        return segments.flatMap((segment) => {
            if (segment?.type !== 'arc') return [segment]

            const mirrored = (angle) =>
                isMirrored ? HALF_TURN - Number(angle || 0) : angle
            const start = { x: segment.x1, y: segment.y1 }
            const end = { x: segment.x2, y: segment.y2 }
            const way = AltiumPcbContourArcs.#way(
                start,
                {
                    center: { x: segment.cx, y: segment.cy },
                    radius: segment.radius,
                    startAngle: mirrored(segment.startAngle),
                    endAngle: mirrored(segment.endAngle)
                },
                isMirrored
            )
            if (
                !way ||
                AltiumPcbContourArcs.#distance(
                    AltiumPcbContourArcs.#end(way),
                    end
                ) > LARGEST_GAP
            ) {
                return [segment]
            }

            const pieces = AltiumPcbContourArcs.#pieces(way)
            const stated = pieces.map((piece, index) => {
                const from = index
                    ? AltiumPcbContourArcs.#point(piece, piece.first)
                    : start
                const to =
                    index < pieces.length - 1
                        ? AltiumPcbContourArcs.#end(piece)
                        : end

                return {
                    ...segment,
                    x1: from.x,
                    y1: from.y,
                    x2: to.x,
                    y2: to.y,
                    startAngle: piece.first,
                    endAngle: piece.first + piece.sweep,
                    sweepAngle: piece.sweep
                }
            })

            return stated.length === 1 &&
                AltiumPcbContourArcs.#isStated(segment, stated[0])
                ? [segment]
                : stated
        })
    }

    /**
     * States the arcs of a region for readers that follow the difference of
     * the angles.
     * @template {Record<string, any>} T
     * @param {T} region Region of the native model.
     * @returns {T} The same region when its angles tell the way of all arcs.
     */
    static region(region) {
        return AltiumPcbContourArcs.#region(
            region,
            false,
            ({ first, sweep }) => ({
                startAngle: first,
                endAngle: first + sweep,
                sweepAngle: sweep
            })
        )
    }

    /**
     * States the arcs of a region for the historical renderer. It draws with
     * the clock when the angles grow. The size of the arc is the difference of
     * the angles for it, counted upwards in both cases.
     * @template {Record<string, any>} T
     * @param {T} region Region of the native model or of a view of it.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @returns {T} The same region when it has no arcs.
     */
    static drawnRegion(region, isMirrored) {
        return AltiumPcbContourArcs.#region(
            region,
            isMirrored,
            ({ sweep }) => ({
                startAngle: 0,
                endAngle: sweep > 0 ? sweep : -sweep - FULL_TURN
            })
        )
    }

    /**
     * States the arcs in the outline and the holes of a region.
     * @template {Record<string, any>} T
     * @param {T} region Region.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @param {(way: Way) => Record<string, number>} state Returns the angles of an arc.
     * @returns {T}
     */
    static #region(region, isMirrored, state) {
        const contours = [region?.points, ...(region?.holes || [])]
        const stated = contours.map((contour) =>
            AltiumPcbContourArcs.#contour(contour, isMirrored, state)
        )
        if (stated.every((contour, index) => contour === contours[index])) {
            return region
        }

        const [points, ...holes] = stated
        return { ...region, points, ...(region.holes ? { holes } : {}) }
    }

    /**
     * States the arcs of one contour.
     * @param {Record<string, any>[] | undefined} contour Corners. An arc belongs to its first one.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @param {(way: Way) => Record<string, number>} state Returns the angles of an arc.
     * @returns {Record<string, any>[] | undefined}
     */
    static #contour(contour, isMirrored, state) {
        if (!contour?.some(AltiumPcbContourArcs.#isArc)) return contour

        const { length } = contour
        // Some contours repeat their first corner with its arc at the end.
        const isClosed =
            length > 1 &&
            AltiumPcbContourArcs.#distance(contour[0], contour.at(-1)) <=
                SAME_CORNER
        const isShort = length - Number(isClosed) < SMALLEST_CONTOUR
        let isChanged = false
        const stated = contour.flatMap((corner, index) => {
            if (
                !AltiumPcbContourArcs.#isArc(corner) ||
                (isClosed && index === length - 1)
            ) {
                return [corner]
            }

            const next = contour[(index + 1) % length]
            const way = AltiumPcbContourArcs.#way(
                corner,
                {
                    center: { x: corner.centerX, y: corner.centerY },
                    radius: corner.radius,
                    startAngle: corner.startAngle,
                    endAngle: corner.endAngle
                },
                isMirrored
            )
            const gap =
                way &&
                AltiumPcbContourArcs.#distance(
                    AltiumPcbContourArcs.#end(way),
                    next
                )
            // Equal angles are a circle only if the contour stays in place.
            if (
                !way ||
                (AltiumPcbArcSweep.isCircle(way.sweep) && gap > SAME_CORNER)
            ) {
                return [corner]
            }

            const corners = AltiumPcbContourArcs.#pieces(way, isShort).map(
                (piece, place) => ({
                    ...corner,
                    ...(place
                        ? AltiumPcbContourArcs.#point(piece, piece.first)
                        : {}),
                    ...state(piece)
                })
            )
            // The line behind an arc is left out where another arc follows.
            if (gap > SAME_CORNER) {
                corners.push({
                    ...corner,
                    ...AltiumPcbContourArcs.#end(way),
                    isArc: false
                })
            }
            if (
                corners.length === 1 &&
                AltiumPcbContourArcs.#isStated(corner, corners[0])
            ) {
                return [corner]
            }
            isChanged = true

            return corners
        })

        return isChanged ? stated : contour
    }

    /**
     * Finds the way of a contour along an arc, starting at a corner.
     * @param {Point} corner First corner.
     * @param {{ center: Point, radius: number, startAngle: number, endAngle: number }} arc Stored arc.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @returns {Way | null} Null when the corner is no end of the arc.
     */
    static #way(corner, arc, isMirrored) {
        const center = { x: Number(arc.center.x), y: Number(arc.center.y) }
        const radius = Number(arc.radius)
        const start = Number(arc.startAngle) || 0
        const end = Number(arc.endAngle) || 0
        const sweep = AltiumPcbArcSweep.measure(arc, isMirrored)
        const distance = (angle) =>
            AltiumPcbContourArcs.#distance(
                AltiumPcbContourArcs.#point({ center, radius }, angle),
                corner
            )
        const fromStart = distance(start)
        const fromEnd = distance(end)
        // Missing numbers are no distance, so they fail here as well.
        if (!(Math.min(fromStart, fromEnd) <= LARGEST_GAP)) return null

        return fromStart <= fromEnd
            ? { center, radius, first: start, sweep }
            : { center, radius, first: end, sweep: -sweep }
    }

    /**
     * Cuts a way into pieces whose ends tell it.
     * @param {Way} way Way along an arc.
     * @param {boolean} [isShort] Whether the contour has too few corners to be drawn.
     * @returns {Way[]}
     */
    static #pieces(way, isShort = false) {
        const size = Math.abs(way.sweep)
        const count =
            isShort || size >= HALF_TURN - ANGLE_TOLERANCE
                ? Math.max(
                      2,
                      Math.ceil((size - ANGLE_TOLERANCE) / LARGEST_PIECE)
                  )
                : 1
        const sweep = way.sweep / count

        return Array.from({ length: count }, (_, index) => ({
            ...way,
            first: way.first + sweep * index,
            sweep
        }))
    }

    /**
     * Returns whether an arc has the angles already that would be stated.
     * @param {{ startAngle?: number, endAngle?: number }} arc Stored arc.
     * @param {{ startAngle?: number, endAngle?: number }} stated Stated arc.
     * @returns {boolean}
     */
    static #isStated(arc, stated) {
        return ['startAngle', 'endAngle'].every(
            (name) =>
                Math.abs((Number(arc[name]) || 0) - stated[name]) <=
                ANGLE_TOLERANCE
        )
    }

    /**
     * Returns whether a corner starts an arc.
     * @param {Record<string, any> | null | undefined} corner Corner of a contour.
     * @returns {boolean}
     */
    static #isArc(corner) {
        return Boolean(corner?.isArc) && Number(corner.radius) > 0
    }

    /**
     * Finds the last point of a way.
     * @param {Way} way Way along an arc.
     * @returns {Point}
     */
    static #end(way) {
        return AltiumPcbContourArcs.#point(way, way.first + way.sweep)
    }

    /**
     * Finds the point of an arc at an angle.
     * @param {{ center: Point, radius: number }} arc Arc.
     * @param {number} angle Angle in degrees.
     * @returns {Point}
     */
    static #point({ center, radius }, angle) {
        const radians = (angle * Math.PI) / HALF_TURN

        return {
            x: center.x + radius * Math.cos(radians),
            y: center.y + radius * Math.sin(radians)
        }
    }

    /**
     * Measures the distance of two points.
     * @param {Point} first One point.
     * @param {Point} second Another point.
     * @returns {number}
     */
    static #distance(first, second) {
        return Math.hypot(second.x - first.x, second.y - first.y)
    }
}

Object.freeze(AltiumPcbContourArcs.prototype)
Object.freeze(AltiumPcbContourArcs)
