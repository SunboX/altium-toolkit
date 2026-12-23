// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumExtensionResolver,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const VIEW = ['altium.view-model']
const NATIVE = ['altium.native-model']

const BOARD_REPORTS = [
    'rawRecords',
    'componentPrimitives',
    'routeAnalysis',
    'maskPaste',
    'reviewMetadata',
    'footprintExtractionManifest',
    'bomProfile',
    'embeddedModelIntegrity',
    'ownership'
]
const SHEET_REPORTS = [
    'qa',
    'implementations',
    'directiveSemantics',
    'imageDiagnostics'
]
const OWNER_TABLES = [
    'hierarchy',
    'recordsByRecordIndex',
    'recordsByIndexInSheet',
    'childrenByParentKey',
    'parentsByChildKey'
]

/**
 * Creates a made-up board with one part.
 * @returns {{ fileName: string, data: ArrayBuffer }} Parser input.
 */
function createBoard() {
    return {
        fileName: 'made.PcbDoc',
        data: FakePcbBoard.file({
            board: {
                RECORD: 'Board',
                LAYER1NAME: 'Top Layer',
                ...FakePcbBoard.contour([
                    [0, 0],
                    [1000, 0],
                    [1000, 800],
                    [0, 800]
                ])
            },
            components: [FakePcbBoard.component('U1')],
            texts: [FakePcbBoard.text(0, 'U1', { designator: true })],
            pads: [
                FakePcbBoard.pad('1', { x: 100 }),
                FakePcbBoard.pad('2', { x: 200, hole: 20 })
            ],
            tracks: [FakePcbBoard.track([100, 100, 200, 100])]
        })
    }
}

/**
 * Creates a made-up sheet with a part, a wire, and a text of the project.
 * @returns {{ fileName: string, data: string }} Parser input.
 */
function createSheet() {
    return {
        fileName: 'Sheets/Made.SchDoc',
        data:
            '|HEADER=Schematic Document' +
            '|RECORD=31|CUSTOMX=300|CUSTOMY=200|USECUSTOMSHEET=T' +
            '|FONTIDCOUNT=1|SIZE1=10|FONTNAME1=Arial' +
            '|RECORD=1|LIBREFERENCE=BOX|CURRENTPARTID=1|PARTCOUNT=2|INDEXINSHEET=1|LOCATION.X=100|LOCATION.Y=100|OWNERPARTID=-1' +
            '|RECORD=14|OWNERINDEX=3|OWNERPARTID=1|LOCATION.X=100|LOCATION.Y=100|CORNER.X=140|CORNER.Y=130' +
            '|RECORD=34|OWNERINDEX=3|OWNERPARTID=-1|LOCATION.X=100|LOCATION.Y=140|FONTID=1|TEXT=U1|NAME=Designator' +
            '|RECORD=45|OWNERINDEX=3|INDEXINSHEET=-1|MODELNAME=BOX|MODELTYPE=PCBLIB|ISCURRENT=T' +
            '|RECORD=27|LOCATIONCOUNT=2|X1=20|Y1=20|X2=80|Y2=20' +
            '|RECORD=25|LOCATION.X=30|LOCATION.Y=20|FONTID=1|TEXT=NET_A' +
            '|RECORD=4|LOCATION.X=200|LOCATION.Y=20|FONTID=1|TEXT==Organization'
    }
}

/**
 * Leaves some fields out of a record.
 * @param {Record<string, any>} record Complete record.
 * @param {string[]} names Names of the fields.
 * @returns {Record<string, any>} Copy without them.
 */
function without(record, names) {
    return Object.fromEntries(
        Object.entries(record).filter(([name]) => !names.includes(name))
    )
}

test('the view model of a board is the native model without reports', () => {
    const native = Parser.parse(createBoard(), { extensions: NATIVE })
    const view = Parser.parse(createBoard(), { extensions: VIEW })
    const complete = AltiumExtensionResolver.nativeModel(native)
    const reduced = AltiumExtensionResolver.nativeModel(view)

    for (const name of BOARD_REPORTS) {
        assert.ok(Object.hasOwn(complete.pcb, name), name)
    }
    assert.deepEqual(reduced, {
        ...complete,
        pcb: without(complete.pcb, BOARD_REPORTS)
    })
    assert.deepEqual(view.extensions.altium.$meta, {
        ...native.extensions.altium.$meta,
        included: ['altium.summary', 'altium.view-model'],
        omitted: BOARD_REPORTS.map((name) => `pcb.${name}`)
    })
    assert.deepEqual(view.model, native.model)
    assert.deepEqual(view.assets, native.assets)
    assert.deepEqual(view.diagnostics, native.diagnostics)
    for (const side of ['top', 'bottom']) {
        assert.equal(
            PcbSvgRenderer.render(reduced, { side }),
            PcbSvgRenderer.render(complete, { side })
        )
    }
})

