// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'

/**
 * A part of the board and the ids of its rows.
 * @typedef {{ component: Record<string, any>, pcbComponentId: string, sourceComponentId: string }} PcbPart
 */

/**
 * Finds the parts of a board by the number that their pads, texts, and 3D
 * models state as their owner.
 */
export class AltiumPcbPartIds {
    /**
     * Lists the parts with the same ids in the adapter and the projection.
     * Reserve all original ids before numbering repetitions, including any
     * names that become equal when punctuation is normalized.
     * @param {string} idScope Document id scope.
     * @param {Record<string, any>} pcb Native board.
     * @returns {Map<string, PcbPart>} Parts by component key.
     */
    static byKey(idScope, pcb) {
        const components = Primitives.array(pcb.components)
        const ids = (type) =>
            CircuitJsonDistinctIds.assign(
                components.map((component, index) => [
                    Primitives.id(idScope, [
                        type,
                        component.designator || component.name || index
                    ])
                ])
            )
        const pcbIds = ids('pcb_component')
        const sourceIds = ids('source_component')

        return new Map(
            components.map((component, index) => [
                Primitives.componentKey(component, index),
                {
                    component,
                    pcbComponentId: pcbIds[index],
                    sourceComponentId: sourceIds[index]
                }
            ])
        )
    }
}

Object.freeze(AltiumPcbPartIds.prototype)
Object.freeze(AltiumPcbPartIds)
