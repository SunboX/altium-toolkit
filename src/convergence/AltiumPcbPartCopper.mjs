// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbShapes } from './AltiumPcbShapes.mjs'

/**
 * Projects the arcs, fills, and regions that belong to the parts of a board
 * and lie on copper. The historical adapter knows only straight tracks. Arcs
 * become traces, and areas become copper pours. Both name their part and state
 * the shape that they stand for.
 */
export class AltiumPcbPartCopper {
    /**
     * Builds the rows of all copper shapes. A shape on all layers has a row on
     * each of them, and a net that no row has routed yet gets its source.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     * @param {import('./AltiumPcbNetIdentity.mjs').AltiumPcbNetIdentity} nets Nets of the board.
     * @param {object[]} known Rows of the board so far.
     * @returns {object[]}
     */
    static rows(pcb, idScope, parts, nets, known) {
        const copper = new AltiumPcbCopperLayers(pcb)
        const routed = new Set(
            known
                .filter((row) => row.type === 'source_trace')
                .map((row) => row.source_trace_id)
        )
        const build = (source, objects, shapeOf) =>
            Primitives.array(objects).flatMap((object, index) => {
                const part = parts.get(String(object.componentIndex))
                const names = part
                    ? AltiumPcbPartCopper.#layers(object, copper)
                    : []
                const shape = names.length ? shapeOf(object) : null
                if (!shape) return []

                const net = nets.of(object)
                const rowOf = AltiumPcbPartCopper.#isLine(shape)
                    ? AltiumPcbPartCopper.#trace
                    : AltiumPcbPartCopper.#pour
                const rows = names.flatMap((layer, position) =>
                    rowOf(shape, {
                        layer,
                        net,
                        pcb_component_id: part.pcbComponentId,
                        idOf: (type) =>
                            Primitives.id(idScope, [type, source, index]) +
                            (position ? '_' + layer : '')
                    })
                )
                if (
                    !net ||
                    rows[0]?.type !== 'pcb_trace' ||
                    routed.has(net.traceId)
                ) {
                    return rows
                }
                routed.add(net.traceId)

                return [
                    {
                        type: 'source_trace',
                        source_trace_id: net.traceId,
                        connected_source_port_ids: [],
                        connected_source_net_ids: [net.netId]
                    },
                    ...rows
                ]
            })

        return [
            ...build('arc', pcb.arcs, AltiumPcbShapes.arc),
            ...build('fill', pcb.fills, AltiumPcbShapes.fill),
            ...build('region', pcb.regions, AltiumPcbShapes.region)
        ]
    }

    /**
     * Names the copper layers of a shape. A keepout is no copper, and planes
     * are stored inverted, so a shape on a plane is a gap in its copper.
     * @param {Record<string, any>} object Arc, fill, or region.
     * @param {AltiumPcbCopperLayers} copper Copper layers of the board.
     * @returns {string[]} Names, or none for a shape without copper.
     */
    static #layers(object, copper) {
        const layer = object.layerId ?? object.layerCode
        if (object.isKeepout) return []
        if (PcbLayerGroups.isMultiLayer(layer)) return copper.names

        return PcbLayerGroups.isCopper(layer) ? [copper.name(layer)] : []
    }

    /**
     * Tells whether a shape is a line, and no filled area.
     * @param {import('./AltiumPcbShapes.mjs').Shape} shape Shape.
     * @returns {boolean}
     */
    static #isLine({ kind }) {
        return kind === 'path' || kind === 'circle'
    }

    /**
     * Builds the trace of an arc or a circle.
     * @param {import('./AltiumPcbShapes.mjs').Shape} shape Shape.
     * @param {{ layer: string, net: { traceId: string } | null, pcb_component_id: string, idOf: (type: string) => string }} options Layer, net, owner, and names of the row.
     * @returns {object[]} Row, or none for a line without width.
     */
    static #trace({ style, corners }, { layer, net, pcb_component_id, idOf }) {
        const width = style.stroke_width
        if (!(width > 0)) return []

        return [
            {
                type: 'pcb_trace',
                pcb_trace_id: idOf('pcb_trace'),
                ...(net ? { source_trace_id: net.traceId } : {}),
                pcb_component_id,
                ...style,
                route: corners.map(({ x, y }) => ({
                    route_type: 'wire',
                    x,
                    y,
                    width,
                    layer
                }))
            }
        ]
    }

    /**
     * Builds the copper pour of a fill or a region.
     * @param {import('./AltiumPcbShapes.mjs').Shape} shape Shape.
     * @param {{ layer: string, net: { name: string, netId: string } | null, pcb_component_id: string, idOf: (type: string) => string }} options Layer, net, owner, and names of the row.
     * @returns {object[]}
     */
    static #pour({ place, corners }, { layer, net, pcb_component_id, idOf }) {
        return [
            {
                type: 'pcb_copper_pour',
                pcb_copper_pour_id: idOf('pcb_copper_pour'),
                pcb_component_id,
                layer,
                ...(net
                    ? { source_net_id: net.netId, net_name: net.name }
                    : {}),
                shape: 'polygon',
                points: corners || AltiumPcbPartCopper.#corners(place),
                fill: true,
                stroke_width: 0
            }
        ]
    }

    /**
     * Lists the corners of a rectangle, which then may turn with its part.
     * @param {Record<string, any>} place Center and sizes.
     * @returns {{ x: number, y: number }[]} Corners, the first one repeated at the end.
     */
    static #corners({ center, width, height }) {
        const [x, y] = [width / 2, height / 2]

        return [
            [-x, -y],
            [x, -y],
            [x, y],
            [-x, y],
            [-x, -y]
        ].map(([right, down]) =>
            Primitives.point(center.x + right, center.y + down)
        )
    }
}

Object.freeze(AltiumPcbPartCopper.prototype)
Object.freeze(AltiumPcbPartCopper)
