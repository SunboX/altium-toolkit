// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { EmbeddedFileInventoryBuilder } from '../core/altium/EmbeddedFileInventoryBuilder.mjs'
import { NativeStreamInventoryBuilder } from '../core/altium/NativeStreamInventoryBuilder.mjs'
import { SchematicRecordStreamParser } from '../core/altium/SchematicRecordStreamParser.mjs'
import { SchematicStreamExtractor } from '../core/altium/SchematicStreamExtractor.mjs'
import { OleCompoundDocument } from '../core/ole/OleCompoundDocument.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumRecordReader } from './AltiumRecordReader.mjs'

// The stream of schematic records, and the stream name under which a
// document continues them.
const RECORD_STREAM = 'FileHeader'
const AUXILIARY_STREAM = 'Additional'
// A frame opens with the length of its payload, a zero byte and its type.
const FRAME_HEAD = 4

/**
 * Reads the record streams of a schematic in a compound document, and lists
 * its other streams, the way the historical extractor does.
 */
export class AltiumSchematicStreamReader {
    /**
     * Reads the streams of one document.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {{ isView?: boolean }} [options] Whether the facts about the streams may be missing that viewers do not get.
     * @returns {{ records: { raw: string, fields: Record<string, string | string[]>, sourceStream: string }[], opaqueRecords: Record<string, any>[], nativeStreams: Record<string, any>, embeddedFiles: Record<string, any> } | null} Records and stream lists, or null for a file that keeps no records in streams.
     */
    static read(arrayBuffer, { isView = false } = {}) {
        if (!SchematicStreamExtractor.isCompoundDocument(arrayBuffer)) {
            return null
        }

        let container
        let header

        try {
            container = OleCompoundDocument.fromArrayBuffer(arrayBuffer)
            header = AltiumSchematicStreamReader.#recordStream(
                container,
                RECORD_STREAM
            )
        } catch {
            return null
        }

        const names = container.listStreams()
        const auxiliaryNames = names.filter(
            (name) => name.split('/').at(-1) === AUXILIARY_STREAM
        )
        const recordStreams = [
            header,
            ...auxiliaryNames.map((name) =>
                AltiumSchematicStreamReader.#recordStream(container, name)
            )
        ]
        const records = recordStreams.flatMap((stream) => stream.records)
        const opaqueRecords = recordStreams.flatMap(
            (stream) => stream.opaqueRecords
        )

        if (!records.length && !opaqueRecords.length) return null

        return {
            records,
            opaqueRecords,
            ...AltiumSchematicStreamReader.#inventories(
                new Map(names.map((name) => [name, container.getStream(name)])),
                [RECORD_STREAM, ...auxiliaryNames],
                isView
            )
        }
    }

    /**
     * Lists the files embedded in a document and all of its streams.
     * @param {Map<string, Uint8Array>} streams Streams by name.
     * @param {string[]} recordStreamNames Names of the record streams.
     * @param {boolean} isView Whether the list only has to tell the streams.
     * @returns {{ nativeStreams: Record<string, any>, embeddedFiles: Record<string, any> }}
     */
    static #inventories(streams, recordStreamNames, isView) {
        const embeddedFiles = EmbeddedFileInventoryBuilder.buildFromStreams(
            streams,
            { skipStreamNames: recordStreamNames }
        )
        if (isView) {
            return {
                embeddedFiles,
                nativeStreams: AltiumSchematicStreamReader.#streamNames(
                    streams,
                    recordStreamNames
                )
            }
        }

        return {
            embeddedFiles,
            nativeStreams: NativeStreamInventoryBuilder.buildFromStreams(
                streams,
                {
                    source: 'schdoc',
                    consumedStreamNames: [
                        ...recordStreamNames,
                        ...embeddedFiles.files.map((file) => file.sourceStream),
                        ...embeddedFiles.diagnostics.map(
                            (diagnostic) => diagnostic.sourceStream
                        )
                    ],
                    knownStreamNames: recordStreamNames
                }
            )
        }
    }

    /**
     * Lists the streams of a document in the form of their inventory, but
     * without the sums over their bytes. The rows that own the records are
     * found by the order of the record streams.
     * @param {Map<string, Uint8Array>} streams Streams by name.
     * @param {string[]} recordStreamNames Names of the record streams.
     * @returns {{ summary: { streamCount: number }, streams: { sourceStream: string, known: boolean }[] }}
     */
    static #streamNames(streams, recordStreamNames) {
        return {
            summary: { streamCount: streams.size },
            streams: [...streams.keys()]
                .sort((left, right) => left.localeCompare(right))
                .map((sourceStream) => ({
                    sourceStream,
                    known: recordStreamNames.includes(sourceStream)
                }))
        }
    }

    /**
     * Reads one record stream. A stream holds its records in frames, or as
     * text when it does not divide into frames.
     * @param {OleCompoundDocument} container Compound document.
     * @param {string} name Stream name.
     * @returns {{ records: { raw: string, fields: Record<string, string | string[]>, sourceStream: string }[], opaqueRecords: Record<string, any>[] }}
     */
    static #recordStream(container, name) {
        const bytes = container.getStream(name)
        const { records, opaqueRecords } = AltiumSchematicStreamReader.#frames(
            bytes,
            name
        ) || {
            records: AltiumRecordReader.read(bytes.slice().buffer),
            opaqueRecords: []
        }

        for (const record of records) record.sourceStream = name

        return { records, opaqueRecords }
    }

    /**
     * Reads the frames of a stream. The payload of a record frame is the
     * text of the record and a closing zero byte; frames of other types are
     * kept as they are.
     * @param {Uint8Array} bytes Stream bytes.
     * @param {string} sourceStream Stream name.
     * @returns {{ records: { raw: string, fields: Record<string, string | string[]> }[], opaqueRecords: Record<string, any>[] } | null} Null for a stream that does not divide into frames.
     */
    static #frames(bytes, sourceStream) {
        const records = []
        const opaqueRecords = []
        let text = null
        let offset = 0
        let recordIndex = 0

        while (offset < bytes.length) {
            if (offset + FRAME_HEAD > bytes.length) return null

            const length = bytes[offset] | (bytes[offset + 1] << 8)
            const start = offset + FRAME_HEAD
            const end = start + length
            if (!length || bytes[offset + 2] !== 0 || end > bytes.length) {
                return null
            }

            if (bytes[offset + 3] !== 0) {
                opaqueRecords.push(
                    AltiumSchematicStreamReader.#opaqueRecord(
                        bytes.slice(offset, end),
                        { sourceStream, recordIndex }
                    )
                )
            } else {
                if (bytes[end - 1] !== 0) return null

                // The stream becomes text once, and its records are parts
                // of that text.
                text ??= AltiumByteText.read(bytes)
                const raw = text.slice(start, end - 1)
                if (raw.trim()) records.push(AltiumRecordReader.readRecord(raw))
            }

            offset = end
            recordIndex += 1
        }

        return records.length || opaqueRecords.length
            ? { records, opaqueRecords }
            : null
    }

    /**
     * Describes one frame that holds no record text.
     * @param {Uint8Array} frame Frame bytes.
     * @param {{ sourceStream: string, recordIndex: number }} place Stream and place of the frame.
     * @returns {Record<string, any>}
     */
    static #opaqueRecord(frame, { sourceStream, recordIndex }) {
        const [row] = SchematicRecordStreamParser.parseWithOpaqueRecords(
            frame.buffer,
            { sourceStream }
        ).opaqueRecords

        return { ...row, recordIndex }
    }
}

Object.freeze(AltiumSchematicStreamReader.prototype)
Object.freeze(AltiumSchematicStreamReader)
