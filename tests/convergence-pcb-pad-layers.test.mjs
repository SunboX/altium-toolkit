// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbCopperLayers } from '../src/convergence/AltiumPcbCopperLayers.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { component, pad, parse } = FakePcbBoard
const TOP = 1
const BOTTOM = 32
const TOP_OVERLAY = 33
const BOTTOM_OVERLAY = 34
const TOP_PASTE = 35
const BOTTOM_PASTE = 36
const TOP_MASK = 37
const MECHANICAL = 70
const MULTI_LAYER = 74
const ROUND = 1

/**
 * Parses a board with one part and some pads.
 * @param {Buffer[]} pads Pad records.
 * @param {Record<string, string | number>} [board] Fields of the board.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[], model: Record<string, any>[] }}
 */
function boardWith(pads, board) {
    return parse({ board, components: [component('U1')], pads })
}

/**
 * Lists the rows that stand for drawn pads without their ids.
 * @param {Record<string, any>[]} model Canonical rows.
 * @returns {Record<string, any>[]}
 */
function drawn(model) {
    return model
        .filter((row) =>
            /^pcb_(solder_paste|silkscreen_|fabrication_note_|note_)/u.test(
                row.type
            )
        )
        .map((row) =>
            Object.fromEntries(
                Object.entries(row).filter(([name]) => !name.endsWith('_id'))
            )
        )
}

/**
 * Verifies every kind of layer, and that the native pads stay complete.
 */
test('pads on layers without copper follow the meaning of the layer', () => {
    const layers = [
        TOP_PASTE,
        BOTTOM_PASTE,
        TOP_OVERLAY,
        BOTTOM_OVERLAY,
        TOP_MASK,
        MECHANICAL
    ]
    const { native, model, rows } = boardWith([
        pad('1'),
        ...layers.map((layer) => pad('1', { layer }))
    ])

    assert.equal(native.pcb.pads.length, 7)
    assert.deepEqual(
        drawn(model).map((row) => [row.type, row.layer, row.source_layer]),
        [
            ['pcb_solder_paste', 'top', 'F.Paste'],
            ['pcb_solder_paste', 'bottom', 'B.Paste'],
            ['pcb_silkscreen_rect', 'top', 'F.SilkS'],
            ['pcb_silkscreen_rect', 'bottom', 'B.SilkS'],
            ['pcb_fabrication_note_rect', 'top', 'F.Mask'],
            ['pcb_fabrication_note_rect', 'top', 'User.14']
        ]
    )
    const part = rows('pcb_component')[0].pcb_component_id
    for (const { type } of drawn(model)) {
        for (const row of rows(type)) assert.equal(row.pcb_component_id, part)
    }
    for (const type of ['pcb_smtpad', 'pcb_port', 'source_port']) {
        assert.equal(rows(type).length, 1, type)
    }
    const ids = model
        .filter((row) => row.type.startsWith('pcb_'))
        .map((row) => row[row.type + '_id'])
    assert.equal(new Set(ids).size, ids.length)
})

/**
 * Verifies a mechanical layer of the board, which has no side, takes the side
 * of its part.
 */
test('drawn pads of a part on the bottom lie on the bottom', () => {
    const { model } = parse({
        components: [component('U1', { LAYER: 'BOTTOM' })],
        pads: [pad('1', { layer: MECHANICAL })]
    })

    assert.equal(drawn(model)[0].layer, 'bottom')
})

/**
 * Verifies drawn pads that belong to no part name none and are notes. A
 * mechanical layer has no side then.
 */
test('drawn pads without a part are notes', () => {
    const owner = FakePcbBoard.NOTHING
    const { model } = boardWith([
        pad('', { owner, layer: MECHANICAL, shape: ROUND }),
        pad('', { owner, layer: BOTTOM_OVERLAY }),
        pad('', { owner, layer: TOP_PASTE })
    ])
    const notes = drawn(model)

    assert.deepEqual(
        notes.map((row) => [row.type, row.layer]),
        [
            ['pcb_note_rect', undefined],
            ['pcb_note_rect', 'bottom'],
            ['pcb_solder_paste', 'top']
        ]
    )
    assert.equal(notes[0].corner_radius, 0.508)
    assert.ok(
        model.every(
            (row) => !('pcb_component_id' in row && !row.pcb_component_id)
        )
    )
})

/**
 * Verifies round, long, and turned pads keep their area.
 */
