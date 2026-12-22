// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerIdCodec } from '../core/altium/PcbLayerIdCodec.mjs'
import { PcbRawRecordRegistry } from '../core/altium/PcbRawRecordRegistry.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'

// The type byte and the length of the block behind it.
const FRAME_SIZE = 5
const SAVED_FILL_LAYER_OFFSET = 42
// A call takes a limited number of arguments.
const CHUNK_SIZE = 4096

/**
 * Kinds of records that grew with the versions of the format. `stated` is the
 * number of bytes that hold place, size, and layers in every version. The
 * historical reader asks for more.
 */
const KINDS = new Map(
    [
        { stream: 'Vias6/Data', stated: 31 },
        {
            stream: 'Fills6/Data',
            stated: 37,
            finish: (block, size) => {
                if (size >= SAVED_FILL_LAYER_OFFSET + 4) return

                // Newer versions repeat the layer under its longer number.
                const layer = PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(
                    block[0]
                )
                new DataView(block.buffer).setUint32(
                    SAVED_FILL_LAYER_OFFSET,
                    layer ?? 0,
                    true
                )
            }
        }
    ].map((kind) => {
        const descriptor = PcbRawRecordRegistry.descriptorForPcbDocStream(
            kind.stream
        )

        return [
            descriptor.typeId,
            { ...kind, asked: descriptor.minimumPayloadByteLength }
        ]
    })
)

/**
 * Handles one via or fill that an earlier version of Altium saved. Such a
 * record ends before the fields that later versions added.
 */
export class AltiumPcbShortRecord {
    /**
     * Tells whether a record is complete for its version, but too short for
     * the historical reader.
     * @param {Uint8Array} record Record with its frame.
     * @returns {boolean}
     */
    static isShort(record) {
        const kind = KINDS.get(record[0])
        const size = record.length - FRAME_SIZE

        return Boolean(kind) && size >= kind.stated && size < kind.asked
    }

    /**
     * Extends a short record to the size that the historical reader asks for.
     * That reader takes zeros for fields without a value.
     * @param {Uint8Array} record Record with its frame.
     * @returns {Uint8Array} Extended record, or the record itself when it is long enough.
     */
    static complete(record) {
        if (!AltiumPcbShortRecord.isShort(record)) return record

        const kind = KINDS.get(record[0])
        const block = new Uint8Array(kind.asked)
        block.set(record.subarray(FRAME_SIZE))
        kind.finish?.(block, record.length - FRAME_SIZE)

        return AltiumPcbBinaryStreams.object(record[0], [block])
    }

    /**
     * Returns the end of a record that consists of framed blocks.
     * @param {Uint8Array} bytes Stream with records.
     * @param {number} offset Place of the type byte.
     * @param {number} [blocks] Number of blocks of the record.
     * @returns {number | null} Place behind the record, or null when the stream ends before.
     */
    static end(bytes, offset, blocks = 1) {
        let place = offset + 1
        for (let index = 0; index < blocks; index += 1) {
            if (place + 4 > bytes.length) return null
            place += 4 + AltiumPcbShortRecord.uint32(bytes, place)
            if (place > bytes.length) return null
        }

        return place
    }

    /**
     * Reads a number of four bytes.
     * @param {Uint8Array} bytes Bytes to read from.
     * @param {number} offset Place of the number.
     * @returns {number}
     */
    static uint32(bytes, offset) {
        return new DataView(
            bytes.buffer,
            bytes.byteOffset + offset,
            4
        ).getUint32(0, true)
    }

    /**
     * Describes a listed record by its bytes in the file.
     * @param {Record<string, any>} row Row of the extended record.
     * @param {Uint8Array} record Record of the file.
     * @param {number} offset Place of the record in the file.
     * @returns {Record<string, any>}
     */
    static sourceRow(row, record, offset) {
        let characters = ''
        for (let index = 0; index < record.length; index += CHUNK_SIZE) {
            characters += String.fromCharCode(
                ...record.subarray(index, index + CHUNK_SIZE)
            )
        }

        return {
            ...row,
            offset,
            byteLength: record.length,
            payloadByteLength:
                row.payloadByteLength === null
                    ? null
                    : record.length - FRAME_SIZE,
            rawBase64: btoa(characters)
        }
    }
}

Object.freeze(AltiumPcbShortRecord.prototype)
Object.freeze(AltiumPcbShortRecord)
