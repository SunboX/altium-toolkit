// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicSheetFormat } from '../src/convergence/AltiumSchematicSheetFormat.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Sheets = SchematicStandardSheetTestFactory

/**
 * Reads the size of the format that the given fields name.
 * @param {Record<string, string | string[]>} fields Fields of a sheet record.
 * @returns {(string | number)[] | null} Name, width and height, or null.
 */
function size(fields) {
    const format = AltiumSchematicSheetFormat.ofFields(fields)

    return format ? [format.paperSize, format.width, format.height] : null
}

/**
 * Reads the frame of the format that the given fields name.
 * @param {Record<string, string | string[]>} fields Fields of a sheet record.
 * @returns {number[]} Margin, columns and rows.
 */
function frame(fields) {
    const { marginWidth, xZones, yZones } =
        AltiumSchematicSheetFormat.ofFields(fields)

    return [marginWidth, xZones, yZones]
}

/**
 * Verifies every stored number names its format, lying and standing.
 */
test('sheet format knows the size of every standard format', () => {
    assert.equal(Sheets.formats.length, 18)

    for (const { style, paperSize, width, height } of Sheets.formats) {
        const SheetStyle = String(style)

        assert.deepEqual(size({ SheetStyle }), [paperSize, width, height])
        assert.deepEqual(size({ SheetStyle, WorkspaceOrientation: '0' }), [
            paperSize,
            width,
            height
        ])
        assert.deepEqual(size({ SheetStyle, WorkspaceOrientation: '1' }), [
            paperSize,
            height,
            width
        ])
    }
})

/**
 * Verifies the stored custom size does not count unless the sheet asks for
 * it, and that a record without a format number means the first format.
 */
test('sheet format ignores the custom size of a standard sheet', () => {
    const stored = { CustomX: '1500', CustomY: '950', CustomXZones: '6' }

    assert.deepEqual(size({ ...stored }), ['A4', 1150, 760])
    for (const UseCustomSheet of ['F', 'FALSE', '']) {
        assert.deepEqual(size({ ...stored, UseCustomSheet }), ['A4', 1150, 760])
    }
    for (const UseCustomSheet of ['T', 't', 'TRUE']) {
        assert.equal(size({ ...stored, UseCustomSheet }), null)
        assert.equal(size({ ...stored, UseCustomSheet, SheetStyle: '1' }), null)
    }
})

/**
 * Verifies field names count under any spelling.
 */
test('sheet format reads its fields under any spelling', () => {
    assert.deepEqual(size({ SHEETSTYLE: '2', WORKSPACEORIENTATION: '1' }), [
        'A2',
        1570,
        2230
    ])
    assert.deepEqual(size({ sheetstyle: '1' }), ['A3', 1550, 1110])
    assert.equal(size({ SHEETSTYLE: '1', USECUSTOMSHEET: 'T' }), null)
})

/**
 * Verifies a number outside the list names no format, and that nothing is
 * known about a sheet without fields.
 */
test('sheet format leaves unknown formats alone', () => {
    for (const SheetStyle of ['18', '-1', '1.5', 'A3']) {
        assert.equal(size({ SheetStyle }), null)
    }
    assert.equal(size(undefined), null)
})

/**
 * Verifies the frames measured on exported sheets, and the plain frame of
 * the formats that have not been measured. Zones turn with the sheet, and
 * the margin is the same on every side.
 */
test('sheet format counts the zones and the margin of its frame', () => {
    assert.deepEqual(frame({ SheetStyle: '0' }), [20, 4, 4])
    assert.deepEqual(frame({ SheetStyle: '1' }), [20, 8, 4])
    assert.deepEqual(frame({ SheetStyle: '2' }), [30, 8, 4])
    assert.deepEqual(
        frame({ SheetStyle: '1', WorkspaceOrientation: '1' }),
        [20, 4, 8]
    )

    for (const { style } of Sheets.formats.slice(3)) {
        assert.deepEqual(frame({ SheetStyle: String(style) }), [20, 4, 4])
    }
})

/**
 * Verifies the sheet record is found among the ownership rows of a model,
 * whether or not its row repeats the record type.
 */
test('sheet format finds the sheet record of a schematic', () => {
    const header = { fields: { HEADER: 'Schematic Document' } }
    const wire = { recordType: '27', fields: { RECORD: '27', SheetStyle: '2' } }

    for (const row of [
        { recordType: '31', fields: { SheetStyle: '1' } },
        { recordType: 31, fields: { SheetStyle: '1' } },
        { fields: { RECORD: '31', SheetStyle: '1' } },
        { fields: { record: '31', SHEETSTYLE: '1' } }
    ]) {
        assert.equal(
            AltiumSchematicSheetFormat.ofSchematic({
                ownership: { records: [header, wire, row] }
            }).paperSize,
            'A3'
        )
    }

    for (const schematic of [
        undefined,
        {},
        { ownership: {} },
        { ownership: { records: { 31: {} } } },
        { ownership: { records: [header, wire] } },
        { ownership: { records: [{ recordType: '31' }] } }
    ]) {
        assert.equal(AltiumSchematicSheetFormat.ofSchematic(schematic), null)
    }
})
