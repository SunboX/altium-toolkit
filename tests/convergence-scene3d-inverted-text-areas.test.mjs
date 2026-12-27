// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'
import { FakeCanvas } from './helpers/FakeCanvas.mjs'
import { FakeFontBoard } from './helpers/FakeFontBoard.mjs'
import { FakeInvertedTexts } from './helpers/FakeInvertedTexts.mjs'

const { SIZED, board: boardWith, draw, read } = FakeInvertedTexts
const FRAME = { ...SIZED, useInvertedRectangle: false, isFrame: true }
/** Room to the left of what is visible of the letters. */
const BEARINGS = { W: 6, I: 5, g: 6 }

/**
 * Collects the texts of the scene of a board.
 * @param {Record<string, any>} board Board document.
 * @returns {{ top: object[], bottom: object[] }} Texts on the silkscreen and on copper by their side.
 */
function sceneTexts(board) {
    const { silkscreen, copperTexts } = PcbScene3dBuilder.build(board).detail
    const [top, bottom] = ['top', 'bottom'].map((side) => [
        ...silkscreen[side].texts,
        ...copperTexts.filter((text) => text.side === side)
    ])

    return { top, bottom }
}

/**
 * Reads the area of the only text on the upper side of a board.
 * @param {object} text Fields of the text.
 * @returns {{ x: number, y: number, width: number, height: number, fontSize: number, lines: { text: string, x: number, y: number, width: number }[] }}
 */
function areaOf(text) {
    const [row, ...others] = sceneTexts(boardWith(text)).top
    assert.deepEqual(others, [])

    return row.invertedArea
}

/**
 * Lists the numbers of an area the way that a drawing states them. There, the
 * room beside the first letter belongs to its line.
 * @param {ReturnType<typeof areaOf>} area Area.
 * @returns {{ area: number[], lines: string[] }} Left and upper edge with width and height, and start and baseline of all lines.
 */
function asDrawn({ x, y, width, height, lines }) {
    const round = (value) => Math.round(value * 1000) / 1000 + 0

    return {
        area: [x, y, width, height].map(round),
        lines: lines.map(
            (line) =>
                `${round(line.x - BEARINGS[line.text[0]])} ${round(line.y)}`
        )
    }
}

test('the scene states the filled area of an inverted text and its letters', () => {
    // The visible letters are 253 wide and reach from 24 below to 70 above.
    assert.deepEqual(areaOf({ text: 'WIg' }), {
        x: -10,
        y: -80,
        width: 273,
        height: 114,
        fontSize: 100,
        lines: [{ text: 'WIg', x: 0, y: 0, width: 253 }]
    })
    assert.deepEqual(areaOf({ ...SIZED, textboxRectJustification: 5 }), {
        x: 0,
        y: -200,
        width: 400,
        height: 200,
        fontSize: 100,
        lines: [{ text: 'WI', x: 118, y: -65, width: 164 }]
    })
})

test('an area with a size holds its letters at nine points in the scene', () => {
    const places = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((point) => {
        const { area, lines } = asDrawn(
            areaOf({ ...SIZED, textboxRectJustification: point })
        )
        assert.deepEqual(area, [0, -200, 400, 200])
        return lines[0]
    })

    assert.deepEqual(places, [
        ...['-6 -130', '-6 -65', '-6 0'],
        ...['112 -130', '112 -65', '112 0'],
        ...['230 -130', '230 -65', '230 0']
    ])
})

test('the scene and the drawing of a board have the same areas', () => {
    const kinds = [
        { text: 'WIg' },
        { text: 'W\nI' },
        { text: 'WI', rotation: 30, mirrored: true },
        { ...SIZED, text: 'W\r\nI', textboxRectJustification: 5 },
        { ...SIZED, textOffsetMil: 8, textboxRectJustification: 9 },
        { ...SIZED, textOffsetMil: 500, textboxRectJustification: 1 },
        { ...SIZED, textboxRectWidth: 100, textboxRectHeight: 50 },
        { ...FRAME, textBorderMil: 8, textboxRectJustification: 1 },
        { ...FRAME, textBorderMil: 8, textboxRectJustification: 8 }
    ]

    for (const [side, ...layers] of [
        ['top', 33, 1],
        ['bottom', 34, 32]
    ]) {
        const board = boardWith(
            ...layers.flatMap((layerId) =>
                kinds.map((kind) => ({ ...kind, layerId }))
            )
        )
        const stated = sceneTexts(board)[side]
        // A drawing starts with the copper.
        const drawn = read(draw(board, side)).sort(
            (left, right) => left.index - right.index
        )

        assert.equal(stated.length, 2 * kinds.length)
        assert.deepEqual(
            stated.map((text) => asDrawn(text.invertedArea)),
            drawn.map(({ area, lines }) => ({ area, lines }))
        )
        for (const text of stated) {
            assert.deepEqual([text.x, text.y], [300, 200])
        }
    }
})

