// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'

/**
 * Selects electrical tracks from native PCB artwork for CircuitJSON and names
 * their copper layers. A track that is marked as a keepout is no copper on any
 * layer: it keeps other objects away from its place.
 */
export class AltiumPcbRoutingProjection {
    /**
     * Removes drawing strokes and their generated electrical sources. A source
     * shared with a copper trace keeps its original identity and connectivity.
     * @param {object[]} elements Rows emitted by the native adapter.
     * @param {object} native Native PCB, retaining artwork for rendering.
     * @returns {object[]} Canonical rows.
     */
    static project(elements, native) {
        const scope = Primitives.idScope(
            native,
            Primitives.sourceFormat(native)
        )
        const copper = new AltiumPcbCopperLayers(native.pcb)
        const drawingIds = new Set()
        const layerNames = new Map()
        for (const [index, track] of (native.pcb.tracks || []).entries()) {
            const layer = track.layerId ?? track.layerCode
            const isDrawing =
                track.isKeepout || AltiumPcbRoutingProjection.#isDrawing(layer)
            // The adapter knows the outer layers.
            if (
                !isDrawing &&
                (PcbLayerGroups.isTopCopper(layer) ||
                    PcbLayerGroups.isBottomCopper(layer))
            )
                continue
            const id = Primitives.id(scope, ['pcb_trace', index])
            if (isDrawing) {
                drawingIds.add(id)
            } else if (PcbLayerGroups.isMidCopper(layer)) {
                layerNames.set(id, [copper.innerName(layer)])
            } else if (PcbLayerGroups.isMultiLayer(layer)) {
                layerNames.set(id, copper.names)
            }
        }
        if (!drawingIds.size && !layerNames.size) return elements

        const drawingSources = new Set()
        const routedSources = new Set()
        for (const element of elements) {
            if (element.type !== 'pcb_trace') continue
            const sources = drawingIds.has(element.pcb_trace_id)
                ? drawingSources
                : routedSources
            sources.add(element.source_trace_id)
        }
        return elements.flatMap((element) => {
            if (element.type === 'pcb_trace') {
                const id = element.pcb_trace_id
                if (drawingIds.has(id)) return []
                return layerNames.has(id)
                    ? AltiumPcbRoutingProjection.#onLayers(
                          element,
                          layerNames.get(id)
                      )
                    : [element]
            }
            if (
                element.type !== 'source_trace' ||
                !drawingSources.has(element.source_trace_id)
            )
                return [element]
            return routedSources.delete(element.source_trace_id)
                ? [element]
                : []
        })
    }

    /**
     * Returns whether the tracks of a layer draw something other than copper.
     * Planes are stored inverted, so a track on a plane is a gap in its copper.
     * @param {unknown} layer Altium layer number.
     * @returns {boolean}
     */
    static #isDrawing(layer) {
        return (
            PcbLayerGroups.groupForLayerId(layer) !== 'unknown' &&
            !PcbLayerGroups.isCopper(layer) &&
            !PcbLayerGroups.isMultiLayer(layer)
        )
    }

    /**
     * Repeats one trace on each of its layers. The first one keeps the id.
     * @param {Record<string, any>} trace Row of the trace.
     * @param {string[]} names Names of the layers.
     * @returns {object[]}
     */
    static #onLayers(trace, names) {
        return names.map((layer, index) => ({
            ...trace,
            ...(index
                ? { pcb_trace_id: trace.pcb_trace_id + '_' + layer }
                : {}),
            route: trace.route.map((point) => ({ ...point, layer }))
        }))
    }
}