test('the view model of a sheet is the native model without reports', () => {
    const native = Parser.parse(createSheet(), { extensions: NATIVE })
    const view = Parser.parse(createSheet(), { extensions: VIEW })
    const complete = AltiumExtensionResolver.nativeModel(native)
    const reduced = AltiumExtensionResolver.nativeModel(view)

    for (const name of SHEET_REPORTS) {
        assert.ok(Object.hasOwn(complete.schematic, name), name)
    }
    assert.ok(complete.schematic.ownership.records.length > 0)
    assert.deepEqual(reduced, {
        ...complete,
        schematic: {
            ...without(complete.schematic, SHEET_REPORTS),
            ownership: without(complete.schematic.ownership, OWNER_TABLES)
        }
    })
    assert.deepEqual(view.extensions.altium.$meta.omitted, [
        ...SHEET_REPORTS.map((name) => `schematic.${name}`),
        ...OWNER_TABLES.map((name) => `schematic.ownership.${name}`)
    ])
    assert.deepEqual(view.model, native.model)
    assert.equal(
        SchematicSvgRenderer.render(reduced),
        SchematicSvgRenderer.render(complete)
    )
})

test('the complete native model wins over the view model', () => {
    for (const options of [
        { extensions: [...VIEW, ...NATIVE] },
        { extensions: VIEW, preserveRaw: true }
    ]) {
        const { altium } = Parser.parse(createBoard(), options).extensions
        assert.ok(altium.native.pcb.routeAnalysis)
        assert.deepEqual(altium.$meta.included, [
            'altium.summary',
            'altium.native-model'
        ])
        assert.deepEqual(altium.$meta.omitted, [])
    }
})

test('a project resolves its strings in the view model', () => {
    const { data, fileName } = createSheet()
    const entries = [
        {
            name: 'Made.PrjPcb',
            data:
                `[Design]\nVersion=1.0\n\n[Document1]\nDocumentPath=${fileName}\n\n` +
                '[Parameter1]\nName=Organization\nValue=MADE LAB\n'
        },
        { name: fileName, data }
    ]
    const load = (extensions) =>
        ProjectLoader.load(entries, { extensions }).documents.map(
            (document) => ({
                document,
                native: AltiumExtensionResolver.nativeModel(document)
            })
        )
    const complete = load(NATIVE)
    const reduced = load(VIEW)

    assert.equal(reduced.length, 2)
    for (const [index, { document, native }] of reduced.entries()) {
        const expected = complete[index]
        assert.deepEqual(document.model, expected.document.model)
        assert.deepEqual(
            document.extensions.altium.projectContext,
            expected.document.extensions.altium.projectContext
        )
        if (document.source.fileType !== 'schdoc') continue
        assert.ok(
            native.schematic.texts.some(({ text }) => text === 'MADE LAB')
        )
        assert.equal(
            SchematicSvgRenderer.render(native),
            SchematicSvgRenderer.render(expected.native)
        )
        assert.equal(Object.hasOwn(native.schematic, 'qa'), false)
    }
})

test('a transferred result has the same content with open source data', () => {
    const { data, fileName } = createSheet()
    const board = createBoard()
    const entries = [
        {
            name: 'Made.PrjPcb',
            data:
                `[Design]\nVersion=1.0\n\n[Document1]\nDocumentPath=${fileName}\n\n` +
                '[Parameter1]\nName=Organization\nValue=MADE LAB\n'
        },
        { name: fileName, data },
        { name: board.fileName, data: board.data }
    ]
    const sealed = ProjectLoader.load(entries, { extensions: VIEW })
    const open = ProjectLoader.load(entries, {
        extensions: VIEW,
        transferResult: true
    })

    assert.deepEqual(structuredClone(open), structuredClone(sealed))
    for (const [result, isSealed] of [
        [sealed, true],
        [open, false]
    ]) {
        assert.equal(result.documents.length, 3)
        for (const document of result.documents) {
            const { native } = document.extensions.altium
            assert.equal(Object.isFrozen(document.model), true)
            assert.equal(Object.isFrozen(native), isSealed)
        }
    }
    const { native } = Parser.parse(board, {
        extensions: VIEW,
        transferResult: true
    }).extensions.altium
    assert.equal(Object.isFrozen(native.pcb.tracks), false)
})
