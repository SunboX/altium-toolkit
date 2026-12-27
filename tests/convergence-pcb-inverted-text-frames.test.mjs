// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbInvertedTextComposite } from '../src/convergence/PcbInvertedTextComposite.mjs'
import {
    AltiumPcbBottomViewMirror,
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { PcbSvgRenderer as HistoricalRenderer } from '../src/ui/PcbSvgRenderer.mjs'
import { FakeCanvas } from './helpers/FakeCanvas.mjs'
import { FakeTrueTypeFont } from './helpers/FakeTrueTypeFont.mjs'

const NAMES = {
    1: 'Top Layer',
    32: 'Bottom Layer',
    33: 'Top Overlay',
    34: 'Bottom Overlay',
    57: 'Mechanical 1'
}
const FONT = {
    name: 'Fake Blocks',
    style: '',
    payloadBase64: Buffer.from(
        FakeTrueTypeFont.create({
            ' ': { advance: 300 },
            '-': { advance: 500, box: [50, 200, 450, 300] },
            I: { advance: 250, box: [50, 0, 200, 700] },
            W: { advance: 1500, box: [60, 0, 1440, 700] },
            g: { advance: 900, box: [60, -240, 840, 500] }
        })
    ).toString('base64'),
    metrics: { weightClass: 400, emScaleFromPcbHeight: 1 }
}
// The font size is the height of the text here, so 1000 units are 100 mils.
const TEXT = {
    x: 300,
    y: 200,
    height: 100,
    rotation: 0,
    layerId: 33,
    fontType: 1,
    fontFamily: 'Fake Blocks',
    fontMetrics: FONT.metrics,
    isInverted: true,
    marginBorderWidth: 10
}
const SIZED = {
    text: 'WI',
    useInvertedRectangle: true,
    textboxRectWidth: 400,
    textboxRectHeight: 200
}

/**
 * Builds a board document with texts in a font that comes with it.
 * @param {...object} texts Fields of the texts.
 * @returns {Record<string, any>}
 */
function boardWith(...texts) {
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
            primitiveLayers: Object.entries(NAMES).map(([id, name]) => ({
                layerId: Number(id),
                name
            })),
            embeddedFonts: [FONT],
            texts: texts.map((text) => ({ ...TEXT, ...text }))
        }
    }
}

/**
 * Prepares one side the way an application does it.
 * @param {Record<string, any>} board Board document.
 * @param {'top' | 'bottom'} [side] Board side.
 * @returns {Record<string, any>}
 */
function prepare(board, side = 'top') {
    const prepared = preparePcbSideResolvedRenderModel(board, {
        includeOppositeCopper: true,
        side: side === 'bottom' ? 'back' : 'front'
    })

    return side === 'bottom'
        ? AltiumPcbBottomViewMirror.apply(prepared)
        : prepared
}

/**
 * Draws one side.
 * @param {Record<string, any>} board Board document.
 * @param {'top' | 'bottom'} [side] Board side.
 * @returns {string}
 */
function draw(board, side = 'top') {
    return PcbSvgRenderer.render(prepare(board, side), { side })
}

/**
 * Reads the attributes of a tag.
 * @param {string} tag Tag.
 * @returns {Record<string, string>}
 */
function attributes(tag) {
    return Object.fromEntries(
        [...tag.matchAll(/ ([\w:-]+)="([^"]*)"/gu)].map((match) =>
            match.slice(1)
        )
    )
}

/**
 * Reads the inverted texts of a drawing.
 * @param {string} markup Drawing.
 * @returns {{ index: number, transform: string, area: number[], letters: Record<string, string>, content: string, lines: string[] }[]} Number, place, filled area from its left and upper edge with width and height, attributes of the letters, their markup, and start and baseline of all lines.
 */
