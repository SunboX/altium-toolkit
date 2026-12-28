// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumExtensionResolver,
    CircuitJsonPcbPrimitiveBuilder,
    PcbScene3dBuilder,
    PcbScene3dScenePreparator
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

/** Builds overlapping parts with nonsequential source indexes on opposite faces. */
function board() {
    const components = ['M1', 'M1', 'M1#2'].map((designator, index) => ({
        designator,
        componentIndex: [12, 4, 17][index],
        x: index === 2 ? 800 : 200,
        y: 200,
        pattern: 'BOX',
        layer: index === 1 ? 'BOTTOM' : 'TOP',
        rotation: 0
    }))
    const bodies = [4, 12].map((componentIndex) => ({
        componentIndex,
        projectionSide: componentIndex === 4 ? 'bottom' : 'top',
        positionMil: { x: 200, y: 200 },
        modelId: 'shape',
        name: 'shape.step',
        rotationDeg: 0,
        modelRotationDeg: { x: 0, y: 0, z: 0 },
        dzMil: 0
    }))

    return {
        sourceFormat: 'altium',
        pcb: {
            boardOutline: { widthMil: 1000, heightMil: 500, minX: 0, minY: 0 },
            components,
            componentBodies: [
                ...bodies,
                ...bodies.map((body) => ({
                    ...body,
                    staticGeometry: {
                        kind: 'cylinder',
                        radiusMil: 10,
                        heightMil: 20,
                        standoffHeightMil: 0,
                        status: 'complete'
                    }
                }))
            ],
            embeddedModels: [
                {
                    id: 'shape',
                    name: 'shape.step',
                    format: 'step',
                    payloadText: 'ISO-10303-21;',
                    sourceStream: 'Models/0'
                }
            ]
        }
    }
}

/**
 * Confirms that components, models and selectable solids use the same keys.
 * @param {object} scene Built board scene.
 * @param {string[]} keys Expected keys in component order.
 */
function checkScene(scene, keys) {
    const [top, bottom] = keys
    assert.deepEqual(
        scene.components.map((part) => part.designator),
        ['M1', 'M1', 'M1#2']
    )
    assert.deepEqual(
        scene.components.map((part) => part.componentKey || part.designator),
        keys
    )
    for (const placements of [
        scene.externalPlacements,
        scene.staticBodyPlacements
    ]) {
        assert.deepEqual(
            placements.map((row) => row.componentKey),
            [bottom, top]
        )
        assert.deepEqual(
            placements.map((row) => row.designator),
            ['M1', 'M1']
        )
    }
    assert.deepEqual(
        scene.staticBodyPlacements.map((row) => row.selectionKey),
        [bottom, top]
    )
}

test('part keys reserve existing references and follow the owner across faces', async () => {
    const native = board()
    const original = structuredClone(native)
    const keys = AltiumExtensionResolver.componentKeys(native)
    assert.deepEqual(keys, ['M1', 'M1#3', 'M1#2'])
    checkScene(await PcbScene3dScenePreparator.prepare(native), keys)
    assert.deepEqual(native, original)
})

test('part keys retain the stated owner of offset bodies without a projection side', async () => {
    const native = board()
    for (const body of native.pcb.componentBodies) {
        delete body.projectionSide
        body.layer = body.componentIndex === 4 ? 'MECHANICAL14' : 'MECHANICAL13'
    }
    native.pcb.components[1].x = 350
    checkScene(await PcbScene3dScenePreparator.prepare(native), [
        'M1',
        'M1#3',
        'M1#2'
    ])
})

test('part keys use canonical PCB identities and native embedded models together', async () => {
    const native = board()
    const document = {
        schema: 'ecad-toolkit.document.v1',
        source: { format: 'altium' },
        extensions: { altium: { native } },
        model: native.pcb.components.map(({ designator, componentIndex }) => ({
            type: 'pcb_component',
            pcb_component_id: 'p' + componentIndex,
            name: designator
        }))
    }
    const keys = AltiumExtensionResolver.componentKeys(document)
    assert.deepEqual(keys, ['p12', 'p4', 'M1#2'])
    checkScene(await PcbScene3dScenePreparator.prepare(document), keys)
})

test('part keys agree with the PCB rows of the parsed file', () => {
    const document = Parser.parse(
        {
            fileName: 'q.PcbDoc',
            data: FakePcbBoard.file({
                board: FakePcbBoard.contour([
                    [0, 0],
                    [1000, 0],
                    [1000, 800],
                    [0, 800]
                ]),
                components: ['R8', 'R8', 'R8_2'].map((name, index) =>
                    FakePcbBoard.component(name, {
                        X: (index + 1) * 100 + 'mil'
                    })
                ),
                pads: [0, 1, 2].map((owner) =>
                    FakePcbBoard.pad('1', { owner, x: (owner + 1) * 100 })
                )
            })
        },
        { extensions: 'full' }
    )
    const rows = (type) => document.model.filter((row) => row.type === type)
    const parts = rows('pcb_component')
    const sources = rows('source_component')
    const pcbIds = parts.map((part) => part.pcb_component_id)
    assert.equal(new Set(pcbIds).size, 3)
    assert.equal(
        new Set(sources.map((source) => source.source_component_id)).size,
        3
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((pad) => pad.pcb_component_id),
        pcbIds
    )
    const keys = CircuitJsonPcbPrimitiveBuilder.resolveComponentKeys(
        parts,
        sources
    ).map(({ key }) => key)
    const scene = PcbScene3dBuilder.build(document)
    assert.equal(new Set(keys).size, 3)
    assert.deepEqual(
        scene.components.map((row) => row.componentKey || row.designator),
        keys
    )
})
