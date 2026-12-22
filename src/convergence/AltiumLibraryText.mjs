// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Characters of Windows-1252 from 0x80 on that differ from Latin-1. */
const WINDOWS_1252 =
    '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
    '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'

/**
 * Encodes texts the way that Altium libraries store them.
 */
export class AltiumLibraryText {
    /**
     * Encodes a text in Windows-1252. Other characters become `?`.
     * @param {unknown} text Text to encode.
     * @returns {Uint8Array}
     */
    static bytes(text) {
        return Uint8Array.from(
            [...String(text ?? '')],
            (character) =>
                Math.max(AltiumLibraryText.#code(character), 0) || 0x3f
        )
    }

    /**
     * Tells whether Windows-1252 has every character of a text.
     * @param {unknown} text Text to check.
     * @returns {boolean}
     */
    static isNarrow(text) {
        return [...String(text ?? '')].every(
            (character) => AltiumLibraryText.#code(character) > 0
        )
    }

    /**
     * Encodes a record of the form `|KEY=value`. Texts that Windows-1252 cannot
     * hold are stated in UTF-8 first, as Altium Designer does.
     * @param {Record<string, unknown>} fields Fields in their order. Fields without a value are left out.
     * @returns {Uint8Array}
     */
    static record(fields) {
        const parts = []
        for (const [key, value] of Object.entries(fields)) {
            if (value === undefined || value === null || value === '') continue
            const text = AltiumLibraryText.#fieldText(value)
            if (!AltiumLibraryText.isNarrow(text)) {
                parts.push(
                    new TextEncoder().encode(
                        '|%UTF8%' + key + '=' + text + '||'
                    )
                )
            }
            parts.push(AltiumLibraryText.bytes('|' + key + '=' + text))
        }
        const length = parts.reduce((sum, part) => sum + part.length, 0)
        const bytes = new Uint8Array(length)
        let offset = 0
        for (const part of parts) {
            bytes.set(part, offset)
            offset += part.length
        }
        return bytes
    }

    /**
     * Returns a value without the characters that end a field or a record.
     * @param {unknown} value Value of a field.
     * @returns {string}
     */
    static #fieldText(value) {
        if (typeof value === 'boolean') return value ? 'T' : 'F'
        return String(value)
            .replaceAll('|', '\u00a6')
            .replace(/[\u0000-\u001f]+/gu, ' ')
    }

    /**
     * Returns the code of a character in Windows-1252, or `-1`.
     * @param {string} character One character.
     * @returns {number}
     */
    static #code(character) {
        const code = character.codePointAt(0)
        if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) return code
        const index = WINDOWS_1252.indexOf(character)
        return index < 0 ? -1 : 0x80 + index
    }
}

Object.freeze(AltiumLibraryText.prototype)
Object.freeze(AltiumLibraryText)
