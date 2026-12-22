// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbRegionRecord } from '../src/convergence/AltiumPcbRegionRecord.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { PcbScene3dBuilder, PcbSvgRenderer } from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const COUNTS = [3, 255, 256, 257, 512, 65536]
const HOLES = [FakeRegions.ring(4, 50), FakeRegions.ring(256, 100)]
const SQUARE = FakeRegions.ring(4)
const REGION_ID = 11
const UNREADABLE = 'pcb.region.unreadable-record'
// The ways in which a record can end the facts in front of its contour.
const ENDINGS = [
    { counted: true, zeros: 0 },
    { counted: true, zeros: 1 },
    { counted: false, zeros: 1 },
    { counted: false, zeros: 0 }
]

/**
 * Parses a fake board that holds nothing but regions.
 * @param {string} storage Storage of the regions.
 * @param {Buffer[]} records Records in their order.
 * @param {[string, Buffer][]} [streams] Further streams.
 * @returns {Record<string, any>} Native document.
 */
function board(storage, records, streams = []) {
    return FakePcbBoard.parse({
        board: FakePcbBoard.contour([
            [0, 0],
            [1000, 0],
            [1000, 1000],
            [0, 1000]
        ]),
        streams: [...FakeRegions.storage(storage, records), ...streams]
    }).native
}

/**
 * Lists the corners of a region without its other facts.
 * @param {{ x: number, y: number }[]} points Corners.
 * @returns {{ x: number, y: number }[]}
 */
function places(points) {
    return points.map(({ x, y }) => ({ x, y }))
}

/**
 * Parses a fake footprint library.
 * @param {Buffer[]} records Records of its only footprint.
 * @returns {Record<string, any>} Native footprint.
 */
function footprint(records) {
    const count = (value) => {
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32LE(value)
        return bytes
    }
    const framed = (block) => Buffer.concat([count(block.length), block])
    const name = framed(Buffer.from('\x03BOX'))
    const file = OleCompoundDocumentWriter.write({
        streams: [
            [
                'Library/Data',
                Buffer.concat([
                    framed(Buffer.from('|KIND=LIBRARY\0')),
                    count(1),
                    name
                ])
            ],
            ['BOX/Header', count(records.length)],
            ['BOX/Data', Buffer.concat([name, ...records])]
        ]
    })

    return Parser.parse(
        {
            fileName: 'neutral-library.PcbLib',
            data: Uint8Array.from(file).buffer
        },
        { extensions: 'full' }
    ).extensions.altium.native.pcbLibrary.footprints[0]
}

/**
 * Verifies every count of corners is read at its place, however the record
 * ends its facts, with holes and with bytes behind the last hole.
 */
test('contours of regions begin where their counts match the record', () => {
    for (const count of COUNTS) {
        const corners = FakeRegions.ring(count)
        for (const ending of ENDINGS) {
            for (const shapeBased of [false, true]) {
                for (const holes of [[], HOLES]) {
                    for (const firstArc of [false, true]) {
                        const label = JSON.stringify([
                            count,
                            ending,
                            shapeBased,
                            holes.length,
                            firstArc
                        ])
                        const region = AltiumPcbRegionRecord.read(
                            FakeRegions.record(corners, {
                                ...ending,
                                shapeBased,
                                holes,
                                firstArc
                            }),
                            shapeBased
                        )
                        assert.deepEqual(
                            places(region.points),
                            shapeBased ? [...corners, corners[0]] : corners,
                            label
                        )
                        assert.deepEqual(region.holes, holes, label)
                        assert.equal(region.properties.KIND, '0', label)
                    }
                }
            }
        }
    }
})

/**
 * Verifies bytes that a record holds behind its last hole do not move the
 * contour. The end of the facts then tells where it begins.
 */
test('bytes behind a region leave its contour in place', () => {
    for (const count of [255, 256, 512]) {
        for (const ending of [ENDINGS[0], ENDINGS[2]]) {
            for (const shapeBased of [false, true]) {
                const corners = FakeRegions.ring(count)
                const region = AltiumPcbRegionRecord.read(
                    FakeRegions.record(corners, {
                        ...ending,
                        shapeBased,
                        tail: 9
                    }),
                    shapeBased
                )
                assert.deepEqual(places(region.points).slice(0, count), corners)
            }
        }
    }
})

/**
 * Verifies no region of a board is lost behind a contour with 256 corners,
 * and side tables and source records still belong to their regions.
 */
test('boards keep all regions behind a contour with 256 corners', () => {
    const contours = [SQUARE, ...COUNTS.slice(1, 5).map(ring)]
    for (const [storage, collection, shapeBased] of [
        ['Regions6', 'regions', false],
        ['ShapeBasedRegions6', 'shapeBasedRegions', true],
        ['BoardRegions', 'boardRegions', false]
    ]) {
        const native = board(
            storage,
            contours.map((corners, net) =>
                FakeRegions.record(corners, { shapeBased, holes: HOLES, net })
            )
        )
        const rows = native.pcb[collection]

        assert.deepEqual(
            rows.map((row) => row.points.length - Number(shapeBased)),
            contours.map((corners) => corners.length)
        )
        assert.deepEqual(
            rows.map((row) => row.netIndex),
            contours.map((_, index) => index)
        )
        assert.deepEqual(
            native.pcb.rawRecords.map((raw) => raw.parsed),
            contours.map(() => true)
        )
        assert.ok(!native.diagnostics.some(({ code }) => code === UNREADABLE))
    }
})

