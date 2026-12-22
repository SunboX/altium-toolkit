// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const { arc, component, fill, parse, track } = FakePcbBoard
const TOP = 1
const TOP_OVERLAY = 33
const BOTTOM_OVERLAY = 34
const TOP_PASTE = 35
const BOTTOM_MASK = 38
const KEEPOUT = 56
const MECHANICAL = 57
const MULTI_LAYER = 74
const CUTOUT = 1

/**
 * Parses a board with a part on the top and one on the bottom side.
 * @param {object} drawings Records by kind. Regions are given as `regions`.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[], model: Record<string, any>[] }}
 */
function boardWith({ regions = [], ...drawings }) {
    return parse({
        components: [component('U1'), component('U2', { LAYER: 'BOTTOM' })],
        streams: FakeRegions.storage('Regions6', regions),
        ...drawings
    })
}

/**
 * Lists the rows of drawings without their ids.
 * @param {Record<string, any>[]} model Canonical rows.
 * @returns {Record<string, any>[]}
 */
function drawn(model) {
    return model
        .filter((row) =>
            /^pcb_(silkscreen|fabrication_note|courtyard|note)_/u.test(row.type)
        )
        .map((row) =>
            Object.fromEntries(
                Object.entries(row).filter(([name]) => !name.endsWith('_id'))
            )
        )
}

/**
 * Turns corners in mil into places of the rows, which count `y` down.
 * @param {...[number, number]} corners Corners in mil.
 * @returns {{ x: number, y: number }[]}
 */
function places(...corners) {
    const millimeters = (mil) => Number((mil * 0.0254).toFixed(6)) + 0
    return corners.map(([x, y]) => ({
        x: millimeters(x),
        y: millimeters(-y)
    }))
}

/**
 * Verifies the drawings name their part and stay on their own side.
 */
test('lines of parts become rows of their part', () => {
    const { model, rows } = boardWith({
        tracks: [
            track([0, 0, 100, 50], { layer: TOP_OVERLAY, owner: 0 }),
            track([0, 0, 100, 0], { layer: BOTTOM_OVERLAY, owner: 1 }),
            track([0, 0, 0, 100], { layer: MECHANICAL, owner: 1, width: 4 })
        ]
    })
    const [first, second] = rows('pcb_component').map(
        (row) => row.pcb_component_id
    )
    const lines = rows('pcb_silkscreen_line')

    assert.deepEqual(
        lines.map((row) => row.pcb_component_id),
        [first, second]
    )
    assert.equal(
        new Set(lines.map((row) => row.pcb_silkscreen_line_id)).size,
        2
    )
    assert.equal(rows('pcb_fabrication_note_path')[0].pcb_component_id, second)
    assert.deepEqual(drawn(model), [
        {
            type: 'pcb_silkscreen_line',
            layer: 'top',
            source_layer: 'F.SilkS',
            stroke_width: 0.254,
            x1: 0,
            y1: 0,
            x2: 2.54,
            y2: -1.27
        },
        {
            type: 'pcb_silkscreen_line',
            layer: 'bottom',
            source_layer: 'B.SilkS',
            stroke_width: 0.254,
            x1: 0,
            y1: 0,
            x2: 2.54,
            y2: 0
        },
        // A mechanical layer has no side, so the side of the part counts.
        {
            type: 'pcb_fabrication_note_path',
            layer: 'bottom',
            source_layer: 'User.1',
            stroke_width: 0.1016,
            route: places([0, 0], [0, 100])
        }
    ])
})

/**
 * Verifies the way around, also of arcs that pass the angle zero.
 */
