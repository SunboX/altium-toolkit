// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const { arc, component, fill, parse, track } = FakePcbBoard
const TOP = 1
const MID_1 = 2
const MID_2 = 3
const BOTTOM = 32
const PLANE = 39
const MULTI_LAYER = 74
const CUTOUT = 1

/**
 * Parses a board with four signal layers, two nets, and a part on each side.
 * @param {object} shapes Records by kind. Regions are given as `regions`.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[], model: Record<string, any>[] }}
 */
function boardWith({ regions = [], ...shapes }) {
    return parse({
        board: {
            LAYER1NEXT: MID_1,
            LAYER2NEXT: MID_2,
            LAYER3NEXT: BOTTOM,
            LAYER32NEXT: 0
        },
        components: [component('U1'), component('U2', { LAYER: 'BOTTOM' })],
        streams: [
            [
                'Nets6/Data',
                Buffer.concat(
                    ['FAKE_A', 'FAKE_B'].map((NAME) =>
                        FakePcbBoard.fields({
                            SELECTION: 'FALSE',
                            LAYER: 'TOP',
                            NAME
                        })
                    )
                )
            ],
            ...FakeRegions.storage('Regions6', regions)
        ],
        ...shapes
    })
}

/**
 * Connects a track, an arc, or a fill to a net.
 * @param {Buffer} record Encoded record.
 * @param {number} net Index of the net.
 * @returns {Buffer} Connected copy.
 */
function connected(record, net) {
    const copy = Buffer.from(record)
    copy.writeUInt16LE(net, 8)

    return copy
}

/** Verifies curves, which straight tracks cannot stand for. */
test('copper arcs of parts become traces that state their shape', () => {
    const { rows } = boardWith({
        arcs: [
            arc([100, 100, 50], [0, 90], { layer: TOP, owner: 0 }),
            arc([100, 100, 50], [0, 360], { layer: MID_2, owner: 1, width: 4 }),
            arc([100, 100, 50], [0, 90], { layer: TOP, owner: 0, width: 0 })
        ]
    })
    const [first, second] = rows('pcb_component').map(
        (row) => row.pcb_component_id
    )
    const [quarter, circle, ...others] = rows('pcb_trace')

    assert.equal(others.length, 0)
    assert.equal(quarter.pcb_component_id, first)
    assert.equal(quarter.shape, 'arc')
    assert.deepEqual(quarter.start, { x: 3.81, y: -2.54 })
    assert.deepEqual(quarter.end, { x: 2.54, y: -3.81 })
    assert.deepEqual(quarter.route[0], {
        route_type: 'wire',
        ...quarter.start,
        width: 0.254,
        layer: 'top'
    })
    assert.equal('source_trace_id' in quarter, false)

    assert.equal(circle.pcb_component_id, second)
    assert.equal(circle.shape, 'circle')
    assert.deepEqual(circle.center, { x: 2.54, y: -2.54 })
    assert.equal(circle.radius, 1.27)
    assert.equal(circle.stroke_width, 0.1016)
    assert.ok(circle.route.every((point) => point.layer === 'inner2'))
    assert.notEqual(quarter.pcb_trace_id, circle.pcb_trace_id)
})

/** Verifies areas, turned ones and such with a hole among them. */
test('copper fills and regions of parts become copper pours', () => {
    const square = (from, to) => [
        { x: from, y: from },
        { x: to, y: from },
        { x: to, y: to },
        { x: from, y: to }
    ]
    const { rows } = boardWith({
        fills: [
            fill([0, 0, 200, 100], { layer: TOP, owner: 0 }),
            fill([0, 0, 200, 100], { layer: MID_1, owner: 0, rotation: 45 })
        ],
        regions: [
            FakeRegions.record(square(0, 400), {
                layer: BOTTOM,
                owner: 1,
                holes: [square(100, 200)]
            }),
            FakeRegions.record(square(0, 400), {
                layer: TOP,
                owner: 1,
                kind: CUTOUT
            })
        ]
    })
    const [first, second] = rows('pcb_component').map(
        (row) => row.pcb_component_id
    )
    const pours = rows('pcb_copper_pour')
    const [flat, turned, region] = pours

    assert.deepEqual(
        pours.map((row) => [row.pcb_component_id, row.layer, row.shape]),
        [
            [first, 'top', 'polygon'],
            [first, 'inner1', 'polygon'],
            [second, 'bottom', 'polygon']
        ]
    )
    assert.equal(new Set(pours.map((row) => row.pcb_copper_pour_id)).size, 3)
    assert.ok(pours.every((row) => row.fill && row.stroke_width === 0))
    assert.deepEqual(flat.points, [
        { x: 0, y: -2.54 },
        { x: 5.08, y: -2.54 },
        { x: 5.08, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: -2.54 }
    ])
    assert.equal(turned.points.length, 5)
    // Outline and hole are closed lines, joined by a cut there and back.
    assert.equal(region.points.length, 5 + 5 + 2)
})

/** Verifies one shape on every layer, and the nets of all rows. */
test('copper shapes of parts keep their layers and nets', () => {
    const { rows } = boardWith({
        tracks: [connected(track([0, 0, 50, 0], { layer: TOP, owner: 0 }), 0)],
        arcs: [
            connected(arc([0, 0, 50], [0, 90], { layer: TOP, owner: 0 }), 0),
            connected(arc([0, 0, 50], [0, 90], { layer: TOP, owner: 1 }), 1),
            connected(arc([0, 0, 90], [0, 90], { layer: TOP, owner: 1 }), 1)
        ],
        fills: [
            connected(fill([0, 0, 50, 50], { layer: MULTI_LAYER, owner: 0 }), 1)
        ]
    })
    const nets = new Map(
        rows('source_net').map((row) => [row.source_net_id, row.name])
    )
    const sources = rows('source_trace')
    const netOf = new Map(
        sources.map((row) => [
            row.source_trace_id,
            nets.get(row.connected_source_net_ids[0])
        ])
    )
    const pours = rows('pcb_copper_pour')

    assert.equal(netOf.size, sources.length)
    assert.deepEqual(
        rows('pcb_trace').map((row) => netOf.get(row.source_trace_id)),
        ['FAKE_A', 'FAKE_A', 'FAKE_B', 'FAKE_B']
    )
    assert.deepEqual(
        pours.map((row) => [
            row.layer,
            row.net_name,
            nets.get(row.source_net_id)
        ]),
        ['top', 'inner1', 'inner2', 'bottom'].map((layer) => [
            layer,
            'FAKE_B',
            'FAKE_B'
        ])
    )
    assert.equal(new Set(pours.map((row) => row.pcb_copper_pour_id)).size, 4)
})

/** Verifies what is no copper of a part. */
test('keepouts, gaps in planes, and copper of the board belong to no part', () => {
    const { rows } = boardWith({
        arcs: [
            arc([0, 0, 50], [0, 90], { layer: TOP }),
            FakePcbBoard.keepout(
                arc([0, 0, 50], [0, 90], { layer: TOP, owner: 0 })
            )
        ],
        fills: [
            fill([0, 0, 50, 50], { layer: TOP }),
            fill([0, 0, 50, 50], { layer: PLANE, owner: 0 }),
            FakePcbBoard.keepout(fill([0, 0, 50, 50], { layer: TOP, owner: 0 }))
        ]
    })

    assert.deepEqual(rows('pcb_trace'), [])
    assert.deepEqual(rows('pcb_copper_pour'), [])
})
