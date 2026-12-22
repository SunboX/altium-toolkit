// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumLibraryLayers } from './AltiumLibraryLayers.mjs'
import { AltiumLibraryText } from './AltiumLibraryText.mjs'

/** Layers of the stack that every new board has. */
const STACK = Object.freeze({ top: 1, bottom: 32 })

/** Records about layers hold about this many of them. */
const LAYERS_PER_RECORD = 5

/** Steps of the grid in mil, times 10000. */
const GRID = '50000.000000'

/**
 * Builds the settings of the board that a footprint library contains. Altium
 * Designer refuses a library without them.
 */
export class AltiumLibraryBoard {
    /**
     * Builds the settings as text that ends with a zero.
     * @param {Set<number>} usedLayers Numbers of the layers with drawings.
     * @returns {Uint8Array}
     */
    static bytes(usedLayers) {
        const names = AltiumLibraryLayers.names()
        const layers = names.map((name, index) =>
            AltiumLibraryBoard.#layer(index + 1, name, usedLayers)
        )
        const records = [
            {
                // Altium Designer refuses a library that states neither its
                // name nor its date. It uses none of them, so they stay fixed.
                FILENAME: 'Library.PcbLib',
                KIND: 'Protel_Advanced_PCB_Library',
                VERSION: '3.00',
                DATE: '1/1/2000',
                TIME: '12:00:00 AM',
                TOPTYPE: 3,
                TOPCONST: '3.500',
                TOPHEIGHT: '0.4mil',
                TOPMATERIAL: 'Solder Resist',
                BOTTOMTYPE: 3,
                BOTTOMCONST: '3.500',
                BOTTOMHEIGHT: '0.4mil',
                BOTTOMMATERIAL: 'Solder Resist',
                LAYERSTACKSTYLE: 0,
                SHOWTOPDIELECTRIC: 'FALSE',
                SHOWBOTTOMDIELECTRIC: 'FALSE'
            }
        ]
        for (let index = 0; index < layers.length; index += LAYERS_PER_RECORD) {
            records.push({
                RECORD: 'Board',
                ...Object.assign(
                    {},
                    ...layers.slice(index, index + LAYERS_PER_RECORD)
                )
            })
        }
        records.push({
            RECORD: 'Board',
            BIGVISIBLEGRIDSIZE: '1000000.000',
            VISIBLEGRIDSIZE: '50000.000',
            SNAPGRIDSIZE: GRID,
            SNAPGRIDSIZEX: GRID,
            SNAPGRIDSIZEY: GRID,
            ELECTRICALGRIDRANGE: '8mil',
            ELECTRICALGRIDENABLED: 'TRUE',
            DOTGRID: 'FALSE',
            DISPLAYUNIT: 1
        })
        const parts = records.map((record) => [
            ...AltiumLibraryText.record(record)
        ])
        const bytes = parts.flatMap((part, index) =>
            index ? [0x0d, ...part] : part
        )
        return Uint8Array.from([...bytes, 0])
    }

    /**
     * Builds the settings of a layer.
     * @param {number} number Number of the layer.
     * @param {string} name Name of the layer.
     * @param {Set<number>} usedLayers Numbers of the layers with drawings.
     * @returns {Record<string, unknown>}
     */
    static #layer(number, name, usedLayers) {
        const field = 'LAYER' + number
        const isShown =
            AltiumLibraryLayers.isMechanical(number) && usedLayers.has(number)
        return {
            [field + 'NAME']: name,
            [field + 'PREV']: number === STACK.bottom ? STACK.top : 0,
            [field + 'NEXT']: number === STACK.top ? STACK.bottom : 0,
            [field + 'MECHENABLED']: isShown ? 'TRUE' : 'FALSE',
            [field + 'COPTHICK']: '1.4mil',
            [field + 'DIELTYPE']: 0,
            [field + 'DIELCONST']: '4.800',
            [field + 'DIELHEIGHT']: '12.6mil',
            [field + 'DIELMATERIAL']: 'FR-4'
        }
    }
}

Object.freeze(AltiumLibraryBoard.prototype)
Object.freeze(AltiumLibraryBoard)
