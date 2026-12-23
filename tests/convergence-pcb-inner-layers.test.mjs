// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbCopperLayers } from '../src/convergence/AltiumPcbCopperLayers.mjs'
import { AltiumPcbTextProjection } from '../src/convergence/AltiumPcbTextProjection.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { component, frame, pad, parse, via } = FakePcbBoard
const TOP = 1
const BOTTOM = 32
const PLANE = 39
const TOP_OVERLAY = 33
const MULTI_LAYER = 74

/** A plane, the third, and the first signal layer inside, in this order. */
const STACK = {
    LAYER1NEXT: PLANE,
    LAYER39NEXT: 4,
    LAYER4NEXT: 2,
    LAYER2NEXT: BOTTOM,
    LAYER32NEXT: 0
}

/**
 * Encodes one track.
 * @param {number} layer Layer number.
 * @param {number} x Place in mil.
 * @returns {Buffer}
 */
function track(layer, x) {
    const [record] = frame(layer, [
        [x, 100],
        [x, 300]
    ])

    return record
}

/**
 * Lists the layers of every trace, and checks that no trace changes its layer.
 * @param {Record<string, any>[]} traces Trace rows.
 * @returns {string[]}
 */
function layersOf(traces) {
    return traces.map(({ route }) => {
        assert.equal(route.length, 2)
        assert.equal(route[0].layer, route[1].layer)
        return route[0].layer
    })
}

/**
 * Verifies tracks on inner layers name their place in the stack.
 */
test('tracks on inner layers name their place in the stack', () => {
    const tracks = [TOP, 2, 4, BOTTOM].map((layer, index) =>
        track(layer, 100 * (index + 1))
    )
    const { rows, native } = parse({ board: STACK, tracks })
    const traces = rows('pcb_trace')

    assert.deepEqual(layersOf(traces), ['top', 'inner3', 'inner2', 'bottom'])
    assert.deepEqual(
        traces.map(({ route }) => route.map(({ x }) => x)),
        [
            [2.54, 2.54],
            [5.08, 5.08],
            [7.62, 7.62],
            [10.16, 10.16]
        ]
    )
    assert.deepEqual(
        native.pcb.tracks.map(({ layerId }) => layerId),
        [TOP, 2, 4, BOTTOM]
    )
    // Without a stack the number of the layer has to do.
    assert.deepEqual(layersOf(parse({ tracks }).rows('pcb_trace')), [
        'top',
        'inner1',
        'inner3',
        'bottom'
    ])
})

/**
 * Verifies the gaps of a plane are no traces, but stay in the native model.
 */
test('tracks on planes are gaps and no traces', () => {
    const { rows, native } = parse({
        board: STACK,
        tracks: [track(PLANE, 100), track(2, 200)]
    })

    assert.equal(native.pcb.tracks.length, 2)
    assert.deepEqual(layersOf(rows('pcb_trace')), ['inner3'])
    assert.deepEqual(
        rows('source_trace').map((row) => row.source_trace_id),
        rows('pcb_trace').map((row) => row.source_trace_id)
    )
})

/**
 * Verifies tracks that are marked as keepouts are no traces on any layer, but
 * stay in the native model.
 */
test('keepout tracks on copper layers are no traces', () => {
    const keepout = (layer, x) => {
        const record = Buffer.from(track(layer, x))
        // Behind the object id and the length come the layer and two flags.
        record[7] = 2
        return record
    }
    const layers = [TOP, 2, BOTTOM, MULTI_LAYER]
    const { rows, native } = parse({
        board: STACK,
        tracks: [
            ...layers.map((layer, index) => keepout(layer, 100 * (index + 1))),
            track(TOP, 500),
            track(BOTTOM, 600)
        ]
    })
    const traces = rows('pcb_trace')

    assert.deepEqual(layersOf(traces), ['top', 'bottom'])
    assert.deepEqual(
        traces.map(({ route }) => route[0].x),
        [12.7, 15.24]
    )
    assert.deepEqual(
        rows('source_trace').map((row) => row.source_trace_id),
        traces.map((row) => row.source_trace_id)
    )
    assert.deepEqual(
        native.pcb.tracks.map(({ layerId, isKeepout }) => [
            layerId,
            Boolean(isKeepout)
        ]),
        [...layers.map((layer) => [layer, true]), [TOP, false], [BOTTOM, false]]
    )
})

/**
 * Verifies a track of the multi-layer has a trace on every copper layer.
 */
