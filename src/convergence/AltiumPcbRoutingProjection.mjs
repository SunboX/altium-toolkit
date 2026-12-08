// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

/** Selects electrical tracks from native PCB artwork for CircuitJSON. */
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
        const drawingIds = new Set()
        for (const [index, track] of (native.pcb.tracks || []).entries()) {
            const layer = track.layerId ?? track.layerCode
            if (
                PcbLayerGroups.groupForLayerId(layer) !== 'unknown' &&
                !PcbLayerGroups.isCopper(layer) &&
                !PcbLayerGroups.isInternalPlane(layer) &&
                !PcbLayerGroups.isMultiLayer(layer)
            ) {
                drawingIds.add(Primitives.id(scope, ['pcb_trace', index]))
            }
        }
        if (!drawingIds.size) return elements

        const drawingSources = new Set()
        const routedSources = new Set()
        for (const element of elements) {
            if (element.type !== 'pcb_trace') continue
            const sources = drawingIds.has(element.pcb_trace_id)
                ? drawingSources
                : routedSources
            sources.add(element.source_trace_id)
        }
        return elements.filter((element) => {
            if (element.type === 'pcb_trace')
                return !drawingIds.has(element.pcb_trace_id)
            if (
                element.type !== 'source_trace' ||
                !drawingSources.has(element.source_trace_id)
            )
                return true
            return routedSources.delete(element.source_trace_id)
        })
    }
}