test('drawn pads keep their shape', () => {
    const long = { width: 100, height: 40 }
    const shapes = (layer) =>
        drawn(
            boardWith([
                pad('1', { layer, shape: ROUND }),
                pad('1', { layer, shape: ROUND, ...long }),
                pad('1', { layer, ...long, rotation: 270 }),
                pad('1', { layer, ...long, rotation: 30 })
            ]).model
        ).map(({ source_layer: sourceLayer, ...row }) => row)
    // The rows turn the board upside down, so 30 degrees become -30, which is
    // 60 degrees for the area with its sides swapped.
    const center = { x: 2.54, y: -2.54 }
    const wide = { width: 2.54, height: 1.016 }
    const upright = { width: 1.016, height: 2.54 }
    const layer = 'top'
    const filled = {
        is_filled: true,
        has_stroke: false,
        fill: true,
        stroke_width: 0
    }

    assert.deepEqual(shapes(TOP_PASTE), [
        {
            type: 'pcb_solder_paste',
            layer,
            shape: 'circle',
            ...center,
            radius: 0.508
        },
        {
            type: 'pcb_solder_paste',
            layer,
            shape: 'pill',
            ...center,
            ...wide,
            radius: 0.508
        },
        {
            type: 'pcb_solder_paste',
            layer,
            shape: 'rect',
            ...center,
            ...upright
        },
        {
            type: 'pcb_solder_paste',
            layer,
            shape: 'rotated_rect',
            ...center,
            ...upright,
            ccw_rotation: 60
        }
    ])
    assert.deepEqual(shapes(TOP_OVERLAY), [
        {
            type: 'pcb_silkscreen_circle',
            layer,
            center,
            radius: 0.508,
            ...filled
        },
        { type: 'pcb_silkscreen_pill', layer, center, ...wide },
        { type: 'pcb_silkscreen_rect', layer, center, ...upright, ...filled },
        {
            type: 'pcb_silkscreen_rect',
            layer,
            center,
            ...upright,
            ccw_rotation: 60,
            ...filled
        }
    ])
    assert.deepEqual(
        shapes(MECHANICAL).map((row) => [row.type, row.corner_radius]),
        [
            ['pcb_fabrication_note_rect', 0.508],
            ['pcb_fabrication_note_rect', 0.508],
            ['pcb_fabrication_note_rect', undefined],
            ['pcb_fabrication_note_rect', undefined]
        ]
    )
})

/**
 * Verifies the hole of a drawn pad is still drilled, but without copper.
 */
test('drawn pads keep their hole', () => {
    const { model, rows } = boardWith([
        pad('1', { layer: MECHANICAL, hole: 20 })
    ])

    assert.equal(drawn(model).length, 1)
    assert.equal(rows('pcb_plated_hole').length, 0)
    assert.equal(rows('pcb_hole').length, 1)
    assert.equal(rows('pcb_hole')[0].hole_diameter, 0.508)
    assert.equal(rows('pcb_port').length, 0)
})

/**
 * Verifies a drawn pad in front takes neither the pin nor the shape of the
 * pads behind it.
 */
test('drawn pads leave the pads behind them alone', () => {
    const { rows } = boardWith([
        pad('1', { layer: TOP_OVERLAY, shape: ROUND, width: 90 }),
        pad('1', { x: 200, shape: ROUND, width: 80 }),
        pad('1', { x: 300, layer: BOTTOM }),
        pad('2', { x: 400, layer: MULTI_LAYER, hole: 20 })
    ])

    assert.deepEqual(
        rows('source_port').map((row) => row.name),
        ['1', '2']
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => [
            row.x,
            row.shape,
            row.width,
            row.layer
        ]),
        [
            [5.08, 'pill', 2.032, 'top'],
            [7.62, 'rect', 1.016, 'bottom']
        ]
    )
    assert.equal(rows('pcb_plated_hole').length, 1)
    const known = new Set(rows('source_port').map((row) => row.source_port_id))
    assert.ok(rows('pcb_port').every((row) => known.has(row.source_port_id)))
})

/**
 * Verifies inner layers are named by their place in the stack, not by their
 * number.
 */
test('pads on inner layers name their place in the stack', () => {
    const pads = [2, 39, 5, TOP].map((layer, index) =>
        pad(String(index), { layer })
    )
    const layersOf = (fields) => {
        const { rows } = boardWith(pads, fields)
        const names = rows('pcb_smtpad').map((row) => row.layer)
        assert.deepEqual(
            rows('pcb_port').map((row) => row.layers),
            names.map((name) => [name])
        )
        return names
    }

    assert.deepEqual(
        layersOf({
            LAYER1NEXT: 39,
            LAYER39NEXT: 5,
            LAYER5NEXT: 2,
            LAYER2NEXT: BOTTOM,
            LAYER32NEXT: 0
        }),
        ['inner3', 'inner1', 'inner2', 'top']
    )
    // Without a stack the number of the layer has to do.
    assert.deepEqual(layersOf(), ['inner1', 'inner1', 'inner4', 'top'])
})

/**
 * Verifies the stack is read from the board only and never runs in circles.
 */
test('the copper stack is read from the board record', () => {
    const read = (fields, sourceStream = 'Board6/Data') =>
        AltiumPcbCopperLayers.read([{ fields, sourceStream }])

    assert.deepEqual(read({ LAYER1NEXT: '2', LAYER2NEXT: '32' }), [1, 2, 32])
    assert.deepEqual(read({ LAYER1NEXT: '2', LAYER2NEXT: '1' }), [1, 2])
    assert.deepEqual(read({ LAYER1NEXT: '0' }), [])
    assert.deepEqual(read({}), [])
    assert.deepEqual(read({ LAYER1NEXT: '32' }, 'Nets6/Data'), [])

    const listed = new AltiumPcbCopperLayers({
        layers: [1, 40, 3, 32].map((legacyLayerId) => ({ legacyLayerId }))
    })
    assert.deepEqual(
        [40, 3, 20].map((id) => listed.innerName(id)),
        ['inner1', 'inner2', 'inner19']
    )
})
