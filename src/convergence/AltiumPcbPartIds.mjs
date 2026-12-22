// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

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
     * Lists the parts with the ids that the historical adapter gives them.
     * @param {string} idScope Document id scope.
     * @param {Record<string, any>} pcb Native board.
     * @returns {Map<string, PcbPart>} Parts by component key.
     */
    static byKey(idScope, pcb) {
        const id = (type, component, index) =>
            Primitives.id(idScope, [
                type,
                component.designator || component.name || index
            ])

        return new Map(
            Primitives.array(pcb.components).map((component, index) => [
                Primitives.componentKey(component, index),
                {
                    component,
                    pcbComponentId: id('pcb_component', component, index),
                    sourceComponentId: id('source_component', component, index)
                }
            ])
        )
    }
}

Object.freeze(AltiumPcbPartIds.prototype)
Object.freeze(AltiumPcbPartIds)
