// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbShapes } from './AltiumPcbShapes.mjs'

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
            ...build('track', pcb.tracks, AltiumPcbShapes.line),
            ...build('arc', pcb.arcs, AltiumPcbShapes.arc),
            ...build('fill', pcb.fills, AltiumPcbShapes.fill),
            ...build('region', pcb.regions, AltiumPcbShapes.region)
        ]
    }

    /**
     * Builds the row of one shape. Not every purpose has a type for every
     * shape, and a path can stand for all of them.
     * @param {import('./AltiumPcbShapes.mjs').Shape} shape Shape.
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
}

Object.freeze(AltiumPcbPartDrawing.prototype)
Object.freeze(AltiumPcbPartDrawing)
