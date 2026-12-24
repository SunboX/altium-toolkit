// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumExtensionResolver,
    PcbScene3dBuilder,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { SchematicRandomSheetTestFactory } from './core/SchematicRandomSheetTestFactory.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const VIEW = ['altium.view-model']
const NATIVE = ['altium.native-model']

const BOARD_NUMBERS = [
    'routeReviewGroupCount',
    'boardAssemblyViewCount',
    'extractableFootprintCount',
    'routedNetCount',
    'routedLengthMil',
    'rawRecordCount'
]
const BOARD_REPORTS = [
    'rawRecords',
    'nativeStreams',
    'componentPrimitives',
    'routeAnalysis',
    'maskPaste',
    'reviewMetadata',
    'footprintExtractionManifest',
    'bomProfile',
    'embeddedModelIntegrity',
    'ownership'
]
const RAW_RECORDS = /^Preserved \d+ raw PCB primitive records\.$/u
const OUTLINE = FakePcbBoard.contour([
    [0, 0],
    [1000, 0],
    [1000, 800],
    [0, 800]
])
const SHEET_REPORTS = [
    'qa',
    'connectivityQa',
    'implementations',
    'directiveSemantics',
    'imageDiagnostics',
    'bindings',
    'codeSymbols',
    'displayModes'
]
const STREAM_FACTS = [
    'schema',
    'summary.knownStreamCount',
    'summary.unknownStreamCount',
    'summary.consumedStreamCount',
    'summary.unconsumedStreamCount',
    'summary.emptyStreamCount',
    'summary.byteCount',
    'streams.source',
    'streams.sourceStorage',
    'streams.leafName',
    'streams.byteLength',
    'streams.consumed',
    'streams.classification',
    'streams.checksum'
]
const OWNER_TABLES = [
    'hierarchy',
    'recordsByRecordIndex',
    'recordsByIndexInSheet',
    'childrenByParentKey',
    'parentsByChildKey'
]
const SHEET_OMITTED = [
    ...SHEET_REPORTS.map((name) => `schematic.${name}`),
    ...STREAM_FACTS.map((name) => `schematic.nativeStreams.${name}`),
    ...OWNER_TABLES.map((name) => `schematic.ownership.${name}`)
].toSorted()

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
                ...OUTLINE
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
 * Creates made-up boards with objects of all kinds: one that states its
 * outline, one that only draws it, one whose parts are named by texts, one
 * without a single primitive, and one in the text format.
 * @returns {Record<string, { fileName: string, data: ArrayBuffer }>} Parser inputs by name.
 */
