// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDeepLayers } from './AltiumPcbDeepLayers.mjs'

/**
 * Copper layer of a track: its name that counts all inner layers, and the
 * layer as the points of a route state it.
 * @typedef {{ name: string, stated: { layer: string, source_layer?: string } }} TrackLayer
 */

/**
 * Projects the tracks of a board as electrical traces. A track that belongs to
 * a part names it, as pads do. Each net has one source trace, which stands
 * before the first of its traces.
 *
 * Tracks are by far the most frequent objects of a board, so their rows are
 * built once and complete. The historical adapter only gets the first track,
 * whose rows show the place of all of them.
 */
export class AltiumPcbTrackProjection {
    /** @type {string} */
    #idScope

    /** @type {import('./AltiumPcbNetIdentity.mjs').AltiumPcbNetIdentity} */
    #nets

    /** @type {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} */
    #parts

    /** @type {AltiumPcbCopperLayers} */
    #copper

    /** @type {Map<unknown, TrackLayer[]>} */
    #layers = new Map()

    /** @type {Map<string, string>} */
    #unlistedNets = new Map()

    /**
     * Prepares the names of one board.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {import('./AltiumPcbNetIdentity.mjs').AltiumPcbNetIdentity} nets Nets of the board.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     */
    constructor(pcb, idScope, nets, parts) {
        this.#idScope = idScope
        this.#nets = nets
        this.#parts = parts
        this.#copper = new AltiumPcbCopperLayers(pcb)
    }

    /**
     * Leaves the tracks of a board out, except for the first one.
     * @param {Record<string, any>} native Native document.
     * @returns {Record<string, any>} Document for the historical adapter.
     */
    static withFirstTrack(native) {
        const tracks = native?.pcb?.tracks
        if (!Array.isArray(tracks) || tracks.length < 2) return native

        return { ...native, pcb: { ...native.pcb, tracks: [tracks[0]] } }
    }

    /**
     * Puts the traces to the place of the tracks of the historical adapter.
     * @param {object[]} rows Rows of a board with those of at least the first track.
     * @param {object[]} traces Rows of all tracks.
     * @returns {object[]} Rows with the traces.
     */
    static insert(rows, traces) {
        const isTrace = ({ type }) =>
            type === 'source_trace' || type === 'pcb_trace'
        const place = rows.findIndex(isTrace)
        if (place < 0) return rows

        return [
            ...rows.slice(0, place),
            ...traces,
            ...rows.slice(place).filter((row) => !isTrace(row))
        ]
    }

    /**
     * Builds the rows of the tracks.
     * @param {unknown} tracks Native tracks.
     * @returns {object[]} Source traces and board traces in the order of the tracks.
     */
    rows(tracks) {
        const idPrefix = Primitives.id(this.#idScope, ['pcb_trace']) + '_'
        const sources = new Set()
        const rows = []

        for (const [index, track] of Primitives.array(tracks).entries()) {
            const layers = track.isKeepout ? [] : this.#layersOf(track)
            if (!layers.length) continue

            const source = this.#source(track, index)
            if (!sources.has(source.source_trace_id)) {
                sources.add(source.source_trace_id)
                rows.push(source)
            }

            const part = this.#parts.get(String(track.componentIndex))
            for (const [position, { name, stated }] of layers.entries()) {
                // The first layer keeps the id of the track.
                rows.push(
                    AltiumPcbTrackProjection.#trace(track, stated, part, {
                        pcb_trace_id:
                            idPrefix + index + (position ? '_' + name : ''),
                        source_trace_id: source.source_trace_id
                    })
                )
            }
        }

        return rows
    }

    /**
     * Builds the row of one track on one layer.
     * @param {Record<string, any>} track Native track.
     * @param {TrackLayer['stated']} layer Layer of the row.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart | undefined} part Owner of the track.
     * @param {{ pcb_trace_id: string, source_trace_id: string }} ids Ids of the row.
     * @returns {object}
     */
    static #trace(track, layer, part, ids) {
        const width = Primitives.milNumber(track.width, 0)
        const point = (x, y) => ({
            route_type: 'wire',
            x: Primitives.milNumber(x, 0),
            y: Primitives.milNumber(y, 0),
            width,
            ...layer
        })

        return {
            type: 'pcb_trace',
            ...ids,
            route: [point(track.x1, track.y1), point(track.x2, track.y2)],
            ...(part ? { pcb_component_id: part.pcbComponentId } : {})
        }
    }

    /**
     * Builds the source trace of one track. A track without a net has one of
     * its own.
     * @param {Record<string, any>} track Native track.
     * @param {number} index Position of the track.
     * @returns {{ type: string, source_trace_id: string, connected_source_port_ids: string[], connected_source_net_ids: string[] }}
     */
    #source(track, index) {
        const net = this.#nets.of(track)
        // A board can number nets that it does not list.
        const netId =
            net?.netId ??
            Primitives.netIdForPrimitive(
                this.#idScope,
                track,
                this.#unlistedNets
            )

        return {
            type: 'source_trace',
            source_trace_id:
                net?.traceId ??
                Primitives.id(this.#idScope, [
                    'source_trace',
                    track.netName || track.netIndex || index
                ]),
            connected_source_port_ids: [],
            connected_source_net_ids: netId ? [netId] : []
        }
    }

    /**
     * Names the copper layers of a track.
     * @param {Record<string, any>} track Native track.
     * @returns {TrackLayer[]} Layers, or none for a drawing.
     */
    #layersOf(track) {
        const layer = track.layerId ?? track.layerCode
        if (!this.#layers.has(layer)) {
            this.#layers.set(
                layer,
                this.#names(layer).map((name) => ({
                    name,
                    stated: AltiumPcbDeepLayers.named({ layer: name })
                }))
            )
        }

        return this.#layers.get(layer)
    }

    /**
     * Names the copper of one Altium layer. Planes are stored inverted, so a
     * track on a plane is a gap in its copper, and no trace.
     * @param {unknown} layer Altium layer number.
     * @returns {string[]} Names, or none for a layer that draws something else.
     */
    #names(layer) {
        if (PcbLayerGroups.isBottomCopper(layer)) return ['bottom']
        if (PcbLayerGroups.isMidCopper(layer)) {
            return [this.#copper.innerName(layer)]
        }
        if (PcbLayerGroups.isMultiLayer(layer)) return this.#copper.names

        // A track without a known layer counts as copper on the top.
        return PcbLayerGroups.isTopCopper(layer) ||
            PcbLayerGroups.groupForLayerId(layer) === 'unknown'
            ? ['top']
            : []
    }
}

Object.freeze(AltiumPcbTrackProjection.prototype)
Object.freeze(AltiumPcbTrackProjection)
