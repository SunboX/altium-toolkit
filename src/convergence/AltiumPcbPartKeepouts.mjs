// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { AltiumKeepoutTargets } from './AltiumKeepoutTargets.mjs'
import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'
import { AltiumPcbAreaOutline } from './AltiumPcbAreaOutline.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'

/** Kind of the regions that are an area, and no cutout or cavity. */
const AREA = 0

/** Largest distance between a curve and the lines that stand for it, in mil. */
const TOLERANCE = 0.1

/** Largest angle that one line of a curve covers, in degrees. */
const LARGEST_STEP = 15

const FULL_TURN = 360
const HALF_TURN = 180

/**
 * A corner in mil, with `y` pointing down as in the native board.
 * @typedef {{ x: number, y: number }} Corner
 */

/**
 * Projects the keepouts that belong to the parts of a board. A keepout is an
 * area of a footprint that tracks, vias, pads, or copper areas have to leave
 * free. Altium draws it with the tools for copper, or on a layer of its own
 * that counts for all copper layers.
 */
export class AltiumPcbPartKeepouts {
    /**
     * Builds one row for every keepout of a part.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     * @returns {object[]}
     */
    static rows(pcb, idScope, parts) {
        const copper = new AltiumPcbCopperLayers(pcb)
        const build = (source, objects, outlineOf) =>
            Primitives.array(objects).flatMap((object, index) => {
                const part = parts.get(String(object.componentIndex))
                const layers = part
                    ? AltiumPcbPartKeepouts.#layers(object, copper)
                    : []
                if (!layers.length) return []
                const targets = AltiumKeepoutTargets.targets(
                    AltiumKeepoutTargets.restrictions({
                        ...object,
                        isKeepout: true
                    })
                )
                const corners = outlineOf(object)
                // A keepout that allows everything keeps nothing away.
                if (!corners || !Object.values(targets).some(Boolean)) return []

                return [
                    {
                        type: 'pcb_keepout',
                        pcb_keepout_id: Primitives.id(idScope, [
                            'pcb_keepout',
                            source,
                            index
                        ]),
                        pcb_component_id: part.pcbComponentId,
                        ...AltiumPcbPartKeepouts.#shape(corners),
                        layers,
                        keepout_targets: targets
                    }
                ]
            })

        return [
            ...build('track', pcb.tracks, AltiumPcbPartKeepouts.#track),
            ...build('arc', pcb.arcs, AltiumPcbPartKeepouts.#arc),
            ...build('fill', pcb.fills, AltiumPcbPartKeepouts.#fill),
            ...build('region', pcb.regions, AltiumPcbPartKeepouts.#region)
        ]
    }

    /**
     * Names the copper layers that a keepout lies on.
     * @param {Record<string, any>} object Track, arc, fill, or region.
     * @param {AltiumPcbCopperLayers} copper Copper layers of the board.
     * @returns {string[]} Names, or none for an object that keeps no copper away.
     */
    static #layers(object, copper) {
        const layer = object.layerId ?? object.layerCode
        // The keepout layer holds nothing else, so its objects need no mark.
        if (PcbLayerGroups.isKeepout(layer)) return copper.names
        if (object.isKeepout !== true) return []
        if (PcbLayerGroups.isMultiLayer(layer)) return copper.names

        return [copper.name(layer)].filter(Boolean)
    }

    /**
     * Describes an outline. Circuit JSON knows keepouts as rectangles and
     * circles only. Any other outline states the box around it, and its points
     * beside, which readers of polygons draw instead.
     * @param {Corner[]} corners Corners in mil.
     * @returns {object} Shape fields of the row.
     */
    static #shape(corners) {
        const points = corners
            .map(({ x, y }) => Primitives.milPoint(x, y))
            .filter((point, index, all) => {
                const next = all[(index + 1) % all.length]
                return point.x !== next.x || point.y !== next.y
            })
        const xs = points.map((point) => point.x)
        const ys = points.map((point) => point.y)
        const [left, right] = [Math.min(...xs), Math.max(...xs)]
        const [low, high] = [Math.min(...ys), Math.max(...ys)]
        const isBox =
            points.length === 4 &&
            points.every((point, index) => {
                const next = points[(index + 1) % 4]
                return (
                    (point.x === left || point.x === right) &&
                    (point.y === low || point.y === high) &&
                    (point.x === next.x) !== (point.y === next.y)
                )
            })

        return {
            shape: 'rect',
            center: {
                x: Primitives.round((left + right) / 2),
                y: Primitives.round((low + high) / 2)
            },
            width: Primitives.round(right - left),
            height: Primitives.round(high - low),
            ...(isBox ? {} : { legacy_shape: 'polygon', points })
        }
    }

    /**
     * Surrounds a track with its round ends.
     * @param {Record<string, any>} track Native track.
     * @returns {Corner[] | null} Corners, or nothing for a track without width.
     */
    static #track({ x1, y1, x2, y2, width }) {
        const reach = Primitives.number(width, 0) / 2
        if (reach <= 0) return null
        const angle = (Math.atan2(y2 - y1, x2 - x1) * HALF_TURN) / Math.PI
        const curve = AltiumPcbPartKeepouts.#curve

        return [
            ...curve({ x: x2, y: y2 }, reach, angle - 90, HALF_TURN),
            ...curve({ x: x1, y: y1 }, reach, angle + 90, HALF_TURN)
        ]
    }

    /**
     * Surrounds an arc with its round ends, or a circle on both sides.
     * @param {Record<string, any>} arc Native arc.
     * @returns {Corner[] | null} Corners, or nothing for an arc without size.
     */
    static #arc(arc) {
        const radius = Primitives.number(arc.radius, 0)
        const reach = Primitives.number(arc.width, 0) / 2
        if (radius <= 0 || reach <= 0) return null
        const curve = AltiumPcbPartKeepouts.#curve
        const sweep = AltiumPcbArcSweep.measure(arc)
        const start = Primitives.number(arc.startAngle, 0)
        const outer = curve(arc, radius + reach, start, sweep)
        const inner = radius - reach
        if (AltiumPcbArcSweep.isCircle(sweep)) {
            return AltiumPcbAreaOutline.join(
                outer,
                inner > 0 ? [curve(arc, inner, start, sweep)] : []
            )
        }
        const end = start + sweep
        const turn = Math.sign(sweep) * HALF_TURN
        const at = (angle) => curve(arc, radius, angle, 0)[0]

        return [
            ...outer,
            ...curve(at(end), reach, end, turn),
            // A stroke wider than the circle has no inner side.
            ...(inner > 0 ? curve(arc, inner, end, -sweep) : []),
            ...curve(at(start), reach, start + HALF_TURN, turn)
        ]
    }

