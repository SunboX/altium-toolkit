// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakeCanvas } from './helpers/FakeCanvas.mjs'
import { FakeFontBoard } from './helpers/FakeFontBoard.mjs'

const { FAMILY } = FakeFontBoard
const UPPER_LEFT = 1

/**
 * Encodes an inverted text in the font of the board. Its area holds the
 * letters in the upper left corner.
 * @param {string} label Characters.
 * @param {number} size Bytes of the record, which grew with every version.
 * @param {{ family?: string, distance?: number, isFrame?: boolean }} [options] Name of the font, distance of the letters from the edges, and whether the text is a text frame.
 * @returns {Buffer}
 */
function inverted(
    label,
    size,
    { family = FAMILY, distance = 0, isFrame = false } = {}
) {
    const record = FakeFontBoard.text(label, { size, family })
    const fields = FakeFontBoard.fieldsOf(record)
    fields[110] = 1
    FakeFontBoard.writeLengths(fields, 111, 10)
    fields[123] = Number(!isFrame)
    FakeFontBoard.writeLengths(fields, 124, 400, 200)
    fields[132] = UPPER_LEFT
    if (size >= 137) FakeFontBoard.writeLengths(fields, 133, distance)
    if (size >= 232) {
        fields[230] = Number(isFrame)
        fields[231] = 1
    }

    return record
}

/**
 * Draws a board and reads its inverted texts.
 * @param {Record<string, any>} native Native document.
 * @returns {{ area: string, start: string, size: string }[]} Filled area, start of the letters on their baseline, and font size.
 */
function draw(native) {
    const markup = PcbSvgRenderer.render(
        preparePcbSideResolvedRenderModel(native, {
            includeOppositeCopper: true,
            side: 'front'
        })
    )

    return [
        ...markup.matchAll(
            /<text class="pcb-text__knockout-glyphs" x="([^"]*)" y="([^"]*)" font-size="([^"]*)".*?__knockout-fill" x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/gu
        )
    ].map(([, x, y, size, ...area]) => ({
        area: area.map(Number).join(' '),
        start: `${Number(x)} ${Number(y)}`,
        size
    }))
}

test('areas of a board file fit the font inside from the first drawing on', (t) => {
    const native = FakeFontBoard.parse(
        inverted('WI', 252),
        inverted('WI', 252, { family: FAMILY + '\0ial Narrow' })
    )
    let width = 0.3
    FakeCanvas.install(t, () => width)
    const first = draw(native)
    width = 1.2

    assert.deepEqual(draw(native), first)
    assert.deepEqual(
        first,
        Array(2).fill({ area: '0 -200 400 200', start: '-6 -130', size: '100' })
    )
})

test('records state how far letters keep away from the edges', () => {
    const native = FakeFontBoard.parse(
        // The oldest records end before the distance.
        inverted('WI', 133),
        inverted('WI', 230, { distance: 8 }),
        inverted('WI', 252, { distance: 8 }),
        inverted('WI', 252, { distance: 8, isFrame: true })
    )

    assert.deepEqual(
        native.pcb.texts.map(({ textOffsetMil }) => textOffsetMil),
        [undefined, 8, 8, 8]
    )
    assert.deepEqual(
        draw(native).map(({ start }) => start),
        ['-6 -130', '2 -122', '2 -122', '2 -122']
    )
})

test('the shortest records with a text frame flag state it as well', () => {
    const native = FakeFontBoard.parse(
        // Records of 230 bytes end right before the flag.
        inverted('WI', 230, { isFrame: true }),
        inverted('WI', 232, { isFrame: true }),
        inverted('WI', 232),
        inverted('WI', 240, { isFrame: true })
    )

    assert.deepEqual(
        native.pcb.texts.map(({ isFrame }) => isFrame),
        [undefined, true, false, true]
    )
})