function createBoards() {
    const { arc, component, fields, fill, keepout, pad, text, track, via } =
        FakePcbBoard
    const net = (NAME) =>
        fields({ SELECTION: 'FALSE', LAYER: 'TOP', LOCKED: 'FALSE', NAME })
    const objects = {
        texts: [
            text(0, 'U1', { designator: true }),
            text(1, 'U2', { designator: true })
        ],
        pads: [
            pad('1', { x: 100 }),
            pad('2', { x: 200, hole: 20 }),
            pad('1', { owner: 1, x: 400, rotation: 45 }),
            pad('T', { owner: FakePcbBoard.NOTHING, x: 600 })
        ],
        tracks: [
            track([100, 100, 200, 100]),
            track([200, 100, 400, 100], { layer: 32 }),
            track([90, 90, 210, 90], { layer: 33, owner: 0 }),
            keepout(track([500, 0, 500, 90]))
        ],
        arcs: [arc([300, 300, 50], [0, 90]), arc([600, 300, 9], [0, 360])],
        vias: [via(300, 1, 32)],
        fills: [fill([10, 10, 60, 90], { rotation: 30, owner: 1 })]
    }
    const streams = [
        ['Nets6/Data', Buffer.concat([net('ALPHA'), net('BETA')])],
        ...FakeRegions.storage('Regions6', [
            FakeRegions.record(FakeRegions.ring(6), { net: 1 }),
            FakeRegions.record(FakeRegions.ring(4, 90), { owner: 1 })
        ]),
        ...FakeRegions.storage('ShapeBasedRegions6', [
            FakeRegions.record(FakeRegions.ring(5), {
                shapeBased: true,
                net: 0
            })
        ])
    ]
    const components = [component('U1'), component('U2', { X: '400mil' })]
    const file = (records) => ({
        fileName: 'made.PcbDoc',
        data: FakePcbBoard.file(records)
    })
    const textBoard =
        '|RECORD=Board|KIND0=0|VX0=0mil|VY0=0mil|KIND1=0|VX1=900mil|VY1=0mil' +
        '|KIND2=0|VX2=900mil|VY2=500mil|KIND3=0|VX3=0mil|VY3=500mil\r\n' +
        '|RECORD=Net|ID=0|NAME=ALPHA\r\n' +
        '|RECORD=Track|LAYER=TOP|NET=0|X1=0mil|Y1=0mil|X2=90mil|Y2=0mil|WIDTH=9mil\r\n' +
        '|RECORD=Via|NET=0|X=90mil|Y=0mil|DIAMETER=20mil|HOLESIZE=9mil'

    return {
        stated: file({ board: OUTLINE, components, ...objects, streams }),
        drawn: file({
            board: { RECORD: 'Board' },
            components,
            ...objects,
            tracks: [
                ...objects.tracks,
                ...FakePcbBoard.frame(57, [
                    [0, 0],
                    [900, 0],
                    [900, 700],
                    [0, 700]
                ])
            ],
            streams
        }),
        named: file({
            board: OUTLINE,
            components: [component(null), component(null, { X: '400mil' })],
            ...objects,
            streams
        }),
        bare: file({ board: OUTLINE, components }),
        text: {
            fileName: 'made.PcbDoc',
            data: Uint8Array.from(Buffer.from(textBoard)).buffer
        }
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

/**
 * Leaves out what viewers do not get of a complete native board.
 * @param {Record<string, any>} native Complete native board.
 * @returns {Record<string, any>} Board as viewers get it.
 */
function viewOf(native) {
    const { diagnostics, pcb, summary } = native
    const withoutMasks = (rows) =>
        rows.map((row) => without(row, ['effectiveMaskPaste']))

    return {
        ...native,
        summary: without(summary, BOARD_NUMBERS),
        diagnostics: withoutRawRecords(diagnostics),
        pcb: {
            ...without(pcb, BOARD_REPORTS),
            pads: withoutMasks(pcb.pads),
            vias: withoutMasks(pcb.vias)
        }
    }
}

/**
 * Verifies viewers get the same sheet as everyone, only without reports.
 * @param {Record<string, any>} view Document with the view model.
 * @param {Record<string, any>} native Document with the native model.
 * @returns {void}
 */
function assertSheetView(view, native) {
    const complete = AltiumExtensionResolver.nativeModel(native)
    const reduced = AltiumExtensionResolver.nativeModel(view)
    const { nativeStreams, ownership } = complete.schematic

    assert.deepEqual(reduced, {
        ...complete,
        schematic: {
            ...without(complete.schematic, SHEET_REPORTS),
            ...(nativeStreams
                ? {
                      nativeStreams: {
                          summary: {
                              streamCount: nativeStreams.summary.streamCount
                          },
                          streams: nativeStreams.streams.map(
                              ({ known, sourceStream }) => ({
                                  known,
                                  sourceStream
                              })
                          )
                      }
                  }
                : {}),
            ownership: without(ownership, OWNER_TABLES)
        }
    })
    assert.deepEqual(
        view.extensions.altium.$meta.omitted.toSorted(),
        SHEET_OMITTED
    )
    assert.deepEqual(view.model, native.model)
    assert.deepEqual(view.assets, native.assets)
    assert.deepEqual(view.diagnostics, native.diagnostics)
    assert.equal(
        SchematicSvgRenderer.render(reduced),
        SchematicSvgRenderer.render(complete)
    )
}

/**
 * Leaves out the message about the source records.
 * @param {{ message: string }[]} diagnostics Messages about a document.
 * @returns {{ message: string }[]}
 */
function withoutRawRecords(diagnostics) {
    return diagnostics.filter(({ message }) => !RAW_RECORDS.test(message))
}

test('the view model of a board is the native model without reports', () => {
    for (const [name, input] of Object.entries({
        plain: createBoard(),
        ...createBoards()
    })) {
        const native = Parser.parse(input, { extensions: NATIVE })
        const view = Parser.parse(input, { extensions: VIEW })
        const complete = AltiumExtensionResolver.nativeModel(native)
        const reduced = AltiumExtensionResolver.nativeModel(view)

        assert.deepEqual(reduced, viewOf(complete), name)
        assert.deepEqual(view.model, native.model, name)
        assert.deepEqual(view.assets, native.assets, name)
        assert.deepEqual(
            view.diagnostics,
            withoutRawRecords(native.diagnostics),
            name
        )
        assert.equal(reduced.pnp, reduced.pcb.pickPlace, name)
        for (const side of ['top', 'bottom']) {
            assert.equal(
                PcbSvgRenderer.render(reduced, { side }),
                PcbSvgRenderer.render(complete, { side }),
                name
            )
        }
        assert.deepEqual(
            PcbScene3dBuilder.build(reduced),
            PcbScene3dBuilder.build(complete),
            name
        )
    }
})

test('the view model of a board names what it lacks', () => {
    const native = Parser.parse(createBoard(), { extensions: NATIVE })
    const view = Parser.parse(createBoard(), { extensions: VIEW })
    const { altium } = view.extensions
    const complete = AltiumExtensionResolver.nativeModel(native)

    for (const name of BOARD_REPORTS) {
        assert.ok(Object.hasOwn(complete.pcb, name), name)
    }
    for (const name of BOARD_NUMBERS) {
        assert.ok(Object.hasOwn(complete.summary, name), name)
    }
    assert.deepEqual(altium.$meta, {
        ...native.extensions.altium.$meta,
        included: ['altium.summary', 'altium.view-model'],
        omitted: altium.$meta.omitted
    })
    assert.deepEqual(
        altium.$meta.omitted.toSorted(),
        [
            ...BOARD_REPORTS.map((name) => `pcb.${name}`),
            ...BOARD_NUMBERS.map((name) => `summary.${name}`),
            'pcb.pads.effectiveMaskPaste',
            'pcb.vias.effectiveMaskPaste'
        ].toSorted()
    )
    assert.equal(altium.summary, altium.native.summary)
    assert.equal(altium.summary.trackCount, 1)
})

test('the view model of a sheet is the native model without reports', () => {
    const native = Parser.parse(createSheet(), { extensions: NATIVE })
    const view = Parser.parse(createSheet(), { extensions: VIEW })
    const { schematic } = AltiumExtensionResolver.nativeModel(native)

    assert.ok(schematic.ownership.records.length > 0)
    assertSheetView(view, native)
})

test('random sheets look the same in the view model and in the native model', () => {
    const sheets = new SchematicRandomSheetTestFactory(83)
    const present = new Set()

    for (let round = 0; round < 24; round += 1) {
        const records = sheets.records()

        for (const data of [
            SchematicRandomSheetTestFactory.text(records),
            SchematicRandomSheetTestFactory.compound(records),
            SchematicRandomSheetTestFactory.compound(records, {
                scattered: true
            })
        ]) {
            const input = { fileName: 'made.SchDoc', data }
            const native = Parser.parse(input, { extensions: NATIVE })

            assertSheetView(Parser.parse(input, { extensions: VIEW }), native)
            for (const name of Object.keys(
                AltiumExtensionResolver.nativeModel(native).schematic
            )) {
                present.add(name)
            }
        }
    }

    // The sheets are of no use unless they have all that viewers do not get.
    for (const name of [...SHEET_REPORTS, 'nativeStreams']) {
        assert.ok(present.has(name), name)
    }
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

test('a transferred result has the same content with open source data', (t) => {
    // Sheets can show the time at which they were read.
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 5) })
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
