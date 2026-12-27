// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { zlibSync } from 'fflate'

import { FakePcbBoard } from './FakePcbBoard.mjs'
import { FakeTrueTypeFont } from './FakeTrueTypeFont.mjs'

const FAMILY = 'Fake Blocks'
const TOP_OVERLAY = 33
const OUTLINE = 1
const HEAD_LENGTH = 5
const UNITS_PER_MIL = 10000
// The letters of the font fill 1000 of 1150 parts of their height.
const HEIGHT = 115

/**
 * Builds fake boards whose texts use a font that comes with the board.
 */
export class FakeFontBoard {
    /** Name of the font. */
    static get FAMILY() {
        return FAMILY
    }

    /**
     * Encodes a text 115 mil high, at which the font has a size of 100.
     * @param {string} label Characters.
     * @param {{ size?: number, family?: string, kind?: number, layer?: number, isBold?: boolean, isItalic?: boolean }} [options] Bytes of the record, which grew with every version, characters in the field of the font name, kind of the font (0 has strokes, 1 has outlines), layer number, and style.
     * @returns {Buffer}
     */
    static text(
        label,
        {
            size = 252,
            family = FAMILY,
            kind = OUTLINE,
            layer = TOP_OVERLAY,
            isBold = false,
            isItalic = false
        } = {}
    ) {
        const record = FakePcbBoard.text(FakePcbBoard.NOTHING, label, { size })
        const fields = FakeFontBoard.fieldsOf(record)
        fields[0] = layer
        FakeFontBoard.writeLengths(fields, 13, 300, 400, HEIGHT)
        fields[43] = kind
        fields[44] = Number(isBold)
        fields[45] = Number(isItalic)
        fields.write(family, 46, 'utf16le')

        return record
    }

    /**
     * Returns the fields of an encoded text.
     * @param {Buffer} record Encoded text.
     * @returns {Buffer} Part of the same memory.
     */
    static fieldsOf(record) {
        return record.subarray(HEAD_LENGTH)
    }

    /**
     * Writes lengths that follow each other.
     * @param {Buffer} fields Fields of a text.
     * @param {number} place Place of the first one.
     * @param {...number} mils Lengths in mil.
     * @returns {void}
     */
    static writeLengths(fields, place, ...mils) {
        for (const [index, mil] of mils.entries()) {
            fields.writeInt32LE(mil * UNITS_PER_MIL, place + index * 4)
        }
    }

    /**
     * Parses a board with texts and their font.
     * @param {...Buffer} texts Records of the texts.
     * @returns {Record<string, any>} Native document.
     */
    static parse(...texts) {
        return FakePcbBoard.parse({
            board: {
                RECORD: 'Board',
                LAYER1NAME: 'Top Layer',
                LAYER32NAME: 'Bottom Layer',
                LAYER33NAME: 'Top Overlay',
                LAYER57NAME: 'Mechanical 1',
                ...FakePcbBoard.contour([
                    [0, 0],
                    [1000, 0],
                    [1000, 600],
                    [0, 600]
                ])
            },
            texts,
            streams: [['EmbeddedFonts6/Data', FakeFontBoard.#font()]]
        }).native
    }

    /**
     * Encodes the font that comes with the board.
     * @returns {Buffer}
     */
    static #font() {
        const name = (text) => {
            const bytes = Buffer.alloc(4 + text.length * 2)
            bytes.writeUInt32LE(text.length * 2)
            bytes.write(text, 4, 'utf16le')
            return bytes
        }
        const font = FakeTrueTypeFont.create({
            I: { advance: 250, box: [50, 0, 200, 700] },
            W: { advance: 1500, box: [60, 0, 1440, 700] }
        })

        return Buffer.concat([
            name(FAMILY),
            name(FAMILY),
            name(''),
            Buffer.from([0x0d, 0]),
            zlibSync(font)
        ])
    }
}
