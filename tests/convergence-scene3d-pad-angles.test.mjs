// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

test('PcbScene3dBuilder keeps the angles of pads in board axes on both sides', () => {
    const scene = PcbScene3dBuilder.build({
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
            pads: [
                { x: 100, y: 100, layerId: 1, rotation: 30 },
                { x: 200, y: 100, layerId: 32, rotation: 30 },
                { x: 300, y: 100, layerId: 32, rotation: 0 },
                { x: 400, y: 100, layerId: 74, rotation: 30, holeDiameter: 20 },
                { x: 500, y: 100, layerId: 32, rotation: 270 }
            ],
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            texts: []
        }
    })

    assert.deepEqual(
        scene.detail.pads.map((pad) => pad.rotation),
        [30, 30, 0, 30, 270]
    )
    assert.equal(scene.pads ?? scene.detail.pads, scene.detail.pads)
})
