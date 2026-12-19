// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicSheetFormat } from '../src/convergence/AltiumSchematicSheetFormat.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Sheets = SchematicStandardSheetTestFactory

/**
 * Reads the size of the sheet that the given fields describe.
 * @param {Record<string, string | string[]>} fields Fields of a sheet record.
 * @returns {(string | number)[] | null} Name, width and height, or null.
 */
function size(fields) {
    const format = AltiumSchematicSheetFormat.ofFields(fields)

    return format ? [format.paperSize, format.width, format.height] : null
}

/**
 * Reads the frame of the sheet that the given fields describe.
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
})

/**
 * Verifies a sheet that asks for its custom size has exactly that size,
 * whatever format the record names beside it, and that it stands upright
 * like a sheet of a standard format.
 */
test('sheet format reads the size of a custom sheet', () => {
    const stored = { CustomX: '1500', CustomY: '950' }

    for (const UseCustomSheet of ['T', 't', 'TRUE']) {
        for (const SheetStyle of ['', '0', '1', '18']) {
            assert.deepEqual(size({ ...stored, UseCustomSheet, SheetStyle }), [
                'Custom',
                1500,
                950
            ])
        }
    }
    assert.deepEqual(
        size({ ...stored, UseCustomSheet: 'T', WorkspaceOrientation: '1' }),
        ['Custom', 950, 1500]
    )
})

/**
 * Verifies the decimals of a custom size count whether the record stores
 * them in fields of their own or an earlier step has joined them.
 */
test('sheet format reads the decimals of a custom size', () => {
    for (const stored of [
        {
            CustomX: '1600',
            CustomX_Frac: '39370',
            CustomY: '1118',
            CustomY_Frac: '11024'
        },
        {
            CUSTOMX: '1600',
            CUSTOMX_FRAC: '39370',
            CUSTOMY: '1118',
            CUSTOMY_FRAC: '11024'
        },
        { CustomX: '1600.3937', CustomY: '1118.11024' }
    ]) {
        assert.deepEqual(size({ ...stored, UseCustomSheet: 'T' }), [
            'Custom',
            1600.3937,
            1118.11024
        ])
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
    for (const stored of [
        { USECUSTOMSHEET: 'T', CUSTOMX: '600', CUSTOMY: '400' },
        { usecustomsheet: 'T', customx: '600', customy: '400' }
    ]) {
        assert.deepEqual(size(stored), ['Custom', 600, 400])
    }
})

/**
 * Verifies a number outside the list names no format, a custom sheet needs
 * both lengths, and that nothing is known about a sheet without fields.
 */
test('sheet format leaves sheets of unknown size alone', () => {
    for (const SheetStyle of ['18', '-1', '1.5', 'A3']) {
        assert.equal(size({ SheetStyle }), null)
    }
    for (const stored of [
        {},
        { CustomX: '1500' },
        { CustomY: '950' },
        { CustomX: '1500', CustomY: '0' },
        { CustomX: '-1500', CustomY: '950' },
        { CustomX: 'wide', CustomY: '950' }
    ]) {
        assert.equal(
            size({ ...stored, UseCustomSheet: 'T', SheetStyle: '1' }),
            null
        )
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
 * Verifies a custom sheet has the frame it stores, and the plain frame in
 * place of every value it leaves out.
 */
test('sheet format reads the frame of a custom sheet', () => {
    const custom = { UseCustomSheet: 'T', CustomX: '1500', CustomY: '950' }
    const stored = {
        ...custom,
        SheetStyle: '2',
        CustomXZones: '6',
        CustomYZones: '5',
        CustomMarginWidth: '40'
    }

    assert.deepEqual(frame(stored), [40, 6, 5])
    assert.deepEqual(
        frame({ ...stored, WorkspaceOrientation: '1' }),
        [40, 5, 6]
    )
    assert.deepEqual(frame(custom), [20, 4, 4])
    assert.deepEqual(frame({ ...custom, CustomYZones: '3' }), [20, 4, 3])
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
