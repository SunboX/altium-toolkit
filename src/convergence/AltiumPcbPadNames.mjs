// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PrintableTextDecoder } from '../core/altium/PrintableTextDecoder.mjs'

const PAD_OBJECT_ID = 2
// The type byte, the length of the first block, and the length of its text.
const TEXT_LENGTH_OFFSET = 5
const TEXT_OFFSET = 6
// The text length is one byte, so no name reaches beyond this many bytes.
// Base64 states three bytes in four characters.
const HEAD_BASE64_LENGTH = Math.ceil((TEXT_OFFSET + 255) / 3) * 4

/**
 * Reads the names of pads, such as `1` or `A1`. A pad record starts with a
 * block that holds nothing but this name, which the historical parser skips.
 */
export class AltiumPcbPadNames {
    /**
     * Names the decoded pads of one board or footprint after their records.
     * The records are the retained source bytes of the pads in the same order.
     * A pad whose record states an empty name gets an empty one. Pads whose
     * records are not all known keep their rows as they are, since a name on
     * the wrong pad is worse than none.
     * @param {Record<string, any>[] | undefined} pads Freshly decoded pads.
     * @param {{ family?: string, parsed?: boolean, rawBase64?: string }[] | undefined} rawRecords Retained source records.
     * @returns {void}
     */
    static apply(pads, rawRecords) {
        if (!Array.isArray(pads) || !Array.isArray(rawRecords)) return

        const records = rawRecords.filter(
            (record) => record?.family === 'pads' && record.parsed
        )
        if (records.length !== pads.length) return

        for (const [index, pad] of pads.entries()) {
            const name = AltiumPcbPadNames.read(records[index].rawBase64)
            if (name !== null) pad.name = name
        }
    }

    /**
     * Reads the name that one pad record starts with.
     * @param {string | undefined} rawBase64 Bytes of the record.
     * @returns {string | null} The name, an empty text for a pad without one, or null if the bytes are no pad record.
     */
    static read(rawBase64) {
        const head = atob(String(rawBase64 || '').slice(0, HEAD_BASE64_LENGTH))
        const bytes = Uint8Array.from(head, (character) =>
            character.charCodeAt(0)
        )
        if (bytes.length < TEXT_OFFSET || bytes[0] !== PAD_OBJECT_ID)
            return null

        const blockLength = new DataView(bytes.buffer).getUint32(1, true)
        const textLength = Math.min(bytes[TEXT_LENGTH_OFFSET], blockLength - 1)
        if (textLength < 1) return ''

        return PrintableTextDecoder.decodeBytes(
            bytes.subarray(TEXT_OFFSET, TEXT_OFFSET + textLength)
        ).trim()
    }
}

Object.freeze(AltiumPcbPadNames.prototype)
Object.freeze(AltiumPcbPadNames)
