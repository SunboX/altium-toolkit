// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbSvgRenderer, SchematicSvgRenderer } from '../src/extensions.mjs'
import { XmlReader } from './helpers/XmlReader.mjs'

// What the end of a text field in a native file can leave behind.
const RESIDUE = '\u0000\u0006\ufffe\ud83d'
const TEXT = 'A&B <1> "x" \'y\' \u03a9 \ud83d\ude00'
const LAYERS = { 1: 'Top Layer', 32: 'Bottom Layer', 33: 'Top Overlay' }

/**
 * Builds an invented board with every kind of drawn object.
 * @returns {Record<string, any>}
 */
function board() {
    const corners = [
        [0, 0],
        [1000, 0],
        [1000, 600],
        [0, 600]
    ]
    const area = corners.map(([x, y]) => ({ x: x / 4 + 50, y: y / 4 + 50 }))

    return {
        kind: 'pcb',
        summary: { title: TEXT },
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
            primitiveLayers: Object.entries(LAYERS).map(([id, name]) => ({
                layerId: Number(id),
                name
            })),
            nets: [{ netIndex: 0, name: TEXT }],
            components: [
                {
                    componentIndex: 0,
                    designator: 'U1' + RESIDUE,
                    pattern: TEXT,
                    layer: 'TOP',
                    x: 400,
                    y: 300,
                    rotation: 0
                }
            ],
            tracks: [
                { x1: 100, y1: 100, x2: 300, y2: 100, width: 10, layerId: 1 },
                { x1: 100, y1: 200, x2: 300, y2: 200, width: 10, layerId: 33 }
            ].map((track) => ({ ...track, netIndex: 0, componentIndex: 0 })),
            arcs: [
                {
                    x: 500,
                    y: 300,
                    radius: 50,
                    startAngle: 0,
                    endAngle: 270,
                    width: 8,
                    layerId: 32
                }
            ],
            fills: [{ x1: 600, y1: 100, x2: 700, y2: 150, layerId: 1 }],
            regions: [{ points: area, holes: [], layerId: 32 }],
            vias: [{ x: 800, y: 300, diameter: 40, holeDiameter: 20 }],
            pads: [
                {
                    name: '1' + RESIDUE,
                    x: 400,
                    y: 300,
                    layerId: 74,
                    sizeTopX: 60,
                    sizeTopY: 60,
                    sizeMidX: 60,
                    sizeMidY: 60,
                    sizeBottomX: 60,
                    sizeBottomY: 60,
                    shapeTop: 1,
                    holeDiameter: 30,
                    netIndex: 0,
                    componentIndex: 0
                }
            ],
            texts: [1, 33].map((layerId) => ({
                text: RESIDUE + TEXT,
                x: 300,
                y: 400,
                height: 60,
                rotation: 0,
                layerId,
                fontFamily: 'Arial' + RESIDUE
            }))
        }
    }
}

/**
 * Verifies the strict reader finds what a page forgives, so that an empty
 * answer in the other tests means something.
 */
test('the reader of these tests finds faults that a page forgives', () => {
    for (const [markup, fault] of [
        ['<p><svg a="1"><g b=\'"\'/>&amp;</svg></p>', ''],
        ['<svg a="1""></svg>', 'no attribute'],
        ['<svg a="1"b="2"></svg>', 'no attribute'],
        ['<svg a="1" a="2"></svg>', 'doubled attribute'],
        ['<svg a="<"></svg>', 'no attribute'],
        ['<svg><g></svg>', 'closes another element'],
        ['<svg>a & b</svg>', 'bare ampersand'],
        ['<svg>\u0001</svg>', 'forbidden character'],
        ['<p></p>', 'no drawing']
    ]) {
        assert.equal(XmlReader.fault(markup).split(':')[0], fault, markup)
    }
})

test('board drawings are well-formed XML', () => {
    const documentModel = board()
    const drawings = [
        PcbSvgRenderer.render(documentModel),
        PcbSvgRenderer.render(documentModel, { side: 'bottom' }),
        PcbSvgRenderer.render(documentModel, { hiddenLayers: ['Top Layer'] }),
        PcbSvgRenderer.render({
            ...documentModel,
            pcb: {
                boardOutline: documentModel.pcb.boardOutline,
                components: []
            }
        }),
        ...PcbSvgRenderer.renderLayerSvgs(documentModel).map(({ svg }) => svg)
    ]

    assert.ok(drawings.length > 5)
    for (const markup of drawings) assert.equal(XmlReader.fault(markup), '')
    assert.match(drawings[0], /data-board-outline-only="false"><defs>/u)
    assert.match(drawings[3], /data-board-outline-only="true"><defs>/u)
})

/**
 * Verifies the name of a font ends where the text of its field ends. The
 * field has a fixed length and native files leave its rest as it was.
 */
test('texts name their font without the rest of its field', () => {
    const markup = PcbSvgRenderer.render(board())

    assert.match(markup, / font-family="Arial"/u)
    assert.doesNotMatch(markup, / font-family="Arial[^"]/u)
    assert.ok(
        markup.includes(
            ">A&amp;B &lt;1&gt; &quot;x&quot; 'y' \u03a9 \ud83d\ude00<"
        )
    )
})

test('schematic drawings are well-formed XML', () => {
    const line = { x1: 40, y1: 40, x2: 120, y2: 40, color: '#000080', width: 1 }
    const markup = SchematicSvgRenderer.render({
        kind: 'schematic',
        summary: { title: TEXT },
        schematic: {
            sheet: { width: 400, height: 300 },
            lines: [line, { ...line, y1: 60, y2: 60, isWire: true }],
            texts: ['4', '25', '41'].map((recordType, index) => ({
                recordType,
                text: RESIDUE + TEXT,
                x: 60,
                y: 100 + index * 20,
                color: '#000080',
                fontSize: 10,
                fontFamily: 'Arial' + RESIDUE
            })),
            components: [],
            pins: []
        }
    })

    assert.equal(XmlReader.fault(markup), '')
    assert.ok(markup.includes('\u03a9 \ud83d\ude00<'))
})
