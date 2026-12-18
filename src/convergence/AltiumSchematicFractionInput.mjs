// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AsciiRecordParser } from '../core/altium/AsciiRecordParser.mjs'
import { NativeStreamInventoryBuilder } from '../core/altium/NativeStreamInventoryBuilder.mjs'
import { SchematicStreamExtractor } from '../core/altium/SchematicStreamExtractor.mjs'
import { OleCompoundDocument } from '../core/ole/OleCompoundDocument.mjs'
import { AltiumOleStreamLocator } from './AltiumOleStreamLocator.mjs'
import { AltiumSchematicFractionCompanions } from './AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicFractionRecordText } from './AltiumSchematicFractionRecordText.mjs'
import { ParserInput } from './ParserInput.mjs'

// The stream of schematic records, and the stream name under which a
// document continues them.
const RECORD_STREAM = 'FileHeader'
const AUXILIARY_STREAM = 'Additional'
// Where the text form of a stream starts a new record.
const RECORD_START = /(?=\|(?:HEADER|RECORD|UNICODE|SELECTION|KIND)=)/gu
const UNDERSCORE = 0x5f
const CHUNK = 0x8000

/**
 * Lets the historical parser read schematic numbers with their decimals. A
 * record splits such a number into a whole field and a fraction companion,
 * and the historical parser reads the whole field of most records only. It
 * therefore parses a copy of the document in which every number stands in
 * one field. The copy keeps the place and the length of every record, so
 * everything else reads as before, and the ownership rows get the fields of
 * the document back afterwards.
 */
export class AltiumSchematicFractionInput {
    /**
     * Parses one document. A schematic with fraction companions is parsed
     * from the joined copy; any other document, and a schematic whose copy
     * does not read record for record like the original, is parsed as it is.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {(buffer: ArrayBuffer) => Record<string, any>} parse Parser of the native document.
     * @returns {Record<string, any>} Native document.
     */
    static parse(fileName, arrayBuffer, parse) {
        const plan = AltiumSchematicFractionInput.#plan(fileName, arrayBuffer)
        if (!plan) return parse(arrayBuffer)

        try {
            const native = parse(plan.buffer)
            if (AltiumSchematicFractionInput.#restore(native, plan)) {
                return native
            }
        } catch {
            // The original decides whether the document reads at all.
        }

        return parse(arrayBuffer)
    }

    /**
     * Builds the joined copy of one schematic.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ buffer: ArrayBuffer, count: number, records: Map<number, string>, streams: Map<string, Uint8Array> } | null} Joined copy, number of records, original text of every rewritten record by its index, and original bytes of every rewritten stream by its path; null when nothing joins.
     */
    static #plan(fileName, arrayBuffer) {
        if (
            ParserInput.suffix(fileName) !== 'schdoc' ||
            !(arrayBuffer instanceof ArrayBuffer)
        ) {
            return null
        }

        try {
            const container =
                AltiumSchematicFractionInput.#container(arrayBuffer)
            const plan = container
                ? AltiumSchematicFractionInput.#streamPlan(
                      arrayBuffer,
                      container
                  )
                : undefined

