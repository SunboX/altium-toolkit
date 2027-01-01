// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

/**
 * Builds the scene detail of a made-up board with texts.
 * @param {object[]} texts Native texts.
 * @returns {object}
 */
function detail(texts) {
    return PcbScene3dBuilder.build({
        sourceFormat: 'altium',
        kind: 'pcb',
        fileName: 'made-mask-texts.PcbDoc',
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
            texts
        }
    }).detail
}

/**
 * Builds a native text in a stroke font.
 * @param {object} fields Further fields.
 * @returns {object}
 */
function text(fields) {
    return {
        text: 'MADE',
        x: 200,
        y: 300,
        height: 60,
        strokeWidth: 8,
        rotation: 0,
        fontType: 0,
        visible: true,
        layerId: 37,
        ...fields
    }
}

test('texts on solder mask layers have the rows of copper texts', () => {
    const turned = { rotation: 90, mirrored: true }
    const { maskTexts, copperTexts } = detail([
        text(),
        text({ layerId: 38, ...turned }),
        text({ layerId: 1 }),
        text({ layerId: 32, ...turned })
    ])
    assert.deepEqual(
        maskTexts.map(({ side }) => side),
        ['top', 'bottom']
    )
    assert.equal(copperTexts.length, 2)
    assert.deepEqual(
        maskTexts.map(({ layerId, ...row }) => row),
        copperTexts.map(({ layerId, ...row }) => row)
    )
})

test('each line of a stroke text is a row', () => {
    const { maskTexts } = detail([text({ text: 'ONE\nTWO' })])
    assert.deepEqual(
        maskTexts.map(({ value }) => value),
        ['ONE', 'TWO']
    )
})

test('inverted texts state the area that opens the mask', () => {
    const [row] = detail([
        text({ fontType: 1, fontName: 'Arial', isInverted: true })
    ]).maskTexts
    assert.equal(row.isInverted, true)
    assert.ok(row.invertedArea.width > 0 && row.invertedArea.height > 0)
})

test('hidden, empty, and other texts are left out', () => {
    const scene = detail([
        text({ visible: false }),
        text({ text: ' ' }),
        text({ isPlaceholder: true }),
        text({ layerId: 33 }),
        text({ layerId: 1 })
    ])
    assert.equal('maskTexts' in scene, false)
})
