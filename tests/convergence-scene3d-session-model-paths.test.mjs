// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    PcbScene3dModelRegistry,
    PcbScene3dScenePreparator
} from '../src/extensions.mjs'

/**
 * Resolves the model of a part with one footprint name.
 * @param {object[]} files Session files.
 * @returns {object | null}
 */
function resolvePart(files) {
    return PcbScene3dModelRegistry.create(files).resolveComponentModel({
        designator: 'U1',
        pattern: 'BLOCK-A'
    })
}

test('finds a part model by its file name when the name holds folders', () => {
    for (const name of [
        'block-a.step',
        'pack/block-a.step',
        'pack/models/block-a.step',
        'pack\\models\\block-a.step'
    ]) {
        const file = new Uint8Array([1, 2, 3])
        const match = resolvePart([{ name, relativePath: name, file }])

        assert.equal(match?.name, 'block-a.step', name)
        assert.equal(match?.relativePath, name)
        assert.equal(match?.format, 'step')
        assert.equal(match?.origin, 'session')
        assert.equal(match?.file, file)
    }
})

test('keeps the path of a session file that states only its name', () => {
    const match = resolvePart([{ name: 'pack/block-a.wrl' }])

    assert.equal(match?.name, 'block-a.wrl')
    assert.equal(match?.relativePath, 'pack/block-a.wrl')
})

test('does not take the folder of a session file for its name', () => {
    assert.equal(resolvePart([{ name: 'block-a/other.step' }]), null)
    assert.equal(resolvePart([{ name: 'pack/other-block-a.step' }]), null)
})

test('finds body and board models by file names with folders', () => {
    const registry = PcbScene3dModelRegistry.create([
        { name: 'pack/case.step', relativePath: 'pack/case.step' },
        {
            name: 'pack/3D Bodies/panel.step',
            relativePath: 'pack/3D Bodies/panel.step'
        }
    ])

    assert.equal(
        registry.resolveComponentBodyModel({ name: 'case.step' })?.relativePath,
        'pack/case.step'
    )
    assert.equal(
        registry.resolveBoardAssemblyModel({ fileName: 'pack/panel.PcbDoc' })
            ?.relativePath,
        'pack/3D Bodies/panel.step'
    )
})

test('leaves the session files of the host as they are', async () => {
    const file = Object.freeze({
        name: 'pack/block-a.step',
        relativePath: 'pack/block-a.step'
    })
    const model = await PcbScene3dScenePreparator.prepare(
        { pcb: {} },
        {
            sessionAssets: Object.freeze([file]),
            buildScene: (_document, { modelRegistry }) =>
                modelRegistry.resolveComponentModel({ pattern: 'BLOCK-A' })
        }
    )

    assert.equal(model?.relativePath, 'pack/block-a.step')
    assert.equal(file.name, 'pack/block-a.step')
})
