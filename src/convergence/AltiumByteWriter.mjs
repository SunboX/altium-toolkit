// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumLibraryText } from './AltiumLibraryText.mjs'

/** Steps in one mil of the coordinates of a board. */
const STEPS_PER_MIL = 10000

/**
 * Collects the bytes of one stream. Numbers are little-endian.
 */
export class AltiumByteWriter {
    #parts = []
    #length = 0

    /**
     * Appends bytes as they are.
     * @param {Uint8Array} bytes Bytes to append.
     * @returns {this}
     */
    bytes(bytes) {
        this.#parts.push(bytes)
        this.#length += bytes.length
        return this
    }

    /**
     * Appends the same byte several times.
     * @param {number} count Number of bytes.
     * @param {number} [value] Value of each byte.
     * @returns {this}
     */
    fill(count, value = 0) {
        return this.bytes(new Uint8Array(count).fill(value))
    }

    /**
     * Appends single bytes.
     * @param {...number} values Values from 0 to 255.
     * @returns {this}
     */
    u8(...values) {
        return this.bytes(Uint8Array.from(values))
    }

    /**
     * Appends a signed 16-bit number.
     * @param {number} value Number to append.
     * @returns {this}
     */
    i16(value) {
        return this.#number(2, (view) => view.setInt16(0, value, true))
    }

    /**
     * Appends a signed 32-bit number.
     * @param {number} value Number to append.
     * @returns {this}
     */
    i32(value) {
        return this.#number(4, (view) => view.setInt32(0, value, true))
    }

    /**
     * Appends an unsigned 32-bit number.
     * @param {number} value Number to append.
     * @returns {this}
     */
    u32(value) {
        return this.#number(4, (view) => view.setUint32(0, value, true))
    }

    /**
     * Appends a 64-bit floating point number.
     * @param {number} value Number to append.
     * @returns {this}
     */
    f64(value) {
        return this.#number(8, (view) => view.setFloat64(0, value, true))
    }

    /**
     * Appends a length in the steps of a board.
     * @param {number} value Length in mil.
     * @returns {this}
     */
    mil(value) {
        return this.i32(Math.round((Number(value) || 0) * STEPS_PER_MIL))
    }

    /**
     * Appends bytes after their count.
     * @param {Uint8Array} [bytes] Bytes to append.
     * @returns {this}
     */
    block(bytes = new Uint8Array(0)) {
        return this.u32(bytes.length).bytes(bytes)
    }

    /**
     * Appends a text of up to 255 bytes after its length in one byte.
     * @param {unknown} text Text to append.
     * @returns {this}
     */
    shortText(text) {
        const bytes = AltiumLibraryText.bytes(text).subarray(0, 0xff)
        return this.u8(bytes.length).bytes(bytes)
    }

    /**
     * Appends a block that holds one short text.
     * @param {unknown} text Text to append.
     * @returns {this}
     */
    textBlock(text) {
        return this.block(new AltiumByteWriter().shortText(text).toBytes())
    }

    /**
     * Appends a block that holds one record of the form `|KEY=value`.
     * @param {Record<string, unknown>} fields Fields in their order.
     * @returns {this}
     */
    recordBlock(fields) {
        const record = AltiumLibraryText.record(fields)
        return this.block(new AltiumByteWriter().bytes(record).u8(0).toBytes())
    }

    /**
     * Returns everything that was appended.
     * @returns {Uint8Array}
     */
    toBytes() {
        const bytes = new Uint8Array(this.#length)
        let offset = 0
        for (const part of this.#parts) {
            bytes.set(part, offset)
            offset += part.length
        }
        return bytes
    }

    /**
     * Appends one number.
     * @param {number} size Bytes of the number.
     * @param {(view: DataView) => void} write Writes the number.
     * @returns {this}
     */
    #number(size, write) {
        const bytes = new Uint8Array(size)
        write(new DataView(bytes.buffer))
        return this.bytes(bytes)
    }
}

Object.freeze(AltiumByteWriter.prototype)
Object.freeze(AltiumByteWriter)
