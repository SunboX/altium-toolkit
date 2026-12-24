// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbBinaryPrimitiveParser } from '../core/altium/PcbBinaryPrimitiveParser.mjs'
import { PcbExtendedPrimitiveInformationParser } from '../core/altium/PcbExtendedPrimitiveInformationParser.mjs'
import { PcbRawRecordRegistry } from '../core/altium/PcbRawRecordRegistry.mjs'
import { PcbUnionParser } from '../core/altium/PcbUnionParser.mjs'
import { PcbViaStructureParser } from '../core/altium/PcbViaStructureParser.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'
import { AltiumPcbShortRecord } from './AltiumPcbShortRecord.mjs'
import { AltiumPcbSourceRecords } from './AltiumPcbSourceRecords.mjs'
import { AltiumPcbStreamReader } from './AltiumPcbStreamReader.mjs'

const KINDS = [
    ['Vias6', PcbBinaryPrimitiveParser.parseViaStream],
    ['Fills6', PcbBinaryPrimitiveParser.parseFillStream]
].map(([storage, parse]) => ({
    ...PcbRawRecordRegistry.descriptorForPcbDocStream(storage + '/Data'),
    parse
}))

/**
 * Reads the vias and fills of boards that an earlier version of Altium saved.
 * The historical reader drops all of them when a single one is short.
 */
export class AltiumPcbShortRecords {
    /**
     * Extracts the records of a board, including the short ones.
     * @param {Map<string, Uint8Array>} streams Native PCB streams.
     * @param {{ isView?: boolean }} [options] Whether only viewers get the board.
     * @returns {object} Extraction of the historical reader with all vias and fills.
     */
    static extract(streams, options = {}) {
        const extraction = AltiumPcbStreamReader.extract(streams, options)
        const found = {}
        for (const kind of KINDS) {
            const header = streams.get(kind.headerStream)
            const records = AltiumPcbShortRecords.#records(
                header,
                streams.get(kind.sourceStream),
                kind.typeId
            )
            if (!records) continue

            const completed = AltiumPcbBinaryStreams.join(
                records.map(AltiumPcbShortRecord.complete)
            )
            const rows = kind.parse(header, completed)
            found[kind.collection] = rows
            if (
                !AltiumPcbSourceRecords.isNeeded(kind.collection, rows, options)
            ) {
                continue
            }

            AltiumPcbShortRecords.#keepSource(
                extraction,
                PcbRawRecordRegistry.collectPcbDocRecords(
                    new Map([
                        [kind.headerStream, header],
                        [kind.sourceStream, completed]
                    ]),
                    found
                ),
                records
            )
        }
        if (!Object.keys(found).length) return extraction

        PcbViaStructureParser.attachToVias(found.vias, extraction.viaStructures)
        PcbExtendedPrimitiveInformationParser.attachToPrimitives(
            found,
            extraction.extendedPrimitiveInformation
        )
        PcbUnionParser.attachToPrimitives(found, extraction.unions)
        Object.assign(extraction.binaryPrimitives, found)
        Object.assign(extraction.diagnostics, {
            rawRecordCount: extraction.rawRecords.length,
            binaryPrimitiveCount: Object.values(
                extraction.binaryPrimitives
            ).reduce((count, primitives) => count + primitives.length, 0)
        })

        return extraction
    }

    /**
     * Splits a stream that holds short records.
     * @param {Uint8Array | undefined} header Stream with the number of records.
     * @param {Uint8Array | undefined} bytes Stream with the records.
     * @param {number} typeId Type of the records.
     * @returns {Uint8Array[] | null} Records with their frames, or null when no record is short or the stream does not consist of such records.
     */
    static #records(header, bytes, typeId) {
        if (!bytes || !header || header.length < 4) return null

        const records = []
        let offset = 0
        while (offset < bytes.length) {
            const end =
                bytes[offset] === typeId
                    ? AltiumPcbShortRecord.end(bytes, offset)
                    : null
            if (end === null) return null

            records.push(bytes.subarray(offset, end))
            offset = end
        }

        return records.length === AltiumPcbShortRecord.uint32(header, 0) &&
            records.some(AltiumPcbShortRecord.isShort)
            ? records
            : null
    }

    /**
     * Lists the records as the file holds them, in place of the stream that
     * the historical reader could not split.
     * @param {{ rawRecords: object[] }} extraction Extraction to change.
     * @param {object[]} rows Rows of the completed records.
     * @param {Uint8Array[]} records Records of the file.
     * @returns {void}
     */
    static #keepSource(extraction, rows, records) {
        if (!rows.length) return

        let offset = 0
        const kept = rows.map((row, index) => {
            const source = AltiumPcbShortRecord.sourceRow(
                row,
                records[index],
                offset
            )
            offset += source.byteLength

            return source
        })
        const isOther = (row) => row.sourceStream !== rows[0].sourceStream
        const place = extraction.rawRecords.findIndex((row) => !isOther(row))
        const others = extraction.rawRecords.filter(isOther)
        const split = place < 0 ? others.length : place
        extraction.rawRecords = [
            ...others.slice(0, split),
            ...kept,
            ...others.slice(split)
        ]
    }
}

Object.freeze(AltiumPcbShortRecords.prototype)
Object.freeze(AltiumPcbShortRecords)
