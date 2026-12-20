// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AsciiRecordParser } from '../core/altium/AsciiRecordParser.mjs'
import { NativeStreamInventoryBuilder } from '../core/altium/NativeStreamInventoryBuilder.mjs'
import { SchematicStreamExtractor } from '../core/altium/SchematicStreamExtractor.mjs'
import { AltiumOleStreamLocator } from './AltiumOleStreamLocator.mjs'
import { AltiumSchematicSheetFormat } from './AltiumSchematicSheetFormat.mjs'
import { ParserInput } from './ParserInput.mjs'

// The stream of schematic records.
const RECORD_STREAM = 'FileHeader'
// What a sheet record says about the size and the frame of its sheet. The
// fields that name a format or ask for the custom size are used up once the
// size is stated, and the frame is read from the record of the document.
const SIZE_FIELDS = new Set([
    'sheetstyle',
    'workspaceorientation',
    'usecustomsheet',
    'customx',
    'customx_frac',
    'customy',
    'customy_frac',
    'customxzones',
    'customyzones',
    'custommarginwidth'
])
const CHUNK = 0x8000

/**
 * Lets the historical parser read a schematic on the sheet its record
 * describes. The parser takes every sheet for a custom one, and a custom
 * sheet for the paper its template is named after. It needs the size while
 * it reads: it drops free lines beyond the sheet, and it takes texts in the
 * lower right corner for the title block. It therefore parses a copy of the
 * document whose sheet record states the size, and nothing else about the
 * sheet, where the parser looks for it. The ownership row of the sheet gets
 * the fields of the document back afterwards.
 */
export class AltiumSchematicSheetSizeInput {
    /**
     * Parses one document. A schematic whose record describes its sheet is
     * parsed from the copy; any other document, and a schematic whose copy
     * does not read as intended, is parsed as it is.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {(buffer: ArrayBuffer) => Record<string, any>} parse Parser of the native document.
     * @returns {Record<string, any>} Native document.
     */
    static parse(fileName, arrayBuffer, parse) {
        const plan = AltiumSchematicSheetSizeInput.#plan(fileName, arrayBuffer)
        if (!plan) return parse(arrayBuffer)

        try {
            const native = parse(plan.buffer)
            if (AltiumSchematicSheetSizeInput.#restore(native, plan)) {
                return native
            }
        } catch {
            // The original decides whether the document reads at all.
        }

        return parse(arrayBuffer)
    }

    /**
     * Gives the fields that the historical parser reads from the sheet
     * record of the copy: those of the document without the fields that
     * name a format or ask for the custom size, followed by the size.
     * @param {Record<string, string | string[]>} fields Fields of the sheet record in the document.
     * @returns {Record<string, string | string[]> | null} Fields of the copy, or null when the record describes no sheet.
     */
    static statedFields(fields) {
        const format = AltiumSchematicSheetFormat.ofFields(fields)
        if (!format) return null

        return {
            ...Object.fromEntries(
                Object.entries(fields).filter(
                    ([name]) =>
                        !SIZE_FIELDS.has(
                            AltiumSchematicSheetSizeInput.#fieldName(name)
                        )
                )
            ),
            CustomX: String(format.width),
            CustomY: String(format.height)
        }
    }

    /**
     * Builds the copy of one schematic whose record describes its sheet.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ buffer: ArrayBuffer, original: string, stated: string, stream?: { path: string, bytes: Uint8Array } } | null} Copy, original and rewritten text of the sheet record, and the original record stream of a container; null when the document is parsed as it is.
     */
    static #plan(fileName, arrayBuffer) {
        if (
            ParserInput.suffix(fileName) !== 'schdoc' ||
            !(arrayBuffer instanceof ArrayBuffer)
        ) {
            return null
        }

