// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbSourceRecords } from '../src/convergence/AltiumPcbSourceRecords.mjs'
import { AltiumPcbStreamReader } from '../src/convergence/AltiumPcbStreamReader.mjs'
import { PcbStreamExtractor } from '../src/core/altium/PcbStreamExtractor.mjs'
import { OleCompoundDocument } from '../src/core/ole/OleCompoundDocument.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const { arc, component, fields, fill, keepout, pad, text, track, via } =
    FakePcbBoard
const OUTLINE = FakePcbBoard.contour([
    [0, 0],
    [1000, 0],
    [1000, 800],
    [0, 800]
])
const PRIMITIVES = {
    texts: [text(0, 'U1', { designator: true })],
    pads: [pad('1'), pad('2', { x: 200, hole: 20 })],
    tracks: [track([0, 0, 90, 0]), track([0, 50, 90, 50], { owner: 0 })],
    arcs: [arc([100, 100, 40], [0, 90])],
    vias: [via(300, 1, 32)],
    fills: [fill([0, 0, 50, 50], { rotation: 30 })]
}
const REGIONS = [
    ...FakeRegions.storage('Regions6', [
        FakeRegions.record(FakeRegions.ring(4))
    ]),
    ...FakeRegions.storage('ShapeBasedRegions6', [
        FakeRegions.record(FakeRegions.ring(5), { shapeBased: true })
    ])
]
// Tables, files, and streams of other content.
const COMPANIONS = [
    ['FileHeader', Buffer.from('PCB 6.0 Binary File')],
    ['Rooms6/Data', fields({ RECORD: 'Room', ID: 0, NAME: 'ROOM_A' })],
    [
        'WideStrings6/Data',
        fields({ ENCODEDTEXT0: '85,49', ENCODEDTEXT1: '66,79,88' })
    ],
    [
        'ExtendedPrimitiveInformation/Data',
        fields({
            PRIMITIVEINDEX: 0,
            PRIMITIVEOBJECTID: 6,
            TYPE: 'Mask',
            SOLDERMASKEXPANSIONMODE: 2
        })
    ],
    ['EmbeddedFiles/note.txt', Buffer.from('made up')],
    ['EmbeddedFiles/empty.bin', Buffer.alloc(0)],
    ['Unheard/Of', Buffer.from([1, 2, 3])]
]

/**
 * Reads the streams of a made-up board.
 * @param {Parameters<typeof FakePcbBoard.file>[0]} records Records by kind, and further streams of the file.
 * @returns {Map<string, Uint8Array>} Streams by their names.
 */
function streamsOf(records) {
    const file = OleCompoundDocument.fromArrayBuffer(FakePcbBoard.file(records))

    return new Map(
        file.listStreams().map((name) => [name, file.getStream(name)])
    )
}

/**
 * Creates the streams of a board with objects of all kinds.
 * @param {[string, Buffer][]} [streams] Further streams.
 * @returns {Map<string, Uint8Array>}
 */
function richStreams(streams = []) {
    return streamsOf({
        board: { RECORD: 'Board', ...OUTLINE },
        components: [component('U1')],
        ...PRIMITIVES,
        streams: [...REGIONS, ...COMPANIONS, ...streams]
    })
}

/**
 * Lists the kinds of the source records of an extraction.
 * @param {Record<string, any>} extraction Extraction of a board.
 * @returns {string[]}
 */
function sourceKinds({ rawRecords }) {
    return [...new Set(rawRecords.map(({ family }) => family))]
}

