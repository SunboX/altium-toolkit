// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ProjectHierarchyReportBuilder } from '../src/legacy-parser.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory

const WIRE =
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
    '|X1=180|Y1=230|X2=240|Y2=230'
// The first sheet symbol is native object one and the second one object
// six. The drawing order of the second symbol equals the object number of
// an entry of the first one, and the third symbol owns no record.
const SHEET_RECORDS = [
    Records.sheetSymbol(1, 100, 250),
    Records.sheetName(1, 'Repeat(CHAN,1,3)', 100, 255),
    Records.sheetFileName(1, 'lane.SchDoc', 100, 185),
    Records.sheetEntry(1, 'Repeat(DATA)', 2),
    Records.sheetEntry(1, 'CLK', 4),
    Records.sheetSymbol(4, 250, 250),
    Records.sheetName(6, 'CORE', 250, 255),
    Records.sheetFileName(6, 'core.SchDoc', 250, 185),
    Records.sheetEntry(6, 'Repeat(DATA)', 2),
    Records.sheetSymbol(9, 100, 120),
    WIRE
]

/**
 * Lists the name and the child sheet file name of every sheet symbol.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {[string | undefined, string | undefined][]}
 */
function sheetNames(schematic) {
    return schematic.sheetSymbols.map((symbol) => [
        symbol.name,
        symbol.fileName
    ])
}

/**
 * Parses one fake child sheet without sheet symbols.
 * @param {string} fileName Fake file name of the child sheet.
 * @returns {Record<string, any>} Native document model.
 */
function childSheet(fileName) {
    return Records.parse(
        Records.document([Records.part(1, 'A', 100)]),
        fileName
    ).extensions.altium.native
}

/**
 * Verifies a sheet symbol takes its name and its child sheet file name from
 * the records that address it as a native object number, where the
 * historical parser only reads them from the symbol record itself.
 */
test('canonical parser names sheet symbols by the records they own', () => {
    const data = Records.document(SHEET_RECORDS)
    const schematic = Records.schematic(data)

    assert.deepEqual(sheetNames(schematic), [
        ['Repeat(CHAN,1,3)', 'lane.SchDoc'],
        ['CORE', 'core.SchDoc'],
        [undefined, undefined]
    ])
    assert.deepEqual(Object.keys(schematic.sheetSymbols[0]), [
        'x',
        'y',
        'width',
        'height',
        'name',
        'fileName',
        'color',
        'fill',
        'isSolid',
        'transparent',
        'ownerIndex',
        'uniqueId',
        'renderOrder'
    ])
    assert.equal('name' in schematic.sheetSymbols[2], false)
    assert.equal('fileName' in schematic.sheetSymbols[2], false)
    assert.deepEqual(sheetNames(Records.historicalDocument(data).schematic), [
        [undefined, undefined],
        [undefined, undefined],
        [undefined, undefined]
    ])
})

/**
 * Verifies the records that store a sheet symbol name and file name stay
 * the texts the sheet draws, so naming the symbol adds no drawn label.
 */
test('canonical parser keeps the drawn texts of named sheet symbols', () => {
    const data = Records.document(SHEET_RECORDS)
    const schematic = Records.schematic(data)

    assert.deepEqual(
        schematic.texts.map((text) => [text.recordType, text.text]),
        [
            ['32', 'Repeat(CHAN,1,3)'],
            ['33', 'lane.SchDoc'],
            ['32', 'CORE'],
            ['33', 'core.SchDoc']
        ]
    )
    assert.deepEqual(
        schematic.texts,
        Records.historicalDocument(data).schematic.texts
    )
})

/**
 * Verifies the canonical sheet symbols carry the authored name and the
 * child sheet file name, and that only a symbol without an owned name keeps
 * the numbered fallback.
 */
test('canonical parser projects sheet symbol names into the canonical model', () => {
    const sheetSymbols = Records.parse(Records.document(SHEET_RECORDS))
        .model.filter((element) => element.type === 'schematic_sheet_symbol')
        .map((element) => [element.name, element.source_file_name])

    assert.deepEqual(sheetSymbols, [
        ['Repeat(CHAN,1,3)', 'lane.SchDoc'],
        ['CORE', 'core.SchDoc'],
        ['Sheet 3', undefined]
    ])
})

/**
 * Verifies the hierarchy report links child sheets through the file names
 * that the sheet symbols own.
 */