test('tracks on all layers have a trace on each of them', () => {
    const { rows } = parse({
        board: STACK,
        tracks: [track(MULTI_LAYER, 100), track(TOP, 200)]
    })
    const traces = rows('pcb_trace')

    assert.deepEqual(layersOf(traces), [
        'top',
        'inner1',
        'inner2',
        'inner3',
        'bottom',
        'top'
    ])
    assert.equal(new Set(traces.map((row) => row.pcb_trace_id)).size, 6)
    assert.equal(new Set(traces.map((row) => row.source_trace_id)).size, 2)
    assert.equal(rows('source_trace').length, 2)
})

/**
 * Verifies vias name the layers at their ends, the upper one first.
 */
test('vias name the layers that they connect', () => {
    const spans = [
        [TOP, BOTTOM],
        [TOP, 4],
        [2, BOTTOM],
        [2, PLANE],
        [BOTTOM, TOP],
        [0, 0],
        [TOP, TOP_OVERLAY]
    ]
    const { rows } = parse({
        board: STACK,
        vias: spans.map(([start, end], index) =>
            via(100 * (index + 1), start, end)
        )
    })

    assert.deepEqual(
        rows('pcb_via').map((row) => row.layers),
        [
            ['top', 'bottom'],
            ['top', 'inner2'],
            ['inner3', 'bottom'],
            ['inner1', 'inner3'],
            ['top', 'bottom'],
            ['top', 'bottom'],
            ['top', 'bottom']
        ]
    )
})

/**
 * Verifies a pad on all layers has a row on each of them, one port, and the
 * shape of every layer.
 */
test('pads on all layers without a hole lie on each of them', () => {
    const { rows } = parse({
        board: STACK,
        components: [component('U1')],
        pads: [
            pad('1', {
                layer: MULTI_LAYER,
                midWidth: 60,
                bottomWidth: 80,
                bottomShape: 1
            }),
            pad('2', { layer: MULTI_LAYER, hole: 20 }),
            pad('3')
        ]
    })
    const pads = rows('pcb_smtpad')
    const ports = rows('pcb_port')

    assert.deepEqual(
        pads.map((row) => [
            row.layer,
            row.shape,
            row.width ?? row.radius * 2,
            row.port_hints[0]
        ]),
        [
            ['top', 'rect', 1.016, '1'],
            ['inner1', 'rect', 1.524, '1'],
            ['inner2', 'rect', 1.524, '1'],
            ['inner3', 'rect', 1.524, '1'],
            ['bottom', 'pill', 2.032, '1'],
            ['top', 'rect', 1.016, '3']
        ]
    )
    assert.equal(new Set(pads.map((row) => row.pcb_smtpad_id)).size, 6)
    assert.deepEqual(
        pads.map((row) => row.pcb_port_id),
        [0, 0, 0, 0, 0, 2].map((index) => ports[index].pcb_port_id)
    )
    assert.deepEqual(
        ports.map((row) => row.layers),
        [
            ['top', 'inner1', 'inner2', 'inner3', 'bottom'],
            ['top', 'bottom'],
            ['top']
        ]
    )
    assert.equal(rows('pcb_plated_hole').length, 1)
    assert.equal(rows('source_port').length, 3)
})

/**
 * Verifies round pads whose width and height differ stay oval below the top.
 */
test('oval pads on all layers are oval on each of them', () => {
    const oval = { layer: MULTI_LAYER, shape: 1, width: 80 }
    const { rows } = parse({
        board: { LAYER1NEXT: 2, LAYER2NEXT: BOTTOM, LAYER32NEXT: 0 },
        components: [component('U1')],
        pads: [
            pad('1', oval),
            pad('2', { ...oval, rotation: 30 }),
            pad('3', { ...oval, midWidth: 40, bottomWidth: 60 })
        ]
    })
    const shapes = (name) =>
        rows('pcb_smtpad')
            .filter((row) => row.port_hints[0] === name)
            .map(({ layer, shape, width, height, radius, ccw_rotation }) => [
                layer,
                shape,
                ...[width, height, radius, ccw_rotation].filter(
                    (value) => value !== undefined
                )
            ])
    const layers = ['top', 'inner1', 'bottom']

    assert.deepEqual(
        shapes('1'),
        layers.map((layer) => [layer, 'pill', 2.032, 1.016, 0.508])
    )
    assert.deepEqual(
        shapes('2'),
        // The model has its y axis downwards, so angles count the other way.
        layers.map((layer) => [layer, 'rotated_pill', 2.032, 1.016, 0.508, 330])
    )
    assert.deepEqual(shapes('3'), [
        ['top', 'pill', 2.032, 1.016, 0.508],
        ['inner1', 'circle', 0.508],
        ['bottom', 'pill', 1.524, 1.016, 0.508]
    ])
})

/**
 * Verifies texts on inner layers. Notes can name a side only, so their KiCad
 * layer tells the place.
 */