            return plan === undefined
                ? AltiumSchematicFractionInput.#textPlan(arrayBuffer)
                : plan
        } catch {
            return null
        }
    }

    /**
     * Opens the container of a schematic the way the historical parser
     * does, which reads a file as plain text when it finds no record stream.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ document: OleCompoundDocument, records: Uint8Array } | null} Container and its record stream, or null for a file without them.
     */
    static #container(arrayBuffer) {
        if (!SchematicStreamExtractor.isCompoundDocument(arrayBuffer)) {
            return null
        }

        try {
            const document = OleCompoundDocument.fromArrayBuffer(arrayBuffer)

            return { document, records: document.getStream(RECORD_STREAM) }
        } catch {
            return null
        }
    }

    /**
     * Plans the copy of a schematic that keeps its records in streams.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {{ document: OleCompoundDocument, records: Uint8Array }} container Container and its record stream.
     * @returns {{ buffer: ArrayBuffer, count: number, records: Map<number, string>, streams: Map<string, Uint8Array> } | null | undefined} Joined copy, null when nothing joins, or undefined when the streams hold no record and the file reads as plain text.
     */
    static #streamPlan(arrayBuffer, { document, records: header }) {
        const names = document.listStreams()
        const auxiliary = names.filter(
            (name) => name.split('/').at(-1) === AUXILIARY_STREAM
        )
        const records = new Map()
        const streams = new Map()
        const rewritten = []
        let count = 0
        let frames = 0

        for (const name of [RECORD_STREAM, ...auxiliary]) {
            const bytes =
                name === RECORD_STREAM ? header : document.getStream(name)
            const stream = AltiumSchematicFractionInput.#stream(bytes)

            for (const [index, text] of stream.records) {
                records.set(count + index, text)
            }
            if (stream.bytes) rewritten.push([name, bytes, stream.bytes])
            count += stream.count
            frames += stream.frames
        }

        if (!frames) return undefined
        if (!rewritten.length) return null

        const located = AltiumOleStreamLocator.locate(arrayBuffer)
        if (!located) return null

        const source = new Uint8Array(arrayBuffer)
        const target = source.slice()

        for (const [name, original, bytes] of rewritten) {
            const path = AltiumSchematicFractionInput.#path(located, name)
            const ranges = located.get(path)

            // The copy is only as good as the place of its streams: they
            // have to be the bytes the historical reader returns.
            if (
                !ranges ||
                !AltiumSchematicFractionInput.#holds(source, ranges, original)
            ) {
                return null
            }

            let position = 0

            for (let index = 0; index < ranges.length; index += 2) {
                target.set(
                    bytes.subarray(position, position + ranges[index + 1]),
                    ranges[index]
                )
                position += ranges[index + 1]
            }

            streams.set(path, original)
        }

        return { buffer: target.buffer, count, records, streams }
    }

    /**
     * Plans the copy of a schematic that the historical parser reads as
     * plain text.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ buffer: ArrayBuffer, count: number, records: Map<number, string>, streams: Map<string, Uint8Array> } | null} Joined copy, or null when nothing joins.
     */
    static #textPlan(arrayBuffer) {
        const text = AltiumSchematicFractionInput.#text(
            new Uint8Array(arrayBuffer)
        )

        return text.bytes
            ? {
                  buffer: text.bytes.buffer,
                  count: text.count,
                  records: text.records,
                  streams: new Map()
              }
            : null
    }

    /**
     * Resolves a stream name the way the historical reader does: as a path,
     * or as the only stream of that name in any storage.
     * @param {Map<string, number[]>} located File ranges by stream path.
     * @param {string} name Stream path or name.
     * @returns {string | undefined} Stream path, or undefined.
     */
    static #path(located, name) {
        if (located.has(name)) return name

        const paths = [...located.keys()].filter(
            (path) => path.split('/').at(-1) === name
        )

        return paths.length === 1 ? paths[0] : undefined
    }

    /**
     * Checks that file ranges hold exactly the bytes of one stream.
     * @param {Uint8Array} source Document bytes.
     * @param {number[]} ranges File ranges as offsets followed by lengths.
     * @param {Uint8Array} bytes Stream bytes.
     * @returns {boolean} Whether the ranges hold the stream.
     */
    static #holds(source, ranges, bytes) {
        let position = 0

        for (let index = 0; index < ranges.length; index += 2) {
            const offset = ranges[index]
            const length = ranges[index + 1]
            if (position + length > bytes.length) return false

            for (let byte = 0; byte < length; byte += 1) {
                if (source[offset + byte] !== bytes[position + byte]) {
                    return false
                }
            }

            position += length
        }

        return position === bytes.length
    }

    /**
     * Joins the companions in one record stream. A stream holds its records
     * in frames, or as text when it does not divide into frames.
     * @param {Uint8Array} bytes Stream bytes.
     * @returns {{ bytes: Uint8Array | null, count: number, frames: number, records: Map<number, string> }} Rewritten stream or null when nothing joins, number of records, number of records and other frames, and original text of every rewritten record by its index in the stream.
     */
    static #stream(bytes) {
        const frames = AltiumSchematicFractionInput.#frames(bytes)
        if (!frames) {
            const text = AltiumSchematicFractionInput.#text(bytes)

            return { ...text, frames: text.count }
        }

        const records = new Map()
        let rewritten = null
        let companion = AltiumSchematicFractionInput.#companion(bytes, 0)

        for (let index = 0; index < frames.spans.length; index += 2) {
            const start = frames.spans[index]
            const end = frames.spans[index + 1]

            if (companion >= 0 && companion < start) {
                companion = AltiumSchematicFractionInput.#companion(
                    bytes,
                    start
                )
            }
            if (companion < 0) break
            if (companion >= end) continue

            const text = AltiumSchematicFractionInput.#decode(bytes, start, end)
            const joined = AltiumSchematicFractionRecordText.join(text)
            if (joined === text) continue

            rewritten ||= bytes.slice()
            AltiumSchematicFractionInput.#encode(joined, rewritten, start)
            records.set(index / 2, text)
        }

        return {
            bytes: rewritten,
            count: frames.spans.length / 2,
            frames: frames.count,
            records
        }
    }

    /**
     * Divides a stream into its frames by the rules of the historical
     * parser: a length, a zero byte, a type and the payload, where the
     * payload of a record frame is its text and a closing zero byte.
     * @param {Uint8Array} bytes Stream bytes.
     * @returns {{ spans: number[], count: number } | null} Start and end of the text of every record that the parser counts, and the number of records and other frames; null for a stream that does not divide into frames.
     */
    static #frames(bytes) {
        const spans = []
        let others = 0
        let offset = 0

        while (offset < bytes.length) {
            if (offset + 4 > bytes.length) return null

            const length = bytes[offset] | (bytes[offset + 1] << 8)
            const start = offset + 4
            const end = start + length
            if (!length || bytes[offset + 2] !== 0 || end > bytes.length) {
                return null
            }

            if (bytes[offset + 3] !== 0) {
                others += 1
            } else {
                if (bytes[end - 1] !== 0) return null
                // The parser skips a record frame without text.
                if (!AltiumSchematicFractionInput.#isBlank(bytes, start, end)) {
                    spans.push(start, end - 1)
                }
            }

            offset = end
        }

        const count = spans.length / 2 + others

        return count ? { spans, count } : null
    }

    /**
     * Tells whether the text of a record frame is nothing but space.
     * @param {Uint8Array} bytes Stream bytes.
     * @param {number} start Start of the payload.
     * @param {number} end End of the payload with its closing zero byte.
     * @returns {boolean} Whether the frame holds no text.
     */
    static #isBlank(bytes, start, end) {
        for (let index = start; index < end - 1; index += 1) {
            const byte = bytes[index]
            // Tab, line feed, vertical tab, form feed, carriage return,
            // space and no-break space are the space a text trims.
            if (!((byte >= 9 && byte <= 13) || byte === 32 || byte === 160)) {
                return false
            }
        }

        return true
    }

    /**
     * Joins the companions in a stream that reads as text. The historical
     * parser finds its records in runs of printable bytes and starts a
     * record at each record field. The copy is kept only when the parser
     * finds the same number of records in it.
     * @param {Uint8Array} bytes Stream or file bytes.
     * @returns {{ bytes: Uint8Array | null, count: number, records: Map<number, string> }} Rewritten bytes or null when nothing joins, number of records, and original text of every rewritten record by its index.
     */
    static #text(bytes) {
        const before = AsciiRecordParser.parse(
            AltiumSchematicFractionInput.#buffer(bytes)
        )
        const unchanged = {
            bytes: null,
            count: before.length,
            records: new Map()
        }
        let rewritten = null
        let companion = AltiumSchematicFractionInput.#companion(bytes, 0)

        while (companion >= 0) {
            let start = companion
            let end = companion

            while (
                start > 0 &&
                AltiumSchematicFractionInput.#isPrintable(bytes[start - 1])
            ) {
                start -= 1
            }
            while (
                end < bytes.length &&
                AltiumSchematicFractionInput.#isPrintable(bytes[end])
            ) {
                end += 1
            }

            const text = AltiumSchematicFractionInput.#decode(bytes, start, end)
            const joined = text
                .split(RECORD_START)
                .map((record) => AltiumSchematicFractionRecordText.join(record))
                .join('')

            if (joined !== text) {
                rewritten ||= bytes.slice()
                AltiumSchematicFractionInput.#encode(joined, rewritten, start)
            }

            companion = AltiumSchematicFractionInput.#companion(bytes, end)
        }

        if (!rewritten) return unchanged

        const after = AsciiRecordParser.parse(rewritten.buffer)
        if (after.length !== before.length) return unchanged

        const records = new Map()

        // A record may gather its fields from several places of the text.
        // The copy counts only when every record reads as its original
        // with the companions joined.
        for (const [index, record] of before.entries()) {
            if (record.raw === after[index].raw) continue
            if (
                !AltiumSchematicFractionInput.#matches(
                    after[index].fields,
                    AltiumSchematicFractionCompanions.merge(record.fields)
                )
            ) {
                return unchanged
            }

            records.set(index, record.raw)
        }

        return records.size
            ? { bytes: rewritten, count: before.length, records }
            : unchanged
    }

    /**
     * Tells whether a byte continues a run of record text.
     * @param {number} byte Byte value.
     * @returns {boolean} Whether the byte is printable.
     */
    static #isPrintable(byte) {
        return (
            byte === 9 ||
            byte === 10 ||
            byte === 13 ||
            (byte >= 32 && byte <= 126) ||
            byte >= 128
        )
    }

    /**
     * Finds the next name ending of a fraction companion in any spelling.
     * @param {Uint8Array} bytes Stream or file bytes.
     * @param {number} from Offset to search from.
     * @returns {number} Offset of the ending, or -1.
     */
    static #companion(bytes, from) {
        let index = bytes.indexOf(UNDERSCORE, from)

        while (index >= 0) {
            // Setting bit five folds an ASCII letter to lower case.
            if (
                (bytes[index + 1] | 0x20) === 0x66 &&
                (bytes[index + 2] | 0x20) === 0x72 &&
                (bytes[index + 3] | 0x20) === 0x61 &&
                (bytes[index + 4] | 0x20) === 0x63
            ) {
                return index
            }

            index = bytes.indexOf(UNDERSCORE, index + 1)
        }

        return -1
    }

    /**
     * Reads bytes as text with one character per byte.
     * @param {Uint8Array} bytes Source bytes.
     * @param {number} start Start offset.
     * @param {number} end End offset.
     * @returns {string} Byte-preserving text.
     */
    static #decode(bytes, start, end) {
        let text = ''

        for (let index = start; index < end; index += CHUNK) {
            text += String.fromCharCode(
                ...bytes.subarray(index, Math.min(index + CHUNK, end))
            )
        }

        return text
    }

    /**
     * Writes text with one character per byte.
     * @param {string} text Byte-preserving text.
     * @param {Uint8Array} bytes Target bytes.
     * @param {number} start Start offset.
     * @returns {void}
     */
    static #encode(text, bytes, start) {
        for (let index = 0; index < text.length; index += 1) {
            bytes[start + index] = text.charCodeAt(index)
        }
    }

    /**
     * Returns the bytes as a buffer of their own.
     * @param {Uint8Array} bytes Source bytes.
     * @returns {ArrayBuffer} Buffer that holds exactly the bytes.
     */
    static #buffer(bytes) {
        return bytes.byteOffset === 0 &&
            bytes.byteLength === bytes.buffer.byteLength
            ? bytes.buffer
            : bytes.buffer.slice(
                  bytes.byteOffset,
                  bytes.byteOffset + bytes.byteLength
              )
    }

    /**
     * Gives the ownership rows the fields of the document back and checks
     * on the way that the parser read every rewritten record as the
     * original record with its companions joined.
     * @param {Record<string, any>} native Native document parsed from the joined copy.
     * @param {{ count: number, records: Map<number, string>, streams: Map<string, Uint8Array> }} plan Joined copy.
     * @returns {boolean} Whether the document read record for record like the original.
     */
    static #restore(native, plan) {
        const rows = native?.schematic?.ownership?.records
        if (!Array.isArray(rows) || rows.length !== plan.count) return false

        for (const [index, text] of plan.records) {
            const fields = rows[index]?.fields
            const original = AsciiRecordParser.parseRecord(text).fields
            if (
                rows[index]?.recordIndex !== index ||
                !AltiumSchematicFractionInput.#matches(
                    fields,
                    AltiumSchematicFractionCompanions.merge(original)
                )
            ) {
                return false
            }

            // Every view of a row shares its fields, so they change in place.
            for (const key of Object.keys(fields)) delete fields[key]
            for (const [key, value] of Object.entries(original)) {
                fields[key] = Array.isArray(value) ? [...value] : value
            }
        }

        AltiumSchematicFractionInput.#restoreChecksums(native, plan.streams)

        return true
    }

    /**
     * Gives the stream inventory the checksums of the original streams
     * back.
     * @param {Record<string, any>} native Native document parsed from the joined copy.
     * @param {Map<string, Uint8Array>} streams Original bytes of every rewritten stream by its path.
     * @returns {void}
     */
    static #restoreChecksums(native, streams) {
        for (const row of native.schematic.nativeStreams?.streams || []) {
            const bytes = streams.get(row?.sourceStream)
            if (!bytes || !row.checksum) continue

            row.checksum = NativeStreamInventoryBuilder.buildFromStreams(
                new Map([[row.sourceStream, bytes]])
            ).streams[0].checksum
        }
    }

    /**
     * Compares the fields that the parser read with the fields it had to
     * read.
     * @param {Record<string, string | string[]> | undefined} actual Fields of an ownership row.
     * @param {Record<string, string | string[]>} expected Original fields with their companions joined.
     * @returns {boolean} Whether both hold the same fields in the same order.
     */
    static #matches(actual, expected) {
        if (!actual || typeof actual !== 'object') return false

        const keys = Object.keys(expected)
        const actualKeys = Object.keys(actual)

        return (
            keys.length === actualKeys.length &&
            keys.every(
                (key, index) =>
                    key === actualKeys[index] &&
                    AltiumSchematicFractionInput.#equals(
                        actual[key],
                        expected[key]
                    )
            )
        )
    }

    /**
     * Compares two field values. A joined number may be written with an
     * exponent where its decimal text does not fit, so two texts of one
     * number are equal.
     * @param {string | string[]} actual Value the parser read.
     * @param {string | string[]} expected Value it had to read.
     * @returns {boolean} Whether the values are equal.
     */
    static #equals(actual, expected) {
        if (actual === expected) return true
        if (Array.isArray(actual) || Array.isArray(expected)) {
            return (
                Array.isArray(actual) &&
                Array.isArray(expected) &&
                actual.length === expected.length &&
                actual.every((value, index) => value === expected[index])
            )
        }

        return (
            typeof actual === 'string' &&
            typeof expected === 'string' &&
            actual !== '' &&
            expected !== '' &&
            Number(actual) === Number(expected)
        )
    }
}

Object.freeze(AltiumSchematicFractionInput.prototype)
Object.freeze(AltiumSchematicFractionInput)