test('arcs keep their way around and full circles their radius', () => {
    const own = { layer: TOP_OVERLAY, owner: 0 }
    const { rows } = boardWith({
        arcs: [
            arc([100, 100, 50], [0, 90], own),
            arc([100, 100, 50], [270, 90], own),
            arc([100, 100, 50], [0, 360], own),
            arc([100, 100, 0], [0, 360], own),
            arc([100, 100, 50], [0, 360], { layer: MECHANICAL, owner: 0 })
        ]
    })
    const [quarter, half] = rows('pcb_silkscreen_path')
    const [start, end, right] = places([150, 100], [100, 150], [150, 100])

    assert.equal(rows('pcb_silkscreen_path').length, 2)
    assert.equal(quarter.shape, 'arc')
    assert.deepEqual([quarter.start, quarter.end], [start, end])
    assert.deepEqual(quarter.route[0], start)
    assert.deepEqual(quarter.route.at(-1), end)
    assert.deepEqual(half.mid, right)
    for (const { x, y } of half.route) {
        const reach = Math.hypot(x - 2.54, y + 2.54)
        assert.ok(Math.abs(reach - 1.27) < 1e-5)
        assert.ok(x >= 2.54 - 1e-6)
    }

    const [circle, ...others] = rows('pcb_silkscreen_circle')
    assert.equal(others.length, 0)
    assert.deepEqual(circle.center, { x: 2.54, y: -2.54 })
    assert.equal(circle.radius, 1.27)
    assert.equal(circle.stroke_width, 0.254)
    // Fabrication notes have no circles, a closed path shows them.
    const [note] = rows('pcb_fabrication_note_path')
    assert.equal(note.shape, 'circle')
    assert.equal(note.radius, 1.27)
    assert.deepEqual(note.route[0], note.route.at(-1))
})

/**
 * Verifies the corners of a turned fill are not turned a second time.
 */
test('fills keep their angle', () => {
    const own = { layer: TOP_OVERLAY, owner: 0 }
    const { model } = boardWith({
        fills: [
            fill([0, 0, 200, 100], own),
            fill([0, 0, 200, 100], { ...own, rotation: 90 }),
            fill([0, 0, 200, 100], { ...own, rotation: 45 })
        ]
    })
    const [flat, upright, oblique] = drawn(model)
    const filled = {
        is_filled: true,
        has_stroke: false,
        fill: true,
        stroke_width: 0
    }
    const [center] = places([100, 50])

    assert.deepEqual(flat, {
        type: 'pcb_silkscreen_rect',
        layer: 'top',
        source_layer: 'F.SilkS',
        ...filled,
        center,
        width: 5.08,
        height: 2.54
    })
    assert.deepEqual(
        [upright.center, upright.width, upright.height],
        [center, 2.54, 5.08]
    )

    assert.equal(oblique.type, 'pcb_silkscreen_path')
    assert.equal(oblique.shape, 'polygon')
    assert.equal(oblique.fill, true)
    assert.equal(oblique.stroke_width, 0)
    assert.equal(oblique.route.length, 5)
    assert.deepEqual(oblique.route[0], oblique.route[4])
    const reach = Number((150 * Math.SQRT1_2 * 0.0254).toFixed(4))
    const width = Math.max(...oblique.route.map(({ x }) => x - center.x))
    assert.ok(Math.abs(width - reach) < 1e-3)
})

/**
 * Verifies areas with a hole, whose line reaches the hole over a cut.
 */
test('regions of parts become closed areas', () => {
    const square = (from, to) => [
        { x: from, y: from },
        { x: to, y: from },
        { x: to, y: to },
        { x: from, y: to }
    ]
    const own = { layer: TOP_PASTE, owner: 0 }
    const { rows } = boardWith({
        regions: [
            FakeRegions.record(square(0, 100), own),
            FakeRegions.record(square(0, 100), {
                layer: BOTTOM_MASK,
                owner: 1,
                holes: [square(25, 75)]
            }),
            FakeRegions.record(square(0, 100), { ...own, kind: CUTOUT })
        ]
    })
    const areas = rows('pcb_fabrication_note_path')

    assert.deepEqual(
        areas.map((row) => [row.layer, row.source_layer, row.shape, row.fill]),
        [
            ['top', 'F.Paste', 'polygon', true],
            ['bottom', 'B.Mask', 'polygon', true]
        ]
    )
    assert.deepEqual(
        areas[0].route,
        places([0, 0], [100, 0], [100, 100], [0, 100], [0, 0])
    )
    const size = areas[1].route.reduce((sum, { x, y }, index, route) => {
        const next = route[(index + 1) % route.length]
        return sum + (x * next.y - next.x * y) / 2
    }, 0)
    // The hole counts against the outline, although the file has both run the
    // same way.
    assert.equal(Math.round(Math.abs(size) / 0.0254 ** 2), 7500)
    for (const corner of places([25, 25], [75, 25], [75, 75], [25, 75])) {
        assert.ok(
            areas[1].route.some(({ x, y }) => x === corner.x && y === corner.y)
        )
    }
})

