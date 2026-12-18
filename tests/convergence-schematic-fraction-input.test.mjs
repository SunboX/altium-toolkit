// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicFractionInput } from '../src/convergence/AltiumSchematicFractionInput.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const FILE_NAME = 'joined-copy.SchDoc'

/**
 * Fake wire records: one that splits its numbers into whole fields and
 * fraction companions, one on the grid of whole units, and one whose only
 * companion carries another suffix.
 */
const SPLIT_WIRE =
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
    '|X1=270|X1_Frac=3500|Y1=246|Y1_Frac=6299|X2=330|Y2=246|Y2_Frac=6299'
const GRID_WIRE =
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
    '|X1=270|Y1=245|X2=330|Y2=245'
const OTHER_SUFFIX_ENTRY =
    '|RECORD=16|OwnerIndex=1|OwnerPartId=-1|Side=1|DistanceFromTop=3' +
    '|DistanceFromTop_Frac1=937008|Name=LANE_A'

/**
 * Builds one fake schematic container around the given records.
 * @param {...string} records Record texts after the header and the sheet.
 * @returns {ArrayBuffer}
 */
function container(...records) {
    return Streams.document({
        FileHeader: [Streams.streamHeader, Streams.sheetRecord, ...records]
    })
}

/**
 * Encodes text as the bytes of a plain text document.
 * @param {string} text Document text.
 * @returns {ArrayBuffer}
 */
function textDocument(text) {
    return new TextEncoder().encode(text).buffer
}

/**
 * Reads bytes as text with one character per byte.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {string}
 */
function byteText(buffer) {
    return String.fromCharCode(...new Uint8Array(buffer))
}

/**
 * Wraps a parser so that it records the buffers it is given.
 * @param {(buffer: ArrayBuffer, call: number) => any} parse Parser of one buffer.
 * @returns {{ parse: (buffer: ArrayBuffer) => any, buffers: ArrayBuffer[] }}
 */
function recording(parse) {
    const buffers = []

    return {
        buffers,
        parse: (buffer) => {
            buffers.push(buffer)

            return parse(buffer, buffers.length)
        }
    }
}

/**
 * Parses one buffer with the historical parser.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any>} Native document.
 */
function historical(buffer) {
    return AltiumParser.parseArrayBufferToRendererModel(FILE_NAME, buffer)
}

/**
 * Verifies a document without joinable companions reaches the parser as the
 * very buffer it came in, so its model cannot differ from the model of the
 * historical reading: a schematic on the grid, a schematic whose companions
 * carry another suffix, a text whose record gathers its fields from two
 * places, and documents of other kinds.
 */
test('fraction input hands a document without joinable companions to the parser as it is', () => {
    const gathered = textDocument(
        '|X1_Frac=50000|Color=1|LineWidth=1\r\n' +
            Streams.streamHeader +
            '\r\n' +
            GRID_WIRE +
            '\r\n'
    )

    for (const [fileName, buffer] of [
        [FILE_NAME, container(GRID_WIRE)],
        [FILE_NAME, container(OTHER_SUFFIX_ENTRY, GRID_WIRE)],
        [FILE_NAME, textDocument(GRID_WIRE + '\r\n' + GRID_WIRE + '\r\n')],
        [FILE_NAME, gathered],
        [FILE_NAME, new ArrayBuffer(0)],
        ['joined-copy.SchLib', container(SPLIT_WIRE)],
        ['joined-copy.PcbDoc', container(SPLIT_WIRE)],
        ['joined-copy.PrjPcb', textDocument(SPLIT_WIRE)]
    ]) {
        const native = { fileName }
        const spy = recording(() => native)

        assert.equal(
            AltiumSchematicFractionInput.parse(fileName, buffer, spy.parse),
            native
        )
        assert.equal(spy.buffers.length, 1)
        assert.equal(spy.buffers[0], buffer)
    }
})

/**
 * Verifies a schematic with companions is parsed once, from a copy of the
 * same length in which every number stands in one field, while the bytes
 * of the document stay as they are and the ownership rows get the fields
 * of the document back.
 */
