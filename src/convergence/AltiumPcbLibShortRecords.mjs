// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { NativeStreamInventoryBuilder } from '../core/altium/NativeStreamInventoryBuilder.mjs'
import { PcbLibStreamExtractor } from '../core/altium/PcbLibStreamExtractor.mjs'
import { OleCompoundDocument } from '../core/ole/OleCompoundDocument.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'
import { AltiumPcbShortRecord } from './AltiumPcbShortRecord.mjs'

// Numbers of framed blocks by the types of the records of a footprint: arc,
// pad, via, track, text, fill, region, and body.
const BLOCKS = new Map([
    [1, 1],
    [2, 6],
    [3, 1],
    [4, 1],
    [5, 2],
    [6, 1],
    [11, 1],
    [12, 1]
])
const FOOTPRINT_STREAM = /^([^/]+)\/Data$/u

/**
 * Reads the vias and fills of footprint libraries that an earlier version of
 * Altium saved. All records of a footprint share one stream, so the
 * historical reader loses its place at a short one, and the records behind it.
 */
export class AltiumPcbLibShortRecords {
    /**
     * Extracts the footprints of a library, including their short records.
     * @param {ArrayBuffer} buffer Document bytes.
     * @returns {object | null} Extraction of the historical reader, or null for a file without streams.
     */
    static extract(buffer) {
        if (!PcbLibStreamExtractor.isCompoundDocument(buffer)) return null

        const compound = OleCompoundDocument.fromArrayBuffer(buffer)
        const streams = new Map(
            compound
                .listStreams()
                .map((name) => [name, compound.getStream(name)])
        )
        const completed = new Map(streams)
        const changes = new Map()
        for (const [name, bytes] of streams) {
            const [, storage] = FOOTPRINT_STREAM.exec(name) || []
            const change =
                storage &&
                AltiumPcbLibShortRecords.#complete(
                    bytes,
                    streams.get(storage + '/Header')
                )
            if (!change) continue

            completed.set(name, change.bytes)
            changes.set(storage, change.records)
        }
        const extraction = PcbLibStreamExtractor.extractFromStreams(completed)
        if (!changes.size) return extraction

        for (const footprint of extraction.footprints) {
            const records = changes.get(footprint.sourceStorage)
            if (!records) continue

            for (const list of ['rawRecords', 'unknownRecords']) {
                footprint[list] = AltiumPcbLibShortRecords.#sourceRows(
                    footprint[list],
                    records
                )
            }
        }
        extraction.nativeStreams = AltiumPcbLibShortRecords.#inventory(
            streams,
            extraction.nativeStreams.streams
        )

        return extraction
    }

    /**
     * Extends the short records of one footprint.
     * @param {Uint8Array} bytes Name of the footprint and its records.
     * @param {Uint8Array | undefined} header Stream with the number of records.
     * @returns {{ bytes: Uint8Array, records: { place: number, record: Uint8Array, growth: number }[] } | null} Extended stream and the short records by their places in it, or null when no record is short or the stream does not consist of such records.
     */
    static #complete(bytes, header) {
        if (!header || header.length < 4 || bytes.length < 4) return null

        const count = AltiumPcbShortRecord.uint32(header, 0)
        const start = 4 + AltiumPcbShortRecord.uint32(bytes, 0)
        const parts = [bytes.subarray(0, start)]
        const records = []
        let offset = start
        let place = start
        for (let index = 0; index < count; index += 1) {
            const blocks = BLOCKS.get(bytes[offset])
            const end = blocks
                ? AltiumPcbShortRecord.end(bytes, offset, blocks)
                : null
            if (end === null) return null

            const record = bytes.subarray(offset, end)
            const part = AltiumPcbShortRecord.complete(record)
            if (part !== record) {
                const growth = part.length - record.length
                records.push({ place, record, growth })
            }
            parts.push(part)
            place += part.length
            offset = end
        }
        if (!records.length) return null

        parts.push(bytes.subarray(offset))

        return { bytes: AltiumPcbBinaryStreams.join(parts), records }
    }

    /**
     * Describes the listed records of a footprint by their bytes in the file.
     * @param {Record<string, any>[]} rows Rows in the order of the stream.
     * @param {{ place: number, record: Uint8Array, growth: number }[]} records Short records by their places in the extended stream.
     * @returns {Record<string, any>[]}
     */
    static #sourceRows(rows, records) {
        let shift = 0
        let next = 0

        return rows.map((row) => {
            while (next < records.length && records[next].place < row.offset) {
                shift += records[next].growth
                next += 1
            }
            const offset = row.offset - shift

            return records[next]?.place === row.offset
                ? AltiumPcbShortRecord.sourceRow(
                      row,
                      records[next].record,
                      offset
                  )
                : { ...row, offset }
        })
    }

    /**
     * Lists the streams as the file holds them.
     * @param {Map<string, Uint8Array>} streams Streams of the file.
     * @param {{ sourceStream: string, known: boolean, consumed: boolean }[]} rows Rows of the extended streams.
     * @returns {object}
     */
    static #inventory(streams, rows) {
        const names = (flag) =>
            rows.filter((row) => row[flag]).map((row) => row.sourceStream)

        return NativeStreamInventoryBuilder.buildFromStreams(streams, {
            source: 'pcblib',
            consumedStreamNames: names('consumed'),
            knownStreamNames: names('known')
        })
    }
}

Object.freeze(AltiumPcbLibShortRecords.prototype)
Object.freeze(AltiumPcbLibShortRecords)
