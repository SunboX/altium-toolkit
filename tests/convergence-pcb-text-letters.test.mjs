// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbTextLetters } from '../src/convergence/PcbTextLetters.mjs'
import { FakeCanvas } from './helpers/FakeCanvas.mjs'
import { FakeTrueTypeFont } from './helpers/FakeTrueTypeFont.mjs'

const LETTERS = {
    ' ': { advance: 300 },
    I: { advance: 250, box: [50, 0, 200, 700] },
    // The only letter that does not fill its box stands on its tip.
    V: {
        advance: 500,
        box: [50, 0, 450, 700],
        corners: [
            [50, 700],
            [450, 700],
            [250, 0]
        ]
    },
    W: { advance: 1500, box: [60, 0, 1440, 700] },
    g: { advance: 900, box: [60, -240, 840, 500] }
}

/**
 * Builds a font that comes with a board. Its letter `I` can be recognized by
 * its height.
 * @param {number} [height] Height of the letter `I`.
 * @param {{ name?: string, style?: string, weight?: number, without?: string[] }} [facts] Name, style, weight, and tables to leave out.
 * @returns {Record<string, any>}
 */
function font(
    height = 700,
    { name = 'Fake Blocks', style = '', weight, without } = {}
) {
    const letters = {
        ...LETTERS,
        I: { advance: 250, box: [50, 0, 200, height] }
    }

    return {
        name,
        style,
        payloadBase64: Buffer.from(
            FakeTrueTypeFont.create(letters, { without })
        ).toString('base64'),
        metrics: { weightClass: weight, emScaleFromPcbHeight: 0.8 }
    }
}

/**
 * Measures a line in parts of the font size.
 * @param {string} line Characters.
 * @param {Record<string, any>} [text] Fields of the text.
 * @param {Record<string, any>[]} [fonts] Fonts that come with the board.
 * @returns {number[]} Left, right, upper, and lower edge.
 */
function measure(line, text = {}, fonts = [font()]) {
    const letters = new PcbTextLetters(
        { fontFamily: 'Fake Blocks', ...text },
        fonts
    )
    const { left, right, top, bottom } = letters.measure(line)

    return [left, right, top, bottom].map((edge) => Number(edge.toFixed(6)))
}

test('letters of an embedded font follow each other by their widths', () => {
    assert.deepEqual(measure('W'), [0.06, 1.44, 0.7, 0])
    assert.deepEqual(measure('IWg'), [0.05, 2.59, 0.7, -0.24])
    assert.deepEqual(measure('  I I '), [0.65, 1.35, 0.7, 0])
})

test('a line without visible letters has no size', () => {
    assert.deepEqual(measure(''), [0, 0, 0, 0])
    assert.deepEqual(measure('   '), [0, 0, 0, 0])
})

test('the font is chosen as a browser does it', () => {
    const chosen = (wanted, ...faces) => {
        const fonts = faces.map((facts, index) =>
            font(100 * (index + 1), facts)
        )
        const [, , top] = measure('I', wanted, fonts)

        return Math.round(top * 10) - 1
    }
    const weights = (...list) => list.map((weight) => ({ weight }))

    // Heavy texts look for heavier fonts first, light ones for lighter fonts.
    assert.equal(chosen({ fontWeight: 700 }, ...weights(600, 900)), 1)
    assert.equal(chosen({ fontWeight: 300 }, ...weights(400, 200)), 1)
    assert.equal(chosen({ fontWeight: 300 }, ...weights(400, 500)), 0)
    // In the middle, the medium fonts come first and the heavy ones last.
    assert.equal(chosen({ fontWeight: 400 }, ...weights(300, 500)), 1)
    assert.equal(chosen({ fontWeight: 400 }, ...weights(600, 300)), 1)
    // The slant counts more than the weight.
    assert.equal(
        chosen(
            { fontWeight: 700, fontStyle: 'italic' },
            { weight: 700, style: 'Bold' },
            { weight: 400, style: 'Italic' }
        ),
        1
    )
    // The last one of equal fonts wins, and other families do not count.
    assert.equal(chosen({}, {}, {}, { name: 'Other Blocks' }), 1)
    // Styles tell the weight of fonts that do not state it.
    assert.equal(chosen({ fontWeight: 700 }, { style: 'Bold' }, {}), 0)
})

