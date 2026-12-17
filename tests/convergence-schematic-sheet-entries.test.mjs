// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicSheetEntryNormalizer } from '../src/convergence/AltiumSchematicSheetEntryNormalizer.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const OPAQUE_FRAME = { frameType: 1, bytes: new Uint8Array([0x10, 0x20, 0x30]) }

/**
 * Builds one fake sheet symbol record of 80 by 60 units.
 * @param {number} indexInSheet Drawing order of the symbol.
 * @param {number} x Left edge.
 * @param {number} y Top edge.
 * @returns {string}
 */
function sheetSymbol(indexInSheet, x, y) {
    return (
        '|RECORD=15|IndexInSheet=' +
        indexInSheet +
        '|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|XSize=80|YSize=60|Color=128|AreaColor=8454016|IsSolid=T' +
        '|UniqueID=BOX' +
        indexInSheet +
        '|SymbolType=Normal'
    )
}

/**
 * Builds one fake sheet entry record.
 * @param {number} owner Owner index of the entry.
 * @param {string} name Entry name.
 * @param {string} placement Side and distance fields.
 * @returns {string}
 */
function sheetEntry(owner, name, placement) {
    return (
        '|RECORD=16|OwnerIndex=' +
        owner +
        '|OwnerPartId=-1' +
        placement +
        '|Color=128|AreaColor=8454143|TextColor=128|TextFontID=1' +
        '|TextStyle=Full|Name=' +
        name +
        '|IOType=1|ArrowKind=Block & Triangle'
    )
}

/**
 * Builds one fake wire record.
 * @param {number} x1 Start x.
 * @param {number} y1 Start y.
 * @param {number} x2 End x.
 * @param {number} y2 End y.
 * @returns {string}
 */
function wire(x1, y1, x2, y2) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608' +
        '|LocationCount=2|X1=' +
        x1 +
        '|Y1=' +
        y1 +
        '|X2=' +
        x2 +
        '|Y2=' +
        y2
    )
}

/**
 * Parses one fake schematic through the canonical parser.
 * @param {string} fileName Fake file name.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>} Canonical document with its native model.
 */
function parseDocument(fileName, data) {
    return Parser.parse(
        { fileName, data },
        { extensions: ['altium.native-model'] }
    )
}

/**
 * Parses one fake schematic and returns its native schematic model.
 * @param {string} fileName Fake file name.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>} Native schematic model.
 */
function parseSchematic(fileName, data) {
    return parseDocument(fileName, data).extensions.altium.native.schematic
}

/**
 * Lists where the sheet entries of one schematic sit.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {[string, string, number, number][]} Name, side and point per entry.
 */
function placements(schematic) {
    return schematic.sheetEntries.map((entry) => [
        entry.name,
        entry.side,
        entry.x,
        entry.y
    ])
}

/**
 * Lists the sheet entry names of every net by the start of its first wire.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {{ from: number[], entries: string[] }[]}
 */
function netEntries(schematic) {
    return schematic.nets.map((net) => ({
        from: [net.segments[0].x1, net.segments[0].y1],
        entries: net.sheetEntries.map((entry) => entry.name)
    }))
}

/**
 * Verifies an owner index addresses the sheet symbol with that native object
 * number, even when the drawing order of another symbol carries the same
 * value.
 */
test('canonical parser places native sheet entries on the sheet symbol that owns them', () => {
    const document = parseDocument(
        'native-sheet-entries.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                sheetSymbol(3, 100, 200),
                sheetEntry(1, 'LANE_A', '|DistanceFromTop=2'),
                sheetEntry(1, 'LANE_B', '|Side=1|DistanceFromTop=4'),
                sheetSymbol(0, 300, 200),
                sheetEntry(4, 'LANE_C', '|Side=2|DistanceFromTop=3'),
                sheetEntry(4, 'LANE_D', '|Side=3|DistanceFromTop=5')
            ]
        })
    )
    const schematic = document.extensions.altium.native.schematic
    const sheetNames = new Map(
        document.model
            .filter((element) => element.type === 'schematic_sheet_symbol')
            .map((element) => [element.schematic_sheet_symbol_id, element.name])
    )

    assert.deepEqual(placements(schematic), [
        ['LANE_A', 'left', 100, 180],
        ['LANE_B', 'right', 180, 160],
        ['LANE_C', 'top', 330, 200],
        ['LANE_D', 'bottom', 350, 140]
    ])
    assert.deepEqual(
        schematic.sheetEntries.map((entry) => entry.ownerIndex),
        ['1', '1', '4', '4']
    )
    assert.deepEqual(
        document.model
            .filter((element) => element.type === 'schematic_port')
            .map((element) => [
                element.display_pin_label,
                sheetNames.get(element.schematic_sheet_symbol_id)
            ]),
        [
            ['LANE_A', 'Sheet 1'],
            ['LANE_B', 'Sheet 1'],
            ['LANE_C', 'Sheet 2'],
            ['LANE_D', 'Sheet 2']
        ]
    )
})

/**
 * Verifies a sheet entry reaches its sheet symbol when the object number of
 * that symbol equals neither its record position nor its drawing order, and
 * that an entry without an owner stays out of the sheet.
 */
