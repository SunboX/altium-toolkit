// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { zlibSync } from 'fflate'

import {
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakeCanvas } from './helpers/FakeCanvas.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeTrueTypeFont } from './helpers/FakeTrueTypeFont.mjs'

const FAMILY = 'Fake Blocks'
const HEAD_LENGTH = 5
// The letters of the fake font fill 1000 of 1150 parts of their height.
const HEIGHT = 115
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
    const record = FakePcbBoard.text(FakePcbBoard.NOTHING, label, { size })
    const fields = record.subarray(HEAD_LENGTH)
    const lengths = (place, ...mils) =>
        mils.forEach((mil, index) =>
            fields.writeInt32LE(mil * 10000, place + index * 4)
        )
    lengths(13, 300, 400, HEIGHT)
    fields[43] = 1
    fields.write(family, 46, 'utf16le')
    fields[110] = 1
    lengths(111, 10)
    fields[123] = Number(!isFrame)
    lengths(124, 400, 200)
    fields[132] = UPPER_LEFT
    if (size >= 137) lengths(133, distance)
    if (size >= 240) {
        fields[230] = Number(isFrame)
        fields[231] = 1
    }

    return record
}

/**
 * Encodes the font that comes with the board.
 * @returns {Buffer}
 */
function embeddedFont() {
    const name = (text) => {
        const bytes = Buffer.alloc(4 + text.length * 2)
        bytes.writeUInt32LE(text.length * 2)
        bytes.write(text, 4, 'utf16le')
        return bytes
    }
    const font = FakeTrueTypeFont.create({
        I: { advance: 250, box: [50, 0, 200, 700] },
        W: { advance: 1500, box: [60, 0, 1440, 700] }
    })

    return Buffer.concat([
        name(FAMILY),
        name(FAMILY),
        name(''),
        Buffer.from([0x0d, 0]),
        zlibSync(font)
    ])
}

/**
 * Parses a board with texts and their font.
 * @param {...Buffer} texts Records of the texts.
 * @returns {Record<string, any>} Native document.
 */
function parse(...texts) {
    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER32NAME: 'Bottom Layer',
            LAYER33NAME: 'Top Overlay',
            ...FakePcbBoard.contour([
                [0, 0],
                [1000, 0],
                [1000, 600],
                [0, 600]
            ])
        },
        texts,
        streams: [['EmbeddedFonts6/Data', embeddedFont()]]
    }).native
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
    const native = parse(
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
    const native = parse(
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
