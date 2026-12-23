// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dDrillCutoutBuilder } from '../../src/ui/PcbScene3dDrillCutoutBuilder.mjs'

const SQUARE = { x1: 0, y1: 0, x2: 100, y2: 100 }
// Three sides of a square around an open middle.
const BRACKET = {
    points: [
        [0, 0],
        [100, 0],
        [100, 100],
        [80, 100],
        [80, 20],
        [20, 20],
        [20, 100],
        [0, 100]
    ].map(([x, y]) => ({ x, y }))
}

/**
 * Cuts drills out of one fill.
 * @param {Record<string, any>} fill Fill, by its corners or its contour.
 * @param {Record<string, any>[]} pads Drilled pads.
 * @param {Record<string, any>[]} [vias] Vias.
 * @returns {Record<string, any>}
 */
function clipped(fill, pads, vias = []) {
    return PcbScene3dDrillCutoutBuilder.clipFills([fill], pads, vias)[0]
}

/**
 * Finds the middle and the size of a hole.
 * @param {{ x: number, y: number }[]} hole Contour of the hole.
 * @returns {number[]} Middle X and Y, width, and height.
 */
function measure(hole) {
    const [x, y] = ['x', 'y'].map((axis) => hole.map((point) => point[axis]))
    const [left, right] = [Math.min(...x), Math.max(...x)]
    const [top, bottom] = [Math.min(...y), Math.max(...y)]

    return [(left + right) / 2, (top + bottom) / 2, right - left, bottom - top]
        .map((value) => Math.round(value * 1000) / 1000)
        .map((value) => value + 0)
}

test('PcbScene3dDrillCutoutBuilder cuts the drills that touch a fill', () => {
    const pads = [
        { x: 30, y: 30, holeDiameter: 20 },
        { x: 70, y: 30, holeDiameter: 10, holeSlotLength: 30, rotation: 90 },
        { x: 150, y: 30, holeDiameter: 20 },
        { x: 60, y: 60 }
    ]
    const vias = [
        { x: 105, y: 80, holeDiameter: 20 },
        { x: 50, y: 300, holeDiameter: 20 }
    ]

    assert.deepEqual(clipped(SQUARE, pads, vias).holes.map(measure), [
        [30, 30, 20, 20],
        [70, 30, 10, 30],
        [105, 80, 20, 20]
    ])
})

/**
 * Verifies the contour decides, not the box around it.
 */
test('PcbScene3dDrillCutoutBuilder follows the contour of a fill', () => {
    const pads = [
        { x: 50, y: 60, holeDiameter: 20 },
        { x: 10, y: 60, holeDiameter: 10 },
        { x: 75, y: 60, holeDiameter: 20 }
    ]

    assert.deepEqual(clipped(BRACKET, pads).holes.map(measure), [
        [10, 60, 10, 10],
        [75, 60, 20, 20]
    ])
})

test('PcbScene3dDrillCutoutBuilder keeps the holes and fields of a fill', () => {
    const hole = [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
        { x: 5, y: 5 }
    ]
    const fill = { ...BRACKET, id: 'fill', holes: [hole, null] }
    const result = clipped(fill, [{ x: 10, y: 60, holeDiameter: 10 }])

    assert.equal(result.id, 'fill')
    assert.equal(result.points, fill.points)
    assert.equal(result.holes.length, 2)
    assert.equal(result.holes[0], hole)
    assert.deepEqual(fill.holes, [hole, null])
})

test('PcbScene3dDrillCutoutBuilder leaves fills without a drill alone', () => {
    const beside = [{ x: 500, y: 500, holeDiameter: 20 }]
    const above = [{ x: 50, y: 50, holeDiameter: 20 }]
    const line = { points: [{ x: 'none', y: 0 }] }

    assert.equal(clipped(SQUARE, beside), SQUARE)
    assert.equal(clipped(BRACKET, beside), BRACKET)
    assert.equal(clipped(line, above), line)
    const fills = [SQUARE]
    assert.equal(PcbScene3dDrillCutoutBuilder.clipFills(fills, [], []), fills)
})
