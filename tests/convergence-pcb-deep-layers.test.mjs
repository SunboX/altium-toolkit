// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbDeepLayers } from '../src/convergence/AltiumPcbDeepLayers.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { arc, component, fill, keepout, pad, parse, track, via } = FakePcbBoard
const TOP = 1
const BOTTOM = 32
const PLANE = 39
const MULTI_LAYER = 74

/** Ten inner layers. A plane is the ninth, signal layers are all others. */
const INNER = [2, 3, 4, 5, 6, 7, 8, 9, PLANE, 10]

/**
 * States the order of the copper layers of a board.
 * @param {number[]} inner Numbers of the inner layers from the top.
 * @returns {Record<string, number>} Fields of the board record.
 */
function stackOf(inner) {
    const layers = [TOP, ...inner, BOTTOM]

    return Object.fromEntries(
        layers.map((layer, index) => [
            'LAYER' + layer + 'NEXT',
            layers[index + 1] || 0
        ])
    )
}

/**
 * Lists the layer and the exact layer of rows or points.
 * @param {Record<string, any>[]} entries Rows or points.
 * @returns {(string | undefined)[][]}
 */
function namesOf(entries) {
    return entries.map((entry) => [entry.layer, entry.source_layer])
}

/**
 * Verifies boards with as many inner layers as Circuit JSON knows need no
 * further statement.
 */
test('eight inner layers have names of their own', () => {
    const inner = INNER.slice(0, 8)
    const { rows } = parse({
        board: stackOf(inner),
        components: [component('U1')],
        pads: inner.map((layer) => pad('1', { layer })),
        tracks: inner.map((layer) => track([0, 0, 90, 0], { layer })),
        vias: [via(100, 8, 9)]
    })
    const names = inner.map((_layer, index) => ['inner' + (index + 1)])
    const expected = names.map(([name]) => [name, undefined])

    assert.deepEqual(namesOf(rows('pcb_smtpad')), expected)
    assert.deepEqual(
        rows('pcb_trace').map(({ route }) => namesOf(route)),
        expected.map((name) => [name, name])
    )
    assert.deepEqual(rows('pcb_via')[0].layers, ['inner7', 'inner8'])
    assert.equal('source_layers' in rows('pcb_via')[0], false)
    assert.equal(rows('pcb_board')[0].num_layers, 10)
})

/**
 * Verifies the board tells Altium's numbers of the layers that rows only count.
 * Planes and layers out of turn have other numbers than their place.
 */
test('boards list the numbers of their copper layers from the top', () => {
    const idsOf = (options) =>
        parse(options).rows('pcb_board')[0].altium_copper_layer_ids
    const mixed = [2, PLANE, 5, 3]

    assert.deepEqual(idsOf({ board: stackOf(INNER) }), [TOP, ...INNER, BOTTOM])
    assert.deepEqual(idsOf({ board: stackOf(mixed) }), [TOP, ...mixed, BOTTOM])
    assert.equal(idsOf({ board: stackOf([]) }), undefined)
    assert.equal(idsOf({ tracks: [track([0, 0, 90, 0])] }), undefined)
})

/**
 * Verifies pads and their ports below the eighth inner layer. Circuit JSON has
 * no name for these layers.
 */
test('pads on deeper layers state their exact layer', () => {
    const { rows } = parse({
        board: stackOf(INNER),
        components: [component('U1')],
        pads: [9, PLANE, 10].map((layer, index) =>
            pad(String(index + 1), { layer })
        )
    })

    assert.deepEqual(namesOf(rows('pcb_smtpad')), [
        ['inner8', undefined],
        ['inner8', 'In9.Cu'],
        ['inner8', 'In10.Cu']
    ])
    assert.deepEqual(
        rows('pcb_port').map((row) => [row.layers, row.source_layers]),
        [
            [['inner8'], undefined],
            [['inner8'], ['In9.Cu']],
            [['inner8'], ['In10.Cu']]
        ]
    )
    assert.equal(rows('pcb_board')[0].num_layers, 12)
})

