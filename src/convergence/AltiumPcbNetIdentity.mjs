// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

/**
 * Names the nets of a board in its rows. The historical adapter states them on
 * tracks only, so pads and vias without a track have no net, and it gives nets
 * the same id whose names differ in characters that an id does not keep, such
 * as `+5V` and `-5V`.
 */
export class AltiumPcbNetIdentity {
    /** @type {Record<string, any>} */
    #pcb

    /** @type {string[]} */
    #names

    /** @type {Map<string, string>} */
    #netIds

    /** @type {Map<string, string>} */
    #traceIds

    /**
     * Gives every net of one board an id of its own.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     */
    constructor(pcb, idScope) {
        this.#pcb = pcb
        this.#names = Primitives.array(pcb.nets).map((net, index) =>
            Primitives.string(net?.name || net?.netName, `NET_${index + 1}`)
        )
        const names = [...new Set(this.#names)]
        const netIds = CircuitJsonDistinctIds.assign(
            names.map((name) => [Primitives.sourceNetId(idScope, name)])
        )
        const traceIds = CircuitJsonDistinctIds.assign(
            names.map((name) => [
                Primitives.id(idScope, ['source_trace', name]),
                Primitives.id(idScope, ['source_trace', 'net', name])
            ])
        )
        this.#netIds = new Map(
            names.map((name, position) => [name, netIds[position]])
        )
        this.#traceIds = new Map(
            names.map((name, position) => [name, traceIds[position]])
        )
    }

    /**
     * Returns the rows of the historical adapter with the nets of the board.
     * It lists nets, pads, tracks, and vias in the order of the native ones,
     * and each track right after its source trace.
     * @param {object[]} elements Rows emitted by the native adapter.
     * @returns {object[]} Rows in the same order.
     */
    project(elements) {
        const seen = new Set()
        const rows = []
        const next = { net: 0, pad: 0, track: 0, via: 0 }

        for (const [index, element] of elements.entries()) {
            switch (element?.type) {
                case 'source_net': {
                    const name = this.#names[next.net++]
                    if (name === undefined) rows.push(element)
                    else if (!seen.has(name)) {
                        seen.add(name)
                        rows.push({
                            ...element,
                            source_net_id: this.#netIds.get(name),
                            name
                        })
                    }
                    break
                }
                case 'pcb_smtpad':
                case 'pcb_plated_hole':
                case 'pcb_hole':
                    rows.push(
                        this.#connected(element, this.#pcb.pads, next.pad++)
                    )
                    break
                case 'pcb_via':
                    rows.push(
                        this.#connected(element, this.#pcb.vias, next.via++)
                    )
                    break
                case 'source_trace':
                    rows.push(
                        elements[index + 1]?.type === 'pcb_trace'
                            ? this.#routed(element, next.track)
                            : element
                    )
                    break
                case 'pcb_trace':
                    rows.push(this.#routed(element, next.track++))
                    break
                default:
                    rows.push(element)
            }
        }

        return rows
    }

    /**
     * States the net of one pad or via. A hole without copper has none.
     * @param {Record<string, any>} row Adapter row.
     * @param {unknown} primitives Native pads or vias.
     * @param {number} index Position of the native one.
     * @returns {object}
     */
    #connected(row, primitives, index) {
        const id = this.#netIds.get(
            this.#netName(Primitives.array(primitives)[index])
        )

        return id && row.type !== 'pcb_hole'
            ? { ...row, source_net_id: id }
            : row
    }

    /**
     * Names the net of one native primitive as the rows of the board do.
     * @param {Record<string, any>} primitive Arc, fill, or region.
     * @returns {{ name: string, netId: string, traceId: string } | null} Name and ids, or nothing without a net.
     */
    of(primitive) {
        const name = this.#netName(primitive)
        const netId = this.#netIds.get(name)

        return netId ? { name, netId, traceId: this.#traceIds.get(name) } : null
    }

    /**
     * Corrects the ids of one track and of its source trace.
     * @param {Record<string, any>} row Adapter row.
     * @param {number} index Position of the native track.
     * @returns {object}
     */
    #routed(row, index) {
        const name = this.#netName(Primitives.array(this.#pcb.tracks)[index])
        if (!this.#netIds.has(name)) return row

        return {
            ...row,
            source_trace_id: this.#traceIds.get(name),
            ...(row.type === 'source_trace'
                ? { connected_source_net_ids: [this.#netIds.get(name)] }
                : {})
        }
    }

    /**
     * Reads the net of one native primitive.
     * @param {Record<string, any> | undefined} primitive Pad, track, or via.
     * @returns {string} Name of the net, or an empty text.
     */
    #netName(primitive) {
        return Primitives.string(
            primitive?.netName ||
                primitive?.net ||
                this.#names[primitive?.netIndex],
            ''
        )
    }
}

Object.freeze(AltiumPcbNetIdentity.prototype)
Object.freeze(AltiumPcbNetIdentity)
