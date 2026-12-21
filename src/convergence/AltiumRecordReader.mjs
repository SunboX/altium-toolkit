// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PrintableTextDecoder } from '../core/altium/PrintableTextDecoder.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumRecordFieldView } from './AltiumRecordFieldView.mjs'
import { AltiumRecordTexts } from './AltiumRecordTexts.mjs'

const LINE_BREAKS = /[\r\n]/gu
const EXTENDED_BYTE = /[^\0-\x7f]/u
// Marks a field whose value is repeated as UTF-8 text, in the stream and
// among the fields of a record.
const UTF8_MARKER = '%UTF8%'
const UTF8_PREFIX = 'UTF8:'
// Assigning this name would replace the prototype of the fields.
const PROTOTYPE = '__proto__'

/**
 * Reads the fields of native records the way the historical record parser
 * reads them, in one pass over the text of each record.
 */
export class AltiumRecordReader {
    /**
     * Reads the records in the printable text of a file or a stream.
     * @param {ArrayBuffer} arrayBuffer File or stream bytes.
     * @returns {{ raw: string, fields: Record<string, string | string[]> }[]} Records in their order.
     */
    static read(arrayBuffer) {
        return AltiumRecordTexts.read(arrayBuffer).map((raw) =>
            AltiumRecordReader.readRecord(raw)
        )
    }

    /**
     * Reads one record. Its fields answer every spelling of their names.
     * @param {string} raw Fields separated by vertical bars, with one character per byte.
     * @returns {{ raw: string, fields: Record<string, string | string[]> }} Record text and fields.
     */
    static readRecord(raw) {
        const text = raw.replace(LINE_BREAKS, '')
        const encoded = EXTENDED_BYTE.test(text)
        const fields = {}
        const names = []
        let equals = -1
        let start = 0

        while (start < text.length) {
            const separator = text.indexOf('|', start)
            const end = separator < 0 ? text.length : separator

            if (equals < start) equals = text.indexOf('=', start)
            if (equals < 0) break
            if (equals < end) {
                AltiumRecordReader.#readField(
                    fields,
                    names,
                    AltiumRecordReader.#trimmed(text, start, equals),
                    AltiumRecordReader.#trimmed(text, equals + 1, end),
                    encoded
                )
            }

            start = end + 1
        }

        return { raw, fields: AltiumRecordFieldView.of(fields, names) }
    }

    /**
     * Stores one field. A value that is marked as UTF-8 text is stored
     * under a name of its own as well.
     * @param {Record<string, string | string[]>} fields Fields so far.
     * @param {string[]} names Names of these fields in their order.
     * @param {string} marked Field name with its optional marker.
     * @param {string} source Value with one character per byte.
     * @param {boolean} encoded Whether the record has bytes beyond ASCII.
     * @returns {void}
     */
    static #readField(fields, names, marked, source, encoded) {
        const isUtf8 = marked.startsWith(UTF8_MARKER)
        const name = isUtf8 ? marked.slice(UTF8_MARKER.length) : marked
        if (!name) return

        const value =
            encoded && EXTENDED_BYTE.test(source)
                ? PrintableTextDecoder.decodeBytes(
                      AltiumByteText.bytes(source),
                      isUtf8 ? { encoding: 'utf-8' } : {}
                  )
                : source

        if (isUtf8) {
            AltiumRecordReader.#store(fields, names, UTF8_PREFIX + name, value)
        }
        AltiumRecordReader.#store(fields, names, name, value)
    }

    /**
     * Stores one value. A name that comes again keeps all of its values.
     * @param {Record<string, string | string[]>} fields Fields so far.
     * @param {string[]} names Names of these fields in their order.
     * @param {string} name Field name.
     * @param {string} value Field value.
     * @returns {void}
     */
    static #store(fields, names, name, value) {
        if (!Object.hasOwn(fields, name)) {
            if (name === PROTOTYPE) return
            fields[name] = value
            names.push(name)
        } else if (Array.isArray(fields[name])) {
            fields[name].push(value)
        } else {
            fields[name] = [fields[name], value]
        }
    }

    /**
     * Returns one part of a record without the spaces and tabs around it.
     * Any other byte may be part of an encoded value.
     * @param {string} text Record text without line breaks.
     * @param {number} start Start of the part.
     * @param {number} end End of the part.
     * @returns {string}
     */
    static #trimmed(text, start, end) {
        let first = start
        let last = end

        while (first < last && AltiumRecordReader.#isSpace(text, first)) {
            first += 1
        }
        while (first < last && AltiumRecordReader.#isSpace(text, last - 1)) {
            last -= 1
        }

        return text.slice(first, last)
    }

    /**
     * Tells whether a character is a space or a tab.
     * @param {string} text Record text without line breaks.
     * @param {number} index Place of the character.
     * @returns {boolean}
     */
    static #isSpace(text, index) {
        const code = text.charCodeAt(index)

        return code === 0x20 || code === 0x09
    }
}

Object.freeze(AltiumRecordReader.prototype)
Object.freeze(AltiumRecordReader)
