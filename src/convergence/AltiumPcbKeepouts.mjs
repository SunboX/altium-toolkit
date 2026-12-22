// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { AltiumKeepoutTargets } from './AltiumKeepoutTargets.mjs'

// Collections of a board or footprint whose objects may be keepouts.
const COLLECTIONS = ['tracks', 'arcs', 'fills', 'regions', 'shapeBasedRegions']
// Kinds whose flags the historical reader skips.
const UNREAD_COLLECTIONS = ['arcs', 'fills']
// Place of the byte in a block that tells what a keepout keeps away. Records of
// earlier versions of Altium end before it.
const RESTRICTION_OFFSETS = { tracks: 45, arcs: 56, fills: 46 }
// The kind and the length of a block come first, unless all records of a
// stream have the same size. The block starts with the layer and the flags.
const FRAME_SIZE = 5
const FLAGS_OFFSET = 2
const KEEPOUT_FLAG = 0x02
// Base64 states three bytes in four characters.
const HEAD_BASE64_LENGTH = Math.ceil((FRAME_SIZE + FLAGS_OFFSET + 1) / 3) * 4

/**
 * Tells keepouts apart from copper. Altium draws them with the tools for
 * copper and on the same layers. A flag says that an object only keeps others
 * away from its place.
 */
export class AltiumPcbKeepouts {
    /**
     * Marks the decoded arcs and fills of one board or footprint that are
     * keepouts, as the historical reader does for tracks and regions, and states
     * what a keepout keeps away unless that is everything. The records are the retained source bytes of the objects in the same order.
     * Objects whose records are not all known keep their rows.
     * @param {Record<string, Record<string, any>[] | undefined>} collections Freshly decoded objects by kind.
     * @param {{ family?: string, parsed?: boolean, encoding?: string, rawBase64?: string }[] | undefined} rawRecords Retained source records.
     * @returns {void}
     */
    static apply(collections, rawRecords) {
        if (!Array.isArray(rawRecords)) return

        for (const [kind, offset] of Object.entries(RESTRICTION_OFFSETS)) {
            const objects = collections?.[kind]
            if (!objects?.length) continue

            const records = rawRecords.filter(
                (record) => record?.family === kind && record.parsed
            )
            if (records.length !== objects.length) continue

            for (const [index, object] of objects.entries()) {
                if (
                    UNREAD_COLLECTIONS.includes(kind) &&
                    AltiumPcbKeepouts.#isMarked(records[index], object)
                ) {
                    object.isKeepout = true
                }
                if (object.isKeepout !== true) continue
                const restrictions = AltiumPcbKeepouts.#restrictions(
                    records[index],
                    offset
                )
                if (AltiumKeepoutTargets.allowsSome(restrictions)) {
                    object.keepoutRestrictions = restrictions
                }
            }
        }
    }

    /**
     * Returns whether an object is a keepout on a layer that holds copper.
     * @param {Record<string, any> | null | undefined} object Track, arc, fill, or region.
     * @returns {boolean}
     */
    static isOnCopper(object) {
        if (object?.isKeepout !== true) return false

        const layer = object.layerId ?? object.layerCode
        return (
            PcbLayerGroups.isCopper(layer) || PcbLayerGroups.isMultiLayer(layer)
        )
    }

    /**
     * Replaces the keepouts on copper layers.
     * @template {Record<string, any> | null | undefined} T
     * @param {T} documentModel Native document.
     * @param {(object: Record<string, any>, kind: string) => Record<string, any>[]} replace Returns what stands in place of a keepout.
     * @returns {T} The same document when it has none.
     */
    static replaceOnCopper(documentModel, replace) {
        const pcb = documentModel?.pcb
        const changed = COLLECTIONS.filter(
            (kind) =>
                Array.isArray(pcb?.[kind]) &&
                pcb[kind].some(AltiumPcbKeepouts.isOnCopper)
        )
        if (!changed.length) return documentModel

        return {
            ...documentModel,
            pcb: {
                ...pcb,
                ...Object.fromEntries(
                    changed.map((kind) => [
                        kind,
                        pcb[kind].flatMap((object) =>
                            AltiumPcbKeepouts.isOnCopper(object)
                                ? replace(object, kind)
                                : [object]
                        )
                    ])
                )
            }
        }
    }

    /**
     * Reads the flag of one record.
     * @param {{ encoding?: string, rawBase64?: string }} record Retained source record.
     * @param {Record<string, any>} object Object decoded from the record.
     * @returns {boolean}
     */
    static #isMarked({ encoding, rawBase64 }, object) {
        const head = atob(String(rawBase64 || '').slice(0, HEAD_BASE64_LENGTH))
        const start = encoding === 'fixed' ? 0 : FRAME_SIZE

        return (
            head.charCodeAt(start) === object.layerId &&
            (head.charCodeAt(start + FLAGS_OFFSET) & KEEPOUT_FLAG) !== 0
        )
    }

    /**
     * Reads what one keepout keeps away.
     * @param {{ encoding?: string, rawBase64?: string }} record Retained source record.
     * @param {number} offset Place in the block.
     * @returns {number}
     */
    static #restrictions({ encoding, rawBase64 }, offset) {
        const bytes = atob(String(rawBase64 || ''))
        const place = (encoding === 'fixed' ? 0 : FRAME_SIZE) + offset

        return place < bytes.length
            ? bytes.charCodeAt(place)
            : AltiumKeepoutTargets.restrictions({ isKeepout: true })
    }
}

Object.freeze(AltiumPcbKeepouts.prototype)
Object.freeze(AltiumPcbKeepouts)