/** Verifies the reader finds what the historical extractor finds. */
test('streams of a board yield the extraction of the historical parser', () => {
    const boards = {
        rich: richStreams(),
        // The older stream only repeats the newer one.
        superseded: richStreams([
            ['Nets/Data', fields({ RECORD: 'Net', ID: 0, NAME: 'OLD' })],
            ['Nets6/Data', fields({ RECORD: 'Net', ID: 0, NAME: 'NEW' })]
        ]),
        earlier: new Map(
            [...richStreams()].map(([name, bytes]) => [
                name.replace('Texts6/', 'Texts/'),
                bytes
            ])
        ),
        empty: streamsOf({}),
        withoutHeaders: new Map(
            [...richStreams()].filter(([name]) => !name.endsWith('/Header'))
        )
    }

    for (const [name, streams] of Object.entries(boards)) {
        assert.deepEqual(
            AltiumPcbStreamReader.extract(streams),
            PcbStreamExtractor.extractFromStreams(streams),
            name
        )
    }
    assert.deepEqual(
        AltiumPcbStreamReader.extract(boards.superseded)
            .records.filter(({ sourceStream }) =>
                sourceStream.startsWith('Nets')
            )
            .map(({ fields: { NAME } }) => NAME),
        ['NEW']
    )
})

/** Verifies viewers get the same board without check sums and most bytes. */
test('viewers go without check sums and most source records', () => {
    const streams = richStreams()
    const complete = AltiumPcbStreamReader.extract(streams)
    const view = AltiumPcbStreamReader.extract(streams, { isView: true })
    const { streamCount, consumedStreamCount } = complete.nativeStreams.summary

    assert.deepEqual(view.nativeStreams, {
        summary: { streamCount, consumedStreamCount }
    })
    assert.deepEqual(sourceKinds(complete), [
        'arcs',
        'tracks',
        'vias',
        'fills',
        'pads',
        'texts',
        'regions',
        'shapeBasedRegions'
    ])
    assert.deepEqual(sourceKinds(view), ['arcs', 'fills', 'pads'])
    assert.deepEqual(
        view.rawRecords,
        complete.rawRecords.filter(({ family }) =>
            ['arcs', 'fills', 'pads'].includes(family)
        )
    )
    assert.deepEqual(
        {
            ...view,
            nativeStreams: 0,
            rawRecords: 0,
            diagnostics: { ...view.diagnostics, rawRecordCount: 0 }
        },
        {
            ...complete,
            nativeStreams: 0,
            rawRecords: 0,
            diagnostics: { ...complete.diagnostics, rawRecordCount: 0 }
        }
    )
})

/** Verifies the bytes stay that the reader itself still has to look into. */
test('source records of viewers stay where the reader needs them', () => {
    const view = (records) =>
        sourceKinds(
            AltiumPcbStreamReader.extract(streamsOf(records), { isView: true })
        )
    const tracks = [track([0, 0, 90, 0])]
    const damaged = via(100, 1, 32).subarray(0, -4)

    assert.deepEqual(view({ tracks }), [])
    // The bytes state what a keepout keeps away.
    assert.deepEqual(
        view({ tracks: [...tracks, keepout(track([0, 50, 90, 50]))] }),
        ['tracks']
    )
    // Records that no primitive could be read from.
    assert.deepEqual(view({ tracks, vias: [damaged] }), ['vias'])
})

/** Verifies streams count as read even when their records are not kept. */
test('streams with records are named without collecting them', () => {
    const streams = richStreams()
    const names = AltiumPcbSourceRecords.streamNames(streams)

    assert.deepEqual(names, [
        ...new Set(
            AltiumPcbStreamReader.extract(streams).rawRecords.map(
                ({ sourceStream }) => sourceStream
            )
        )
    ])
    assert.ok(names.includes('Tracks6/Data'))
    assert.deepEqual(
        AltiumPcbSourceRecords.streamNames(
            new Map([
                ['Tracks6/Header', new Uint8Array(4)],
                ['Tracks6/Data', new Uint8Array(9)],
                ['Arcs6/Header', new Uint8Array([1, 0, 0, 0])],
                ['Arcs6/Data', new Uint8Array(0)],
                ['Vias6/Header', new Uint8Array([1])],
                ['Vias6/Data', new Uint8Array(9)],
                ['Pads6/Header', new Uint8Array([1, 0, 0, 0])]
            ])
        ),
        []
    )
})