    /**
     * Lists the corners of a fill. One that lies at an angle states them.
     * @param {Record<string, any>} fill Native fill.
     * @returns {Corner[]}
     */
    static #fill({ x1, y1, x2, y2, points }) {
        return Array.isArray(points)
            ? points
            : [
                  { x: x1, y: y1 },
                  { x: x2, y: y1 },
                  { x: x2, y: y2 },
                  { x: x1, y: y2 }
              ]
    }

    /**
     * Joins the outline and the holes of a region.
     * @param {Record<string, any>} region Native region.
     * @returns {Corner[] | null} Corners, or nothing for cutouts and cavities.
     */
    static #region(region) {
        const points = Primitives.array(region.points)

        return Primitives.number(region.kind, AREA) === AREA &&
            !region.isBoardCutout &&
            points.length > 2
            ? AltiumPcbAreaOutline.join(points, region.holes)
            : null
    }

    /**
     * Places corners along a part of a circle, its two ends included.
     * @param {Corner} center Center of the circle.
     * @param {number} radius Radius in mil.
     * @param {number} start First angle in degrees.
     * @param {number} sweep Degrees from the first to the last angle.
     * @returns {Corner[]}
     */
    static #curve(center, radius, start, sweep) {
        const step = Math.min(
            LARGEST_STEP,
            (Math.acos(Math.max(0, 1 - TOLERANCE / radius)) * FULL_TURN) /
                Math.PI
        )
        const count = Math.ceil(Math.abs(sweep) / step)

        return Array.from({ length: count + 1 }, (_, index) => {
            const angle =
                ((start + (count ? (sweep * index) / count : 0)) * Math.PI) /
                HALF_TURN
            return {
                x: center.x + radius * Math.cos(angle),
                y: center.y + radius * Math.sin(angle)
            }
        })
    }
}

Object.freeze(AltiumPcbPartKeepouts.prototype)
Object.freeze(AltiumPcbPartKeepouts)
