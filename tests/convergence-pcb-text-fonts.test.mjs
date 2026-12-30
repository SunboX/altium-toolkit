// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { PcbTextFontComposite } from '../src/convergence/PcbTextFontComposite.mjs'
import {
    PcbScene3dBuilder,
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { PcbSvgRenderer as HistoricalRenderer } from '../src/ui/PcbSvgRenderer.mjs'
import { FakeFontBoard } from './helpers/FakeFontBoard.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { FAMILY } = FakeFontBoard
// A shorter name was written over a longer one.
const LEFTOVERS = FAMILY + '\0ial Narrow'
const STROKES = 0
const BARCODE = 2
const TOP_COPPER = 1
const MECHANICAL = 57

/**
 * Prepares the upper side the way an application does it.
 * @param {Record<string, any>} native Native document.
 * @returns {Record<string, any>}
 */
function prepare(native) {
    return preparePcbSideResolvedRenderModel(native, {
        includeOppositeCopper: true,
        side: 'front'
    })
}

/**
 * Reads the texts of a drawing.
 * @param {string} markup Drawing.
 * @returns {Record<string, string>[]} Attributes and content of all texts, by the numbers of the texts.
 */
function textsOf(markup) {
    const texts = []
    for (const [, tag, content] of markup.matchAll(
        /(<(?:text|path) class="pcb-text [^>]*>)(.*?)<\/(?:text|path)>/gu
    )) {
        const attributes = Object.fromEntries(
            [...tag.matchAll(/ ([\w:-]+)="([^"]*)"/gu)].map((match) =>
                match.slice(1)
            )
        )
        const number = /\d+$/u.exec(attributes['data-element-key'])[0]
        texts[number] = { ...attributes, content }
    }

    return texts
}

/**
 * Draws the upper side of a board with texts.
 * @param {...Buffer} records Records of the texts.
 * @returns {Record<string, string>[]} Attributes and content of all texts.
 */
function draw(...records) {
    return textsOf(
        PcbSvgRenderer.render(prepare(FakeFontBoard.parse(...records)))
    )
}

test('outline texts have the size and the style that the file states', () => {
    const styles = draw(
        FakeFontBoard.text('WI'),
        FakeFontBoard.text('WI', { family: LEFTOVERS }),
        FakeFontBoard.text('WI', { family: LEFTOVERS, isBold: true }),
        FakeFontBoard.text('WI', { family: LEFTOVERS, isItalic: true }),
        // The letters of a font that does not come with the board stay as
        // large as before.
        FakeFontBoard.text('WI', { family: 'Other\0Blocks' })
    ).map((text) => [
        text['font-family'],
        text['font-size'],
        text['font-weight'],
        // The weight that wins over every rule of a style sheet.
        /^font-weight:(\d+);/u.exec(text.style)[1],
        text['font-style']
    ])

    assert.deepEqual(styles, [
        [FAMILY, '100', '400', '400', undefined],
        [FAMILY, '100', '400', '400', undefined],
        [FAMILY, '100', '700', '700', undefined],
        [FAMILY, '100', '400', '400', 'italic'],
        ['Other', '102.92', '400', '400', undefined]
    ])
})

test('what stands behind the end of a font name does not belong to it', () => {
    const native = FakeFontBoard.parse(
        FakeFontBoard.text('A', { family: LEFTOVERS }),
        FakeFontBoard.text('B', { family: ' ' + FAMILY + ' \0Narrow' }),
        // The field states no name at all, whatever stood there before.
        FakeFontBoard.text('C', { family: '\0rial Narrow' }),
        FakeFontBoard.text('D', { family: '' }),
        FakeFontBoard.text('E', { family: LEFTOVERS, kind: STROKES }),
        FakeFontBoard.text('F', { family: '\0rial', kind: STROKES })
    )

    assert.deepEqual(
        native.pcb.texts.map((text) => [
            text.fontName,
            text.fontFamily,
            text.embeddedFontIndex
        ]),
        [
            [FAMILY, FAMILY, 0],
            [FAMILY, FAMILY, 0],
            ['', 'Arial', undefined],
            ['', 'Arial', undefined],
            [FAMILY, FAMILY, 0],
            ['', 'Arial', undefined]
        ]
    )
})

test('the 3D scene knows the fonts of such names too', () => {
    const { copperTexts, silkscreen } = PcbScene3dBuilder.build(
        FakeFontBoard.parse(
            FakeFontBoard.text('A'),
            FakeFontBoard.text('B', { family: LEFTOVERS }),
            FakeFontBoard.text('C', { family: LEFTOVERS, layer: TOP_COPPER })
        )
    ).detail
    const fonts = [...silkscreen.top.texts, ...copperTexts].map((text) => [
        text.text,
        text.fontFamily,
        text.fontMetrics.emScaleFromPcbHeight
    ])

    assert.deepEqual(fonts, [
        ['A', FAMILY, 1000 / 1150],
        ['B', FAMILY, 1000 / 1150],
        ['C', FAMILY, 1000 / 1150]
    ])
})

test('font names of footprint libraries end where they should', () => {
    const count = (value) => {
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32LE(value)
        return bytes
    }
    const framed = (bytes) => Buffer.concat([count(bytes.length), bytes])
    const name = framed(Buffer.from('\x03BOX'))
    const file = FakePcbBoard.file({
        streams: [
            [
                'Library/Data',
                Buffer.concat([
                    framed(Buffer.from('|KIND=LIBRARY\0')),
                    count(1),
                    name
                ])
            ],
            ['BOX/Header', count(2)],
            [
                'BOX/Data',
                Buffer.concat([
                    name,
                    FakeFontBoard.text('A', { family: LEFTOVERS }),
                    FakeFontBoard.text('B')
                ])
            ]
        ]
    })
    const { extensions } = Parser.parse(
        { fileName: 'neutral-library.PcbLib', data: file },
        { extensions: 'full' }
    )

    assert.deepEqual(
        extensions.altium.native.pcbLibrary.footprints[0].texts.map((text) => [
            text.text,
            text.fontName,
            text.fontFamily
        ]),
        [
            ['A', FAMILY, FAMILY],
            ['B', FAMILY, FAMILY]
        ]
    )
})

test('letters of outline texts stand apart by their widths alone', () => {
    const native = FakeFontBoard.parse(
        FakeFontBoard.text('W  I'),
        FakeFontBoard.text('W  I', { layer: TOP_COPPER }),
        FakeFontBoard.text('W  I', { layer: MECHANICAL }),
        FakeFontBoard.text('W\nI')
    )
    const drawings = [
        PcbSvgRenderer.render(prepare(native)),
        ...PcbSvgRenderer.renderLayerSvgs(native).map(({ svg }) => svg)
    ].map(textsOf)
    const texts = drawings.flatMap((drawing) => Object.values(drawing))

    assert.equal(drawings[0].length, 4)
    // Drawings of single layers show no texts of mechanical layers.
    assert.equal(texts.length, 7)
    for (const text of texts) {
        // Browsers join spaces and move pairs of letters together.
        assert.equal(text['xml:space'], 'preserve')
        assert.match(
            text.style,
            /;font-kerning:none;font-variant-ligatures:none$/u
        )
        assert.match(text.content, /^W {2}I$|^<tspan [^>]*>W<\/tspan><tspan /u)
    }
})

test('texts without an outline font are drawn with strokes of one width', () => {
    const drawing = (isBold) =>
        draw(
            FakeFontBoard.text('WI', { kind: STROKES, isBold }),
            FakeFontBoard.text('WI', { kind: STROKES, isBold, layer: 1 }),
            FakeFontBoard.text('WI', { kind: STROKES, isBold, layer: 57 }),
            // The oldest records end before they say which font they use.
            FakeFontBoard.text('WI', { size: 109 })
        )
    const texts = drawing(false)

    assert.equal(texts.length, 4)
    for (const text of texts) {
        assert.equal(text['font-weight'], undefined)
        assert.equal(text['xml:space'], undefined)
        assert.equal(text.content, '<title>WI</title>')
    }
    // The record of a stroke text states a weight, but its lines have none.
    assert.deepEqual(drawing(true), texts)
})

test('barcodes stay as they are', () => {
    const board = prepare(
        FakeFontBoard.parse(
            FakeFontBoard.text('12', { kind: BARCODE, family: LEFTOVERS })
        )
    )
    const markup = HistoricalRenderer.render(board)
    const barcode = /<g class="pcb-text [^"]*--barcode".*?<\/g>/u

    assert.equal(PcbTextFontComposite.apply(markup, board), markup)
    assert.deepEqual(
        barcode.exec(PcbSvgRenderer.render(board)),
        barcode.exec(markup)
    )
})

