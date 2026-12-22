// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbInteractionIndex as HistoricalPcbInteractionIndex } from '../ui/PcbInteractionIndex.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'

/**
 * Lists the selectable items of Altium boards without the keepouts, which are
 * drawn but nothing to select.
 */
export class PcbInteractionIndex {
    /**
     * Builds all selectable items for a PCB document. Items keep the ids that
     * they have beside the keepouts.
     * @param {object} documentModel Toolkit document model.
     * @returns {object[]}
     */
    static build(documentModel) {
        return HistoricalPcbInteractionIndex.build(documentModel).filter(
            (item) => !AltiumPcbKeepouts.isOnCopper(item.source)
        )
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
}