test('hierarchy report links the child sheets of named sheet symbols', () => {
    const data = Records.document(SHEET_RECORDS)
    const children = [childSheet('lane.SchDoc'), childSheet('core.SchDoc')]
    const report = ProjectHierarchyReportBuilder.build({
        documentModels: [
            Records.parse(data, 'top.SchDoc').extensions.altium.native,
            ...children
        ]
    })
    const historicalReport = ProjectHierarchyReportBuilder.build({
        documentModels: [
            Records.historicalDocument(data, 'top.SchDoc'),
            ...children
        ]
    })

    assert.deepEqual(
        report.links.map((link) => [
            link.parentSheetFileName,
            link.childSheetFileName,
            link.symbolName,
            link.status
        ]),
        [
            ['top.SchDoc', 'core.SchDoc', 'CORE', 'resolved'],
            ['top.SchDoc', 'lane.SchDoc', 'Repeat(CHAN,1,3)', 'resolved']
        ]
    )
    assert.equal(report.summary.rootSheetCount, 1)
    assert.equal(historicalReport.summary.linkCount, 0)
    assert.equal(historicalReport.summary.rootSheetCount, 3)
})

/**
 * Verifies a sheet symbol that repeats a channel through its owned name
 * record yields the repeated channel room and the aliases of its own
 * repeated sheet entries, placed where the historical parser lists the
 * read model.
 */
test('canonical parser expands repeated channels named by an owned record', () => {
    const data = Records.document(SHEET_RECORDS)
    const schematic = Records.schematic(data)
    const { rooms, netAliases } = schematic.repeatedChannels
    const keys = Object.keys(schematic)

    assert.deepEqual(
        rooms.map((room) => [
            room.key,
            room.sheetSymbolKey,
            room.channelName,
            room.instances.map((instance) => instance.designator)
        ]),
        [
            [
                'repeated-channel-1',
                'schematic-record-2',
                'CHAN',
                ['CHAN1', 'CHAN2', 'CHAN3']
            ]
        ]
    )
    // The second symbol is no repeated channel, so its entry gets no alias.
    assert.deepEqual(
        netAliases.map((alias) => [
            alias.sheetEntryKey,
            alias.sheetSymbolKey,
            alias.baseName,
            alias.aliases
        ]),
        [
            [
                'schematic-record-5',
                'schematic-record-2',
                'DATA',
                ['CHAN1/DATA', 'CHAN2/DATA', 'CHAN3/DATA']
            ]
        ]
    )
    assert.deepEqual(
        keys.slice(keys.indexOf('ownership'), keys.indexOf('qa')),
        ['ownership', 'repeatedChannels', 'nativeStreams']
    )
    assert.equal(
        Records.historicalDocument(data).schematic.repeatedChannels,
        undefined
    )
})

/**
 * Verifies a sheet symbol that names its channel in its own record keeps
 * the repeated channel of the historical parser.
 */
test('canonical parser keeps repeated channels named by the symbol record', () => {
    const data = Records.document([
        Records.sheetSymbol(1, 100, 250) + '|Name=Repeat(CHAN,1,2)',
        Records.sheetName(1, 'Repeat(OTHER,1,4)', 100, 255),
        Records.sheetEntry(1, 'Repeat(DATA)', 2)
    ])
    const schematic = Records.schematic(data)

    assert.deepEqual(
        schematic.repeatedChannels,
        Records.historicalDocument(data).schematic.repeatedChannels
    )
    assert.equal(schematic.repeatedChannels.rooms[0].channelName, 'CHAN')
    assert.deepEqual(sheetNames(schematic), [['Repeat(CHAN,1,2)', undefined]])
})

/**
 * Verifies the sheet symbols, sheet entries and nets of a stream that
 * spells its field names in upper case resolve like the same records in
 * mixed spelling: every entry sits on the symbol that owns it and joins the
 * net of the wire that ends on it.
 */
test('canonical parser reads sheet symbol owners under any field spelling', () => {
    const schematic = Records.schematic(Records.document(SHEET_RECORDS))
    const upperCased = Records.schematic(
        Records.document(SHEET_RECORDS.map(Records.upperCased))
    )

    assert.deepEqual(
        upperCased.sheetEntries.map((entry) => [
            entry.name,
            entry.ownerIndex,
            entry.x,
            entry.y
        ]),
        [
            ['Repeat(DATA)', '1', 180, 230],
            ['CLK', '1', 180, 210],
            ['Repeat(DATA)', '6', 330, 230]
        ]
    )
    assert.deepEqual(
        upperCased.nets.map((net) =>
            net.sheetEntries.map((entry) => [entry.name, entry.x, entry.y])
        ),
        [[['Repeat(DATA)', 180, 230]]]
    )

    for (const readModel of [
        'sheetSymbols',
        'sheetEntries',
        'nets',
        'repeatedChannels'
    ]) {
        assert.deepEqual(upperCased[readModel], schematic[readModel], readModel)
    }
})