/**
 * Verifies a damaged record in the middle costs only itself: the next ones
 * keep their own notes, and a warning tells what is missing.
 */
test('a damaged region does not take the next ones with it', () => {
    const native = board(
        'Regions6',
        [
            FakeRegions.record(SQUARE, { net: 0 }),
            FakeRegions.record(SQUARE, { net: 1, statedCorners: 4000000000 }),
            FakeRegions.record(FakeRegions.ring(256), { net: 2 }),
            FakeRegions.record(SQUARE, { net: 3 })
        ],
        [
            [
                'ExtendedPrimitiveInformation/Data',
                FakePcbBoard.fields({
                    PRIMITIVEINDEX: 3,
                    PRIMITIVEOBJECTID: REGION_ID,
                    TYPE: 'Mask'
                })
            ],
            [
                'SmartUnions/Data',
                FakePcbBoard.fields({
                    UNIONINDEX: 7,
                    PRIMITIVEOBJECTID0: REGION_ID,
                    PRIMITIVEINDEX0: 2
                })
            ]
        ]
    )
    const { regions, rawRecords } = native.pcb

    assert.deepEqual(
        regions.map((region) => region.netIndex),
        [0, 2, 3]
    )
    assert.deepEqual(
        regions.map((region) => Boolean(region.extendedPrimitiveInformation)),
        [false, false, true]
    )
    assert.deepEqual(
        regions.map((region) => region.unionMemberships?.length),
        [undefined, 1, undefined]
    )
    assert.deepEqual(
        rawRecords.map((raw) => raw.parsed),
        [true, false, true, true]
    )
    assert.deepEqual(
        native.diagnostics.filter(({ code }) => code === UNREADABLE),
        [
            {
                severity: 'warning',
                code: UNREADABLE,
                message:
                    'Skipped 1 of 4 region records in Regions6/Data that could not be read.'
            }
        ]
    )
    assert.ok(PcbSvgRenderer.render(native))
    assert.ok(PcbScene3dBuilder.build(native))
})

/**
 * Verifies a stream whose frames break off keeps what stands in front, and
 * no length or count leads outside of the bytes.
 */
test('broken frames end the regions of a stream', () => {
    const whole = FakeRegions.record(SQUARE)
    const cut = FakeRegions.record(FakeRegions.ring(256)).subarray(0, 900)
    const native = board('Regions6', [whole, cut, whole])

    assert.equal(native.pcb.regions.length, 1)
    assert.match(
        native.diagnostics.find(({ code }) => code === UNREADABLE).message,
        /Skipped 2 of 3 /u
    )

    for (let size = 0; size < whole.length; size += 1) {
        const bytes = Uint8Array.from(whole.subarray(0, size))
        assert.equal(AltiumPcbRegionRecord.read(bytes, false), null)
        if (size < 5) continue
        // The same bytes with a length that fits them.
        new DataView(bytes.buffer).setUint32(1, size - 5, true)
        assert.equal(AltiumPcbRegionRecord.read(bytes, false), null)
    }
    assert.deepEqual(AltiumPcbRegionRecord.split(undefined, undefined), {
        count: 0,
        records: []
    })
})

/**
 * Verifies regions of footprints are read the same way and keep their place
 * among the other records.
 */
test('footprints keep regions with 256 corners in their order', () => {
    const contours = [256, 4, 512].map(ring)
    const [first, second, third] = contours.map((corners, index) =>
        FakeRegions.record(corners, { holes: index ? [] : HOLES })
    )
    const damaged = FakeRegions.record(SQUARE, { statedCorners: 4000000000 })
    const { regions, ...rest } = footprint([
        first,
        FakePcbBoard.pad('1'),
        second,
        damaged,
        third,
        FakePcbBoard.pad('2')
    ])

    assert.deepEqual(
        regions.map((region) => places(region.points)),
        contours
    )
    assert.deepEqual(
        rest.primitiveOrder.map(({ collection, index }) => [collection, index]),
        [
            ['regions', 0],
            ['pads', 0],
            ['regions', 1],
            ['regions', 2],
            ['pads', 1]
        ]
    )
    assert.equal(rest.primitiveCount, 5)
    assert.deepEqual(
        rest.rawRecords.map((raw) => raw.parsed),
        [true, true, true, false, true, true]
    )
    assert.deepEqual(
        rest.unknownRecords.map(({ typeId }) => typeId),
        [REGION_ID]
    )
})

/**
 * Places corners on a circle of the usual size, for use with `map`.
 * @param {number} count Number of corners.
 * @returns {{ x: number, y: number }[]}
 */
function ring(count) {
    return FakeRegions.ring(count)
}
