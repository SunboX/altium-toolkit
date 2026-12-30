// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumStrokeGlyphs } from '../src/convergence/AltiumStrokeGlyphs.mjs'
import { AltiumStrokeLetters } from '../src/convergence/AltiumStrokeLetters.mjs'
import {
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'

const ASCII = Array.from({ length: 95 }, (_, index) =>
    String.fromCharCode(32 + index)
)
const DEFAULT_FONT = 1
const SANS_SERIF = 2
const TOP_OVERLAY = 33
const TOP_COPPER = 1

/**
 * Builds a native text in the default stroke font. A letter is 60 mils high,
 * so a step of its grid is 10 mils wide.
 * @param {string} value Content.
 * @param {object} [changes] Other native fields.
 * @returns {object}
 */
function text(value, changes = {}) {
    return {
        text: value,
        x: 200,
        y: 300,
        height: 60,
        strokeWidth: 5,
        strokeFontType: DEFAULT_FONT,
        rotation: 0,
        layerId: TOP_OVERLAY,
        mirrored: false,
        visible: true,
        fontType: 0,
        ...changes
    }
}

/**
 * Builds a made-up board.
 * @param {object[]} texts Native texts.
 * @returns {object}
 */
function board(texts) {
    return {
        kind: 'pcb',
        summary: { title: 'Made-up board' },
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 500,
                segments: []
            },
            primitiveLayers: [
                { layerId: TOP_COPPER, name: 'Top Layer' },
                { layerId: TOP_OVERLAY, name: 'Top Overlay' }
            ],
            texts
        }
    }
}

/**
 * Reads the attributes of the drawn stroke texts.
 * @param {string} markup Drawing.
 * @returns {Record<string, string>[]}
 */
function strokesOf(markup) {
    return [
        ...markup.matchAll(
            /<path( class="pcb-text [^>]*)><title>([^<]*)<\/title><\/path>/gu
        )
    ].map(([, tag, title]) => ({
        ...Object.fromEntries(
            [...tag.matchAll(/ ([\w:-]+)="([^"]*)"/gu)].map((match) =>
                match.slice(1)
            )
        ),
        title
    }))
}

/**
 * Draws the upper side of a board the way an application does it.
 * @param {object[]} texts Native texts.
 * @returns {string}
 */
function render(texts) {
    return PcbSvgRenderer.render(
        preparePcbSideResolvedRenderModel(board(texts), { side: 'front' }),
        { side: 'top' }
    )
}

/**
 * Draws the stroke texts of the upper side.
 * @param {...object} texts Native texts.
 * @returns {Record<string, string>[]}
 */
function draw(...texts) {
    return strokesOf(render(texts))
}

test('all printable ASCII letters of the default font have a shape', () => {
    for (const letter of ASCII) {
        assert.ok(AltiumStrokeGlyphs.covers(letter), letter)
    }
    assert.equal(AltiumStrokeGlyphs.covers('\u00e9'), false)
    assert.equal(AltiumStrokeGlyphs.covers('A', 3), false)
})

test('letters end where their widths say', () => {
    for (const font of [DEFAULT_FONT, SANS_SERIF]) {
        const known = ASCII.slice(1).filter((letter) =>
            AltiumStrokeGlyphs.covers(letter, font)
        )
        assert.ok(known.length > 60)
        for (const letter of known) {
            const places = AltiumStrokeGlyphs.ways(letter, 1, font)
                .flat()
                .map(([right]) => right)
            const width = AltiumStrokeLetters.width(letter, 1, font)

            assert.ok(Math.abs(Math.max(...places) - width) < 1e-9, letter)
            assert.ok(Math.min(...places) >= 0, letter)
        }
    }
})

test('a text is drawn with the strokes and the pen of Altium', () => {
    const [drawn, ...others] = draw(text('L1'))

    assert.deepEqual(others, [])
    assert.equal(drawn.title, 'L1')
    assert.equal(drawn.class, 'pcb-text pcb-text--layer-33 pcb-text--stroke')
    assert.equal(drawn.transform, 'translate(200 300) rotate(0)')
    assert.equal(drawn.d, 'M0 -60L0 0L40 0M60 0L80 0M70 0L70 -60L60 -50')
    assert.equal(drawn['stroke-width'], '5')
    assert.equal(drawn['stroke-linecap'], 'round')
    assert.equal(drawn.style, 'fill:none')
    assert.equal(drawn['data-element-key'], 'pcb-text-0')
})

test('the second font of Altium has letters of its own', () => {
    const [drawn] = draw(text('LL', { height: 21, strokeFontType: SANS_SERIF }))

    assert.equal(drawn.d, 'M0 -21L0 0L12 0M14.30 -21L14.30 0L26.30 0')
})

test('turned and mirrored texts keep their strokes', () => {
    const [plain, turned, mirrored] = draw(
        text('AB'),
        text('AB', { rotation: 330 }),
        text('AB', { rotation: 90, mirrored: true })
    )

    assert.equal(turned.transform, 'translate(200 300) rotate(330)')
    assert.equal(
        mirrored.transform,
        'translate(200 300) rotate(90) scale(-1 1)'
    )
    assert.equal(turned.d, plain.d)
    assert.equal(mirrored.d, plain.d)
})

test('lines of a text lie below each other in one shape', () => {
    const [drawn] = draw(text('I\n\n<I>'))

    assert.equal(drawn.title, 'I\n&lt;I&gt;')
    assert.match(drawn.d, /^M0 -60L20 -60M10 -60L10 0M0 0L20 0/u)
    // The third line lies two steps of 1.2 letters with their pens below.
    assert.match(drawn.d, /M0 168L20 168$|M\S+ 168L\S+ 168/u)
})

test('strokes on copper have the color of copper', () => {
    const markup = render([text('SILK'), text('TOP', { layerId: TOP_COPPER })])

    assert.deepEqual(
        strokesOf(markup).map(({ title, stroke }) => [title, stroke]),
        [
            ['TOP', 'var(--pcb-surface-track-color)'],
            ['SILK', 'var(--pcb-footprint-track-color)']
        ]
    )
})

test('every layer drawing holds the strokes of its own texts', () => {
    const drawn = PcbSvgRenderer.renderLayerSvgs(
        board([text('SILK'), text('TOP', { layerId: TOP_COPPER })])
    ).map(({ layerId, svg }) => [
        layerId,
        strokesOf(svg).map(({ title }) => title)
    ])

    assert.deepEqual(new Map(drawn).get(TOP_COPPER), ['TOP'])
    assert.deepEqual(new Map(drawn).get(TOP_OVERLAY), ['SILK'])
})

test('texts in outline fonts and hidden texts have no strokes', () => {
    const drawn = draw(
        text('OUTLINE', { fontType: 1, fontFamily: 'Arial' }),
        text('HIDDEN', { visible: false }),
        text('   ')
    )

    assert.deepEqual(drawn, [])
})
