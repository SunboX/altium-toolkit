// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SfntLetters } from '../src/convergence/SfntLetters.mjs'
import { FakeTrueTypeFont } from './helpers/FakeTrueTypeFont.mjs'

const LETTERS = {
    ' ': { advance: 300 },
    I: { advance: 250, box: [50, 0, 200, 700] },
    W: { advance: 1500, box: [60, 0, 1440, 700] },
    g: { advance: 900, box: [60, -240, 840, 500] }
}
const MEASURED = {
    ' ': { advance: 0.3, left: 0, right: 0, top: 0, bottom: 0 },
    I: { advance: 0.25, left: 0.05, right: 0.2, top: 0.7, bottom: 0 },
    W: { advance: 1.5, left: 0.06, right: 1.44, top: 0.7, bottom: 0 },
    g: { advance: 0.9, left: 0.06, right: 0.84, top: 0.5, bottom: -0.24 }
}

/**
 * Opens the file of a font.
 * @param {Uint8Array} bytes Font file.
 * @returns {SfntLetters | null}
 */
function open(bytes) {
    return SfntLetters.open(Buffer.from(bytes).toString('base64'))
}

/**
 * Measures letters without the noise of divided numbers.
 * @param {SfntLetters} font Opened font.
 * @param {string} letters Characters.
 * @returns {Record<string, object | null>}
 */
function measure(font, letters) {
    return Object.fromEntries(
        Array.from(letters, (letter) => {
            const measured = font.letter(letter.codePointAt(0))
            return [
                letter,
                measured &&
                    Object.fromEntries(
                        Object.entries(measured).map(([name, value]) => [
                            name,
                            Number(value.toFixed(6))
                        ])
                    )
            ]
        })
    )
}

/**
 * Measures how far a letter reaches that leans by a quarter of its height.
 * @param {SfntLetters} font Opened font.
 * @param {string} letter Character.
 * @returns {number[] | null} Left and right edge in units of the font.
 */
function lean(font, letter) {
    const edges = font.slanted(letter.codePointAt(0), 1 / 4)

    return (
        edges &&
        [edges.left, edges.right].map((edge) =>
            Number((edge * 1000).toFixed(3))
        )
    )
}

test('widths and edges are read from every kind of table', () => {
    for (const options of [
        {},
        { map: 'lists' },
        { map: 'groups' },
        { map: 'symbols' },
        { hasShortPlaces: true }
    ]) {
        const font = open(FakeTrueTypeFont.create(LETTERS, options))

        assert.deepEqual(
            measure(font, ' IWg'),
            MEASURED,
            JSON.stringify(options)
        )
    }
})

test('letters beyond the first plane of Unicode are found in groups', () => {
    const letters = { A: LETTERS.I, '𝐀': LETTERS.W }
    const font = open(FakeTrueTypeFont.create(letters, { map: 'groups' }))

    assert.deepEqual(measure(font, 'A𝐀'), { A: MEASURED.I, '𝐀': MEASURED.W })
})

test('letters that the font does not have are left to others', () => {
    for (const map of ['segments', 'lists', 'groups', 'symbols']) {
        const font = open(FakeTrueTypeFont.create(LETTERS, { map }))

        assert.deepEqual(measure(font, 'Hz~'), { H: null, z: null, '~': null })
    }
})

test('the last letters share one width and keep their own edges', () => {
    // The first glyph stands for missing letters, the next one is the blank.
    const font = open(FakeTrueTypeFont.create(LETTERS, { widthCount: 3 }))

    assert.deepEqual(measure(font, 'IWg'), {
        I: MEASURED.I,
        W: { ...MEASURED.W, advance: 0.25 },
        g: { ...MEASURED.g, advance: 0.25 }
    })
})

test('a letter starts where the widths place it, not where it was drawn', () => {
    const letters = { J: { advance: 700, box: [100, 0, 500, 700], start: 30 } }

    assert.deepEqual(measure(open(FakeTrueTypeFont.create(letters)), 'J'), {
        J: { advance: 0.7, left: 0.03, right: 0.43, top: 0.7, bottom: 0 }
    })
})

test('leaning letters reach as far as their outlines', () => {
    const block = LETTERS.I
    const letters = {
        I: block,
        // Its tip stands on the baseline, so that its box would lean further.
        V: {
            advance: 500,
            box: [50, 0, 450, 700],
            corners: [
                [50, 700],
                [450, 700],
                [250, 0]
            ]
        },
        // Short, long, repeated, and missing steps in all directions.
        Z: {
            advance: 700,
            box: [-40, -300, 700, 300],
            corners: [
                [-40, -300],
                [10, -100],
                [60, 100],
                [110, 300],
                [700, 300],
                [700, 0]
            ]
        },
        // The letter is drawn at another place than its outline.
        J: { ...block, start: 80 }
    }
    const font = open(FakeTrueTypeFont.create(letters))

    assert.deepEqual(lean(font, 'I'), [50, 375])
    assert.deepEqual(lean(font, 'V'), [225, 625])
    assert.deepEqual(lean(font, 'Z'), [-115, 775])
    assert.deepEqual(lean(font, 'J'), [80, 405])
})

