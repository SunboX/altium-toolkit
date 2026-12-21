// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PrintableTextDecoder } from '../core/altium/PrintableTextDecoder.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'

const RECORD_START = /(?=\|(?:HEADER|RECORD|UNICODE|SELECTION|KIND)=)/gu
const RECORD_MARKER = /(?:^|\|)(?:HEADER|RECORD|UNICODE|SELECTION|KIND)=/u
const SCHEMATIC_HEADER = /^HEADER=Schematic Document$/iu
// A record opens with a separator and has at least two more.
const MIN_SEPARATORS = 3

/**
 * Finds the texts of records in the printable runs of a file or a stream,
 * by the rules of the historical record parser.
 */
export class AltiumRecordTexts {
    /**
     * Reads the text of every record. Fields that stand alone in front of a
     * record belong to it.
     * @param {ArrayBuffer} arrayBuffer File or stream bytes.
     * @returns {string[]} Record texts with one character per byte.
     */
    static read(arrayBuffer) {
        const texts = []
        let leading = ''

        for (const run of PrintableTextDecoder.extractRunBytes(arrayBuffer)) {
            for (const part of AltiumByteText.read(run).split(RECORD_START)) {
                const text = part.trim()

                if (!AltiumRecordTexts.#hasFields(text)) {
                    if (AltiumRecordTexts.#isFragment(text)) leading += text
                    continue
                }

                const sheetFields = AltiumRecordTexts.#headerFields(text)

                if (sheetFields) {
                    leading += sheetFields
                } else if (RECORD_MARKER.test(text)) {
                    texts.push(leading + text)
                    leading = ''
                } else {
                    leading += text
                }
            }
        }

        if (leading) texts.push(leading)

        return texts
    }

    /**
     * Tells whether a text has the separators and a value of a record.
     * @param {string} text Trimmed part of a printable run.
     * @returns {boolean}
     */
    static #hasFields(text) {
        if (!text.startsWith('|') || !text.includes('=')) return false

        let separators = 1
        let index = text.indexOf('|', 1)

        while (index !== -1 && separators < MIN_SEPARATORS) {
            separators += 1
            index = text.indexOf('|', index + 1)
        }

        return separators === MIN_SEPARATORS
    }

    /**
     * Tells whether a short text holds nothing but fields without the
     * marker of a record, so that they belong to the next one.
     * @param {string} text Trimmed part of a printable run.
     * @returns {boolean}
     */
    static #isFragment(text) {
        return (
            text.startsWith('|') &&
            text.includes('=') &&
            !RECORD_MARKER.test(text) &&
            text
                .split('|')
                .filter(Boolean)
                .every((segment) => segment.indexOf('=') > 0)
        )
    }

    /**
     * Returns the fields that follow the header of a schematic. They belong
     * to its first record.
     * @param {string} text Trimmed part of a printable run.
     * @returns {string} Fields, or an empty string for any other text.
     */
    static #headerFields(text) {
        if (!text.startsWith('|HEADER=')) return ''

        const [header, ...fields] = text.split('|').filter(Boolean)

        return fields.length && SCHEMATIC_HEADER.test(header)
            ? '|' + fields.join('|')
            : ''
    }
}

Object.freeze(AltiumRecordTexts.prototype)
Object.freeze(AltiumRecordTexts)