        try {
            return SchematicStreamExtractor.isCompoundDocument(arrayBuffer)
                ? AltiumSchematicSheetSizeInput.#streamPlan(arrayBuffer)
                : AltiumSchematicSheetSizeInput.#textPlan(arrayBuffer)
        } catch {
            return null
        }
    }

    /**
     * Plans the copy of a schematic that keeps its records in a stream. The
     * rewritten record keeps its length there, so every other byte of the
     * container stays where it is.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ buffer: ArrayBuffer, original: string, stated: string, stream: { path: string, bytes: Uint8Array } } | null} Copy, or null.
     */
    static #streamPlan(arrayBuffer) {
        const located = AltiumOleStreamLocator.locate(arrayBuffer)
        const path = AltiumSchematicSheetSizeInput.#recordStream(located)
        if (path === undefined) return null

        const source = new Uint8Array(arrayBuffer)
        const ranges = located.get(path)
        const bytes = AltiumSchematicSheetSizeInput.#gather(source, ranges)
        const frame = AltiumSchematicSheetSizeInput.#sheetFrame(bytes)
        if (!frame) return null

        const stated = AltiumSchematicSheetSizeInput.#state(
            frame.text,
            frame.text.length
        )
        if (stated === null) return null

        const rewritten = bytes.slice()
        const target = source.slice()
        let position = 0

        AltiumSchematicSheetSizeInput.#encode(stated, rewritten, frame.start)
        for (let index = 0; index < ranges.length; index += 2) {
            target.set(
                rewritten.subarray(position, position + ranges[index + 1]),
                ranges[index]
            )
            position += ranges[index + 1]
        }

        return {
            buffer: target.buffer,
            original: frame.text,
            stated,
            stream: { path, bytes }
        }
    }

    /**
     * Plans the copy of a schematic that is written as plain text, where a
     * record may grow.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {{ buffer: ArrayBuffer, original: string, stated: string } | null} Copy, or null.
     */
    static #textPlan(arrayBuffer) {
        const original = AsciiRecordParser.parse(arrayBuffer).find(
            AltiumSchematicSheetFormat.isSheetRecord
        )?.raw
        const stated = original
            ? AltiumSchematicSheetSizeInput.#state(original)
            : null
        if (stated === null) return null

        const bytes = new Uint8Array(arrayBuffer)
        const text = AltiumSchematicSheetSizeInput.#decode(
            bytes,
            0,
            bytes.length
        )
        // The parser may gather a record from several places of the text.
        const start = text.indexOf(original)
        if (start < 0) return null

        const end = start + original.length
        const target = new Uint8Array(
            bytes.length - original.length + stated.length
        )

        target.set(bytes.subarray(0, start))
        AltiumSchematicSheetSizeInput.#encode(stated, target, start)
        target.set(bytes.subarray(end), start + stated.length)

        return { buffer: target.buffer, original, stated }
    }

    /**
     * Rewrites the text of a sheet record so that it states the size of the
     * sheet it describes as a custom size. The size takes the room of the
     * fields it stands for.
     * @param {string} text Fields of the record, separated by vertical bars.
     * @param {number} [length] Length that the text has to keep.
     * @returns {string | null} Rewritten text, or null for a sheet of unknown size and a record without enough room.
     */
    static #state(text, length) {
        const format = AltiumSchematicSheetFormat.ofFields(
            AsciiRecordParser.parseRecord(text).fields
        )
        if (!format) return null

        const others = text
            .split('|')
            .filter(
                (segment) =>
                    !SIZE_FIELDS.has(
                        AltiumSchematicSheetSizeInput.#fieldName(segment)
                    )
            )
            .join('|')
        const size = 'CustomX=' + format.width + '|CustomY=' + format.height
        // The record parser trims the space in front of a field name.
        const padding =
            length === undefined ? 0 : length - others.length - size.length - 1

        return padding < 0 ? null : others + '|' + ' '.repeat(padding) + size
    }

    /**
     * Reads the name of one field the way the record parser does.
     * @param {string} segment Text between two separators.
     * @returns {string} Lower-case field name, or the folded text of a segment without a value.
     */
    static #fieldName(segment) {
        return segment
            .replace(/[\r\n]/gu, '')
            .split('=', 1)[0]
            .trim()
            .toLowerCase()
    }

    /**
     * Resolves the record stream the way the historical reader does: by its
     * path, or as the only stream of that name in any storage.
     * @param {Map<string, number[]> | null} located File ranges by stream path.
     * @returns {string | undefined} Stream path, or undefined.
     */
    static #recordStream(located) {
        if (!located || located.has(RECORD_STREAM)) {
            return located ? RECORD_STREAM : undefined
        }

        const paths = [...located.keys()].filter(
            (path) => path.split('/').at(-1) === RECORD_STREAM
        )

        return paths.length === 1 ? paths[0] : undefined
    }

    /**
     * Finds the sheet record among the frames of a record stream. A frame
     * holds a length, a zero byte, a type and the payload, and the payload of
     * a record is its text and a closing zero byte.
     * @param {Uint8Array} bytes Stream bytes.
     * @returns {{ start: number, text: string } | null} Place and text of the record, or null.
     */
    static #sheetFrame(bytes) {
        let offset = 0

        while (offset + 4 < bytes.length) {
            const length = bytes[offset] | (bytes[offset + 1] << 8)
            const start = offset + 4
            const end = start + length
            if (!length || bytes[offset + 2] !== 0 || end > bytes.length) {
                return null
            }

            if (bytes[offset + 3] === 0) {
                const text = AltiumSchematicSheetSizeInput.#decode(
                    bytes,
                    start,
                    end - 1
                )
                if (
                    AltiumSchematicSheetFormat.isSheetRecord(
                        AsciiRecordParser.parseRecord(text)
                    )
                ) {
                    return { start, text }
                }
            }

            offset = end
        }

        return null
    }

    /**
     * Joins the file ranges of one stream.
     * @param {Uint8Array} source Document bytes.
     * @param {number[]} ranges File ranges as offsets followed by lengths.
     * @returns {Uint8Array} Stream bytes.
     */
    static #gather(source, ranges) {
        let length = 0
        for (let index = 1; index < ranges.length; index += 2) {
            length += ranges[index]
        }

        const bytes = new Uint8Array(length)
        let position = 0

        for (let index = 0; index < ranges.length; index += 2) {
            const end = ranges[index] + ranges[index + 1]
            bytes.set(source.subarray(ranges[index], end), position)
            position += ranges[index + 1]
        }

        return bytes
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
     * Gives the ownership row of the sheet the fields of the document back,
     * once it is sure that the parser read the record as it was rewritten.
     * @param {Record<string, any>} native Native document parsed from the copy.
     * @param {{ original: string, stated: string, stream?: { path: string, bytes: Uint8Array } }} plan Copy of the document.
     * @returns {boolean} Whether the parser read the rewritten record.
     */
    static #restore(native, plan) {
        const rows = native?.schematic?.ownership?.records
        const fields = Array.isArray(rows)
            ? rows.find(AltiumSchematicSheetFormat.isSheetRecord)?.fields
            : undefined
        const stated = AsciiRecordParser.parseRecord(plan.stated).fields

        if (
            !fields ||
            JSON.stringify(Object.entries(fields)) !==
                JSON.stringify(Object.entries(stated))
        ) {
            return false
        }

        // Every view of a row shares its fields, so they change in place.
        for (const key of Object.keys(fields)) delete fields[key]
        Object.assign(
            fields,
            AsciiRecordParser.parseRecord(plan.original).fields
        )

        if (plan.stream) {
            AltiumSchematicSheetSizeInput.#restoreChecksum(native, plan.stream)
        }

        return true
    }

    /**
     * Gives the stream inventory the checksum of the original record stream
     * back.
     * @param {Record<string, any>} native Native document parsed from the copy.
     * @param {{ path: string, bytes: Uint8Array }} stream Original record stream.
     * @returns {void}
     */
    static #restoreChecksum(native, { path, bytes }) {
        const row = native.schematic.nativeStreams?.streams?.find(
            (candidate) => candidate.sourceStream === path
        )
        if (!row?.checksum) return

        row.checksum = NativeStreamInventoryBuilder.buildFromStreams(
            new Map([[path, bytes]])
        ).streams[0].checksum
    }
}

Object.freeze(AltiumSchematicSheetSizeInput.prototype)
Object.freeze(AltiumSchematicSheetSizeInput)
