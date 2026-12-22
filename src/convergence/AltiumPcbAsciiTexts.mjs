// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PrintableTextDecoder } from '../core/altium/PrintableTextDecoder.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumPcbAsciiPrimitive as Primitive } from './AltiumPcbAsciiPrimitive.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'

const TEXT = 5
const MAX_FONT_NAME_LENGTH = 31
const STROKE_FONTS = new Map([
    ['DEFAULT', 1],
    ['SANSSERIF', 2],
    ['SERIF', 3]
])
const TRUE_TYPE = 1
const CHARACTER_CODES = /^\s*\d+(?:\s*,\s*\d+)*\s*,?\s*$/u

/**
 * Turns texts of the text format into the records of a binary board. The
 * strings go into the table of wide strings, which takes every character.
 */
export class AltiumPcbAsciiTexts {
    /**
     * Writes one text.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @param {number} index Number of the string in the table of wide strings.
     * @returns {Uint8Array} Framed record.
     */
    static text(record, places, index) {
        const view = Primitive.create(record, places, 252)
        Primitive.setLengths(view, 13, [
            record.length('X'),
            record.length('Y'),
            record.length('HEIGHT')
        ])
        view.setUint16(
            25,
            STROKE_FONTS.get(record.text('FONT').toUpperCase()) ?? 0,
            true
        )
        view.setFloat64(27, record.number('ROTATION'), true)
        view.setUint8(35, Number(record.flag('MIRROR')))
        view.setInt32(36, record.length('WIDTH'), true)
        view.setUint8(40, Number(record.flag('COMMENT')))
        view.setUint8(41, Number(record.flag('DESIGNATOR')))
        view.setUint8(
            43,
            record.number('TEXTKIND', record.flag('USETTFONTS') ? TRUE_TYPE : 0)
        )
        view.setUint8(44, Number(record.flag('BOLD')))
        view.setUint8(45, Number(record.flag('ITALIC')))
        AltiumPcbAsciiTexts.#setFontName(view, record.text('FONTNAME'))
        view.setUint8(110, Number(record.flag('INVERTED')))
        view.setInt32(
            111,
            record.length(
                'TEXTBORDERMARGIN',
                record.length('INVERTEDTTTEXTBORDER')
            ),
            true
        )
        view.setUint32(115, index, true)
        view.setInt32(119, record.number('UNIONINDEX'), true)
        AltiumPcbAsciiTexts.#setFrame(view, record)
        AltiumPcbAsciiTexts.#setBarcode(view, record)

        return AltiumPcbBinaryStreams.object(TEXT, [
            Primitive.bytes(view),
            Uint8Array.of(0)
        ])
    }

    /**
     * Writes the string of a text as an entry of the table of wide strings.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {number} index Number of the string.
     * @returns {Uint8Array}
     */
    static wideString(record, index) {
        const text = AltiumPcbAsciiTexts.read(record)
        const view = new DataView(new ArrayBuffer(text.length * 2))
        for (let place = 0; place < text.length; place += 1) {
            view.setUint16(place * 2, text.charCodeAt(place), true)
        }

        return AltiumPcbBinaryStreams.join([
            AltiumPcbBinaryStreams.uint32(index),
            AltiumPcbBinaryStreams.block(Primitive.bytes(view))
        ])
    }

    /**
     * Reads the string of a text. Its character codes keep what the byte
     * text cannot state.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {string}
     */
    static read(record) {
        const codes = record.text('WIDESTRING')
        const text = CHARACTER_CODES.test(codes)
            ? codes
                  .split(',')
                  .filter((code) => code.trim())
                  .map((code) => String.fromCharCode(Number(code)))
                  .join('')
            : PrintableTextDecoder.decodeBytes(
                  AltiumByteText.bytes(record.raw('TEXT'))
              )

        return text.replace(/\r\n?/gu, '\n')
    }

    /**
     * Writes the name of the font.
     * @param {DataView} view Block of the text.
     * @param {string} source Name with one character per byte.
     * @returns {void}
     */
    static #setFontName(view, source) {
        const name = PrintableTextDecoder.decodeBytes(
            AltiumByteText.bytes(source)
        )
        const length = Math.min(name.length, MAX_FONT_NAME_LENGTH)
        for (let index = 0; index < length; index += 1) {
            view.setUint16(46 + index * 2, name.charCodeAt(index), true)
        }
    }

    /**
     * Writes the rectangle around a text and its alignment in it.
     * @param {DataView} view Block of the text.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {void}
     */
    static #setFrame(view, record) {
        view.setUint8(123, Number(record.flag('USEINVERTEDRECTANGLE')))
        Primitive.setLengths(view, 124, [
            record.length('INVRECTWIDTH'),
            record.length('INVRECTHEIGHT')
        ])
        view.setUint8(132, record.number('TTFINVERTEDTEXTJUSTIFY'))
        view.setUint8(230, Number(record.flag('MULTILINE')))
        view.setUint8(240, Number(record.flag('ADVANCESNAPPING')))
        Primitive.setLengths(view, 244, [
            record.length('JUSTIFICATIONCENETERX'),
            record.length('JUSTIFICATIONCENETERY')
        ])
    }

    /**
     * Writes how a text is drawn as a barcode.
     * @param {DataView} view Block of the text.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {void}
     */
    static #setBarcode(view, record) {
        view.setUint8(133, record.number('BARCODEKIND'))
        view.setUint8(134, record.number('BARCODERENDERMODE'))
        Primitive.setLengths(view, 135, [
            record.length('BARCODEFULLWIDTH'),
            record.length('BARCODEFULLHEIGHT'),
            record.length('BARCODEXMARGIN'),
            record.length('BARCODEYMARGIN'),
            record.length('BARCODEMINWIDTH')
        ])
        view.setUint8(155, Number(record.flag('BARCODESHOWTEXT')))
        view.setUint8(156, Number(record.flag('BARCODEINVERTED')))
    }
}

Object.freeze(AltiumPcbAsciiTexts.prototype)
Object.freeze(AltiumPcbAsciiTexts)
