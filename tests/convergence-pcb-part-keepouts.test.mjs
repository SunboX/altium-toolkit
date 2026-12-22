// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const { arc, component, fill, keepout, parse, track } = FakePcbBoard
const TOP = 1
const INNER = 2
const BOTTOM = 32
const TOP_OVERLAY = 33
const PLANE = 39
const KEEPOUT = 56
const MECHANICAL = 57
const MULTI_LAYER = 74
const CUTOUT = 1
const MIL = 0.0254
const EVERYTHING = {
    tracks: true,
    vias: true,
    pads: true,
    copperpour: true,
    footprints: false
}
const SQUARE = [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 300, y: 300 },
    { x: 100, y: 300 }
]

/**
 * Parses a board with a part on the top and one on the bottom side, and with
 * an inner layer and a plane.
 * @param {object} objects Records by kind. Regions are given as `regions`.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[], model: Record<string, any>[] }}
 */
function boardWith({ regions = [], ...objects }) {
    return parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER1NEXT: PLANE,
            LAYER39NAME: 'Plane',
            LAYER39NEXT: INNER,
            LAYER2NAME: 'Inner',
            LAYER2NEXT: BOTTOM,
            LAYER32NAME: 'Bottom Layer'
        },
        components: [component('U1'), component('U2', { LAYER: 'BOTTOM' })],
        streams: FakeRegions.storage('Regions6', regions),
        ...objects
    })
}

/**
 * Adds the bytes that newer records have at their end, the last one of which
 * states what a keepout keeps away.
 * @param {Buffer} record Encoded record.
 * @param {number} place Place of the byte in the block.
 * @param {number} restrictions Value of the byte.
 * @returns {Buffer}
 */
function restricted(record, place, restrictions) {
    const content = Buffer.alloc(place + 4)
    record.copy(content, 0, 5)
    content[place] = restrictions
    const head = Buffer.from(record.subarray(0, 5))
    head.writeUInt32LE(content.length, 1)

    return Buffer.concat([head, content])
}

/**
 * Measures the area of a row in square mil.
 * @param {Record<string, any>} row Keepout row.
 * @returns {number}
 */
function area({ points, width, height }) {
    if (!points) return (width * height) / MIL ** 2

    return (
        Math.abs(
            points.reduce((sum, { x, y }, index) => {
                const next = points[(index + 1) % points.length]
                return sum + (x * next.y - next.x * y) / 2
            }, 0)
        ) /
        MIL ** 2
    )
}

/**
 * Verifies two numbers differ by less than a part of the second one.
 * @param {number} actual Measured number.
 * @param {number} expected Expected number.
 * @param {number} [part] Largest difference.
 * @returns {void}
 */
function assertNear(actual, expected, part = 0.005) {
    assert.ok(
        Math.abs(actual - expected) <= Math.abs(expected) * part,
        actual + ' is not close to ' + expected
    )
}

test('keepouts of parts name their part, layers, and targets', () => {
    const { rows } = boardWith({
        fills: [
            keepout(fill([100, 100, 300, 200], { layer: TOP, owner: 0 })),
            keepout(fill([100, 100, 300, 200], { layer: BOTTOM, owner: 1 })),
            keepout(fill([100, 100, 300, 200], { layer: INNER, owner: 0 })),
            keepout(fill([100, 100, 300, 200], { layer: PLANE, owner: 0 })),
            keepout(
                fill([100, 100, 300, 200], { layer: MULTI_LAYER, owner: 0 })
            ),
            fill([100, 100, 300, 200], { layer: KEEPOUT, owner: 1 })
        ]
    })
    const [first, second] = rows('pcb_component').map(
        (row) => row.pcb_component_id
    )
    const found = rows('pcb_keepout')
    const all = ['top', 'inner1', 'inner2', 'bottom']

    assert.deepEqual(
        found.map((row) => [row.pcb_component_id, row.layers]),
        [
            [first, ['top']],
            [second, ['bottom']],
            [first, ['inner2']],
            [first, ['inner1']],
            [first, all],
            [second, all]
        ]
    )
    assert.equal(new Set(found.map((row) => row.pcb_keepout_id)).size, 6)
    const { pcb_keepout_id: id, pcb_component_id: owner, ...row } = found[0]
    assert.deepEqual(row, {
        type: 'pcb_keepout',
        shape: 'rect',
        center: { x: 5.08, y: -3.81 },
        width: 5.08,
        height: 2.54,
        layers: ['top'],
        keepout_targets: EVERYTHING
    })
})

