// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

/**
 * Builds the scene detail of a made-up board.
 * @param {object} pcb Native lists of the board.
 * @returns {object}
 */
function detail(pcb) {
    return PcbScene3dBuilder.build({
        sourceFormat: 'altium',
        kind: 'pcb',
        fileName: 'made-mask-openings.PcbDoc',
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 500,
                segments: []
            },
            primitiveLayers: [{ layerId: 37, name: 'Top Solder' }],
            components: [],
            pads: [],
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            texts: [],
            ...pcb
        }
    }).detail
}

/**
 * Rounds the points of an opening to a thousandth of a mil.
 * @param {{ points: { x: number, y: number }[] }} opening Opening.
 * @returns {number[][]}
 */
function corners({ points }) {
    return points.map(({ x, y }) =>
        [x, y].map((value) => Math.round(value * 1000) / 1000)
    )
}

const SQUARE = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 }
]

test('fills and regions on solder mask layers are filled openings', () => {
    const { maskOpenings } = detail({
        fills: [
            { x1: 200, y1: 200, x2: 100, y2: 100, layerId: 37 },
            { points: SQUARE, layerId: 38 }
        ],
        regions: [{ points: SQUARE, kind: 0, layerId: 37, componentIndex: 3 }]
    })
    assert.deepEqual(
        maskOpenings.map(({ side, isFilled, width }) => [
            side,
            isFilled,
            width
        ]),
        [
            ['top', true, 0],
            ['bottom', true, 0],
            ['top', true, 0]
        ]
    )
    for (const opening of maskOpenings) {
        assert.deepEqual(
            corners(opening).slice(0, 4),
            SQUARE.map(({ x, y }) => [x, y])
        )
    }
})

test('tracks and arcs on solder mask layers are openings with a width', () => {
    const { maskOpenings } = detail({
        tracks: [{ x1: 10, y1: 20, x2: 110, y2: 20, width: 12, layerId: 37 }],
        arcs: [
            {
                x: 300,
                y: 300,
                radius: 50,
                startAngle: 0,
                endAngle: 360,
                width: 8,
                layerId: 38
            }
        ]
    })
    const [track, arc] = maskOpenings
    assert.deepEqual(corners(track), [
        [10, 20],
        [110, 20]
    ])
    assert.deepEqual([track.side, track.isFilled], ['top', false])
    assert.ok(Math.abs(track.width - 12) < 0.001)
    assert.deepEqual([arc.side, arc.isFilled], ['bottom', false])
    assert.ok(Math.abs(arc.width - 8) < 0.001)
    assert.deepEqual(arc.points[0], arc.points.at(-1))
    for (const { x, y } of arc.points) {
        assert.ok(Math.abs(Math.hypot(x - 300, y - 300) - 50) < 0.01)
    }
})

test('other layers, keepouts, and cutouts open no mask', () => {
    assert.equal(
        'maskOpenings' in
            detail({
                fills: [
                    { x1: 100, y1: 100, x2: 200, y2: 200, layerId: 33 },
                    { x1: 100, y1: 100, x2: 200, y2: 200, layerId: 35 },
                    {
                        x1: 100,
                        y1: 100,
                        x2: 200,
                        y2: 200,
                        layerId: 37,
                        isKeepout: true
                    }
                ],
                regions: [{ points: SQUARE, kind: 1, layerId: 37 }]
            }),
        false
    )
})
