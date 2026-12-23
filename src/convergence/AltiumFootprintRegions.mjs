// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumKeepoutTargets } from './AltiumKeepoutTargets.mjs'
import { AltiumLibraryLayers } from './AltiumLibraryLayers.mjs'
import { AltiumLibraryText } from './AltiumLibraryText.mjs'

const REGION = 11
const AREA = 0
const FEWEST_CORNERS = 3
const UNITS_PER_MIL = 10000

/**
 * A filled area with any number of corners, in mil. An area on copper can state
 * that the solder mask leaves it free and that it gets paste.
 * @typedef {{ points: { x: number, y: number }[], holes?: { x: number, y: number }[][], kind?: number, isKeepout?: boolean, keepoutRestrictions?: number, isBoardCutout?: boolean, solderMask?: boolean, pasteMask?: boolean }} FootprintRegion
 */

/**
 * Builds the records of the areas of a footprint that are no rectangles.
 */
export class AltiumFootprintRegions {
    /**
     * Lists the areas of a footprint, keepouts among them. Cutouts and
     * cavities are regions too, but no areas.
     * @param {{ raw?: { regions?: FootprintRegion[] } }} footprint Normalized footprint, which keeps the regions as they came.
     * @returns {FootprintRegion[]}
     */
    static list(footprint) {
        const regions = footprint.raw?.regions

        return (Array.isArray(regions) ? regions : []).filter(
            (region) =>
                region.points?.length >= FEWEST_CORNERS &&
                (region.kind ?? AREA) === AREA &&
                !region.isBoardCutout
        )
    }

    /**
     * Builds the record of one area.
     * @param {FootprintRegion} region Area.
     * @param {number} layer Number of its layer.
     * @returns {Uint8Array}
     */
    static record(region, layer) {
        const holes = (region.holes || []).filter(
            (hole) => hole.length >= FEWEST_CORNERS
        )
        // Without a bar before the first field, unlike other records.
        const facts = AltiumLibraryText.record({
            V7_LAYER: AltiumLibraryLayers.recordName(layer),
            NAME: ' ',
            KIND: AREA,
            SUBPOLYINDEX: -1,
            UNIONINDEX: 0,
            ARCRESOLUTION: '0.5mil',
            ISSHAPEBASED: 'FALSE',
            CAVITYHEIGHT: '0mil',
            ...(region.isKeepout
                ? { KEEPOUTRESTRIC: AltiumKeepoutTargets.restrictions(region) }
                : {})
        }).subarray(1)
        const content = new AltiumByteWriter()
            .u8(layer, 0x0c, AltiumKeepoutTargets.flag(region.isKeepout))
            .fill(10, 0xff)
            .u8(0)
            .i16(holes.length)
            .fill(2)
            .block(new AltiumByteWriter().bytes(facts).u8(0).toBytes())
        for (const line of [region.points, ...holes]) {
            AltiumFootprintRegions.#corners(content, line)
        }

        return new AltiumByteWriter()
            .u8(REGION)
            .block(content.toBytes())
            .toBytes()
    }

    /**
     * Writes the corners of one line. The last one leads back to the first
     * one, which stands there only once.
     * @param {AltiumByteWriter} writer Writer of the record.
     * @param {{ x: number, y: number }[]} line Corners in mil.
     * @returns {void}
     */
    static #corners(writer, line) {
        const [first] = line
        const last = line.at(-1)
        const isRepeated = first.x === last.x && first.y === last.y
        const corners = isRepeated ? line.slice(0, -1) : line
        writer.u32(corners.length)
        for (const { x, y } of corners) {
            writer
                .f64(Math.round(x * UNITS_PER_MIL))
                .f64(Math.round(y * UNITS_PER_MIL))
        }
    }
}

Object.freeze(AltiumFootprintRegions.prototype)
Object.freeze(AltiumFootprintRegions)
