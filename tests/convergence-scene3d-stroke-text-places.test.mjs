// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumStrokeLetters } from '../src/convergence/AltiumStrokeLetters.mjs'
import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

/** Layers of a made-up board: both overlays and both outer copper layers. */
const LAYERS = { topOverlay: 33, bottomOverlay: 34, topCopper: 1 }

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
        strokeFontType: 1,
        rotation: 0,
        layerId: LAYERS.topOverlay,
        mirrored: false,
        visible: true,
        fontType: 0,
        ...changes
    }
}

/**
 * Builds the 3D scene of a made-up board and states its texts.
 * @param {object[]} texts Native texts.
 * @returns {{ top: object[], bottom: object[], copper: object[] }}
 */
function rows(texts) {
    const { silkscreen, copperTexts } = PcbScene3dBuilder.build({
        sourceFormat: 'altium',
        kind: 'pcb',
        fileName: 'made-stroke-texts.PcbDoc',
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 500,
                segments: []
            },
            primitiveLayers: [
                { layerId: LAYERS.topOverlay, name: 'Top Overlay' },
                { layerId: LAYERS.bottomOverlay, name: 'Bottom Overlay' }
            ],
            components: [],
            pads: [],
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            texts
        }
    }).detail
    return {
        top: silkscreen.top.texts,
        bottom: silkscreen.bottom.texts,
        copper: copperTexts
    }
}

/**
 * States the lines of a text as characters, place, and width.
 * @param {object[]} lines Rows of the scene.
 * @returns {(string | number)[][]} Rounded to a thousandth of a mil.
 */
function places(lines) {
    return lines.map((row) => [
        row.value,
        ...[row.x, row.y, row.strokeSpanMil].map(
            (value) => Math.round(value * 1000) / 1000
        )
    ])
}

test('stroke texts start with their first stroke and their feet on their place', () => {
    const { top, bottom, copper } = rows([
        text('AB'),
        text('AB', { layerId: LAYERS.bottomOverlay, mirrored: true }),
        text('AB', { layerId: LAYERS.topCopper, rotation: 90 })
    ])

    for (const [row] of [top, bottom, copper]) {
        assert.deepEqual(places([row]), [['AB', 200, 300, 100]])
        assert.equal(row.hAlign, 'left')
        assert.equal(row.vAlign, 'baseline')
        assert.equal(row.rotationFrame, 'board')
    }
})

test('a width stated by the file counts for letters of unknown width only', () => {
    const span = (value, changes) =>
        rows([
            text(value, {
                isFrame: false,
                textboxRectWidth: 120,
                textBorderMil: 2,
                ...changes
            })
        ]).top[0].strokeSpanMil

    // Files keep the old width when a text changes.
    assert.equal(span('AB'), 100)
    assert.equal(span('AΩ'), 106)
    assert.equal(span('AB', { strokeFontType: 3 }), 106)
    assert.equal(span('AΩ', { textboxRectWidth: 0 }), 100)
})

test('records that name no font are written by a pen, outline texts are not', () => {
    const [old, outline] = rows([
        text('AB', { fontType: undefined, strokeFontType: undefined }),
        text('AB', { fontType: 1, fontName: 'Arial' })
    ]).top

    assert.equal(old.strokeSpanMil, 100)
    assert.equal(old.vAlign, 'baseline')
    assert.equal(outline.strokeSpanMil, undefined)
    assert.equal(outline.vAlign, 'bottom')
})

test('text frames keep stroke letters one pen width away from their edges', () => {
    const frame = (textboxRectJustification, changes) =>
        places(
            rows([
                text('AB', {
                    isFrame: true,
                    textboxRectWidth: 210,
                    textboxRectHeight: 90,
                    textboxRectJustification,
                    ...changes
                })
            ]).top
        )[0].slice(1, 3)

    assert.deepEqual(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((point) => frame(point)),
        [205, 255, 305].flatMap((x) => [275, 285, 295].map((y) => [x, y]))
    )
    // A mirrored frame reaches to the left. Native angles run clockwise.
    assert.deepEqual(frame(3, { mirrored: true }), [195, 295])
    assert.deepEqual(frame(3, { rotation: 90 }), [205, 305])
})

test('every line of a text frame has a place of its own', () => {
    const lines = (value, changes) =>
        places(
            rows([
                text(value, {
                    isFrame: true,
                    textboxRectWidth: 210,
                    textboxRectHeight: 210,
                    textboxRectJustification: 5,
                    ...changes
                })
            ]).top
        )

    // Lines are 1.2 times the height with a pen on both ends apart.
    assert.deepEqual(lines('AB\nI'), [
        ['AB', 255, 183, 100],
        ['I', 295, 267, 20]
    ])
    assert.deepEqual(lines('AB\n  I', { textboxRectJustification: 3 }), [
        ['AB', 205, 211, 100],
        ['I', 325, 295, 20]
    ])
    assert.deepEqual(lines('AB\n\nI', { textboxRectJustification: 3 }), [
        ['AB', 205, 127, 100],
        ['I', 205, 295, 20]
    ])
})

test('text frames break lines that are too wide between their words', () => {
    const wrap = (value) =>
        rows([
            text(value, {
                isFrame: true,
                textboxRectWidth: 170,
                textboxRectHeight: 300,
                textboxRectJustification: 5
            })
        ]).top.map((row) => row.value)

    assert.deepEqual(wrap('A B'), ['A B'])
    assert.deepEqual(wrap('AB CD'), ['AB', 'CD'])
    assert.deepEqual(wrap('A B C'), ['A B', 'C'])
    assert.deepEqual(wrap('ABCDEF G'), ['ABCDEF', 'G'])
})

test('Sans Serif has letters on a finer grid than the default stroke font', () => {
    const width = (value) => AltiumStrokeLetters.width(value, 21, 2)

    assert.equal(width(''), 0)
    assert.equal(width('0'), 14)
    assert.equal(width('I'), 0)
    // The steps to the next letter are stretched by a tenth.
    assert.ok(Math.abs(width('R12') - (17 * 1.1 + 14 * 1.1 + 14)) < 1e-9)
    assert.equal(
        rows([text('0', { strokeFontType: 2, height: 42 })]).top[0]
            .strokeSpanMil,
        28
    )
})
