// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

/** Layers that exist once, with the names of Altium Designer and of KiCad. */
const SINGLE_LAYERS = new Map([
    [1, ['Top Layer', 'F.Cu']],
    [32, ['Bottom Layer', 'B.Cu']],
    [33, ['Top Overlay', 'F.SilkS']],
    [34, ['Bottom Overlay', 'B.SilkS']],
    [35, ['Top Paste', 'F.Paste']],
    [36, ['Bottom Paste', 'B.Paste']],
    [37, ['Top Solder', 'F.Mask']],
    [38, ['Bottom Solder', 'B.Mask']],
    [55, ['Drill Guide', 'Dwgs.User']],
    [56, ['Keep-Out Layer', 'Margin']],
    [73, ['Drill Drawing', 'Dwgs.User']],
    [74, ['Multi-Layer', '']]
])

/**
 * Numbered layers. KiCad counts planes together with the other inner layers,
 * so the number of a plane does not tell its KiCad layer.
 */
const NUMBERED_LAYERS = [
    {
        first: 2,
        last: 31,
        name: (number) => 'Mid-Layer ' + number,
        kicadName: (number) => 'In' + number + '.Cu'
    },
    {
        first: 39,
        last: 54,
        name: (number) => 'Internal Plane ' + number,
        kicadName: () => ''
    },
    {
        first: 57,
        last: 72,
        name: (number) => 'Mechanical ' + number,
        kicadName: (number) => 'User.' + number
    }
]

/**
 * Names the layers of Altium boards.
 */
export class AltiumPcbLayerNames {
    /**
     * Returns the name that a board gives one layer, and otherwise the name
     * that Altium Designer starts with.
     * @param {Record<string, any>} pcb Native board.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name, or an empty text for an unknown layer.
     */
    static nameOf(pcb, layerId) {
        const layer = Number(layerId)
        const known = Primitives.array(pcb?.layers).find(
            ({ legacyLayerId }) => legacyLayerId === layer
        )

        return (
            Primitives.string(known?.name, '') ||
            AltiumPcbLayerNames.#names(layer)[0]
        )
    }

    /**
     * Returns the KiCad layer that corresponds to one layer. The rows of all
     * toolkits name the layer of their file in this way.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name, or an empty text when no layer corresponds.
     */
    static kicadNameOf(layerId) {
        return AltiumPcbLayerNames.#names(Number(layerId))[1]
    }

    /**
     * Finds both names of one layer.
     * @param {number} layer Altium layer number.
     * @returns {[string, string]} Names in Altium Designer and in KiCad.
     */
    static #names(layer) {
        const group = NUMBERED_LAYERS.find(
            ({ first, last }) => layer >= first && layer <= last
        )
        if (!group) return SINGLE_LAYERS.get(layer) || ['', '']
        const number = layer - group.first + 1

        return [group.name(number), group.kicadName(number)]
    }
}

Object.freeze(AltiumPcbLayerNames.prototype)
Object.freeze(AltiumPcbLayerNames)