test('inverted text frames on copper are counted from their place', () => {
    const { top } = sceneTexts(
        boardWith(
            { ...FRAME, layerId: 1, textboxRectJustification: 9 },
            {
                ...FRAME,
                layerId: 1,
                textboxRectJustification: 9,
                isInverted: false
            }
        )
    )

    assert.deepEqual(
        top.map(({ x, y, hAlign, vAlign }) => [x, y, hAlign, vAlign]),
        [
            [300, 200, 'left', 'baseline'],
            // Other frames hold their text at the point that they state.
            [700, 200, 'right', 'baseline']
        ]
    )
    assert.deepEqual(
        top.map((text) => Boolean(text.invertedArea)),
        [true, false]
    )
})

test('lines state only what is visible of them', () => {
    const { lines, ...area } = areaOf({ text: '  W I \n \n-' })

    assert.deepEqual(
        lines.map(({ text, x, width }) => [text, x, width]),
        [
            ['W I', 0, 194],
            ['-', 0, 40]
        ]
    )
    // The blank line in between takes its room.
    assert.equal(Math.round(lines[1].y * 1000), 2 * 81200)
    assert.deepEqual([area.x, area.y, area.width], [-10, -80, 214])
    assert.deepEqual(areaOf({ text: ' ' }).lines, [])
})

test('fonts that do not come with the board are measured where the scene is built', (t) => {
    const text = {
        text: 'ABC',
        fontFamily: 'Other Blocks',
        fontMetrics: undefined
    }
    const estimated = areaOf(text)
    const expected = {
        x: -10,
        y: -10 - 0.75 * 89.5,
        width: 20 + 1.4 * 89.5,
        height: 20 + 89.5,
        fontSize: 89.5
    }
    const check = () => {
        const { lines, ...area } = areaOf(text)
        const close = (one, other) =>
            assert.ok(Math.abs(one - other) < 1e-9, `${one} is not ${other}`)
        for (const [name, value] of Object.entries(expected)) {
            close(area[name], value)
        }
        assert.equal(lines.length, 1)
        assert.equal(lines[0].text, 'ABC')
        close(lines[0].width, 1.4 * 89.5)
    }

    assert.equal(estimated.fontSize, 89.5)
    FakeCanvas.installInWorker(t, (letters) => 0.5 * letters.length)
    check()
    FakeCanvas.install(t, (letters) => 0.5 * letters.length)
    check()
})

test('a font of the file is found whatever stands behind its name', () => {
    const { fontSize, lines } = areaOf({
        text: 'WI',
        fontFamily: 'Fake Blocks\0ial Narrow',
        fontMetrics: undefined
    })

    assert.equal(fontSize, 100)
    assert.deepEqual(lines, [{ text: 'WI', x: 0, y: 0, width: 164 }])
})

test('areas of a board file reach the scene', () => {
    const encode = (layer, isFrame) => {
        const record = FakeFontBoard.text('WI', { layer })
        const fields = FakeFontBoard.fieldsOf(record)
        fields[110] = 1
        FakeFontBoard.writeLengths(fields, 111, 10)
        fields[123] = Number(!isFrame)
        FakeFontBoard.writeLengths(fields, 124, 400, 200)
        fields[132] = 9
        FakeFontBoard.writeLengths(fields, 133, 8)
        fields[230] = Number(isFrame)
        fields[231] = 1
        return record
    }
    const { top } = sceneTexts(
        FakeFontBoard.parse(
            encode(33, false),
            encode(33, true),
            encode(1, false),
            encode(1, true)
        )
    )

    assert.deepEqual(
        top.map((text) => asDrawn(text.invertedArea)),
        Array(4).fill({ area: [0, -200, 400, 200], lines: ['222 -8'] })
    )
})

test('texts without a filled area state none', () => {
    const { top } = sceneTexts(
        boardWith(
            { text: 'WI', isInverted: false },
            { ...SIZED, isInverted: false },
            // Altium draws the letters of stroke fonts as lines.
            { text: 'WI', fontType: 0 },
            { text: 'WI', fontType: 0, layerId: 1 }
        )
    )

    assert.equal(top.length, 4)
    for (const text of top) assert.ok(!('invertedArea' in text))
})
