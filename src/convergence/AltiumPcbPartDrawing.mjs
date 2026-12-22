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

/** Row types of the shapes by the purpose of their layer. */
const TYPES = Object.freeze({
    silkscreen: {
        line: 'pcb_silkscreen_line',
        path: 'pcb_silkscreen_path',
        circle: 'pcb_silkscreen_circle',
        rect: 'pcb_silkscreen_rect',
        area: 'pcb_silkscreen_path'
    },
    fabrication: {
        path: 'pcb_fabrication_note_path',
        rect: 'pcb_fabrication_note_rect',
        area: 'pcb_fabrication_note_path'
    },
    courtyard: {
        path: 'pcb_courtyard_outline',
        circle: 'pcb_courtyard_circle',
        rect: 'pcb_courtyard_rect',
        area: 'pcb_courtyard_polygon'
    }
})

/** Fields for the corners of the types that list them. */
const CORNER_FIELDS = Object.freeze({
    pcb_silkscreen_path: 'route',
    pcb_fabrication_note_path: 'route',
    pcb_courtyard_outline: 'outline',
    pcb_courtyard_polygon: 'points'
})

/** Fields of an area that is filled up to its edge, as all toolkits state them. */
const FILLED = Object.freeze({ fill: true, stroke_width: 0 })

/**
 * A shape in millimeters. `place` serves the types that list no corners.
 * @typedef {{ kind: 'line' | 'path' | 'circle' | 'rect' | 'area', style: Record<string, any>, place?: Record<string, any>, corners?: { x: number, y: number }[] }} Shape
 */

/**
 * Projects the lines, arcs, fills, and regions that belong to the parts of a
 * board and lie on layers without copper. The historical adapter leaves them
 * out. Places have `y` pointing down, as in the other rows of Altium boards.
 */
export class AltiumPcbPartDrawing {
    /**
     * Builds one row for every drawn object of a part.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     * @param {import('./AltiumPcbDrawingLayers.mjs').AltiumPcbDrawingLayers} layers Drawing layers of the board.
     * @returns {object[]}
     */
    static rows(pcb, idScope, parts, layers) {
        const ids = new Map()
        const idOf = (type, source, index) => {
            const key = type + ' ' + source
            if (!ids.has(key)) {
                ids.set(key, Primitives.id(idScope, [type, source]) + '_')
            }
            return ids.get(key) + index
        }
        const build = (source, objects, shapeOf) =>
            Primitives.array(objects).flatMap((object, index) => {
                const part = parts.get(String(object.componentIndex))
                const layer = layers.of(object.layerId ?? object.layerCode)
                // A keepout keeps other objects away and shows nothing.
                if (!part || !layer || object.isKeepout) return []
                const shape = shapeOf(object)
                if (!shape) return []

                return [
                    AltiumPcbPartDrawing.#row(shape, layer, part, (type) =>
                        idOf(type, source, index)
                    )
                ]
            })

        return [
            ...build('track', pcb.tracks, AltiumPcbPartDrawing.#line),
            ...build('arc', pcb.arcs, AltiumPcbPartDrawing.#arc),
            ...build('fill', pcb.fills, AltiumPcbPartDrawing.#fill),
            ...build('region', pcb.regions, AltiumPcbPartDrawing.#region)
        ]
    }

    /**
     * Returns the fields of a filled circle or rectangle.
     * @returns {{ is_filled: true, has_stroke: false, fill: true, stroke_width: 0 }}
     */
    static get filled() {
        return { is_filled: true, has_stroke: false, ...FILLED }
    }

    /**
     * Builds the row of one shape. Not every purpose has a type for every
     * shape, and a path can stand for all of them.
     * @param {Shape} shape Shape.
     * @param {import('./AltiumPcbDrawingLayers.mjs').DrawingLayer} layer Layer of the shape.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart} part Part that owns the shape.
     * @param {(type: string) => string} idOf Names the row of a type.
     * @returns {object}
     */
    static #row({ kind, style, place, corners }, layer, part, idOf) {
        const types = TYPES[layer.type]
        const type = types[kind] || types.path
        const cornerField = CORNER_FIELDS[type]

        return {
            type,
            [type + '_id']: idOf(type),
            pcb_component_id: part.pcbComponentId,
            layer: Primitives.side(layer.side || part.component.layer),
            ...(layer.kicad ? { source_layer: layer.kicad } : {}),
            ...style,
            ...(cornerField ? { [cornerField]: corners } : place)
        }
    }

    /**
     * Describes a line.
     * @param {Record<string, any>} track Native track.
     * @returns {Shape}
     */
    static #line(track) {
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
    static #arc(arc) {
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
    static #fill(fill) {
        if (Array.isArray(fill.points)) {
            return AltiumPcbPartDrawing.#area(fill.points)
        }
        const start = Primitives.milPoint(fill.x1, fill.y1)
        const end = Primitives.milPoint(fill.x2, fill.y2)

        return {
            kind: 'rect',
            style: AltiumPcbPartDrawing.filled,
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
    static #region(region) {
        const points = Primitives.array(region.points)

        return Primitives.number(region.kind, AREA) === AREA &&
            !region.isBoardCutout &&
            points.length > 2
            ? AltiumPcbPartDrawing.#area(points, region.holes)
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

Object.freeze(AltiumPcbPartDrawing.prototype)
Object.freeze(AltiumPcbPartDrawing)
