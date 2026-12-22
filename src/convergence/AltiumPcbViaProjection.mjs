// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'

/**
 * Names the layers that the vias of a board connect. The historical adapter
 * lets every via go through the whole board.
 */
export class AltiumPcbViaProjection {
    /**
     * Corrects the via rows, which are in the order of the native vias.
     * @param {object[]} elements Rows emitted by the native adapter.
     * @param {Record<string, any>} pcb Native board.
     * @returns {object[]} Rows in the same order.
     */
    static project(elements, pcb) {
        const vias = Primitives.array(pcb.vias)
        const copper = new AltiumPcbCopperLayers(pcb)
        let next = 0

        return elements.map((element) => {
            if (element.type !== 'pcb_via') return element
            const via = vias[next++]

            return {
                ...element,
                layers: copper.span(via?.layerStartId, via?.layerEndId)
            }
        })
    }
}

Object.freeze(AltiumPcbViaProjection.prototype)
Object.freeze(AltiumPcbViaProjection)
