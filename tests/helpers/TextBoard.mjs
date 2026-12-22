// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Parser } from '../../src/parser.mjs'

const BOARD =
    '|RECORD=Board|KIND0=0|VX0=0mil|VY0=0mil|KIND1=0|VX1=2000mil|VY1=0mil' +
    '|KIND2=0|VX2=2000mil|VY2=1000mil|KIND3=0|VX3=0mil|VY3=1000mil'

/**
 * Builds fake boards in the text format.
 */
export class TextBoard {
    /** Height of the fake board in mils. Native rows count Y from its top. */
    static HEIGHT = 1000

    /**
     * Parses a fake board.
     * @param {string[]} records Records behind the one of the board, with one character per byte.
     * @param {string} [separator] Characters between two records.
     * @returns {{ document: Record<string, any>, native: Record<string, any>, pcb: Record<string, any>, rows: (type: string) => Record<string, any>[] }} Canonical document, native document, native board, and canonical rows by type.
     */
    static parse(records, separator = '\r\n') {
        return TextBoard.parseText([BOARD, ...records].join(separator))
    }

    /**
     * Parses the text of a file.
     * @param {string} text File text with one character per byte.
     * @returns {{ document: Record<string, any>, native: Record<string, any>, pcb: Record<string, any>, rows: (type: string) => Record<string, any>[] }} Canonical document, native document, native board, and canonical rows by type.
     */
    static parseText(text) {
        const document = Parser.parse(
            {
                fileName: 'neutral-board.PcbDoc',
                data: Uint8Array.from(text, (character) =>
                    character.charCodeAt(0)
                ).buffer
            },
            { extensions: 'full' }
        )
        const native = document.extensions.altium.native

        return {
            document,
            native,
            pcb: native.pcb,
            rows: (type) => document.model.filter((row) => row.type === type)
        }
    }

    /**
     * Writes one record.
     * @param {string} kind Kind of the object.
     * @param {Record<string, string | number>} fields Fields by their names.
     * @returns {string}
     */
    static record(kind, fields) {
        return (
            '|RECORD=' +
            kind +
            Object.entries(fields)
                .map(([name, value]) => `|${name}=${value}`)
                .join('')
        )
    }
}
