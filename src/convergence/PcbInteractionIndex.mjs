// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { PcbInteractionIndex as HistoricalPcbInteractionIndex } from '../ui/PcbInteractionIndex.mjs'
import { PcbInteractionSourceMetadata } from '../ui/PcbInteractionSourceMetadata.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { AltiumPcbLayerNumbers } from './AltiumPcbLayerNumbers.mjs'

/** Sides on which layers can be selected, by the side of their number. */
const SIDES = new Map([
    ['top', 'front'],
    ['bottom', 'back'],
    ['internal', 'both'],
    ['all', 'both']
])

/**
 * Lists the selectable items of Altium boards without the keepouts, which are
 * drawn but nothing to select. The number of a layer tells the side and the
 * name of its items, since boards may name their layers freely.
 */
export class PcbInteractionIndex {
    /**
     * Builds all selectable items for a PCB document. Items keep the ids that
     * they have beside the keepouts.
     * @param {object} documentModel Toolkit document model.
     * @returns {object[]}
     */
    static build(documentModel) {
        const layerOf = PcbInteractionIndex.#layerResolver(documentModel?.pcb)

        return HistoricalPcbInteractionIndex.build(documentModel)
            .filter((item) => !AltiumPcbKeepouts.isOnCopper(item.source))
            .map((item) => PcbInteractionIndex.#onLayer(item, layerOf))
    }

    /**
     * Returns all hit candidates at the requested point.
     * @param {object} documentModel Toolkit document model.
     * @param {{ x?: unknown, y?: unknown }} point Hit-test point.
     * @param {object} [options] Hit-test options.
     * @returns {object[]}
     */
    static hitTest(documentModel, point, options = {}) {
        return PcbInteractionIndex.hitTestItems(
            PcbInteractionIndex.build(documentModel),
            point,
            options
        )
    }

    /**
     * Returns hit candidates from an already-built interaction item list.
     * @param {object[]} items Built interaction items.
     * @param {{ x?: unknown, y?: unknown }} point Hit-test point.
     * @param {object} [options] Hit-test options.
     * @returns {object[]}
     */
    static hitTestItems(items, point, options = {}) {
        return HistoricalPcbInteractionIndex.hitTestItems(items, point, options)
    }

    /**
     * Picks the highest-priority candidate at the requested point.
     * @param {object} documentModel Toolkit document model.
     * @param {{ x?: unknown, y?: unknown }} point Hit-test point.
     * @param {object} [options] Hit-test options.
     * @returns {object | null}
     */
    static pick(documentModel, point, options = {}) {
        return (
            PcbInteractionIndex.hitTest(documentModel, point, options)[0] ||
            null
        )
    }

    /**
     * Creates a function that finds the side and the name of the layer of an
     * object. Boards have many objects on few layers, so it remembers them.
     * @param {object | undefined} pcb Native board.
     * @returns {(source: object | undefined) => { side?: string, layerKeys: string[] }}
     */
    static #layerResolver(pcb) {
        const namesOf = PcbInteractionSourceMetadata.layerNameResolver(pcb)
        const known = new Map()

        return (source) => {
            const { layerId, layerCode, layer } = source || {}
            const stated = layerId ?? layerCode ?? layer
            if (!known.has(stated)) {
                // Poured areas state a word of the format instead of a number.
                const number =
                    layerId ?? layerCode ?? AltiumPcbLayerNumbers.of(layer)
                known.set(stated, {
                    side: SIDES.get(PcbLayerGroups.describeLayer(number).side),
                    layerKeys: namesOf({ layerId: number })
                })
            }

            return known.get(stated)
        }
    }

    /**
     * Puts an item on the side of its layer, and states the name of the layer
     * where the item states none or another word for it. Vias and poured areas
     * could be selected on hidden layers otherwise. The number of a mechanical
     * layer tells no side, so its items keep the one that the name of the layer
     * or their own row states. So do items without a known layer, such as parts.
     * @param {object} item Interaction item.
     * @param {(source: object | undefined) => { side?: string, layerKeys: string[] }} layerOf Finds the layer of an object.
     * @returns {object} The same item when its layer is right.
     */
    static #onLayer(item, layerOf) {
        if (item.type === 'component') return item

        const known = layerOf(item.source)
        const side = known.side || item.side
        const layerKeys =
            known.layerKeys.length && known.layerKeys[0] !== item.layerKeys[0]
                ? known.layerKeys
                : item.layerKeys

        return side === item.side && layerKeys === item.layerKeys
            ? item
            : { ...item, side, layerKeys }
    }
}
