// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'

const BOARD_STREAM = 'Board6/Data'
const TOP_LAYER = 1
const BOTTOM_LAYER = 32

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
     * Counts the copper layers. Every board has the two outer ones.
     * @returns {number}
     */
    get count() {
        return new Set(this.#innerLayers).size + 2
    }

    /**
     * Lists the numbers of the copper layers from the top to the bottom.
     * @returns {number[]} Altium layer numbers, or none if no inner layer is known.
     */
    get layerIds() {
        const inner = [...new Set(this.#innerLayers.map(Number))]

        return inner.length ? [TOP_LAYER, ...inner, BOTTOM_LAYER] : []
    }

    /**
     * Names every copper layer from the top to the bottom.
     * @returns {string[]}
     */
    get names() {
        return this.#distinctNames([
            TOP_LAYER,
            ...this.#innerLayers,
            BOTTOM_LAYER
        ])
    }

    /**
     * Names one copper layer.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name, or an empty text for a layer without copper.
     */
    name(layerId) {
        if (PcbLayerGroups.isTopCopper(layerId)) return 'top'
        if (PcbLayerGroups.isBottomCopper(layerId)) return 'bottom'

        return AltiumPcbCopperLayers.isInner(layerId)
            ? this.innerName(layerId)
            : ''
    }

    /**
     * Names one inner layer. The names count all of them, also more than
     * Circuit JSON knows, which `AltiumPcbDeepLayers` resolves.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name such as `inner1`.
     */
    innerName(layerId) {
        return 'inner' + this.#innerPlace(layerId)
    }

    /**
     * Names one inner layer as KiCad does, which counts all of them.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name such as `In1.Cu`.
     */
    innerKicadName(layerId) {
        return 'In' + this.#innerPlace(layerId) + '.Cu'
    }

    /**
     * Names the two layers at which a via ends, the upper one first. A via
     * that does not state both of them goes through the board.
     * @param {unknown} startId Altium number of one layer.
     * @param {unknown} endId Altium number of the other layer.
     * @returns {string[]}
     */
    span(startId, endId) {
        const ends = [startId, endId]
        if (!ends.every((layerId) => this.name(layerId))) {
            return ['top', 'bottom']
        }

        return this.#distinctNames(
            ends.sort((left, right) => this.#place(left) - this.#place(right))
        )
    }

    /**
     * Names layers and leaves out repeated names.
     * @param {unknown[]} layerIds Altium layer numbers.
     * @returns {string[]}
     */
    #distinctNames(layerIds) {
        return [...new Set(layerIds.map((layerId) => this.name(layerId)))]
    }

    /**
     * Counts the place of one copper layer from the top.
     * @param {unknown} layerId Altium layer number.
     * @returns {number}
     */
    #place(layerId) {
        if (PcbLayerGroups.isTopCopper(layerId)) return 0

        return PcbLayerGroups.isBottomCopper(layerId)
            ? Number.MAX_SAFE_INTEGER
            : this.#innerPlace(layerId)
    }

    /**
     * Counts the place of one inner layer below the top. On a board that does
     * not state its stack, the number of the layer has to stand for it.
     * @param {unknown} layerId Altium layer number.
     * @returns {number}
     */
    #innerPlace(layerId) {
        const layer = Number(layerId)
        const first = PcbLayerGroups.isInternalPlane(layer)
            ? FIRST_PLANE
            : FIRST_MID_LAYER

        return this.#innerLayers.indexOf(layer) + 1 || layer - first + 1
    }
}

Object.freeze(AltiumPcbCopperLayers.prototype)
Object.freeze(AltiumPcbCopperLayers)