/**
 * Verifies the kinds that a board states for its mechanical layers.
 */
test('mechanical layers follow the purpose that the board states', () => {
    const on = (layer) => track([0, 0, 100, 0], { layer, owner: 0 })
    const { model, native } = boardWith({
        board: {
            LAYER58MECHKIND: 'AssemblyTop',
            LAYER59MECHKIND: 'AssemblyBottom',
            LAYER60MECHKIND: 'CourtyardTop',
            LAYER61MECHKIND: 'CourtyardBottom',
            LAYER62MECHKIND: 'Dimensions'
        },
        tracks: [57, 58, 59, 60, 61, 62].map(on),
        arcs: [arc([0, 0, 50], [0, 360], { layer: 60, owner: 0 })],
        fills: [fill([0, 0, 50, 50], { layer: 60, owner: 0 })],
        regions: [
            FakeRegions.record(FakeRegions.ring(3), { layer: 60, owner: 0 })
        ]
    })

    assert.equal(native.pcb.mechanicalLayerKinds[60], 'CourtyardTop')
    assert.deepEqual(
        drawn(model).map((row) => [row.type, row.layer, row.source_layer]),
        [
            ['pcb_fabrication_note_path', 'top', 'User.1'],
            ['pcb_fabrication_note_path', 'top', 'F.Fab'],
            ['pcb_fabrication_note_path', 'bottom', 'B.Fab'],
            ['pcb_courtyard_outline', 'top', 'F.CrtYd'],
            ['pcb_courtyard_outline', 'bottom', 'B.CrtYd'],
            ['pcb_fabrication_note_path', 'top', 'User.6'],
            ['pcb_courtyard_circle', 'top', 'F.CrtYd'],
            ['pcb_courtyard_rect', 'top', 'F.CrtYd'],
            ['pcb_courtyard_polygon', 'top', 'F.CrtYd']
        ]
    )
})

/**
 * Verifies what is no drawing of a part: drawings of the board, copper, and
 * keepouts.
 */
test('other lines and areas of a board are no drawings of parts', () => {
    const ends = [0, 0, 100, 0]
    const { model } = boardWith({
        tracks: [
            track(ends, { layer: TOP_OVERLAY }),
            track(ends, { layer: TOP, owner: 0 }),
            track(ends, { layer: KEEPOUT, owner: 0 }),
            track(ends, { layer: TOP_OVERLAY, owner: 0, keepout: true })
        ],
        arcs: [
            FakePcbBoard.keepout(
                FakePcbBoard.arc([0, 0, 50], [0, 90], {
                    layer: TOP_OVERLAY,
                    owner: 0
                })
            )
        ],
        fills: [
            fill([0, 0, 50, 50], { layer: TOP, owner: 0 }),
            FakePcbBoard.keepout(
                fill([0, 0, 50, 50], { layer: TOP_OVERLAY, owner: 0 })
            )
        ],
        regions: [
            FakeRegions.record(FakeRegions.ring(3), {
                layer: TOP_OVERLAY,
                owner: 0,
                keepout: true
            })
        ]
    })

    assert.deepEqual(drawn(model), [])
})

/**
 * Verifies the copper lines of a part name it, so that its footprint has them.
 */
test('copper tracks of parts name their part', () => {
    const { rows } = boardWith({
        tracks: [
            track([0, 0, 100, 0], { layer: TOP, owner: 0 }),
            track([0, 0, 100, 0], { layer: TOP }),
            track([0, 0, 100, 0], { layer: MULTI_LAYER, owner: 1 }),
            track([0, 0, 100, 0], { layer: TOP, owner: 0, keepout: true })
        ]
    })
    const [first, second] = rows('pcb_component').map(
        (row) => row.pcb_component_id
    )
    const traces = rows('pcb_trace')

    assert.deepEqual(
        traces.map((row) => [row.pcb_component_id, row.route[0].layer]),
        [
            [first, 'top'],
            [undefined, 'top'],
            [second, 'top'],
            [second, 'bottom']
        ]
    )
    assert.equal('pcb_component_id' in traces[1], false)
})
