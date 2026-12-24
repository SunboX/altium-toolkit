// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumNativeDocumentReader } from '../src/convergence/AltiumNativeDocumentReader.mjs'
import { AltiumSchematicHistoricalSelection } from '../src/convergence/AltiumSchematicHistoricalSelection.mjs'
import { AltiumSchematicShownPartNormalizer } from '../src/convergence/AltiumSchematicShownPartNormalizer.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { SchematicRandomSheetTestFactory } from './core/SchematicRandomSheetTestFactory.mjs'
import { ScatteredOleTestFactory } from './core/ScatteredOleTestFactory.mjs'

const FILE_NAME = 'neutral-sheet.SchDoc'
const SUFFIXES = Object.freeze([
    'SchDoc',
    'PcbDoc',
    'PcbLib',
    'SchLib',
    'IntLib',
    'PrjPcb',
    'PrjScr',
    'PCBDwf'
])

/**
 * Returns the outcome of one reader: a model without the links between its
 * ownership rows, which the ownership stage resolves from the rows, or the
 * message of the failure.
 * @param {() => Record<string, any>} read Reader call.
 * @returns {Record<string, any> | string}
 */
function outcome(read) {
    let model

    try {
        model = read()
    } catch (error) {
        return error.message
    }

    const ownership = model.schematic?.ownership
    if (!ownership) return model

    assert.equal(Boolean(ownership.records.length), true)

    return {
        ...model,
        schematic: {
            ...model.schematic,
            ownership: {
                ...ownership,
                hierarchy: [],
                childrenByParentKey: {},
                parentsByChildKey: {}
            }
        }
    }
}

/**
 * Reads a sheet with the historical parser. That parser looks for hidden
 * designators in the text of the whole file, where scattered sectors tear
 * records apart, so they are taken from a file that keeps its records whole.
 * @param {ArrayBuffer} buffer Document bytes.
 * @param {ArrayBuffer} whole File with the same records in one piece.
 * @returns {Record<string, any>} Native renderer model.
 */
function historicalSheet(buffer, whole) {
    const read = (bytes) =>
        AltiumParser.parseArrayBufferToRendererModel(FILE_NAME, bytes)
    const model = read(buffer)
    if (whole === buffer) return model

    const { components } = read(whole).schematic

    for (const [index, component] of model.schematic.components.entries()) {
        delete component.schematicDesignatorVisible
        if (components[index].schematicDesignatorVisible === false) {
            component.schematicDesignatorVisible = false
        }
    }

    return model
}

/**
 * Verifies that a sheet reads the same in both readers, down to the order
 * of the keys.
 * @param {ArrayBuffer} buffer Document bytes.
 * @param {ArrayBuffer} whole File with the same records in one piece.
 * @returns {Record<string, any> | string} Common outcome.
 */
function assertSameSheet(buffer, whole) {
    const bytes = new Uint8Array(buffer).slice()
    const expected = outcome(() => historicalSheet(buffer, whole))
    const actual = outcome(() =>
        AltiumNativeDocumentReader.read(FILE_NAME, buffer)
    )

    assert.deepEqual(actual, expected)
    assert.equal(JSON.stringify(actual), JSON.stringify(expected))
    assert.deepEqual(new Uint8Array(buffer), bytes)

    return actual
}

/**
 * Reads a schematic with its decimals and in the size its record describes,
 * as the parser does.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any>} Native document.
 */
function readStated(buffer) {
    return AltiumNativeDocumentReader.read(FILE_NAME, buffer, {
        isStated: true
    })
}

/**
 * Lists the three forms of one random sheet: as text, in the streams of a
 * container, and in streams whose sectors lie out of order.
 * @param {SchematicRandomSheetTestFactory} sheets Series of sheets.
 * @returns {ArrayBuffer[]}
 */
function forms(sheets) {
    const records = sheets.records()

    return [
        SchematicRandomSheetTestFactory.text(records),
        SchematicRandomSheetTestFactory.compound(records),
        SchematicRandomSheetTestFactory.compound(records, { scattered: true })
    ]
}