test('missing bold and slanted fonts are measured as browsers draw them', () => {
    const growth = 1 / 64
    const near = (actual, expected) =>
        actual.forEach((edge, index) =>
            assert.ok(Math.abs(edge - expected[index]) < 1e-5, String(actual))
        )

    near(measure('Wg', { fontWeight: 700 }), [
        0.06 - growth,
        2.34 + growth,
        0.7 + growth,
        -0.24 - growth
    ])
    // Letters lean to the right above the baseline and to the left below it.
    near(measure('gW', { fontStyle: 'italic' }), [0, 2.515, 0.7, -0.24])
    // They reach as far as their outline does, not as far as its box.
    near(measure('V', { fontStyle: 'italic' }), [0.225, 0.625, 0.7, 0])
    near(measure('VV', { isItalic: true, isBold: true }), [
        0.225 - growth * 1.25,
        1.125 + growth * 1.25,
        0.7 + growth,
        -growth
    ])
    near(measure('W', { fontStyle: 'italic', fontWeight: 700 }), [
        0.06 - growth - growth / 4,
        1.44 + growth + (0.7 + growth) / 4,
        0.7 + growth,
        -growth
    ])
    assert.deepEqual(
        measure('W', { fontStyle: 'italic', fontWeight: 700 }, [
            font(700, { style: 'Bold Italic' })
        ]),
        [0.06, 1.44, 0.7, 0]
    )
    // Without an outline the box of the letter is all that is known.
    near(
        measure('V', { fontStyle: 'italic' }, [
            font(700, { without: ['glyf', 'loca'] })
        ]),
        [0.05 - 0.18 / 4, 0.45 + 0.82 / 4, 0.82, -0.18]
    )
})

test('names count up to their end, whatever follows in the field', () => {
    const text = { fontFamily: 'fake blocks\0ial Narrow' }

    assert.deepEqual(measure('W', text), [0.06, 1.44, 0.7, 0])
    assert.equal(
        new PcbTextLetters(text, [font()]).font.family,
        "'fake blocks', Arial, sans-serif"
    )
})

test('the board states the size of the letters of its fonts', () => {
    const scale = (fonts) =>
        new PcbTextLetters({ fontFamily: 'Fake Blocks' }, fonts).scale

    assert.equal(scale([font()]), 0.8)
    assert.equal(scale([{ ...font(), metrics: undefined }]), null)
    assert.equal(scale([]), null)
    assert.equal(scale(undefined), null)
})

test('letters that the embedded font lacks are measured by the browser', (t) => {
    const fonts = FakeCanvas.install(t, () => 0.6)

    assert.deepEqual(measure('WÄ'), [0.06, 2.05, 0.75, -0.25])
    // The browser does not have the embedded font at the first drawing.
    assert.deepEqual(fonts, ['normal 400 1000px Arial, sans-serif'])
})

test('fonts that do not come with the board are measured by the browser', (t) => {
    const fonts = FakeCanvas.install(t, () => 0.6)
    const text = { fontWeight: 700, fontStyle: 'italic' }

    assert.deepEqual(measure('AB', text, []), [0.05, 1.15, 0.75, -0.25])
    assert.deepEqual(
        [...new Set(fonts)],
        ["italic 700 1000px 'Fake Blocks', Arial, sans-serif"]
    )
})

test('a worker measures fonts of the browser like its page', (t) => {
    const fonts = FakeCanvas.installInWorker(t, () => 0.6)

    assert.deepEqual(measure('AB', {}, []), [0.05, 1.15, 0.75, -0.25])
    assert.deepEqual(
        [...new Set(fonts)],
        ["normal 400 1000px 'Fake Blocks', Arial, sans-serif"]
    )
})

test('a damaged font is measured like one that is missing', (t) => {
    FakeCanvas.install(t, () => 0.6)
    const damaged = { ...font(), payloadBase64: 'AAEAAAAKAIAAAwAg' }

    assert.deepEqual(measure('W', {}, [damaged]), [0.05, 0.55, 0.75, -0.25])
})

test('without a browser unknown letters are estimated', () => {
    assert.deepEqual(measure('AB', {}, []), [0, 1.12, 0.82, -0.18])
    assert.deepEqual(
        measure('AB', { fontFamily: 'Courier New' }, []),
        [0, 1.24, 0.82, -0.18]
    )
})

test('drawings name the substitutes in which letters are measured', () => {
    const family = (fontFamily) =>
        new PcbTextLetters({ fontFamily }).font.family

    assert.equal(
        family('Arial Black'),
        "'Arial Black', 'Helvetica Neue', Helvetica, Arial, sans-serif"
    )
    assert.equal(
        family('Consolas'),
        "'Consolas', Menlo, Monaco, 'Liberation Mono', 'Courier New', monospace"
    )
    assert.equal(family("Smith's"), "'Smith\\'s', Arial, sans-serif")
    assert.equal(family(''), family('Arial'))
    assert.deepEqual(
        new PcbTextLetters({ isBold: true, isItalic: true }).font,
        { family: family('Arial'), weight: 700, style: 'italic' }
    )
})