function framesOf(markup) {
    return [
        ...markup.matchAll(
            /<g class="pcb-text [^>]*--inverted"[^>]*>.*?<\/g>/gu
        )
    ].map(([group]) => {
        const [mask, area] = [
            ...group.matchAll(/<rect class="pcb-text__knockout-[^>]*>/gu)
        ].map(([tag]) => attributes(tag))
        const place = ({ x, y, width, height }) =>
            [x, y, width, height].map(Number)
        const [, tag, content] = /(<text [^>]*>)(.*?)<\/text>/u.exec(group)
        const letters = attributes(tag)
        const lines = [...content.matchAll(/<tspan [^>]*>/gu)].map(([line]) =>
            attributes(line)
        )

        // What is cut out must be as large as the area, or edges are missing.
        assert.deepEqual(place(mask), place(area))
        assert.deepEqual(
            place(attributes(/<mask [^>]*>/u.exec(group)[0])),
            place(area)
        )
        assert.equal(
            area.mask,
            `url(#${attributes(/<mask [^>]*>/u.exec(group)[0]).id})`
        )

        return {
            index: Number(/key="pcb-text-(\d+)"/u.exec(group)[1]),
            transform: attributes(/<g [^>]*>/u.exec(group)[0]).transform,
            area: place(area),
            letters,
            content,
            lines: (lines.length ? lines : [letters]).map(
                ({ x, y }) => `${Number(x)} ${Number(y)}`
            )
        }
    })
}

/**
 * Reads the only inverted text of the upper side of a board.
 * @param {object} text Fields of the text.
 * @returns {ReturnType<typeof framesOf>[number]}
 */
function frameOf(text) {
    const frames = framesOf(draw(boardWith(text)))
    assert.equal(frames.length, 1)

    return frames[0]
}

test('areas fit their letters from the first drawing on', (t) => {
    const board = boardWith(
        { text: 'WIg' },
        { ...SIZED, textboxRectJustification: 5 }
    )
    const unmeasured = draw(board)
    // A browser measures other letters as long as the font is not loaded.
    let width = 0.3
    FakeCanvas.install(t, (text) => width * text.length)
    const first = draw(board)
    width = 1.2
    const later = draw(board)
    const [free, sized] = framesOf(first)

    assert.equal(later, first)
    assert.equal(unmeasured, first)
    // The visible letters reach from 6 to 259 and from 24 below to 70 above.
    assert.deepEqual(free.area, [-10, -80, 273, 114])
    assert.deepEqual(free.lines, ['-6 0'])
    assert.equal(free.letters['font-size'], '100')
    assert.equal(
        free.letters['font-family'],
        "'Fake Blocks', Arial, sans-serif"
    )
    assert.deepEqual(sized.area, [0, -200, 400, 200])
    assert.deepEqual(sized.lines, ['112 -65'])
})

test('both sides show the same areas', () => {
    const board = boardWith(
        { text: 'WIg' },
        { text: 'WIg', layerId: 34, mirrored: true }
    )
    const [top] = framesOf(draw(board))
    const [bottom] = framesOf(draw(board, 'bottom'))

    assert.deepEqual([top.index, bottom.index], [0, 1])
    assert.deepEqual(bottom.area, top.area)
    assert.deepEqual(bottom.lines, top.lines)
})

test('only what is visible of the letters counts', () => {
    // The sign stands above the baseline.
    assert.deepEqual(frameOf({ text: '-' }).area, [-10, -40, 60, 30])
    assert.deepEqual(frameOf({ text: '-' }).lines, ['-5 0'])
    assert.deepEqual(frameOf({ text: ' I ' }).area, [-10, -80, 35, 90])
    assert.deepEqual(frameOf({ text: ' I ' }).lines, ['-35 0'])
    assert.deepEqual(
        frameOf({ text: 'I', marginBorderWidth: 0 }).area,
        [0, -70, 15, 70]
    )
})

test('an area with a size holds its letters at nine points', () => {
    const places = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((point) => {
        const { area, lines } = frameOf({
            ...SIZED,
            textboxRectJustification: point
        })
        assert.deepEqual(area, [0, -200, 400, 200])
        return lines[0]
    })

    assert.deepEqual(places, [
        ...['-6 -130', '-6 -65', '-6 0'],
        ...['112 -130', '112 -65', '112 0'],
        ...['230 -130', '230 -65', '230 0']
    ])
    // Nothing stated means the lower left corner.
    assert.deepEqual(frameOf(SIZED).lines, ['-6 0'])
    assert.deepEqual(frameOf({ ...SIZED, textboxRectJustification: 0 }).lines, [
        '-6 0'
    ])
})

test('letters keep their distance from an edge that they are aligned to', () => {
    const frame = { ...SIZED, useInvertedRectangle: false, isFrame: true }
    for (const inset of [
        { ...SIZED, textOffsetMil: 8 },
        { ...frame, textBorderMil: 8, textOffsetMil: 50 }
    ]) {
        const place = (point) =>
            frameOf({ ...inset, textboxRectJustification: point }).lines[0]

        assert.equal(place(1), '2 -122')
        assert.equal(place(5), '112 -65')
        assert.equal(place(9), '222 -8')
    }
    // No distance pushes the letters out of the area.
    assert.deepEqual(
        frameOf({ ...SIZED, textOffsetMil: 500, textboxRectJustification: 1 })
            .lines,
        ['230 0']
    )
})

test('an area that is too small grows from its lower left corner', () => {
    const { area, lines } = frameOf({
        ...SIZED,
        textboxRectWidth: 100,
        textboxRectHeight: 50,
        textboxRectJustification: 5
    })

    assert.deepEqual(area, [0, -70, 164, 70])
    assert.deepEqual(lines, ['-6 0'])
})

test('areas are filled up to their corners', () => {
    const markup = draw(boardWith({ text: 'WIg' }, SIZED))
    const areas = markup.match(/<rect class="pcb-text__knockout-[^>]*>/gu)

    assert.equal(areas.length, 4)
    for (const area of areas) assert.equal(attributes(area).rx, undefined)
})

test('turned and mirrored texts keep their place', () => {
    const board = boardWith(
        { text: 'WI', rotation: 30 },
        { text: 'WI', rotation: 30, mirrored: true }
    )
    const [turned, mirrored] = framesOf(draw(board))
    const historical = framesOf(HistoricalRenderer.render(prepare(board)))

    assert.equal(turned.transform, 'translate(300 200) rotate(30)')
    assert.equal(
        mirrored.transform,
        'translate(300 200) rotate(30) scale(-1 1)'
    )
    assert.deepEqual(
        historical.map(({ transform }) => transform),
        [turned.transform, mirrored.transform]
    )
    assert.deepEqual(mirrored.area, turned.area)
})

test('every line is placed by its own letters', () => {
    const free = frameOf({ text: 'W\nI' })
    const sized = frameOf({
        ...SIZED,
        text: 'W\r\nI',
        textboxRectJustification: 5
    })

    // The baselines are 1.16 times the height of the letters apart.
    assert.deepEqual(free.area, [-10, -80, 158, 171.2])
    assert.deepEqual(free.lines, ['-6 0', '-5 81.2'])
    assert.equal(free.content.replace(/<[^>]*>/gu, '|'), '|W||I|')
    assert.deepEqual(sized.area, [0, -200, 400, 200])
    assert.deepEqual(sized.lines, ['125 -105.6', '187.5 -24.4'])
})

test('a font name with leftovers behind its end finds its font', () => {
    const { area, letters } = frameOf({
        text: 'WIg',
        fontFamily: 'Fake Blocks\0ial Narrow',
        // The parser does not recognize the font of such a name.
        fontMetrics: undefined
    })

    assert.deepEqual(area, [-10, -80, 273, 114])
    assert.equal(letters['font-size'], '100')
    assert.equal(letters['font-family'], "'Fake Blocks', Arial, sans-serif")
})

test('texts on copper and in drawings fit as well', () => {
    const markup = draw(
        boardWith(
            { text: 'I', isInverted: false },
            { text: 'WIg', layerId: 57 },
            { text: 'WI', layerId: 1 },
            { text: 'I' }
        )
    )
    const areas = Object.fromEntries(
        framesOf(markup).map(({ index, area }) => [index, area])
    )
    const masks = [...markup.matchAll(/<mask id="([^"]*)"/gu)]

    assert.deepEqual(areas, {
        1: [-10, -80, 273, 114],
        2: [-10, -80, 184, 90],
        3: [-10, -80, 35, 90]
    })
    assert.equal(masks.length, 3)
})

test('every text shows its own letters, whatever layer it lies on', () => {
    const labels = ['I', 'W', 'WI', 'IW', 'II', 'WW']
    const layers = [33, 57, 1, 33, 57, 1]
    const markup = draw(
        boardWith(
            ...labels.map((text, index) => ({ text, layerId: layers[index] })),
            // Its area is that of a text without lines for letters.
            { text: 'g', fontType: undefined }
        )
    )
    const cutOuts = new Map(
        [
            ...markup.matchAll(
                /<mask id="([^"]*)".*?<text [^>]*>(.*?)<\/text><\/mask>/gu
            )
        ].map(([, id, letters]) => [id, letters])
    )
    const shown = Object.fromEntries(
        [
            ...markup.matchAll(
                /<g class="pcb-text [^>]* data-element-key="pcb-text-(\d+)".*? mask="url\(#([^)]*)\)"/gu
            )
        ].map(([, index, id]) => [index, cutOuts.get(id)])
    )

    // A browser takes the first of two cut-outs with the same name.
    assert.equal(markup.match(/<mask /gu).length, cutOuts.size)
    assert.deepEqual(Object.values(shown), [...labels, 'g'])
})

test('drawings of single layers fit their own texts', () => {
    const board = boardWith(
        { text: 'WIg', layerId: 34 },
        { text: 'I' },
        { text: 'WI', layerId: 1 },
        { text: 'W' }
    )
    const areas = Object.fromEntries(
        PcbSvgRenderer.renderLayerSvgs(board).map(({ layerId, svg }) => [
            layerId,
            framesOf(svg).map(({ area }) => area)
        ])
    )

    // Every drawing numbers its texts on its own.
    assert.deepEqual(areas[1], [[-10, -80, 184, 90]])
    assert.deepEqual(areas[33], [
        [-10, -80, 35, 90],
        [-10, -80, 158, 90]
    ])
})

test('letters are drawn with the widths that were measured', () => {
    const { letters, content } = frameOf({
        text: 'W  <I> & g',
        fontWeight: 700,
        fontStyle: 'italic'
    })

    // Without them, browsers join spaces and move pairs of letters together.
    assert.equal(letters['xml:space'], 'preserve')
    assert.match(letters.style, /font-kerning:none/u)
    assert.equal(content, 'W  &lt;I&gt; &amp; g')
    assert.equal(letters['font-weight'], '700')
    assert.equal(letters['font-style'], 'italic')
})

test('fonts that do not come with the board fit what the browser has', (t) => {
    FakeCanvas.install(t, (text) => 0.5 * text.length)
    const { area, lines, letters } = frameOf({
        text: 'ABC',
        fontFamily: 'Other Blocks'
    })

    assert.deepEqual(area, [-10, -85, 160, 120])
    assert.deepEqual(lines, ['-5 0'])
    assert.equal(letters['font-family'], "'Other Blocks', Arial, sans-serif")
})

test('stroke fonts have no areas, whatever their texts say', () => {
    const board = (isInverted) =>
        boardWith(
            { text: 'SILK', fontType: 0, isInverted },
            { text: 'NOTE', fontType: 0, isInverted, layerId: 57 },
            { text: 'COPPER', fontType: 0, isInverted, layerId: 1 },
            { text: 'BACK', fontType: 0, isInverted, layerId: 34 },
            { text: 'WI' }
        )

    for (const side of ['top', 'bottom']) {
        assert.equal(draw(board(true), side), draw(board(false), side))
    }
    assert.deepEqual(
        framesOf(draw(board(true))).map(({ index }) => index),
        [4]
    )
    assert.deepEqual(
        PcbSvgRenderer.renderLayerSvgs(board(true)),
        PcbSvgRenderer.renderLayerSvgs(board(false))
    )
})

test('boards without inverted outline texts stay as they are', () => {
    for (const texts of [
        [],
        [{ text: 'WI', isInverted: false }],
        [{ text: 'WI', fontType: 0 }]
    ]) {
        const board = prepare(boardWith(...texts))
        const markup = HistoricalRenderer.render(board)

        assert.equal(PcbInvertedTextComposite.apply(markup, board), markup)
    }
    assert.equal(PcbInvertedTextComposite.apply('<svg/>', {}), '<svg/>')
})
