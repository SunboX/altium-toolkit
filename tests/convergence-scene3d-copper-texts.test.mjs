// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/convergence/PcbScene3dBuilder.mjs'

/**
 * Builds a native text in the stroke font on the top copper layer.
 * @param {string} value Content.
 * @param {object} [changes] Other native fields.
 * @returns {object}
 */
function text(value, changes = {}) {
    return {
        text: value,
        x: 200,
        y: 300,
        height: 40,
        strokeWidth: 6,
        rotation: 0,
        layerId: 1,
        mirrored: false,
        visible: true,
        fontType: 0,
        isFrame: false,
        ...changes
    }
}

/**
 * Builds the scene of a made-up board.
 * @param {object[]} texts Native texts.
 * @returns {object}
 */
function build(texts) {
    return PcbScene3dBuilder.build({
        sourceFormat: 'altium',
        kind: 'pcb',
        fileName: 'made-copper-texts.PcbDoc',
        pcb: {
            boardOutline: {
                minX: 0,
                minY: 0,
                widthMil: 1000,
                heightMil: 500,
                segments: []
            },
            primitiveLayers: [{ layerId: 33, name: 'Top Overlay' }],
            components: [],
            pads: [],
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            texts
        }
    })
}

/**
 * Picks fields of a row.
 * @param {object} row Text row.
 * @param {string[]} names Field names.
 * @returns {object}
 */
function pick(row, names) {
    return Object.fromEntries(names.map((name) => [name, row[name]]))
}

test('the 3D scene has the texts of both outer copper layers', () => {
    const { copperTexts, silkscreen } = build([
        text('TP'),
        text('BT', { layerId: 32, mirrored: true, rotation: 30 }),
        text('SILK', { layerId: 33 })
    ]).detail

    assert.deepEqual(
        copperTexts.map((row) =>
            pick(row, [
                'value',
                'side',
                'layerId',
                'x',
                'y',
                'rotation',
                'rotationFrame',
                'mirrored',
                'sizeX',
                'sizeY',
                'thickness',
                'hAlign',
                'vAlign'
            ])
        ),
        [
            { value: 'TP', side: 'top', layerId: 1, rotation: 0 },
            { value: 'BT', side: 'bottom', layerId: 32, rotation: 330 }
        ].map((row) => ({
            ...row,
            x: 200,
            y: 300,
            rotationFrame: 'board',
            mirrored: row.side === 'bottom',
            sizeX: 40,
            sizeY: 40,
            thickness: 6,
            hAlign: 'left',
            vAlign: 'baseline'
        }))
    )
    assert.deepEqual(
        silkscreen.top.texts.map((row) => row.text),
        ['SILK']
    )
})

test('copper texts tell their own mirroring, whatever their side', () => {
    const rows = build([
        text('A', { mirrored: true }),
        text('B', { layerId: 32 })
    ]).detail.copperTexts

    assert.deepEqual(
        rows.map((row) => [row.side, row.mirrored]),
        [
            ['top', true],
            ['bottom', false]
        ]
    )
})

test('texts that show nothing on outer copper stay out of the copper texts', () => {
    const { copperTexts } = build([
        text('HIDDEN', { visible: false }),
        text('PLACEHOLDER', { isPlaceholder: true }),
        text('  '),
        text('INNER', { layerId: 2 }),
        text('OVERLAY', { layerId: 34 }),
        text('MECHANICAL', { layerId: 57 })
    ]).detail

    assert.deepEqual(copperTexts, [])
    assert.deepEqual(build([]).detail.copperTexts, [])
})

test('copper texts keep their font and the measured width of their strokes', () => {
    const [stroke, outline] = build([
        text('WIDE', { textboxRectWidth: 160, textBorderMil: 4 }),
        text('OUTLINE', {
            fontType: 1,
            fontTypeName: 'TrueType',
            fontName: 'Arial',
            isBold: true,
            textboxRectWidth: 160,
            textBorderMil: 4
        })
    ]).detail.copperTexts

    assert.equal(stroke.strokeSpanMil, 140)
    assert.equal(outline.strokeSpanMil, undefined)
    assert.deepEqual(pick(outline, ['fontType', 'fontName', 'isBold']), {
        fontType: 1,
        fontName: 'Arial',
        isBold: true
    })
})

test('text frames on copper hold outline texts at one of nine points', () => {
    const frame = {
        fontType: 1,
        fontName: 'Arial',
        isFrame: true,
        textboxRectWidth: 200,
        textboxRectHeight: 80
    }
    const place = (changes) =>
        pick(
            build([text('F', { ...frame, ...changes })]).detail.copperTexts[0],
            ['x', 'y', 'hAlign', 'vAlign']
        )

    // Texts on the left also move by the room before their first letter.
    assert.deepEqual(
        [1, 2, 3].map((textboxRectJustification) => {
            const { y, hAlign, vAlign } = place({ textboxRectJustification })
            return [y, hAlign, vAlign]
        }),
        [
            [220, 'left', 'top'],
            [260, 'left', 'center'],
            [300, 'left', 'baseline']
        ]
    )
    assert.deepEqual(
        [4, 5, 6, 7, 8, 9].map((textboxRectJustification) =>
            Object.values(place({ textboxRectJustification }))
        ),
        [
            [300, 220, 'center', 'top'],
            [300, 260, 'center', 'center'],
            [300, 300, 'center', 'baseline'],
            [400, 220, 'right', 'top'],
            [400, 260, 'right', 'center'],
            [400, 300, 'right', 'baseline']
        ]
    )

    // A mirrored frame reaches to the left. Native angles run clockwise.
    assert.deepEqual(place({ textboxRectJustification: 9, mirrored: true }), {
        x: 0,
        y: 300,
        hAlign: 'right',
        vAlign: 'baseline'
    })
    const turned = place({ textboxRectJustification: 7, rotation: 90 })
    assert.deepEqual([turned.x, turned.y].map(Math.round), [280, 500])
})
