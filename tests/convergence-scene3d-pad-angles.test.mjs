// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

/**
 * Builds the native document of an invented board.
 * @param {object[]} pads Native pads.
 * @returns {object}
 */
function boardWith(pads) {
    return {
        sourceFormat: 'altium',
        kind: 'pcb',
        fileName: 'made-pad-angles.PcbDoc',
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 500,
                segments: []
            },
            primitiveLayers: [],
            components: [],
            pads,
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            texts: []
        }
    }
}

/**
 * Returns the direction in which the contour of a slot is longest.
 * @param {{ x: number, y: number }[]} contour Points of the contour.
 * @param {{ x: number, y: number }} middle Middle of the slot.
 * @returns {number} Degrees from 0 to 180.
 */
function directionOf(contour, { x, y }) {
    const [far] = contour
        .map((point) => [point.x - x, point.y - y])
        .sort((left, right) => Math.hypot(...right) - Math.hypot(...left))
    return ((Math.atan2(far[1], far[0]) * 180) / Math.PI + 360) % 180
}

test('PcbScene3dBuilder keeps the angles of pads in board axes on both sides', () => {
    const scene = PcbScene3dBuilder.build(
        boardWith([
            { x: 100, y: 100, layerId: 1, rotation: 30 },
            { x: 200, y: 100, layerId: 32, rotation: 30 },
            { x: 300, y: 100, layerId: 32, rotation: 0 },
            { x: 400, y: 100, layerId: 74, rotation: 30, holeDiameter: 20 },
            { x: 500, y: 100, layerId: 32, rotation: 270 }
        ])
    )

    assert.deepEqual(
        scene.detail.pads.map((pad) => pad.rotation),
        [30, 30, 0, 30, 270]
    )
    assert.equal(scene.pads ?? scene.detail.pads, scene.detail.pads)
})

test('PcbScene3dBuilder turns slots and square holes with their pads', () => {
    const cases = [
        // Angles of the pad and of its hole, shape of the hole, expected angle.
        [0, 90, 2, 90],
        [90, 0, 2, 90],
        [270, 270, 2, 180],
        [30, 45, 1, 75],
        [330, 315, 2, 285],
        // A hole without an angle follows its pad, and a round one has none.
        [30, null, 2, null],
        [30, 45, 0, 45]
    ]
    for (const layerId of [1, 32, 74]) {
        const document = boardWith(
            cases.map(([rotation, holeRotation, holeShape], index) => ({
                x: 100 + index * 100,
                y: 100,
                layerId,
                rotation,
                holeRotation,
                holeShape,
                holeDiameter: 20,
                holeSlotLength: 60,
                sizeTopX: 80,
                sizeTopY: 40,
                sizeBottomX: 80,
                sizeBottomY: 40
            }))
        )
        const source = structuredClone(document)
        const { detail } = PcbScene3dBuilder.build(document)

        assert.deepEqual(
            detail.pads.map(({ rotation, holeRotation }) => [
                rotation,
                holeRotation
            ]),
            cases.map(([rotation, , , expected]) => [rotation, expected])
        )
        // The native document counts these angles from the pad.
        assert.deepEqual(document, source)
    }
})

test('Slots of turned pads lie where the silkscreen leaves them free', () => {
    const { detail } = PcbScene3dBuilder.build(
        boardWith(
            [
                [90, 0],
                [30, 45],
                [330, 300]
            ].map(([rotation, holeRotation], index) => ({
                x: 100 + index * 200,
                y: 100,
                layerId: 74,
                rotation,
                holeRotation,
                holeShape: 2,
                holeDiameter: 20,
                holeSlotLength: 60
            }))
        )
    )

    for (const side of [detail.silkscreen.top, detail.silkscreen.bottom]) {
        assert.equal(side.drillCutouts.length, 3)
        side.drillCutouts.forEach((contour, index) => {
            const pad = detail.pads[index]
            const apart = Math.abs(
                directionOf(contour, pad) - (pad.holeRotation % 180)
            )
            assert.ok(Math.min(apart, 180 - apart) < 1, `slot ${index}`)
        })
    }
})
