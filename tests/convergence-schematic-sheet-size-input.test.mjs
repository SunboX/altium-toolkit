// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicSheetSizeInput } from '../src/convergence/AltiumSchematicSheetSizeInput.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'
import { OleCompoundDocument } from '../src/core/ole/OleCompoundDocument.mjs'
import { ScatteredOleTestFactory } from './core/ScatteredOleTestFactory.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Sheets = SchematicStandardSheetTestFactory
const Streams = SchematicNativeStreamTestFactory
const FILE_NAME = 'stated-sheet.SchDoc'
const WIRE =
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
    '|X1=270|Y1=245|X2=330|Y2=245'
// A standing sheet of the second format in the middle of its other fields.
const SHEET = Sheets.record('|SheetStyle=1|WorkspaceOrientation=1|BorderOn=T')
// A custom sheet that names a format and a template of another size, and one
// that stores the decimals of its size in fields of their own.
const CUSTOM_SHEET = Sheets.record(
    '|SheetStyle=1|TemplateFileName=FRAME_A3.SchDot|UseCustomSheet=T|BorderOn=T'
)
const FRACTION_SHEET = Sheets.record(
    '|UseCustomSheet=T',
    '|CustomX=1600|CustomX_Frac=39370|CustomY=1118|CustomY_Frac=11024'
)
// The fields of such records that describe the size and the frame.
const SIZE_FIELDS = [
    'SheetStyle',
    'WorkspaceOrientation',
    'UseCustomSheet',
    'CustomX',
    'CustomX_Frac',
    'CustomY',
    'CustomY_Frac',
    'CustomXZones',
    'CustomYZones',
    'CustomMarginWidth'
]

/**
 * Builds one fake schematic container around the given records.
 * @param {...string} records Record texts after the header.
 * @returns {ArrayBuffer}
 */