test('leaning letters reach as far as the letters they consist of', () => {
    const composed = (...parts) => ({
        advance: 900,
        box: [0, 0, 900, 700],
        start: 0,
        parts: parts.map((part) => ({ letter: 'I', ...part }))
    })
    const font = open(
        FakeTrueTypeFont.create({
            I: LETTERS.I,
            // The block reaches from 50 to 200 and up to 700.
            a: composed({ move: [100, -100] }),
            b: composed({ move: [-300, 200] }),
            c: composed({ move: [0, 0], scale: [0.5] }),
            d: composed({ move: [0, 0], scale: [1.5, 0.5] }),
            // A quarter turn to the left.
            e: composed({ move: [800, 0], scale: [0, 1, -1, 0] }),
            f: composed({ move: [0, 0] }, { move: [600, 0] }),
            g: composed({ letter: 'f', move: [20, 0] })
        })
    )

    assert.deepEqual(lean(font, 'a'), [125, 450])
    assert.deepEqual(lean(font, 'b'), [-200, 125])
    assert.deepEqual(lean(font, 'c'), [25, 187.5])
    assert.deepEqual(lean(font, 'd'), [75, 387.5])
    assert.deepEqual(lean(font, 'e'), [112.5, 850])
    assert.deepEqual(lean(font, 'f'), [50, 975])
    assert.deepEqual(lean(font, 'g'), [70, 995])
})

test('nothing is known of leaning letters without a readable outline', () => {
    const composed = (part) => ({
        advance: 900,
        box: [0, 0, 900, 700],
        parts: [part]
    })
    const letters = {
        ...LETTERS,
        // Parts can be joined to points, and damaged files run in circles.
        j: composed({ letter: 'I' }),
        o: composed({ letter: 'o', move: [0, 0] })
    }
    const font = open(FakeTrueTypeFont.create(letters))
    const without = open(
        FakeTrueTypeFont.create(letters, { without: ['glyf', 'loca'] })
    )

    for (const letter of [' ', 'H', 'j', 'o']) {
        assert.equal(lean(font, letter), null, letter)
    }
    assert.equal(lean(without, 'I'), null)
})

test('a font without TrueType outlines states widths only', () => {
    const font = open(
        FakeTrueTypeFont.create(LETTERS, { without: ['glyf', 'loca'] })
    )

    assert.deepEqual(measure(font, 'W'), {
        W: { advance: 1.5, left: 0.06, right: 1.44 }
    })
})

test('files that are no readable font are refused', () => {
    const whole = FakeTrueTypeFont.create(LETTERS)
    const damaged = whole.slice()
    const magic = Buffer.from(whole).indexOf(
        Buffer.from([0x5f, 0x0f, 0x3c, 0xf5])
    )
    damaged[magic] = 0

    assert.ok(open(whole))
    assert.equal(open(damaged), null)
    assert.equal(open(whole.subarray(0, 200)), null)
    assert.equal(
        open(FakeTrueTypeFont.create(LETTERS, { widthCount: 0 })),
        null
    )
    for (const table of ['head', 'hhea', 'cmap']) {
        const without = FakeTrueTypeFont.create(LETTERS, { without: [table] })
        assert.equal(open(without), null, table)
    }
    for (const text of ['', 'AAAA', 'no font at all', undefined]) {
        assert.equal(SfntLetters.open(text), null, String(text))
    }
})

test('letters without a readable width are left to others', () => {
    const font = open(FakeTrueTypeFont.create(LETTERS, { without: ['hmtx'] }))

    assert.equal(font.letter(0x57), null)
})

test('only the bytes of the wanted letters are decoded', (t) => {
    const font = Buffer.concat([
        FakeTrueTypeFont.create(LETTERS),
        Buffer.alloc(3_000_000)
    ]).toString('base64')
    const decode = globalThis.atob
    let decoded = 0
    t.mock.method(globalThis, 'atob', (part) => {
        decoded += part.length
        return decode(part)
    })

    assert.equal(SfntLetters.open(font).letter(0x57).advance, 1.5)
    assert.ok(decoded > 0 && decoded < 2000, `${decoded} characters`)
})
