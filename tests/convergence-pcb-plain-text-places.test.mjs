// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbPlainTextPlaces } from '../src/convergence/PcbPlainTextPlaces.mjs'
import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'
import {
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakeInvertedTexts } from './helpers/FakeInvertedTexts.mjs'

const { board: boardWith } = FakeInvertedTexts
/** Room to the left of what is visible of the letters. */
const BEARINGS = { W: 6, I: 5 }
const PLACE = { x: 500, y: 300 }

/**
 * Tells how far a plain text moves from its place.
 * @param {object} fields Fields of the text.
 * @returns {number[]} Way to the right and down.
 */
function moved(fields) {
    const board = boardWith({ isInverted: false, ...PLACE, ...fields })
    const [text] = PcbPlainTextPlaces.apply(board).pcb.texts

    return [text.x - PLACE.x, text.y - PLACE.y].map(
        (value) => Math.round(value * 1000) / 1000 + 0
    )
}

test('plain outline texts start with the visible edge of their first letter', () => {
    assert.deepEqual(moved({ text: 'WI' }), [-BEARINGS.W, 0])
    assert.deepEqual(moved({ text: 'IW' }), [-BEARINGS.I, 0])
    // Along the direction in which the text runs.
    assert.deepEqual(moved({ text: 'WI', rotation: 90 }), [0, -BEARINGS.W])
    assert.deepEqual(moved({ text: 'WI', rotation: 270 }), [0, BEARINGS.W])
    assert.deepEqual(moved({ text: 'WI', mirrored: true }), [BEARINGS.W, 0])
    // Lines keep their left edge in common.
    assert.deepEqual(moved({ text: 'W\nI' }), [-BEARINGS.I, 0])
})

test('texts that another rule places stay where they are', () => {
    for (const fields of [
        { isInverted: true },
        { fontType: 0, fontTypeName: 'Stroke', isTrueType: false },
        { text: '  ' },
        {
            isFrame: true,
            textboxRectWidth: 400,
            textboxRectHeight: 200,
            textboxRectJustification: 5
        }
    ]) {
        const board = boardWith({ text: 'WI', isInverted: false, ...fields })
        assert.equal(PcbPlainTextPlaces.apply(board), board)
    }
    for (const document of [undefined, {}, { pcb: {} }]) {
        assert.equal(PcbPlainTextPlaces.apply(document), document)
    }
})

test('the drawing and the scene of a board start a plain text at the same place', () => {
    const board = boardWith({ text: 'WI', isInverted: false, ...PLACE })
    const before = structuredClone(board)
    const drawn = /<text class="pcb-text [^>]*translate\(([\d.]+) ([\d.]+)\)/u
        .exec(
            PcbSvgRenderer.render(
                preparePcbSideResolvedRenderModel(board, { side: 'front' })
            )
        )
        .slice(1)
        .map(Number)
    const { silkscreen } = PcbScene3dBuilder.build(board).detail
    const [text] = silkscreen.top.texts

    assert.deepEqual(drawn, [PLACE.x - BEARINGS.W, PLACE.y])
    assert.equal(text.x, PLACE.x - BEARINGS.W)
    // The places that the file states do not change.
    assert.deepEqual(board, before)
})
