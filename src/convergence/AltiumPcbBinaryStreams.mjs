// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumByteText } from './AltiumByteText.mjs'

/**
 * Frames records the way the streams of a binary board hold them.
 */
export class AltiumPcbBinaryStreams {
    /**
     * Joins blocks of bytes.
     * @param {Uint8Array[]} blocks Blocks in their order.
     * @returns {Uint8Array}
     */
    static join(blocks) {
        const bytes = new Uint8Array(
            blocks.reduce((size, block) => size + block.length, 0)
        )
        let offset = 0
        for (const block of blocks) {
            bytes.set(block, offset)
            offset += block.length
        }

        return bytes
    }

    /**
     * Writes an unsigned number into four bytes.
     * @param {number} value Number to write.
     * @returns {Uint8Array}
     */
    static uint32(value) {
        const bytes = new Uint8Array(4)
        new DataView(bytes.buffer).setUint32(0, value, true)

        return bytes
    }

    /**
     * Puts the length of a block in front of it.
     * @param {Uint8Array} block Block to frame.
     * @returns {Uint8Array}
     */
    static block(block) {
        return AltiumPcbBinaryStreams.join([
            AltiumPcbBinaryStreams.uint32(block.length),
            block
        ])
    }

    /**
     * Frames a record of fields that ends with a zero byte.
     * @param {string[]} parts Texts of the form name=value, with one character per byte.
     * @returns {Uint8Array}
     */
    static fields(parts) {
        return AltiumPcbBinaryStreams.block(
            AltiumByteText.bytes('|' + parts.join('|') + '\0')
        )
    }

    /**
     * Frames a drawn object.
     * @param {number} objectId Number of the kind of object.
     * @param {Uint8Array[]} blocks Blocks of the object without their lengths.
     * @returns {Uint8Array}
     */
    static object(objectId, blocks) {
        return AltiumPcbBinaryStreams.join([
            Uint8Array.of(objectId),
            ...blocks.map((block) => AltiumPcbBinaryStreams.block(block))
        ])
    }

    /**
     * Adds a storage with its number of records. A storage without records
     * is left out.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {string} storage Storage name.
     * @param {Uint8Array[]} records Framed records.
     * @returns {void}
     */
    static add(streams, storage, records) {
        if (!records.length) return

        streams.set(
            storage + '/Header',
            AltiumPcbBinaryStreams.uint32(records.length)
        )
        streams.set(storage + '/Data', AltiumPcbBinaryStreams.join(records))
    }
}

Object.freeze(AltiumPcbBinaryStreams.prototype)
Object.freeze(AltiumPcbBinaryStreams)