/**
 * Verifies a pad and a track on all layers miss none of them, and that their
 * rows have ids of their own.
 */
test('objects on all layers have a row on every deeper layer', () => {
    const { rows } = parse({
        board: stackOf(INNER),
        components: [component('U1')],
        pads: [pad('1', { layer: MULTI_LAYER })],
        tracks: [track([0, 0, 90, 0], { layer: MULTI_LAYER })]
    })
    const expected = [
        ['top', undefined],
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((place) => [
            'inner' + place,
            undefined
        ]),
        ['inner8', 'In9.Cu'],
        ['inner8', 'In10.Cu'],
        ['bottom', undefined]
    ]
    const [pads, traces] = [rows('pcb_smtpad'), rows('pcb_trace')]

    assert.deepEqual(namesOf(pads), expected)
    assert.deepEqual(namesOf(traces.map(({ route }) => route[0])), expected)
    assert.equal(new Set(pads.map((row) => row.pcb_smtpad_id)).size, 12)
    assert.equal(new Set(traces.map((row) => row.pcb_trace_id)).size, 12)
})

/**
 * Verifies tracks, vias, and the copper and keepouts of parts.
 */
test('copper on deeper layers states its exact layer', () => {
    const { rows } = parse({
        board: stackOf(INNER),
        components: [component('U1')],
        tracks: [
            track([0, 0, 90, 0], { layer: 10 }),
            keepout(track([0, 50, 90, 50], { layer: 10, owner: 0 }))
        ],
        arcs: [arc([100, 100, 40], [0, 90], { layer: 10, owner: 0 })],
        fills: [
            fill([0, 0, 50, 50], { layer: 10, owner: 0 }),
            fill([0, 0, 50, 50], { layer: 2, owner: 0 })
        ],
        vias: [via(100, 10, 3), via(200, 10, PLANE), via(300, TOP, BOTTOM)]
    })

    for (const { route } of rows('pcb_trace')) {
        for (const names of namesOf(route)) {
            assert.deepEqual(names, ['inner8', 'In10.Cu'])
        }
    }
    assert.equal(rows('pcb_trace').length, 2)
    assert.deepEqual(namesOf(rows('pcb_copper_pour')), [
        ['inner8', 'In10.Cu'],
        ['inner1', undefined]
    ])
    assert.deepEqual(
        [...rows('pcb_via'), ...rows('pcb_keepout')].map((row) => [
            row.layers,
            row.source_layers
        ]),
        [
            [
                ['inner2', 'inner8'],
                ['In2.Cu', 'In10.Cu']
            ],
            [['inner8'], ['In9.Cu', 'In10.Cu']],
            [['top', 'bottom'], undefined],
            [['inner8'], ['In10.Cu']]
        ]
    )
})

/**
 * Verifies rows without deep layers are the same objects as before, and that
 * rows with some are copies.
 */
test('only rows on deeper layers are copied', () => {
    const plain = { type: 'pcb_via', layers: ['top', 'inner8', 'bottom'] }
    const route = [{ layer: 'inner2' }, { layer: 'inner30' }]
    const trace = Object.freeze({ type: 'pcb_trace', route })
    const text = { type: 'pcb_copper_text', layer: 'inner9' }

    assert.equal(AltiumPcbDeepLayers.named(plain), plain)
    assert.deepEqual(AltiumPcbDeepLayers.named(trace).route, [
        { layer: 'inner2' },
        { layer: 'inner8', source_layer: 'In30.Cu' }
    ])
    assert.equal(AltiumPcbDeepLayers.named(trace).route[0], route[0])
    assert.deepEqual(AltiumPcbDeepLayers.named(text), {
        type: 'pcb_copper_text',
        layer: 'inner8',
        source_layer: 'In9.Cu'
    })
    assert.equal(text.layer, 'inner9')
    assert.deepEqual(
        AltiumPcbDeepLayers.named({ layers: ['top', 'inner9', 'bottom'] }),
        {
            layers: ['top', 'inner8', 'bottom'],
            source_layers: ['F.Cu', 'In9.Cu', 'B.Cu']
        }
    )
})