test('fraction input parses a joined copy and leaves the bytes of the document alone', () => {
    for (const buffer of [
        container(SPLIT_WIRE, GRID_WIRE),
        textDocument(
            Streams.streamHeader +
                '\r\n' +
                SPLIT_WIRE +
                '\r\n' +
                GRID_WIRE +
                '\r\n'
        )
    ]) {
        const before = byteText(buffer)
        const spy = recording(historical)
        const native = AltiumSchematicFractionInput.parse(
            FILE_NAME,
            buffer,
            spy.parse
        )
        const [copy] = spy.buffers
        const rows = native.schematic.ownership.records

        assert.equal(spy.buffers.length, 1)
        assert.notEqual(copy, buffer)
        assert.equal(copy.byteLength, buffer.byteLength)
        assert.equal(byteText(buffer), before)
        assert.match(before, /X1_Frac=3500/u)
        assert.doesNotMatch(byteText(copy), /_Frac=/u)
        assert.match(byteText(copy), / X1=270\.035\|\|/u)
        assert.deepEqual(
            native.schematic.lines.map((line) => [
                line.x1,
                line.y1,
                line.x2,
                line.y2
            ]),
            [
                [270.035, 246.06299, 330, 246.06299],
                [270, 245, 330, 245]
            ]
        )
        assert.deepEqual(
            { ...rows.find((row) => row.fields.X1_Frac).fields },
            { ...AsciiRecordParser.parseRecord(SPLIT_WIRE).fields }
        )
    }
})

/**
 * Verifies the copy counts only when the parser read it record for record
 * like the document with its companions joined. In every other case the
 * document itself is parsed, and its result is the result.
 */
test('fraction input falls back to the document when its copy does not read like it', () => {
    const buffer = container(SPLIT_WIRE, GRID_WIRE)
    /**
     * Returns the row of the split wire.
     * @param {Record<string, any>} native Native document.
     * @returns {{ recordIndex: number, fields: Record<string, string> }}
     */
    const splitRow = (native) =>
        native.schematic.ownership.records.find(
            (row) => row.fields.X1 === '270.035'
        )
    const flaws = [
        (native) => native.schematic.ownership.records.pop(),
        (native) => {
            splitRow(native).fields.Color = '1'
        },
        (native) => {
            splitRow(native).fields.X1 = '270.03'
        },
        (native) => {
            splitRow(native).fields.X1_Frac = '3500'
        },
        (native) => {
            splitRow(native).recordIndex += 1
        },
        (native) => {
            delete native.schematic.ownership
        },
        () => {
            throw new RangeError('The copy does not read.')
        }
    ]

    for (const flaw of flaws) {
        const spy = recording((bytes, call) => {
            const native = historical(bytes)

            if (call === 1) flaw(native)

            return native
        })
        const native = AltiumSchematicFractionInput.parse(
            FILE_NAME,
            buffer,
            spy.parse
        )

        assert.equal(spy.buffers.length, 2)
        assert.notEqual(spy.buffers[0], buffer)
        assert.equal(spy.buffers[1], buffer)
        // The document was read without its decimals, as it always was.
        assert.equal(native.schematic.lines[0].x1, 270)
        assert.equal(
            native.schematic.ownership.records.find((row) => row.fields.X1_Frac)
                .fields.X1,
            '270'
        )
    }
})

/**
 * Verifies a document that the parser cannot read fails with the error of
 * the document, whether or not a copy was tried first.
 */
test('fraction input lets the error of an unreadable document through', () => {
    for (const [buffer, calls] of [
        [container(GRID_WIRE), 1],
        [container(SPLIT_WIRE), 2]
    ]) {
        const spy = recording((bytes) => {
            throw new RangeError(
                bytes === buffer ? 'The document does not read.' : 'Copy.'
            )
        })

        assert.throws(
            () =>
                AltiumSchematicFractionInput.parse(
                    FILE_NAME,
                    buffer,
                    spy.parse
                ),
            { name: 'RangeError', message: 'The document does not read.' }
        )
        assert.equal(spy.buffers.length, calls)
    }
})
