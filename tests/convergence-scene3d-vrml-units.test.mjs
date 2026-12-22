// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumScene3dVrmlUnits } from '../src/convergence/AltiumScene3dVrmlUnits.mjs'
import {
    PcbScene3dBuilder,
    PcbScene3dModelRegistry,
    PcbScene3dScenePreparator
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

/**
 * Parses a fake board with one part of each named footprint.
 * @param {string[]} patterns Footprint names.
 * @returns {Record<string, any>} Native document.
 */
function boardWith(patterns) {
    return FakePcbBoard.parse({
        board: FakePcbBoard.contour([
            [0, 0],
            [1000, 0],
            [1000, 1000],
            [0, 1000]
        ]),
        components: patterns.map((PATTERN, index) =>
            FakePcbBoard.component('U' + (index + 1), { PATTERN })
        )
    }).native
}

/**
 * Lists the scale of the scene parts by their designator.
 * @param {Record<string, any>} scene Scene description.
 * @returns {Record<string, any>}
 */
function scales(scene) {
    return Object.fromEntries(
        scene.components.map((component) => [
            component.designator,
            component.modelTransform?.scale ?? null
        ])
    )
}

test('VRML files beside a board count in tenths of an inch', async () => {
    const native = boardWith(['BODYA', 'BODYB', 'BODYC', 'BODYD'])
    const sessionAssets = [
        { name: 'BODYA.wrl', relativePath: 'parts/BODYA.wrl' },
        { name: 'BODYB.vrml', relativePath: 'parts/BODYB.vrml' },
        { name: 'BODYC.step', relativePath: 'parts/BODYC.step' }
    ]
    const hundred = { x: 100, y: 100, z: 100 }
    const expected = { U1: hundred, U2: hundred, U3: null, U4: null }

    assert.deepEqual(
        scales(
            PcbScene3dBuilder.build(native, {
                modelRegistry: PcbScene3dModelRegistry.create(sessionAssets)
            })
        ),
        expected
    )
    assert.deepEqual(
        scales(
            await PcbScene3dScenePreparator.prepare(native, { sessionAssets })
        ),
        expected
    )
})

test('the unit of VRML files multiplies the scale of a placement', () => {
    const wrl = { origin: 'session', format: 'wrl', name: 'body.wrl' }
    const step = { origin: 'session', format: 'step', name: 'body.step' }
    const embedded = { origin: 'embedded', format: 'wrl', name: 'body.wrl' }
    const rotationDeg = { x: 90, y: 0, z: 0 }
    const placements = [
        {
            externalModel: wrl,
            modelTransform: { rotationDeg, scale: { x: 1, y: 1, z: -1 } }
        },
        { externalModel: step, modelTransform: { rotationDeg } },
        { externalModel: embedded, modelTransform: { rotationDeg } }
    ]
    const scene = AltiumScene3dVrmlUnits.apply({
        externalPlacements: placements
    })

    assert.deepEqual(scene.externalPlacements[0].modelTransform, {
        rotationDeg,
        scale: { x: 100, y: 100, z: -100 }
    })
    assert.equal(scene.externalPlacements[1], placements[1])
    assert.equal(scene.externalPlacements[2], placements[2])
    assert.deepEqual(placements[0].modelTransform.scale, { x: 1, y: 1, z: -1 })
})

test('a scene without VRML models stays the same object', () => {
    const scene = {
        components: [{ externalModel: { origin: 'session', format: 'step' } }]
    }

    assert.equal(AltiumScene3dVrmlUnits.apply(scene), scene)
})
