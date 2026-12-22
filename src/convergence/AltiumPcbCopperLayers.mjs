// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'

const BOARD_STREAM = 'Board6/Data'
const TOP_LAYER = 1

// Circuit JSON knows six inner layers.
const LAST_INNER_LAYER = 6
const FIRST_MID_LAYER = 2
const FIRST_PLANE = 39

/**
 * Names the copper layers of a board as Circuit JSON does, which counts inner
 * layers from the top. Altium numbers signal layers and planes on their own
 * and in the order of their creation, so only the stack tells their place.
 * Every copper layer of the board record names the next one below it. Unlike
 * the newer list of the stack, older boards state this as well.
 */
export class AltiumPcbCopperLayers {
    /** @type {number[]} */
    #innerLayers

    /**
     * Reads the order of the inner layers.
     * @param {Record<string, any>} pcb Native board.
     */
    constructor(pcb) {
        this.#innerLayers = (
            pcb.copperLayerIds ||
            (pcb.layers || []).map((layer) => layer.legacyLayerId)
        ).filter((layerId) => AltiumPcbCopperLayers.isInner(layerId))
    }

    /**
     * Reads the copper layers of a board from the top to the bottom.
     * @param {{ fields: Record<string, string | string[]>, sourceStream?: string }[]} records Extracted records.
     * @returns {number[]} Layer numbers, or none if the board does not tell.
     */
    static read(records) {
        const fields = records
            .filter((record) => record.sourceStream === BOARD_STREAM)
            .map((record) => record.fields)
        const next = (layer) => {
            const key = 'LAYER' + layer + 'NEXT'
            const source = fields.find((entry) => key in entry)
            return ParserUtils.parseNumericField(source, key)
        }
        const layers = []
        let layer = TOP_LAYER
        while (layer && !layers.includes(layer)) {
            layers.push(layer)
            layer = next(layer)
        }

        return layers.length > 1 ? layers : []
    }

    /**
     * Returns whether a layer is an inner signal layer or a plane.
     * @param {unknown} layerId Altium layer number.
     * @returns {boolean}
     */
    static isInner(layerId) {
        return (
            PcbLayerGroups.isMidCopper(layerId) ||
            PcbLayerGroups.isInternalPlane(layerId)
        )
    }

    /**
     * Names one inner layer. On a board that does not state its stack, the
     * number of the layer has to stand for its place.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name such as `inner1`.
     */
    innerName(layerId) {
        const layer = Number(layerId)
        const first = PcbLayerGroups.isInternalPlane(layer)
            ? FIRST_PLANE
            : FIRST_MID_LAYER
        const place = this.#innerLayers.indexOf(layer) + 1 || layer - first + 1

        return 'inner' + Math.min(place, LAST_INNER_LAYER)
    }
}

Object.freeze(AltiumPcbCopperLayers.prototype)
Object.freeze(AltiumPcbCopperLayers)
