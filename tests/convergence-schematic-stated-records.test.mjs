// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumNativeDocumentReader } from '../src/convergence/AltiumNativeDocumentReader.mjs'
import { AltiumSchematicFractionCompanions } from '../src/convergence/AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicStatedRecords } from '../src/convergence/AltiumSchematicStatedRecords.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicRandomSheetTestFactory } from './core/SchematicRandomSheetTestFactory.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Sheets = SchematicStandardSheetTestFactory
const Records = AltiumSchematicStatedRecords
const FILE_NAME = 'stated-sheet.SchDoc'

/**
 * Fake wire records: one that splits its numbers into whole fields and
 * companions with their decimals, one on the grid of whole units, and a
 * sheet entry whose only companion carries another suffix.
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
 * Reads one record text the way the historical parser reads it.
 * @param {string} text Record text.
 * @returns {{ raw: string, fields: Record<string, string | string[]> }}
 */
function record(text) {
    return AsciiRecordParser.parseRecord(text)
}

/**
 * Returns a plain copy of the fields of one record.
 * @param {{ fields: Record<string, string | string[]> }} source Record.
 * @returns {Record<string, string | string[]>}
 */
function plain(source) {
    return { ...source.fields }
}

/**
 * Writes fields as the text of one record.
 * @param {Record<string, string | string[]>} fields Record fields.
 * @returns {string}
 */
function textOf(fields) {
    return Object.entries(fields)
        .flatMap(([name, value]) =>
            [value]
                .flat()
                .map(
                    (entry) => `|${name.replace(/^UTF8:/u, '%UTF8%')}=${entry}`
                )
        )
        .join('')
}

/**
 * Lists the three forms of one sheet: as text, in the streams of a
 * container, and in streams whose sectors lie out of order.
 * @param {string[]} records Record texts.
 * @returns {ArrayBuffer[]}
 */
function forms(records) {
    return [
        SchematicRandomSheetTestFactory.text(records),
        SchematicRandomSheetTestFactory.compound(records),
        SchematicRandomSheetTestFactory.compound(records, { scattered: true })
    ]
}

/**
 * Reads a schematic with its decimals and in the size its record describes.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any>} Native document.
 */
function readStated(buffer) {
    return AltiumNativeDocumentReader.read(FILE_NAME, buffer, {
        isStated: true
    })
}

/**
 * Reads a schematic with the historical parser.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any>} Native document.
 */
function readHistorical(buffer) {
    return AltiumParser.parseArrayBufferToRendererModel(FILE_NAME, buffer)
}

/**
 * Leaves out the lists of a schematic that describe its file.
 * @param {Record<string, any>} schematic Native schematic section.
 * @returns {Record<string, any>}
 */
function drawn(schematic) {
    return { ...schematic, ownership: null, nativeStreams: null }
}

/**
 * Verifies a number that a record splits stands in one field afterwards, for
 * every spelling of its name, while the record itself stays as it is and
 * records without such numbers are passed on.
 */
test('stated records keep every number in one field', () => {
    const upperCased = SchematicOwnedRecordTestFactory.upperCased(SPLIT_WIRE)
    const records = [SPLIT_WIRE, GRID_WIRE, OTHER_SUFFIX_ENTRY, upperCased].map(
        (text, recordIndex) => ({ ...record(text), recordIndex })
    )
    const before = records.map(plain)
    const [split, grid, entry, capital] = Records.of(records)

    assert.equal(grid, records[1])
    assert.equal(entry, records[2])
    assert.deepEqual(records.map(plain), before)

    for (const [stated, stored] of [
        [split, records[0]],
        [capital, records[3]]
    ]) {
        assert.equal(stated.recordIndex, stored.recordIndex)
        assert.equal(stated.raw, stored.raw)
        assert.equal(stated.fields.X1, '270.035')
        assert.equal(stated.fields.x1, '270.035')
        assert.equal(stated.fields.Y1, '246.06299')
        assert.equal(stated.fields.X2, '330')
        assert.equal(stated.fields.Y2, '246.06299')
        assert.equal(stated.fields.X1_Frac, undefined)
        assert.equal(stated.fields.Color, '8388608')
        assert.equal(
            Object.keys(stated.fields).length,
            Object.keys(stored.fields).length - 3
        )
    }
})

/**
 * Verifies the first sheet record states the size of its sheet, whatever
 * describes it, and keeps its other fields in their order.
 */
