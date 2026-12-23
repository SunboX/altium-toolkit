// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumByteWriter } from './AltiumByteWriter.mjs'

/** Storage besides the records of a footprint that holds settings of masks. */
const STORAGE = '/ExtendedPrimitiveInformation'

/**
 * A copper area whose copper stays free of solder mask or gets paste.
 * @typedef {{ index: number, solder: boolean, paste: boolean }} MaskOpening
 */

/**
 * Builds the settings that open the masks over copper areas of a footprint.
 * Altium Designer opens them over pads by itself, but over other copper only if
 * a record beside the footprint says so.
 */
export class AltiumFootprintMasks {
    /**
     * Lists the areas that open a mask.
     * @param {{ solderMask?: boolean, pasteMask?: boolean, isKeepout?: boolean }[]} regions Areas of a footprint.
     * @param {number} first Place of the first area among all records.
     * @returns {MaskOpening[]}
     */
    static list(regions, first) {
        return regions
            .map((region, index) => ({
                index: first + index,
                solder: !region.isKeepout && region.solderMask === true,
                paste: !region.isKeepout && region.pasteMask === true
            }))
            .filter(({ solder, paste }) => solder || paste)
    }

    /**
     * Builds the streams with the settings of one footprint. The openings
     * follow the rules of the board, as those of pads do.
     * @param {string} storage Storage of the footprint.
     * @param {MaskOpening[]} openings Areas that open a mask.
     * @param {number} shift Number of records before those of the drawings.
     * @returns {[string, Uint8Array][]}
     */
    static streams(storage, openings, shift) {
        if (!openings.length) return []
        const data = new AltiumByteWriter()
        const mode = (isOpen) => (isOpen ? 'Rule' : 'None')
        for (const { index, solder, paste } of openings) {
            data.recordBlock({
                PRIMITIVEINDEX: shift + index,
                PRIMITIVEOBJECTID: 'Region',
                TYPE: 'Mask',
                SOLDERMASKEXPANSIONMODE: mode(solder),
                PASTEMASKEXPANSIONMODE: mode(paste)
            })
        }
        return [
            [
                storage + STORAGE + '/Header',
                new AltiumByteWriter().i32(openings.length).toBytes()
            ],
            [storage + STORAGE + '/Data', data.toBytes()]
        ]
    }
}

Object.freeze(AltiumFootprintMasks.prototype)
Object.freeze(AltiumFootprintMasks)
