// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// A function call takes a limited number of arguments.
const CHUNK = 0x2000

/**
 * Turns bytes into text with one character per byte, and back.
 */
export class AltiumByteText {
    /**
     * Reads bytes as text without interpreting their encoding.
     * @param {Uint8Array} bytes Source bytes.
     * @returns {string} Text whose character codes are the byte values.
     */
    static read(bytes) {
        let text = ''

        // Passing the bytes as the argument list itself, instead of
        // spreading them, saves walking them one by one.
        for (let index = 0; index < bytes.length; index += CHUNK) {
            text += String.fromCharCode.apply(
                null,
                bytes.subarray(index, index + CHUNK)
            )
        }

        return text
    }

    /**
     * Returns the bytes that a text was read from.
     * @param {string} text Text with one character per byte.
     * @returns {Uint8Array} Byte values.
     */
    static bytes(text) {
        const bytes = new Uint8Array(text.length)

        for (let index = 0; index < text.length; index += 1) {
            bytes[index] = text.charCodeAt(index)
        }

        return bytes
    }
}

Object.freeze(AltiumByteText.prototype)
Object.freeze(AltiumByteText)