test('document reader reads random sheets like the historical parser', () => {
    const sheets = new SchematicRandomSheetTestFactory(11)
    const filled = new Set()
    const recordTypes = new Set()
    const visibility = new Set()

    for (let round = 0; round < 120; round += 1) {
        const [text, compound, scattered] = forms(sheets)

        for (const [buffer, whole] of [
            [text, text],
            [compound, compound],
            [scattered, compound]
        ]) {
            const { schematic } = assertSameSheet(buffer, whole)

            for (const [key, value] of Object.entries(schematic)) {
                if (Object.keys(value).length) filled.add(key)
            }
            for (const { recordType } of schematic.recordTypes) {
                recordTypes.add(recordType)
            }
            for (const component of schematic.components) {
                visibility.add(component.schematicDesignatorVisible)
            }
        }
    }

    // The sheets are of no use unless they fill every section of a model.
    assert.deepEqual([...filled].sort(), [
        'arcs',
        'beziers',
        'bindings',
        'busEntries',
        'codeSymbols',
        'components',
        'connectivityQa',
        'crossSheetConnectors',
        'crosses',
        'directiveSemantics',
        'directives',
        'displayModes',
        'ellipses',
        'embeddedFiles',
        'harnesses',
        'hyperlinks',
        'ieeeSymbols',
        'imageDiagnostics',
        'images',
        'implementations',
        'junctions',
        'lines',
        'nativeStreams',
        'nets',
        'opaqueRecords',
        'ownership',
        'pies',
        'pins',
        'polygons',
        'ports',
        'qa',
        'recordTypes',
        'rectangles',
        'regions',
        'renderDiagnostics',
        'repeatedChannels',
        'roundedRectangles',
        'sheet',
        'sheetEntries',
        'sheetSymbols',
        'template',
        'textFrames',
        'texts',
        'thumbnails'
    ])
    assert.ok(recordTypes.size > 45, String(recordTypes.size))
    assert.deepEqual([...visibility].sort(), [false, undefined])
})

test('document reader hands every kind of document to its reader', () => {
    const encode = (text) => new TextEncoder().encode(text).buffer
    const sheets = new SchematicRandomSheetTestFactory(5)
    const contents = [
        ...forms(sheets),
        encode(
            '|HEADER=Fake Schematic Capture File|Weight=2|MinorVersion=1\r\n' +
                '|RECORD=31|CustomX=300|CustomY=200\r\n'
        ),
        encode(
            '|HEADER=Fake Board File|Weight=2\r\n' +
                '|RECORD=Board|SHEETX=0mil|SHEETY=0mil|KIND0=0|VX0=0mil' +
                '|VY0=0mil|KIND1=0|VX1=900mil|VY1=0mil|KIND2=0|VX2=900mil' +
                '|VY2=600mil\r\n' +
                '|RECORD=Component|SELECTION=FALSE|LAYER=TOP|X=100mil' +
                '|Y=200mil|PATTERN=BOX_A|SOURCEDESIGNATOR=U1|ROTATION=90\r\n'
        ),
        encode(
            '[Design]\r\nVersion=1.0\r\n\r\n[Document1]\r\n' +
                'DocumentPath=neutral-sheet.SchDoc\r\n'
        ),
        encode('just some words that make no document of any kind'),
        new ArrayBuffer(0),
        new Uint8Array(900).fill(0x20).buffer
    ]
    const kinds = new Set()

    for (const suffix of [...SUFFIXES, 'Unknown']) {
        for (const buffer of contents) {
            const model = assertModelOrFailure('neutral.' + suffix, buffer)

            if (model) kinds.add(suffix + ': ' + model.kind)
        }
    }

    assert.deepEqual(
        [...kinds],
        [
            'SchDoc: schematic',
            'PcbDoc: pcb',
            'PcbLib: pcb-library',
            'SchLib: schematic-library',
            'IntLib: integrated-library',
            'PrjPcb: project',
            'PrjScr: project-script',
            'PCBDwf: draftsman',
            // The records tell what a file is whose name does not.
            'Unknown: pcb',
            'Unknown: schematic'
        ]
    )
})

/**
 * Verifies that any bytes have the same outcome in both readers, whether they
 * read or fail.
 * @param {string} fileName Source file name.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any> | null} Common model, or null for a failure.
 */
function assertModelOrFailure(fileName, buffer) {
    const attempt = (read) => {
        try {
            const model = read()
            const ownership = model.schematic?.ownership

            if (ownership) {
                ownership.hierarchy = []
                ownership.childrenByParentKey = {}
                ownership.parentsByChildKey = {}
            }

            return { model }
        } catch (error) {
            return { name: error.name, message: error.message }
        }
    }
    const expected = attempt(() =>
        AltiumParser.parseArrayBufferToRendererModel(fileName, buffer)
    )

    assert.deepEqual(
        attempt(() => AltiumNativeDocumentReader.read(fileName, buffer)),
        expected
    )

    return expected.model || null
}

/**
 * Verifies that no file of a known kind takes the way through the historical
 * parser, which reads every file as text before anything else.
 */
test('document reader leaves only files of unknown kind to the historical parser', () => {
    const original = AltiumParser.parseArrayBufferToRendererModel
    const records = new SchematicRandomSheetTestFactory(3).records()
    const buffer = SchematicRandomSheetTestFactory.compound(records)
    const left = []

    AltiumParser.parseArrayBufferToRendererModel = (fileName) => {
        left.push(fileName)

        return {}
    }
    try {
        for (const suffix of [...SUFFIXES, 'Unknown']) {
            AltiumNativeDocumentReader.read('neutral.' + suffix, buffer)
        }
        AltiumNativeDocumentReader.read('neutral', buffer)
    } finally {
        AltiumParser.parseArrayBufferToRendererModel = original
    }

    assert.deepEqual(left, ['neutral.Unknown', 'neutral'])
})