test('boards without texts in an outline font are not touched', () => {
    const board = { pcb: { texts: [{ text: 'WI' }, null] } }

    assert.equal(PcbTextFontComposite.withoutOutlineStyle(board), board)
    for (const document of [board, { pcb: {} }, {}, null]) {
        assert.equal(PcbTextFontComposite.apply('<svg/>', document), '<svg/>')
        assert.equal(
            PcbTextFontComposite.withoutOutlineStyle(document),
            document
        )
    }
})

test('the style sheet leaves the look of outline texts to the drawing', async () => {
    const css = await readFile(
        new URL('../src/styles/altium-renderers.css', import.meta.url),
        'utf8'
    )
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
        .map(([, names, body]) => [
            names.replace(/\/\*.*?\*\//gsu, '').trim(),
            [...body.matchAll(/font[\w-]*: [^;]+/gu)].map(([font]) => font)
        ])
        .filter(([names]) => /^\.pcb-text(?![\w-])/u.test(names))

    // A rule wins over every attribute of a text, but not over its style.
    assert.deepEqual(
        rules.filter(([, fonts]) => fonts.length),
        [
            ['.pcb-text', ['font-weight: 700']],
            ['.pcb-text:not([font-family])', ['font-family: Arial, sans-serif']]
        ]
    )
})
