// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbRawRecordRegistry } from '../core/altium/PcbRawRecordRegistry.mjs'
import { AltiumPcbShortRecord } from './AltiumPcbShortRecord.mjs'

const DESCRIPTORS = Object.freeze(PcbRawRecordRegistry.pcbDocDescriptors())
// Their bytes hold what the historical reader skips: names of pads, angles of
// fills, and flags of arcs and fills.
const COMPLETED_KINDS = new Set(['pads', 'fills', 'arcs'])
// A header starts with the number of records.
const COUNT_SIZE = 4

/**
 * Keeps the bytes of the primitives of a board as the file holds them. The
 * native model lists them all. Viewers do not get them, so a request for
 * viewers keeps only those that later steps of the reader look into.
 */
export class AltiumPcbSourceRecords {
    /**
     * Collects the records of a board.
     * @param {Map<string, Uint8Array>} streams Streams by their names.
     * @param {Record<string, object[]>} primitives Primitives that were read from them, by kind.
     * @param {{ isView?: boolean }} [options] Whether only viewers get the board.
     * @returns {Record<string, any>[]} Records in the order of their streams.
     */
    static collect(streams, primitives, options = {}) {
        const needed = DESCRIPTORS.filter(({ collection }) =>
            AltiumPcbSourceRecords.isNeeded(
                collection,
                primitives[collection],
                options
            )
        ).flatMap(({ headerStream, sourceStream }) => [
            headerStream,
            sourceStream
        ])

        return PcbRawRecordRegistry.collectPcbDocRecords(
            new Map(
                needed
                    .filter((name) => streams.has(name))
                    .map((name) => [name, streams.get(name)])
            ),
            primitives
        )
    }

    /**
     * Names the streams that hold records, whether they are kept or not.
     * @param {Map<string, Uint8Array>} streams Streams by their names.
     * @returns {string[]}
     */
    static streamNames(streams) {
        return DESCRIPTORS.filter(({ headerStream, sourceStream }) => {
            const header = streams.get(headerStream)

            return (
                header?.length >= COUNT_SIZE &&
                AltiumPcbShortRecord.uint32(header, 0) > 0 &&
                streams.get(sourceStream)?.length > 0
            )
        }).map(({ sourceStream }) => sourceStream)
    }

    /**
     * Tells whether the records of one kind are kept.
     * @param {string} kind Kind of primitives.
     * @param {Record<string, any>[] | undefined} rows Primitives of this kind.
     * @param {{ isView?: boolean }} [options] Whether only viewers get the board.
     * @returns {boolean}
     */
    static isNeeded(kind, rows, { isView = false } = {}) {
        return (
            !isView ||
            COMPLETED_KINDS.has(kind) ||
            // Records without a single primitive tell that the file has some.
            !rows?.length ||
            // Only the bytes state what a keepout keeps away.
            rows.some(({ isKeepout }) => isKeepout === true)
        )
    }
}

Object.freeze(AltiumPcbSourceRecords.prototype)
Object.freeze(AltiumPcbSourceRecords)
