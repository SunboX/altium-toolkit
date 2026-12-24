// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerIdCodec } from '../core/altium/PcbLayerIdCodec.mjs'

/**
 * Finds the primitives behind the numbers in rendered markup.
 */
export class PcbLayerViewPrimitives {
    /**
     * Lists primitives in the order of their numbers in the markup. A drawing
     * of a single layer numbers the primitives of this layer on their own.
     * @param {Record<string, any>[]} primitives Primitives of one kind of the board.
     * @param {Record<string, any>} [layerView] The only drawn layer, if any.
     * @returns {Record<string, any>[]}
     */
    static select(primitives, layerView) {
        if (!layerView) return primitives

        const layerId = PcbLayerViewPrimitives.#firstNumber([
            layerView.layerId,
            layerView.layerCode,
            layerView.id,
            layerView.index
        ])
        // Stacks of later Altium versions name layers by saved identifiers,
        // primitives by the short ones.
        const legacyLayerId =
            PcbLayerViewPrimitives.#firstNumber([
                layerView.legacyLayerId,
                layerView.legacyId
            ]) ?? PcbLayerIdCodec.legacyLayerIdFromV7SaveId(layerId)

        return primitives.filter((primitive) => {
            const id = PcbLayerViewPrimitives.#firstNumber([
                primitive?.layerId,
                primitive?.layerCode
            ])
            return id !== undefined && [layerId, legacyLayerId].includes(id)
        })
    }

    /**
     * Finds the first finite number, as the historical renderer does.
     * @param {unknown[]} values Candidates.
     * @returns {number | undefined}
     */
    static #firstNumber(values) {
        return values.map(Number).find(Number.isFinite)
    }
}

Object.freeze(PcbLayerViewPrimitives.prototype)
Object.freeze(PcbLayerViewPrimitives)
