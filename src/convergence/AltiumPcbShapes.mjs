// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbAreaOutline } from './AltiumPcbAreaOutline.mjs'

/** Kind of the regions that are an area, and no cutout or cavity. */
const AREA = 0

/** Largest distance between an arc and the lines that stand for it, in mil. */
const ARC_TOLERANCE = 0.1

/** Largest angle that one line of an arc covers, in degrees. */
const LARGEST_STEP = 15

/** Fields of an area that is filled up to its edge, as all toolkits state them. */
const FILLED = Object.freeze({ fill: true, stroke_width: 0 })

/**
 * A shape in millimeters. `place` serves the types that list no corners.
 * @typedef {{ kind: 'line' | 'path' | 'circle' | 'rect' | 'area', style: Record<string, any>, place?: Record<string, any>, corners?: { x: number, y: number }[] }} Shape
 */

/**
 * Describes the lines, arcs, fills, and regions of a board in millimeters.
 * Places have `y` pointing down, as in the other rows of Altium boards.
 */
export class AltiumPcbShapes {
    /**
     * Returns the fields of a filled circle or rectangle.
     * @returns {{ is_filled: true, has_stroke: false, fill: true, stroke_width: 0 }}
     */
    static get filled() {
        return { is_filled: true, has_stroke: false, ...FILLED }
    }

    /**
     * Describes a line.
     * @param {Record<string, any>} track Native track.
     * @returns {Shape}
     */
    static line(track) {
        const start = Primitives.milPoint(track.x1, track.y1)
        const end = Primitives.milPoint(track.x2, track.y2)

        return {
            kind: 'line',
            style: { stroke_width: Primitives.milNumber(track.width, 0) },
            place: { x1: start.x, y1: start.y, x2: end.x, y2: end.y },
            corners: [start, end]
        }
    }

    /**
     * Describes an arc or a full circle. With `y` pointing down an arc runs
     * from its start angle to smaller angles.
     * @param {Record<string, any>} arc Native arc.
     * @returns {Shape | null}
     */
    static arc(arc) {
        const radius = Primitives.number(arc.radius, 0)
        if (radius <= 0) return null

        const first = Primitives.number(arc.startAngle, 0)
        const last = Primitives.number(arc.endAngle, 0)
        const sweep = (((first - last) % 360) + 360) % 360 || 360
        const step = Math.min(
            LARGEST_STEP,
            (Math.acos(Math.max(0, 1 - ARC_TOLERANCE / radius)) * 360) / Math.PI
        )
        const count = Math.ceil(sweep / step)
        const at = (part) => {
            const angle = ((first - sweep * part) * Math.PI) / 180
            return Primitives.milPoint(
                arc.x + radius * Math.cos(angle),
                arc.y + radius * Math.sin(angle)
            )
        }
        const corners = Array.from({ length: count + 1 }, (_, index) =>
            at(index / count)
        )
        const stroke = { stroke_width: Primitives.milNumber(arc.width, 0) }

        return sweep === 360
            ? {
                  kind: 'circle',
                  style: {
                      shape: 'circle',
                      center: Primitives.milPoint(arc.x, arc.y),
                      radius: Primitives.milNumber(radius, 0),
                      ...stroke
                  },
                  corners
              }
            : {
                  kind: 'path',
                  style: {
                      shape: 'arc',
                      start: corners[0],
                      mid: at(1 / 2),
                      end: corners[count],
                      ...stroke
                  },
                  corners
              }
    }

    /**
     * Describes a fill. One that lies at an angle lists its corners.
     * @param {Record<string, any>} fill Native fill.
     * @returns {Shape}
     */
    static fill(fill) {
        if (Array.isArray(fill.points)) {
            return AltiumPcbShapes.#area(fill.points)
        }
        const start = Primitives.milPoint(fill.x1, fill.y1)
        const end = Primitives.milPoint(fill.x2, fill.y2)

        return {
            kind: 'rect',
            style: AltiumPcbShapes.filled,
            place: {
                center: {
                    x: Primitives.round((start.x + end.x) / 2),
                    y: Primitives.round((start.y + end.y) / 2)
                },
                width: Primitives.round(Math.abs(end.x - start.x)),
                height: Primitives.round(Math.abs(end.y - start.y))
            }
        }
    }

    /**
     * Describes a region. Cutouts and cavities are no drawings.
     * @param {Record<string, any>} region Native region.
     * @returns {Shape | null}
     */
    static region(region) {
        const points = Primitives.array(region.points)

        return Primitives.number(region.kind, AREA) === AREA &&
            !region.isBoardCutout &&
            points.length > 2
            ? AltiumPcbShapes.#area(points, region.holes)
            : null
    }

    /**
     * Describes a filled area by its corners.
     * @param {{ x: number, y: number }[]} points Corners in mil.
     * @param {{ x: number, y: number }[][]} [holes] Corners of the holes in mil.
     * @returns {Shape}
     */
    static #area(points, holes) {
        return {
            kind: 'area',
            style: { shape: 'polygon', ...FILLED },
            corners: AltiumPcbAreaOutline.join(points, holes).map(({ x, y }) =>
                Primitives.milPoint(x, y)
            )
        }
    }
}

Object.freeze(AltiumPcbShapes.prototype)
Object.freeze(AltiumPcbShapes)
