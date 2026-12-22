// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { PcbInteractionIndex as HistoricalPcbInteractionIndex } from '../ui/PcbInteractionIndex.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'

/** Sides on which layers can be selected, by the side of their number. */
const SIDES = new Map([
    ['top', 'front'],
    ['bottom', 'back'],
    ['internal', 'both'],
    ['all', 'both']
])

/**
 * Lists the selectable items of Altium boards without the keepouts, which are
 * drawn but nothing to select. The number of a layer tells the side of its
 * items, since boards may name their layers freely.
 */
export class PcbInteractionIndex {
    /**
     * Builds all selectable items for a PCB document. Items keep the ids that
     * they have beside the keepouts.
     * @param {object} documentModel Toolkit document model.
     * @returns {object[]}
     */
    static build(documentModel) {
        // Boards have many items on few layers.
        const known = new Map()

        return HistoricalPcbInteractionIndex.build(documentModel)
            .filter((item) => !AltiumPcbKeepouts.isOnCopper(item.source))
            .map((item) => PcbInteractionIndex.#withSideOfLayer(item, known))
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
     * Puts an item on the side of its layer. The number of a mechanical layer
     * tells no side, so its items keep the one that the name of the layer or
     * their own row states. So do items without a layer number, such as parts.
     * @param {object} item Interaction item.
     * @param {Map<unknown, string | undefined>} known Sides by layer number, which this method fills.
     * @returns {object} The same item when its side is right.
     */
    static #withSideOfLayer(item, known) {
        if (item.type === 'component') return item

        const layerId = item.source?.layerId ?? item.source?.layerCode
        if (!known.has(layerId)) {
            known.set(
                layerId,
                SIDES.get(PcbLayerGroups.describeLayer(layerId).side)
            )
        }
        const side = known.get(layerId)

        return !side || side === item.side ? item : { ...item, side }
    }
}