function container(...records) {
    return Streams.document({ FileHeader: [Streams.streamHeader, ...records] })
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
 * Reads the fields of one record text.
 * @param {string} text Record text.
 * @returns {Record<string, string | string[]>}
 */
function fieldsOf(text) {
    return AsciiRecordParser.parseRecord(text).fields
}

/**
 * Reads the fields the historical parser finds in the sheet record.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, string | string[]>}
 */
function sheetFields(buffer) {
    return {
        ...historical(buffer).schematic.ownership.records.find(
            (row) => row.recordType === '31'
        ).fields
    }
}

/**
 * Verifies a document whose record does not describe its sheet reaches the
 * parser as the very buffer it came in, so its model cannot differ from the
 * model of the historical reading: custom sheets without a size, an unknown
 * format, schematics without a sheet, containers without a readable record
 * stream, and documents of other kinds.
 */
test('sheet size input hands a document of unknown sheet size to the parser as it is', () => {
    const unsized = Sheets.record('|SheetStyle=1|UseCustomSheet=T', '')
    const sealed = { frameType: 3, bytes: new Uint8Array([1, 2, 3]) }

    for (const [fileName, buffer] of [
        [FILE_NAME, container(unsized, WIRE)],
        [FILE_NAME, container(Sheets.record('|SheetStyle=18'), WIRE)],
        [FILE_NAME, container(WIRE)],
        [FILE_NAME, container(sealed)],
        [FILE_NAME, Streams.document({ Storage: [SHEET] })],
        [FILE_NAME, Sheets.textDocument([unsized, WIRE])],
        [FILE_NAME, Sheets.textDocument([WIRE])],
        [FILE_NAME, new ArrayBuffer(0)],
        ['stated-sheet.SchLib', container(SHEET)],
        ['stated-sheet.PcbDoc', container(SHEET)],
        ['stated-sheet.PrjPcb', Sheets.textDocument([SHEET])]
    ]) {
        const native = { fileName }
        const spy = recording(() => native)

        assert.equal(
            AltiumSchematicSheetSizeInput.parse(fileName, buffer, spy.parse),
            native
        )
        assert.equal(spy.buffers.length, 1)
        assert.equal(spy.buffers[0], buffer)
    }
})

/**
 * Verifies the copy states the size of the sheet where the historical
 * parser looks for it, keeps every other field of the record in its place,
 * and leaves the bytes of the document alone.
 */
test('sheet size input states the size of the sheet in a copy', () => {
    for (const [sheet, width, height] of [
        [SHEET, 1110, 1550],
        [CUSTOM_SHEET, 1500, 950],
        [FRACTION_SHEET, 1600.3937, 1118.11024]
    ]) {
        const others = Object.fromEntries(
            Object.entries(fieldsOf(sheet)).filter(
                ([name]) => !SIZE_FIELDS.includes(name)
            )
        )

        for (const buffer of [
            container(sheet, WIRE),
            container(WIRE, Records.upperCased(sheet)),
            Sheets.textDocument([sheet, WIRE]),
            Sheets.textDocument([WIRE, sheet])
        ]) {
            const before = new Uint8Array(buffer.slice(0))
            const spy = recording(historical)
            const native = AltiumSchematicSheetSizeInput.parse(
                FILE_NAME,
                buffer,
                spy.parse
            )
            const stated = sheetFields(spy.buffers[0])

            assert.equal(spy.buffers.length, 1)
            assert.notEqual(spy.buffers[0], buffer)
            assert.deepEqual(new Uint8Array(buffer), before)
            assert.deepEqual(
                Object.fromEntries(
                    Object.entries(stated).map(([name, value]) => [
                        name.toLowerCase(),
                        value
                    ])
                ),
                Object.fromEntries(
                    Object.entries({
                        ...others,
                        CustomX: String(width),
                        CustomY: String(height)
                    }).map(([name, value]) => [name.toLowerCase(), value])
                )
            )
            assert.deepEqual(
                [
                    native.schematic.sheet.sourceWidth,
                    native.schematic.sheet.sourceHeight
                ],
                [width, height]
            )
            assert.equal(native.schematic.lines.length, 1)
        }
    }
})

/**
 * Verifies a container keeps its length and every byte outside the sheet
 * record, wherever the sectors of the record lie.
 */
test('sheet size input changes nothing but the sheet record of a container', () => {
    const frames = [Streams.streamHeader, SHEET, WIRE]
    const stream = OleCompoundDocument.fromArrayBuffer(
        Streams.document({ FileHeader: frames })
    ).getStream('FileHeader')
    const start = 4 + Streams.streamHeader.length + 1 + 4

    for (const buffer of [
        Streams.document({ FileHeader: frames }),
        ScatteredOleTestFactory.write([
            ['FileHeader', stream],
            ['Storage', new Uint8Array(300).fill(7)]
        ])
    ]) {
        const spy = recording(historical)

        AltiumSchematicSheetSizeInput.parse(FILE_NAME, buffer, spy.parse)

        const copy = OleCompoundDocument.fromArrayBuffer(
            spy.buffers[0]
        ).getStream('FileHeader')
        const text = String.fromCharCode(
            ...copy.subarray(start, start + SHEET.length)
        )

        assert.equal(spy.buffers.length, 1)
        assert.equal(spy.buffers[0].byteLength, buffer.byteLength)
        assert.equal(fieldsOf(text).CustomX, '1110')
        assert.equal(fieldsOf(text).SheetStyle, undefined)
        assert.deepEqual(
            [
                ...copy.subarray(0, start),
                ...copy.subarray(start + SHEET.length)
            ],
            [
                ...stream.subarray(0, start),
                ...stream.subarray(start + SHEET.length)
            ]
        )
        // Only bytes of the record differ in the file as well.
        assert.ok(
            new Uint8Array(buffer).filter(
                (byte, index) => byte !== new Uint8Array(spy.buffers[0])[index]
            ).length <= SHEET.length
        )
    }
})

/**
 * Verifies the sidecars that describe the document itself still describe
 * it: the ownership row of the sheet holds the fields of its record, and the
 * stream inventory holds the checksums of the streams of the document.
 */
test('sheet size input gives the sidecars of the document back', () => {
    for (const sheet of [SHEET, CUSTOM_SHEET, FRACTION_SHEET]) {
        for (const buffer of [
            container(sheet, WIRE),
            Sheets.textDocument([sheet, WIRE])
        ]) {
            const { schematic } = AltiumSchematicSheetSizeInput.parse(
                FILE_NAME,
                buffer,
                historical
            )
            const expected = historical(buffer).schematic

            assert.deepEqual(schematic.ownership, expected.ownership)
            assert.deepEqual(schematic.nativeStreams, expected.nativeStreams)
            assert.deepEqual({ ...sheetFields(buffer) }, { ...fieldsOf(sheet) })
        }
    }
})

/**
 * Verifies a container whose sheet record has no room for the size is
 * parsed as it is, while a text document makes the room it needs.
 */
test('sheet size input needs room for the size in a container', () => {
    const short = '|RECORD=31|SheetStyle=3|BorderOn=T'

    for (const [buffer, copied] of [
        [container(short, WIRE), false],
        [Sheets.textDocument([short, WIRE]), true]
    ]) {
        const spy = recording(historical)

        AltiumSchematicSheetSizeInput.parse(FILE_NAME, buffer, spy.parse)

        assert.equal(spy.buffers.length, 1)
        assert.equal(spy.buffers[0] !== buffer, copied)
    }
})

/**
 * Verifies a copy that the parser does not read as it was written is given
 * up for the document itself.
 */
test('sheet size input falls back to the document when its copy does not read like it', () => {
    const buffer = container(SHEET, WIRE)

    for (const first of [
        () => null,
        () => ({}),
        () => ({ schematic: { ownership: {} } }),
        () => ({ schematic: { ownership: { records: [] } } }),
        // The parser ignored the rewritten record.
        () => historical(buffer),
        () => {
            throw new Error('The copy does not read.')
        }
    ]) {
        const spy = recording((bytes, call) =>
            call === 1 ? first() : historical(bytes)
        )
        const native = AltiumSchematicSheetSizeInput.parse(
            FILE_NAME,
            buffer,
            spy.parse
        )

        assert.equal(spy.buffers.length, 2)
        assert.notEqual(spy.buffers[0], buffer)
        assert.equal(spy.buffers[1], buffer)
        assert.equal(native.schematic.sheet.sourceWidth, 1500)
    }
})

/**
 * Verifies a document that the parser cannot read fails with the error of
 * the document.
 */
test('sheet size input lets the error of an unreadable document through', () => {
    const buffer = container(SHEET, WIRE)

    assert.throws(
        () =>
            AltiumSchematicSheetSizeInput.parse(FILE_NAME, buffer, (bytes) => {
                throw new RangeError(
                    bytes === buffer ? 'The document does not read.' : 'Copy.'
                )
            }),
        { name: 'RangeError', message: 'The document does not read.' }
    )
})
