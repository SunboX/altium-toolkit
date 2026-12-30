// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSidecarRecordParser } from '../core/altium/PcbSidecarRecordParser.mjs'
import { PcbTextPrimitiveParser } from '../core/altium/PcbTextPrimitiveParser.mjs'

const ONE_RECORD = Uint8Array.of(1, 0, 0, 0)

/** Reads explicit annotation roles from framed PCB text primitives. */
export class AltiumPcbTextRecords {
    /**
     * Pairs each decoded text with its own native properties and owner. Older
     * unframed data keeps the original decoder's interpretation.
     * @param {Map<string, Uint8Array>} streams Native PCB streams.
     * @param {object} extraction Decoded primitives, records and wide strings.
     * @returns {object[] | null} Texts with authored visibility where known.
     */
    static read(streams, extraction) {
        const storage = streams.has('Texts6/Data') ? 'Texts6' : 'Texts'
        const header = streams.get(storage + '/Header')
        const bytes = streams.get(storage + '/Data')
        if (!bytes?.length || !header || header.length < 4) return null

        const count = new DataView(
            header.buffer,
            header.byteOffset,
            4
        ).getUint32(0, true)
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
        const decoded = extraction.binaryPrimitives.texts
        // The text owner indexes the physical component table, including rows
        // without footprint metadata that the display model can omit.
        const nativeOwners = PcbSidecarRecordParser.parseLengthPrefixedRecords(
            streams.get('Components6/Data'),
            'Components6/Data'
        )
        const owners = nativeOwners.length
            ? nativeOwners
            : extraction.records.filter(
                  (record) => record.sourceStream === 'Components6/Data'
              )
        const texts = []
        let offset = 0
        for (let index = 0; index < count; index++) {
            if (offset + 5 > bytes.length || bytes[offset] !== 5) return null
            const start = offset + 5
            const size = view.getUint32(offset + 1, true)
            const tail = start + size
            if (size < 64 || tail + 4 > bytes.length) return null
            const end = tail + 4 + view.getUint32(tail, true)
            if (end > bytes.length) return null

            const content = AltiumPcbTextRecords.#content(
                view,
                { start, size, tail, end },
                extraction.wideStrings?.byIndex
            )
            let text
            if (decoded.length === count) {
                text = decoded[index]
            } else {
                // Empty strings have no decoded row, and neither have texts
                // without a plain letter. Decode their bounded frames
                // individually so subsequent roles never shift owners.
                const key =
                    size >= 119 ? view.getUint32(start + 115, true) : null
                text = PcbTextPrimitiveParser.parseTextStream(
                    ONE_RECORD,
                    bytes.subarray(offset, end),
                    { wideStrings: content ? { [key]: content } : {} }
                )[0]
            }
            if (text && content) {
                text = { ...text, text: content }
                texts.push(
                    size < 123
                        ? text
                        : AltiumPcbTextRecords.#annotation(
                              text,
                              view,
                              start,
                              size,
                              owners
                          )
                )
            }
            offset = end
        }
        return offset === bytes.length ? texts : null
    }

    /**
     * Reads the characters of one text. The table of wide strings holds them
     * in full. The record itself states their number in front of them, which
     * must not pass for a character, and knows Western letters only.
     * @param {DataView} view Text stream.
     * @param {{ start: number, size: number, tail: number, end: number }} frame Place of the record in the stream.
     * @param {Record<string, string> | undefined} wideStrings Wide strings by index.
     * @returns {string}
     */
    static #content(view, { start, size, tail, end }, wideStrings) {
        const wide =
            size >= 119
                ? wideStrings?.[view.getUint32(start + 115, true)]
                : undefined
        const from = tail + 5
        const length = from <= end ? view.getUint8(from - 1) : 0
        const text =
            wide ||
            new TextDecoder('windows-1252').decode(
                new Uint8Array(
                    view.buffer,
                    view.byteOffset + from,
                    Math.max(0, Math.min(length, end - from))
                )
            )

        return text
            .replace(/\u0000/gu, '')
            .replace(/\r\n?/gu, '\n')
            .trim()
    }

    /** Resolves the text role independently of the selected stroke font. */
    static #annotation(text, view, start, size, owners) {
        const { role, isComment, isDesignator, isPlaceholder, ...result } = text
        // Letters keep this far away from an edge of their filled area that
        // they are aligned to.
        if (size >= 137) {
            result.textOffsetMil = view.getInt32(start + 133, true) / 10000
        }
        // The extended Texts6 tail distinguishes an automatic string envelope
        // from the user-sized rectangle of a text frame. The shortest records
        // with this tail end right behind it.
        if (size >= 232) {
            result.isFrame = view.getUint8(start + 230) !== 0
            result.textBorderMil = view.getUint8(start + 231)
                ? view.getInt32(start + 133, true) / 10000
                : result.marginBorderWidth
        }
        const owner = view.getUint16(start + 7, true)
        if (owner === 0xffff) return { ...result, visible: true }

        result.ownerIndex = owner
        result.componentIndex = owner
        const fields = owners[owner]?.fields
        if (view.getUint8(start + 41)) {
            result.role = 'designator'
            result.isDesignator = true
            result.visible =
                PcbSidecarRecordParser.parseBoolean(fields?.NAMEON) ?? true
        } else if (view.getUint8(start + 40)) {
            result.role = 'comment'
            result.isComment = true
            result.visible =
                PcbSidecarRecordParser.parseBoolean(fields?.COMMENTON) ??
                !fields
        } else {
            result.visible = true
        }
        if (isPlaceholder && role === result.role) result.isPlaceholder = true
        return result
    }
}
