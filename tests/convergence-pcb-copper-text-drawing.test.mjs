// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumPcbBottomViewMirror,
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'

const NAMES = {
    1: 'Top Layer',
    2: 'Inner One',
    32: 'Bottom Layer',
    33: 'Top Overlay',
    34: 'Bottom Overlay'
}

/**
 * Builds a board document with texts.
 * @param {object[]} texts Texts of the board.
 * @param {Record<number, string>} [names] Names of the layers.
 * @returns {Record<string, any>}
 */
function boardWith(texts, names = NAMES) {
    const corners = [
        [0, 0],
        [1000, 0],
        [1000, 600],
        [0, 600]
    ]

    return {
        kind: 'pcb',
        summary: { title: 'Made-up board' },
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 600,
                segments: corners.map(([x1, y1], index) => {
                    const [x2, y2] = corners[(index + 1) % corners.length]
                    return { type: 'line', x1, y1, x2, y2 }
                })
            },
            primitiveLayers: Object.entries(names).map(([id, name]) => ({
                layerId: Number(id),
                name
            })),
            texts: texts.map((text) => ({
                x: 300,
                y: 200,
                height: 60,
                rotation: 0,
                ...text
            }))
        }
    }
}

/**
 * Draws one side the way an application does it.
 * @param {Record<string, any>} board Board document.
 * @param {'top' | 'bottom'} side Board side.
 * @returns {string}
 */
function draw(board, side) {
    const prepared = preparePcbSideResolvedRenderModel(board, {
        includeOppositeCopper: true,
        side: side === 'bottom' ? 'back' : 'front'
    })

    return PcbSvgRenderer.render(
        side === 'bottom'
            ? AltiumPcbBottomViewMirror.apply(prepared)
            : prepared,
        { side }
    )
}

/**
 * Lists the texts of one group of a drawing with their numbers.
 * @param {string} markup Drawing.
 * @param {string} name Class of the group.
 * @returns {string[]}
 */
function textsOf(markup, name) {
    const group =
        new RegExp(`<g class="${name}"[^>]*>(.*?)</g>`, 'u').exec(
            markup
        )?.[1] || ''

    return [
        ...group.matchAll(
            /<path [^>]*data-element-key="pcb-text-(\d+)"[^>]*>(.*?)<\/path>/gu
        )
    ].map(
        ([, index, content]) => `${index} ${content.replace(/<[^>]*>/gu, '')}`
    )
}

const TEXTS = [
    { text: 'SILK', layerId: 33 },
    { text: 'TOP', layerId: 1 },
    { text: 'INNER', layerId: 2 },
    { text: 'BOTTOM', layerId: 32, mirrored: true },
    { text: 'BACK SILK', layerId: 34, mirrored: true }
]

test('every side shows the texts on its copper and on its silkscreen', () => {
    const board = boardWith(TEXTS)
    const top = draw(board, 'top')
    const bottom = draw(board, 'bottom')

    assert.deepEqual(textsOf(top, 'pcb-copper-texts'), ['1 TOP'])
    assert.deepEqual(textsOf(top, 'pcb-texts'), ['0 SILK'])
    assert.deepEqual(textsOf(bottom, 'pcb-copper-texts'), ['3 BOTTOM'])
    assert.deepEqual(textsOf(bottom, 'pcb-texts'), ['4 BACK SILK'])
})

test('copper texts are placed like texts of the silkscreen', () => {
    const at = { x: 420, y: 130, rotation: 330 }
    const transform = (markup, group) =>
        new RegExp(
            `<g class="${group}"[^>]*?( transform="[^"]*")?><path [^>]*?` +
                'transform="([^"]*)" d="([^"]*)"',
            'u'
        )
            .exec(markup)
            .slice(1)
    for (const [side, copper, silk] of [
        ['top', 1, 33],
        ['bottom', 32, 34]
    ]) {
        const markup = draw(
            boardWith([
                { ...at, text: 'SAME', layerId: copper },
                { ...at, text: 'SAME', layerId: silk }
            ]),
            side
        )

        assert.deepEqual(
            transform(markup, 'pcb-copper-texts'),
            transform(markup, 'pcb-texts'),
            side
        )
    }
})