test('canonical parser keeps native sheet entries behind earlier objects', () => {
    const document = parseDocument(
        'late-sheet-symbol.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                ...Streams.partRecords(1, 'A', 100),
                sheetSymbol(40, 200, 260),
                sheetEntry(10, 'LANE_E', '|DistanceFromTop=1'),
                '|RECORD=16|OwnerPartId=-1|DistanceFromTop=2|Name=LANE_FREE'
            ]
        })
    )
    const schematic = document.extensions.altium.native.schematic

    assert.deepEqual(placements(schematic), [['LANE_E', 'left', 200, 250]])
    assert.equal(
        schematic.ownership.parentsByChildKey['schematic-record-12'].parentKey,
        'schematic-record-11'
    )
})

/**
 * Verifies the fractional part of an entry distance moves the entry off the
 * grid in the mixed-case spelling of native streams and in the upper-case
 * spelling alike.
 */
test('canonical parser applies the fractional distance of native sheet entries', () => {
    const schematic = parseSchematic(
        'fractional-sheet-entries.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                sheetSymbol(40, 100, 200),
                sheetEntry(
                    1,
                    'LANE_F',
                    '|DistanceFromTop=2|DistanceFromTop_Frac1=500000'
                ),
                sheetEntry(
                    1,
                    'LANE_G',
                    '|Side=2|DistanceFromTop=1|DistanceFromTop_FRAC1=250000'
                )
            ]
        })
    )

    assert.deepEqual(placements(schematic), [
        ['LANE_F', 'left', 100, 175],
        ['LANE_G', 'top', 112.5, 200]
    ])
})

/**
 * Verifies a net lists the sheet entry that ends on its wire, and that the
 * wire at the place the entry would take on another symbol lists none.
 */
test('canonical parser lists native sheet entries on the nets of their wires', () => {
    const schematic = parseSchematic(
        'sheet-entry-nets.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                sheetSymbol(3, 100, 200),
                sheetEntry(1, 'LANE_A', '|Side=1|DistanceFromTop=2'),
                sheetSymbol(0, 300, 200),
                wire(180, 180, 240, 180),
                wire(380, 180, 440, 180)
            ]
        })
    )

    assert.deepEqual(placements(schematic), [['LANE_A', 'right', 180, 180]])
    assert.deepEqual(netEntries(schematic), [
        { from: [180, 180], entries: ['LANE_A'] },
        { from: [380, 180], entries: [] }
    ])
})

/**
 * Verifies frames without a readable record keep their object numbers, so a
 * sheet entry behind them still reaches its sheet symbol.
 */
test('canonical parser keeps sheet entry owners across frames without readable records', () => {
    const schematic = parseSchematic(
        'opaque-frames-before-sheet-symbol.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                OPAQUE_FRAME,
                OPAQUE_FRAME,
                OPAQUE_FRAME,
                sheetSymbol(40, 100, 200),
                sheetEntry(4, 'LANE_H', '|DistanceFromTop=1')
            ]
        })
    )

    assert.deepEqual(placements(schematic), [['LANE_H', 'left', 100, 190]])
})

/**
 * Verifies record sets whose owner indexes carry drawing-order values keep
 * their sheet entries as resolved before: one entry addresses a record that
 * is no sheet symbol, so the other entry must not move to the symbol whose
 * object number its owner index happens to equal.
 */
test('canonical parser keeps sheet entries that link through drawing-order values', () => {
    const schematic = parseSchematic(
        'linked-sheet-entries.SchDoc',
        [
            '|HEADER=Schematic Document',
            Streams.sheetRecord,
            '|RECORD=25|IndexInSheet=0|Location.X=20|Location.Y=20|Color=128' +
                '|FontID=1|Text=NET_A',
            sheetSymbol(1, 100, 200),
            sheetEntry(1, 'LANE_I', '|DistanceFromTop=2'),
            sheetSymbol(2, 300, 200),
            sheetEntry(2, 'LANE_J', '|DistanceFromTop=3')
        ].join('')
    )

    assert.deepEqual(placements(schematic), [
        ['LANE_I', 'left', 100, 180],
        ['LANE_J', 'left', 300, 170]
    ])
})

/**
 * Verifies the normalizer hands the same entry object to the sheet and to
 * its net, and leaves every part it does not correct untouched.
 */
test('sheet entry normalizer shares entries with their nets and unchanged document parts', () => {
    const native = AltiumParser.parseArrayBuffer(
        'shared-sheet-entries.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                sheetSymbol(40, 100, 200),
                sheetEntry(1, 'LANE_K', '|Side=1|DistanceFromTop=2'),
                wire(180, 180, 240, 180),
                wire(20, 20, 60, 20)
            ]
        })
    )
    const plain = AltiumParser.parseArrayBuffer(
        'no-sheet-entries.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                ...Streams.partRecords(1, 'A', 100)
            ]
        })
    )
    const normalized = AltiumSchematicSheetEntryNormalizer.normalize(native)
    const [idleNet, entryNet] = normalized.schematic.nets

    assert.deepEqual(native.schematic.sheetEntries, [])
    assert.deepEqual(placements(normalized.schematic), [
        ['LANE_K', 'right', 180, 180]
    ])
    assert.equal(entryNet.sheetEntries[0], normalized.schematic.sheetEntries[0])
    assert.equal(idleNet, native.schematic.nets[0])
    assert.equal(
        normalized.schematic.sheetSymbols,
        native.schematic.sheetSymbols
    )
    assert.equal(normalized.schematic.ownership, native.schematic.ownership)
    assert.equal(AltiumSchematicSheetEntryNormalizer.normalize(plain), plain)
})
