// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Circuit JSON knows this many inner copper layers, Altium boards can have more. */
const LAST_INNER_LAYER = 8

const INNER_NAME = /^inner(\d+)$/u

/**
 * Names the deep copper layers of a board as Circuit JSON does. The
 * projections count all inner layers. Those below the last one that Circuit
 * JSON knows share its name, because no reader opens a board with an unknown
 * layer. Such rows and points of a route state the exact layer beside, by the
 * name that it has in KiCad.
 */
export class AltiumPcbDeepLayers {
    /**
     * Renames the deep layers of one row and of its route.
     * @param {Record<string, any>} row Row whose names count all inner layers.
     * @returns {Record<string, any>} The same row, or a copy with other names.
     */
    static named(row) {
        const named = AltiumPcbDeepLayers.#entry(row)
        if (!Array.isArray(row.route)) return named
        const route = row.route.map((point) =>
            AltiumPcbDeepLayers.#entry(point)
        )

        return route.some((point, index) => point !== row.route[index])
            ? { ...named, route }
            : named
    }

    /**
     * Renames the deep layers of one row or of one point of a route.
     * @param {Record<string, any>} entry Row or point.
     * @returns {Record<string, any>}
     */
    static #entry(entry) {
        const { layer, layers } = entry
        const isDeep = AltiumPcbDeepLayers.#isDeep
        const isOnDeepOnes = Array.isArray(layers) && layers.some(isDeep)
        if (!isDeep(layer) && !isOnDeepOnes) return entry

        return {
            ...entry,
            ...(isDeep(layer)
                ? {
                      layer: AltiumPcbDeepLayers.#name(layer),
                      source_layer: AltiumPcbDeepLayers.#kicadName(layer)
                  }
                : {}),
            ...(isOnDeepOnes
                ? {
                      layers: [
                          ...new Set(layers.map(AltiumPcbDeepLayers.#name))
                      ],
                      source_layers: layers.map(AltiumPcbDeepLayers.#kicadName)
                  }
                : {})
        }
    }

    /**
     * Tells whether Circuit JSON has no name for a layer.
     * @param {unknown} layer Name that counts all inner layers.
     * @returns {boolean}
     */
    static #isDeep(layer) {
        return Number(INNER_NAME.exec(String(layer))?.[1]) > LAST_INNER_LAYER
    }

    /**
     * Returns the Circuit JSON name of a copper layer.
     * @param {string} layer Name that counts all inner layers.
     * @returns {string}
     */
    static #name(layer) {
        return AltiumPcbDeepLayers.#isDeep(layer)
            ? 'inner' + LAST_INNER_LAYER
            : layer
    }

    /**
     * Returns the KiCad name of a copper layer.
     * @param {string} layer Name that counts all inner layers.
     * @returns {string}
     */
    static #kicadName(layer) {
        const place = INNER_NAME.exec(layer)?.[1]
        if (place) return 'In' + place + '.Cu'

        return layer === 'bottom' ? 'B.Cu' : 'F.Cu'
    }
}

Object.freeze(AltiumPcbDeepLayers.prototype)
Object.freeze(AltiumPcbDeepLayers)