/**
 * Verifies the ways in which a record stream may break the rules of its
 * frames. The parser then reads the whole stream as text, or the whole file.
 */
test('document reader reads streams that do not divide into frames', () => {
    const { frames } = SchematicRandomSheetTestFactory
    const records = new SchematicRandomSheetTestFactory(31).records()
    const stream = frames(records)
    const secondFrame = 4 + stream[0] + (stream[1] << 8)
    const changed = (offset, value) => {
        const bytes = stream.slice()
        bytes[offset] = value

        return bytes
    }
    const other = { frameType: 3, bytes: Uint8Array.of(1, 2, 3) }
    const read = (streams) =>
        assertModelOrFailure(FILE_NAME, ScatteredOleTestFactory.write(streams))
    const recordCount = (bytes) =>
        read([['FileHeader', bytes]])?.schematic.ownership.records.length

    // A record without its closing zero byte, a high byte of a length that
    // is too long, and bytes behind the last frame.
    for (const bytes of [
        changed(secondFrame - 1, 0x20),
        changed(secondFrame + 2, 1),
        Uint8Array.of(...stream, 9, 0),
        Uint8Array.of(...stream, 0, 0, 0, 0),
        Uint8Array.of(...stream, 200, 0, 0, 0, 1),
        Uint8Array.of(...stream, 200, 0, 0, 3, 1)
    ]) {
        assert.ok(recordCount(bytes) > 0)
    }

    assert.equal(recordCount(stream), records.length)
    assert.equal(recordCount(frames([...records, '  \t'])), records.length)
    assert.equal(recordCount(frames([...records, other])), records.length)
    assert.equal(recordCount(frames([other, other])), 0)
    recordCount(new Uint8Array(0))
    recordCount(new Uint8Array(SchematicRandomSheetTestFactory.text(records)))
    read([['Inner/FileHeader', stream]])
    read([['Additional', stream]])
    read([
        ['FileHeader', frames(records.slice(0, 4))],
        ['Additional', frames(records.slice(4))],
        ['Inner/Additional', stream]
    ])
})

test('shown parts are the same with and without the choice of the reader', () => {
    const sheets = new SchematicRandomSheetTestFactory(23)
    let changed = 0

    for (let round = 0; round < 60; round += 1) {
        const [, buffer] = forms(sheets)
        const known = readStated(buffer)
        const unknown = readStated(buffer)
        const rows = unknown.schematic.ownership.records

        // The choice goes to one stage only.
        assert.ok(AltiumSchematicHistoricalSelection.take(rows))
        assert.equal(AltiumSchematicHistoricalSelection.take(rows), null)

        const shown = AltiumSchematicShownPartNormalizer.normalize(known)

        assert.deepEqual(
            shown,
            AltiumSchematicShownPartNormalizer.normalize(unknown)
        )
        if (shown !== known) changed += 1
    }

    assert.ok(changed > 10, String(changed))
})

/**
 * Verifies the choice between all that a sheet tells and what viewers get:
 * nothing else changes, and the list of streams keeps the facts that tell
 * how the owners of the records are counted.
 */
test('document reader builds no reports about a sheet for viewers', () => {
    const sheets = new SchematicRandomSheetTestFactory(47)
    const reports = [
        'bindings',
        'codeSymbols',
        'connectivityQa',
        'directiveSemantics',
        'displayModes',
        'imageDiagnostics',
        'implementations',
        'nativeStreams',
        'qa'
    ]

    for (let round = 0; round < 20; round += 1) {
        for (const buffer of forms(sheets)) {
            const { schematic, ...complete } = readStated(buffer)
            const { schematic: seen, ...rest } =
                AltiumNativeDocumentReader.read(FILE_NAME, buffer, {
                    isStated: true,
                    isView: true
                })
            const others = Object.fromEntries(
                Object.entries(schematic).filter(
                    ([name]) => !reports.includes(name)
                )
            )

            assert.deepEqual(rest, complete)
            assert.deepEqual(
                Object.fromEntries(
                    Object.entries(seen).filter(
                        ([name]) => name !== 'nativeStreams'
                    )
                ),
                others
            )
            assert.equal(
                seen.nativeStreams?.summary.streamCount,
                schematic.nativeStreams?.summary.streamCount
            )
            assert.deepEqual(
                seen.nativeStreams?.streams.map((stream) => [
                    stream.sourceStream,
                    stream.known
                ]),
                schematic.nativeStreams?.streams.map((stream) => [
                    stream.sourceStream,
                    stream.known
                ])
            )
        }
    }
})