test('copper texts stay copper on boards without the usual layer names', () => {
    const markup = draw(
        boardWith(TEXTS.slice(0, 2), { 1: 'A', 33: 'B' }),
        'top'
    )

    assert.deepEqual(textsOf(markup, 'pcb-copper-texts'), ['1 TOP'])
    assert.deepEqual(textsOf(markup, 'pcb-texts'), ['0 SILK'])
})

test('hidden copper texts and boards without them add nothing', () => {
    const markup = draw(
        boardWith([
            { text: 'HIDDEN', layerId: 1, visible: false },
            { text: 'SILK', layerId: 33 }
        ]),
        'top'
    )

    assert.doesNotMatch(markup, /pcb-copper-texts|HIDDEN<\/text>/u)
})

test('inverted texts of both groups keep masks of their own', () => {
    const inverted = {
        text: 'INVERTED',
        isInverted: true,
        isTrueType: true,
        fontType: 1
    }
    const markup = draw(
        boardWith([
            { ...inverted, layerId: 33 },
            { ...inverted, layerId: 1 }
        ]),
        'top'
    )
    const masks = [...markup.matchAll(/<mask id="([^"]*)"/gu)].map(
        ([, id]) => id
    )

    assert.equal(masks.length, 2)
    assert.equal(new Set(masks).size, 2)
    for (const id of masks) assert.ok(markup.includes(`url(#${id})`), id)
})

test('the drawing of a single layer shows its texts once', () => {
    const layers = PcbSvgRenderer.renderLayerSvgs(boardWith(TEXTS))
    const layer = layers.find(({ layerId }) => layerId === 1)

    assert.equal(layer.svg.match(/>TOP</gu).length, 1)
    assert.doesNotMatch(layer.svg, /pcb-copper-texts/u)
})

test('a text frame on copper holds its text at its point', () => {
    const frame = {
        layerId: 1,
        isFrame: true,
        textboxRectWidth: 400,
        textboxRectHeight: 100
    }
    const markup = draw(
        boardWith([
            { ...frame, text: 'CENTER', textboxRectJustification: 5 },
            { ...frame, text: 'TOP', textboxRectJustification: 7 },
            { ...frame, text: 'BOTTOM', textboxRectJustification: 3 },
            { ...frame, text: 'A\nB\nC', textboxRectJustification: 5 }
        ]),
        'top'
    )
    // Left, right, upper, and lower edge of the strokes on the board. The frame
    // reaches from 300 to 700 and from 100 to 200.
    const edges = [
        ...markup.matchAll(
            /<path [^>]*translate\(300 200\) rotate\(0\)" d="([^"]*)"/gu
        )
    ].map(([, path]) => {
        const values = path.match(/-?[\d.]+/gu).map(Number)
        const x = values.filter((_, index) => index % 2 === 0)
        const y = values.filter((_, index) => index % 2 === 1)
        return [
            300 + Math.min(...x),
            300 + Math.max(...x),
            200 + Math.min(...y),
            200 + Math.max(...y)
        ].map(Math.round)
    })

    assert.deepEqual(edges, [
        // Six letters are 340 wide and 60 high.
        [330, 670, 120, 180],
        [540, 700, 100, 160],
        [300, 640, 140, 200],
        // Three lines, 72 apart.
        [480, 520, 48, 252]
    ])
})

test('texts with letters of unknown shape stay readable in their size', () => {
    const markup = draw(
        boardWith([{ text: 'CAF\u00c9', layerId: 1, strokeWidth: 8 }]),
        'top'
    )

    assert.match(
        markup,
        /<text class="pcb-text [^>]*translate\(300 200\) rotate\(0\)" font-size="83.80"[^>]*><tspan x="0" y="0">CAF\u00c9<\/tspan><\/text>/u
    )
    assert.doesNotMatch(markup, /pcb-text--stroke/u)
})