test('stated records give the sheet the size that its record describes', () => {
    for (const [sheet, width, height] of [
        [SHEET, 1110, 1550],
        [CUSTOM_SHEET, 1500, 950],
        [FRACTION_SHEET, 1600.3937, 1118.11024],
        ['|RECORD=31|SheetStyle=3|BorderOn=T', 3150, 2230]
    ]) {
        for (const text of [
            sheet,
            SchematicOwnedRecordTestFactory.upperCased(sheet)
        ]) {
            const records = [GRID_WIRE, text, SHEET].map(record)
            const stated = Records.of(records)
            const others = Object.entries(plain(records[1])).filter(
                ([name]) =>
                    !SIZE_FIELDS.some(
                        (field) => field.toLowerCase() === name.toLowerCase()
                    )
            )

            assert.deepEqual(Object.entries(plain(stated[1])), [
                ...others,
                ['CustomX', String(width)],
                ['CustomY', String(height)]
            ])
            assert.equal(stated[0], records[0])
            // Only one sheet is drawn; a second record changes nothing.
            assert.equal(stated[2], records[2])
        }
    }
})

/**
 * Verifies a sheet record that does not tell the size of its sheet stays as
 * it is: a custom sheet without a size and a format that is not known.
 */
test('stated records leave a sheet of unknown size alone', () => {
    for (const text of [
        Sheets.record('|SheetStyle=1|UseCustomSheet=T', ''),
        Sheets.record('|SheetStyle=18')
    ]) {
        const records = [text, GRID_WIRE].map(record)
        const stated = Records.of(records)

        assert.equal(Records.sheetFields(plain(records[0])), null)
        assert.equal(stated[0], records[0])
        assert.equal(stated[1], records[1])
    }

    assert.deepEqual(Records.of([]), [])
})

/**
 * Verifies the reader draws from these fields in every form of a file, while
 * the lists that describe the file itself keep describing it: the fields of
 * its records and the check sums of its streams.
 */
test('document reader draws stated numbers and lists stored ones', () => {
    for (const [sheet, width, height] of [
        [SHEET, 1110, 1550],
        [CUSTOM_SHEET, 1500, 950],
        [FRACTION_SHEET, 1600.3937, 1118.11024]
    ]) {
        for (const buffer of forms([sheet, SPLIT_WIRE, GRID_WIRE])) {
            const bytes = new Uint8Array(buffer).slice()
            const { schematic } = readStated(buffer)
            const stored = readHistorical(buffer).schematic

            assert.deepEqual(
                schematic.lines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]),
                [
                    [270.035, 246.06299, 330, 246.06299],
                    [270, 245, 330, 245]
                ]
            )
            assert.equal(schematic.sheet.sourceWidth, width)
            assert.equal(schematic.sheet.sourceHeight, height)
            assert.deepEqual(
                schematic.ownership.records,
                stored.ownership.records
            )
            assert.deepEqual(schematic.nativeStreams, stored.nativeStreams)
            assert.deepEqual(new Uint8Array(buffer), bytes)
        }
    }
})

/**
 * Verifies random sheets read like the historical parser reads the same
 * records with every number in one field and the size stated.
 */
test('document reader reads split numbers like the historical parser reads whole ones', () => {
    const sheets = new SchematicRandomSheetTestFactory(71)
    let joined = 0

    for (let round = 0; round < 60; round += 1) {
        const stored = sheets.records()
        const sheet = stored.findIndex((text) => /\|RECORD=31\|/iu.test(text))
        const whole = stored.map((text, index) => {
            const fields = plain(record(text))
            const merged = AltiumSchematicFractionCompanions.merge(fields)
            const stated =
                (index === sheet && Records.sheetFields(merged)) || merged

            if (merged !== fields) joined += 1

            return stated === fields ? text : textOf(stated)
        })
        const wholeForms = forms(whole)

        for (const [index, buffer] of forms(stored).slice(0, 2).entries()) {
            const listed = readHistorical(buffer).schematic
            const { schematic, ...document } = readStated(buffer)
            const { schematic: expected, ...rest } = readHistorical(
                wholeForms[index]
            )

            assert.deepEqual(document, rest)
            assert.deepEqual(drawn(schematic), drawn(expected))
            assert.deepEqual(
                schematic.ownership.records,
                listed.ownership.records
            )
            assert.deepEqual(schematic.nativeStreams, listed.nativeStreams)
        }
    }

    assert.ok(joined > 100, String(joined))
})
