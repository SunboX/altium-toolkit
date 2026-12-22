// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Numbers of layers that do not lie in one of the ranges below. */
const SINGLE_LAYERS = Object.freeze({
    1: 0x01000001,
    32: 0x0100ffff,
    33: 0x01030006,
    34: 0x01030007,
    35: 0x01030008,
    36: 0x01030009,
    37: 0x0103000a,
    38: 0x0103000b,
    55: 0x0103000c,
    56: 0x0103000d,
    73: 0x0103000e,
    74: 0x0103000f
})

/** Names in records of text of layers that do not lie in one of the ranges below. */
const RECORD_NAMES = Object.freeze({
    1: 'TOP',
    32: 'BOTTOM',
    33: 'TOPOVERLAY',
    34: 'BOTTOMOVERLAY',
    35: 'TOPPASTE',
    36: 'BOTTOMPASTE',
    37: 'TOPSOLDER',
    38: 'BOTTOMSOLDER',
    55: 'DRILLGUIDE',
    56: 'KEEPOUT',
    73: 'DRILLDRAWING'
})

const TOP = 1
const BOTTOM = 32
const FIRST_PLANE = 39
const LAST_PLANE = 54
const FIRST_MECHANICAL = 57
const LAST_MECHANICAL = 72
const NAMES = Object.freeze({
    top: 1,
    toplayer: 1,
    bottom: 32,
    bottomlayer: 32,
    topoverlay: 33,
    bottomoverlay: 34,
    toppaste: 35,
    bottompaste: 36,
    topsolder: 37,
    bottomsolder: 38,
    keepout: 56,
    keepoutlayer: 56,
    multilayer: 74
})

/**
 * Knows the numbers of the layers in footprint libraries.
 */
export class AltiumLibraryLayers {
    /**
     * Returns the number of the layer of a primitive.
     * @param {object} primitive Primitive of a footprint.
     * @param {number} fallback Layer if the primitive states none.
     * @returns {number}
     */
    static of(primitive, fallback) {
        const stated =
            primitive.layerId ?? primitive.layerCode ?? primitive.legacyLayerId
        const number = Number(stated)
        if (stated !== null && Number.isInteger(number) && number > 0) {
            return Math.min(number, 74)
        }
        const name = String(primitive.layer?.name ?? primitive.layer ?? '')
            .toLowerCase()
            .replace(/[^a-z\d]+/gu, '')
        const mechanical = /^mechanical(\d+)$/u.exec(name)
        if (mechanical && mechanical[1] >= 1 && mechanical[1] <= 16) {
            return FIRST_MECHANICAL + Number(mechanical[1]) - 1
        }
        return NAMES[name] ?? fallback
    }

    /**
     * Returns the names of all layers. The first one has the number 1.
     * @returns {string[]}
     */
    static names() {
        const numbered = (name, count) =>
            Array.from({ length: count }, (_, index) => name + (index + 1))
        return [
            'Top Layer',
            ...numbered('Mid-Layer ', 30),
            'Bottom Layer',
            'Top Overlay',
            'Bottom Overlay',
            'Top Paste',
            'Bottom Paste',
            'Top Solder',
            'Bottom Solder',
            ...numbered('Internal Plane ', 16),
            'Drill Guide',
            'Keep-Out Layer',
            ...numbered('Mechanical ', 16),
            'Drill Drawing',
            'Multi-Layer',
            'Connections',
            'Background',
            'DRC Error Markers',
            'Selections',
            'Visible Grid 1',
            'Visible Grid 2',
            'Pad Holes',
            'Via Holes'
        ]
    }

    /**
     * Returns the longer number that newer versions store besides.
     * @param {number} layer Number of the layer.
     * @returns {number}
     */
    static long(layer) {
        if (layer in SINGLE_LAYERS) return SINGLE_LAYERS[layer]
        if (AltiumLibraryLayers.isMechanical(layer)) {
            return 0x01020001 + layer - FIRST_MECHANICAL
        }
        return layer >= FIRST_PLANE && layer <= LAST_PLANE
            ? 0x01010001 + layer - FIRST_PLANE
            : 0x01000000 + layer
    }

    /**
     * Tells whether a layer is one of the mechanical layers.
     * @param {number} layer Number of the layer.
     * @returns {boolean}
     */
    static isMechanical(layer) {
        return layer >= FIRST_MECHANICAL && layer <= LAST_MECHANICAL
    }

    /**
     * Returns the name of a layer in records of text.
     * @param {number} layer Number of the layer.
     * @returns {string}
     */
    static recordName(layer) {
        if (AltiumLibraryLayers.isMechanical(layer)) {
            return AltiumLibraryLayers.mechanicalName(layer)
        }
        if (layer > TOP && layer < BOTTOM) return 'MID' + (layer - TOP)

        return layer >= FIRST_PLANE && layer <= LAST_PLANE
            ? 'PLANE' + (layer - FIRST_PLANE + 1)
            : (RECORD_NAMES[layer] ?? 'MULTILAYER')
    }

    /**
     * Returns the name of a mechanical layer in records of text.
     * @param {number} layer Number of the layer.
     * @returns {string}
     */
    static mechanicalName(layer) {
        return 'MECHANICAL' + (layer - FIRST_MECHANICAL + 1)
    }
}

Object.freeze(AltiumLibraryLayers.prototype)
Object.freeze(AltiumLibraryLayers)