test('keepouts of parts cover the area of their object', () => {
    const options = { layer: TOP, owner: 0 }
    const { rows } = boardWith({
        tracks: [
            keepout(track([100, 100, 200, 100], { ...options, width: 20 }))
        ],
        arcs: [
            keepout(arc([500, 500, 100], [0, 90], { ...options, width: 20 })),
            keepout(arc([500, 500, 100], [90, 0], { ...options, width: 20 })),
            keepout(arc([500, 500, 100], [0, 360], { ...options, width: 20 })),
            keepout(arc([500, 500, 100], [0, 360], { ...options, width: 200 }))
        ],
        regions: [
            FakeRegions.record(SQUARE, {
                ...options,
                keepout: true,
                holes: [
                    [
                        { x: 150, y: 150 },
                        { x: 250, y: 150 },
                        { x: 250, y: 250 },
                        { x: 150, y: 250 }
                    ]
                ]
            })
        ]
    })
    const [line, quarter, rest, ring, disc, region] = rows('pcb_keepout')
    const caps = Math.PI * 10 ** 2
    const band = Math.PI * (110 ** 2 - 90 ** 2)

    assertNear(area(line), 100 * 20 + caps)
    assertNear(area(quarter), band / 4 + caps)
    assertNear(area(rest), (band * 3) / 4 + caps)
    assertNear(area(ring), band)
    assertNear(area(disc), Math.PI * 200 ** 2)
    assertNear(area(region), 200 ** 2 - 100 ** 2)
    // Counted up, the quarter lies right above the center of its circle.
    assertNear(quarter.center.x + quarter.width / 2, 610 * MIL)
    assertNear(quarter.center.y - quarter.height / 2, -610 * MIL)
    assertNear(quarter.center.x - quarter.width / 2, 490 * MIL)
    for (const row of [line, quarter, rest, ring, disc, region]) {
        assert.equal(row.shape, 'rect')
        assert.equal(row.legacy_shape, 'polygon')
    }
})

test('keepouts keep away only what their record states', () => {
    const options = { layer: TOP, owner: 0 }
    const ends = [100, 100, 200, 100]
    const restrictedTrack = (value) =>
        restricted(keepout(track(ends, options)), 45, value)
    const region = FakeRegions.record(SQUARE, { ...options, keepout: true })
    const { native, rows } = boardWith({
        tracks: [
            restrictedTrack(0x1f),
            restrictedTrack(0x02),
            restrictedTrack(0),
            // One kind of pad may stay.
            restrictedTrack(0x0d)
        ],
        arcs: [
            restricted(
                keepout(arc([500, 500, 100], [0, 90], options)),
                56,
                0x01
            )
        ],
        fills: [
            restricted(keepout(fill([100, 100, 300, 200], options)), 46, 0x18)
        ],
        regions: [region]
    })
    const nothing = Object.fromEntries(
        Object.keys(EVERYTHING).map((name) => [name, false])
    )

    assert.deepEqual(
        rows('pcb_keepout').map((row) => row.keepout_targets),
        [
            EVERYTHING,
            { ...nothing, tracks: true },
            { ...nothing, vias: true, copperpour: true },
            { ...nothing, vias: true },
            { ...nothing, pads: true },
            EVERYTHING
        ]
    )
    assert.deepEqual(
        native.pcb.tracks.map((row) => row.keepoutRestrictions),
        [undefined, 0x02, 0, 0x0d]
    )
})

test('only areas that keep others away from copper become keepouts', () => {
    const ends = [100, 100, 200, 100]
    const { rows } = boardWith({
        tracks: [
            track(ends, { layer: TOP, owner: 0 }),
            keepout(track(ends, { layer: TOP })),
            keepout(track(ends, { layer: TOP_OVERLAY, owner: 0 })),
            keepout(track(ends, { layer: MECHANICAL, owner: 0 })),
            keepout(track(ends, { layer: TOP, owner: 0, width: 0 })),
            track(ends, { layer: KEEPOUT })
        ],
        arcs: [keepout(arc([500, 500, 0], [0, 90], { layer: TOP, owner: 0 }))],
        regions: [
            FakeRegions.record(SQUARE, {
                layer: KEEPOUT,
                owner: 0,
                kind: CUTOUT
            })
        ]
    })

    assert.deepEqual(rows('pcb_keepout'), [])
    assert.equal(rows('pcb_trace').length, 1)
})

test('keepouts of boards in the text format keep everything away', () => {
    const fields = { LAYER: 'TOP', KEEPOUT: 'TRUE', COMPONENT: 0 }
    const corners = { X1: '100mil', Y1: '100mil', X2: '200mil', Y2: '200mil' }
    const { rows } = TextBoard.parse([
        TextBoard.record('Component', {
            ID: 0,
            LAYER: 'TOP',
            PATTERN: 'FAKE',
            SOURCEDESIGNATOR: 'U1',
            X: '100mil',
            Y: '100mil'
        }),
        TextBoard.record('Track', { ...fields, ...corners, WIDTH: '10mil' }),
        TextBoard.record('Arc', {
            ...fields,
            'LOCATION.X': '500mil',
            'LOCATION.Y': '500mil',
            RADIUS: '50mil',
            STARTANGLE: 0,
            ENDANGLE: 90,
            WIDTH: '10mil'
        }),
        TextBoard.record('Fill', { ...fields, ...corners, ROTATION: 0 }),
        TextBoard.record('Fill', { ...fields, ...corners, KEEPOUT: 'FALSE' })
    ])

    assert.deepEqual(
        rows('pcb_keepout').map((row) => row.keepout_targets),
        [EVERYTHING, EVERYTHING, EVERYTHING]
    )
})