test('texts on inner layers name their place in the stack', () => {
    const part = { pcbComponentId: 'part', component: { layer: 'BOTTOM' } }
    const rows = AltiumPcbTextProjection.rows(
        {
            copperLayerIds: [TOP, PLANE, 4, 2, BOTTOM],
            texts: [
                { text: 'A', layerId: 4, componentIndex: 0 },
                { text: 'B', layerId: 4 },
                { text: 'C', layerId: PLANE },
                { text: 'D', layerId: BOTTOM, componentIndex: 0 }
            ]
        },
        'board',
        new Map([['0', part]])
    )

    assert.deepEqual(
        rows.map((row) => [row.type, row.layer, row.source_layer]),
        [
            ['pcb_copper_text', 'inner2', 'In2.Cu'],
            ['pcb_note_text', 'top', 'In2.Cu'],
            // Letters on a plane are gaps in its copper.
            ['pcb_note_text', 'top', 'Cmts.User'],
            ['pcb_copper_text', 'bottom', 'B.Cu']
        ]
    )
})

/**
 * Verifies texts on a plane, which are gaps in its copper. They stay readable
 * as comments, and the number of the plane tells where Altium has them.
 */
test('texts on planes are comments and state their plane', () => {
    const part = { pcbComponentId: 'part', component: { layer: 'TOP' } }
    const texts = AltiumPcbTextProjection.rows(
        {
            copperLayerIds: [TOP, PLANE, 4, 2, BOTTOM],
            texts: [
                { text: 'A', layerId: PLANE, componentIndex: 0 },
                { text: 'B', layerId: PLANE },
                { text: 'C', layerId: 4 }
            ]
        },
        'board',
        new Map([['0', part]])
    )

    assert.deepEqual(
        texts.map((row) => [row.type, row.source_layer, row.altium_layer]),
        [
            ['pcb_fabrication_note_text', 'Cmts.User', PLANE],
            ['pcb_note_text', 'Cmts.User', PLANE],
            ['pcb_note_text', 'In2.Cu', undefined]
        ]
    )
})

/**
 * Verifies a board counts its copper layers, planes included, and none of the
 * other entries of its stack.
 */
test('boards count their copper layers only', () => {
    const entries = [
        ['Paste', 0x01030006],
        ['Overlay', 0x01030008],
        ['Upper', 0x01000001],
        ['Core', 0],
        ['Inside', 0x01000002],
        ['Prepreg', 0],
        ['Lower', 0x0100ffff]
    ]
    const listed = Object.fromEntries(
        entries.flatMap(([name, id], index) => [
            ['V9_STACK_LAYER' + index + '_NAME', name],
            ['V9_STACK_LAYER' + index + '_LAYERID', id]
        ])
    )
    const layers = (board) => {
        const { native, rows } = parse({ board, tracks: [track(TOP, 100)] })
        const [row, ...others] = rows('pcb_board')
        assert.deepEqual(others, [])

        return [native.pcb.layers.length, row.num_layers]
    }

    assert.deepEqual(layers({ ...listed, ...STACK }), [7, 5])
    assert.deepEqual(
        layers({ ...listed, LAYER1NEXT: BOTTOM, LAYER32NEXT: 0 }),
        [7, 2]
    )
    // Without a chain the list of the stack tells its copper layers.
    assert.deepEqual(layers(listed), [7, 3])
    assert.equal(
        parse({ tracks: [track(TOP, 100)] }).rows('pcb_board')[0].num_layers,
        2
    )
})

/**
 * Verifies the names count all inner layers.
 */
test('copper layers are named from the top to the bottom', () => {
    const inner = [2, 3, 4, 5, 6, 7, 8, 9]
    const copper = new AltiumPcbCopperLayers({
        copperLayerIds: [TOP, ...inner, BOTTOM]
    })

    assert.deepEqual(copper.names, [
        'top',
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((place) => 'inner' + place),
        'bottom'
    ])
    assert.equal(copper.count, 10)
    assert.deepEqual(copper.span(9, 8), ['inner7', 'inner8'])
    assert.equal(copper.innerKicadName(9), 'In8.Cu')
    assert.deepEqual(
        [TOP, 3, BOTTOM, TOP_OVERLAY, MULTI_LAYER, undefined].map((id) =>
            copper.name(id)
        ),
        ['top', 'inner2', 'bottom', '', '', '']
    )
    assert.deepEqual(new AltiumPcbCopperLayers({}).names, ['top', 'bottom'])

    // Boards with several stacks list a layer that they share repeatedly.
    const shared = [TOP, 2, PLANE, BOTTOM, TOP, 2, BOTTOM, TOP_OVERLAY]
    assert.equal(
        new AltiumPcbCopperLayers({
            layers: shared.map((legacyLayerId) => ({ legacyLayerId }))
        }).count,
        4
    )
})
