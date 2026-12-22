// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbAsciiBoard } from '../src/convergence/AltiumPcbAsciiBoard.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const { record } = TextBoard
const TRACK = {
    LAYER: 'TOP',
    X1: '0mil',
    Y1: '0mil',
    X2: '10mil',
    Y2: '10mil',
    WIDTH: '6mil'
}
const TEXT = {
    LAYER: 'TOPOVERLAY',
    X: '10mil',
    Y: '20mil',
    HEIGHT: '60mil',
    WIDTH: '10mil',
    FONT: 'DEFAULT',
    ROTATION: 0
}

/**
 * Writes the corners of a contour as fields.
 * @param {number[][]} corners Corners in mils.
 * @returns {Record<string, string>}
 */
function contour(corners) {
    return Object.fromEntries(
        corners.flatMap(([x, y], index) => [
            ['KIND' + index, '0'],
            ['VX' + index, x + 'mil'],
            ['VY' + index, y + 'mil']
        ])
    )
}

/**
 * Returns the bytes of a text.
 * @param {string} text Text with one character per byte.
 * @returns {ArrayBuffer}
 */
function bytes(text) {
    return Uint8Array.from(text, (character) => character.charCodeAt(0)).buffer
}

/**
 * Verifies records are found with and without a leading bar, after any kind
 * of line end, and several of them in one line.
 */
test('records of text boards are found in all known layouts', () => {
    const tracks = [record('Track', TRACK), record('Track', TRACK)]
    const count = (text) => TextBoard.parseText(text).pcb.tracks.length

    assert.equal(count(tracks.join('\r\n')), 2)
    assert.equal(count(tracks.join('\n\n\n') + '\r\n'), 2)
    assert.equal(count(tracks.join('')), 2)
    assert.equal(count(tracks.map((line) => line.slice(1)).join('\r\n')), 2)
})

/**
 * Verifies the strings of texts: character codes come before the byte text,
 * and a text may run over several lines.
 */
test('text boards keep the strings of texts', () => {
    const { pcb } = TextBoard.parse([
        record('Text', {
            ...TEXT,
            TEXT: 'H?',
            WIDESTRING: '72,8364,13,10,105'
        }),
        record('Text', { ...TEXT, TEXT: 'one\r\ntwo' }),
        record('Text', { ...TEXT, TEXT: 'plain', MIRROR: 'TRUE' })
    ])

    assert.deepEqual(
        pcb.texts.map((row) => row.text),
        ['H\u20ac\ni', 'one\ntwo', 'plain']
    )
    assert.deepEqual(
        pcb.texts.map((row) => row.mirrored),
        [false, false, true]
    )
    assert.deepEqual(
        [pcb.texts[0].x, pcb.texts[0].y, pcb.texts[0].height],
        [10, 980, 60]
    )
    assert.ok(pcb.texts.every((row) => !('textSource' in row)))
})

/**
 * Verifies contours with arcs and holes. The holes and the contours of
 * poured areas count in ten-thousandths of a mil.
 */
test('text boards keep regions with arcs and holes', () => {
    const { pcb } = TextBoard.parse([
        record('Region', {
            LAYER: 'TOP',
            KIND: 0,
            HOLECOUNT: 1,
            KIND0: 1,
            VX0: '600mil',
            VY0: '500mil',
            CX0: '500mil',
            CY0: '500mil',
            SA0: 0,
            EA0: 180,
            R0: '100mil',
            KIND1: 0,
            VX1: '400mil',
            VY1: '500mil',
            HOLE0VERTEXCOUNT: 3,
            H0VX0: 4900000,
            H0VY0: 5100000,
            H0VX1: 5100000,
            H0VY1: 5100000,
            H0VX2: 5000000,
            H0VY2: 5300000
        }),
        record('Region', {
            LAYER: 'BOTTOM',
            KIND: 0,
            HOLECOUNT: 0,
            MVX0: '1000000',
            MVY0: '1000000',
            MVX1: '2000000',
            MVY1: '1000000',
            MVX2: '2000000',
            MVY2: '2000000'
        })
    ])
    const [round, poured] = pcb.shapeBasedRegions

    assert.deepEqual(
        [round.points[0].isArc, round.points[0].radius, round.points.length],
        [true, 100, 3]
    )
    assert.deepEqual(round.holes, [
        [
            { x: 490, y: 490 },
            { x: 510, y: 490 },
            { x: 500, y: 470 }
        ]
    ])
    assert.deepEqual(
        poured.points.slice(0, 3).map(({ x, y }) => [x, y]),
        [
            [100, 900],
            [200, 900],
            [200, 800]
        ]
    )

    // The straight sides of the second form follow the upper half circle.
    const flat = pcb.regions[0].points
    assert.ok(flat.length > 10)
    assert.ok(flat.every((point) => point.y <= 500 && point.y > 399))
    assert.ok(
        flat
            .slice(1, -2)
            .every(
                (point) =>
                    Math.abs(Math.hypot(point.x - 500, point.y - 500) - 100) <
                    0.51
            )
    )
    assert.equal(pcb.regions[1].points.length, 3)
})

/**
 * Verifies no region is lost behind one with 256 corners, whose count
 * begins with a zero byte.
 */
test('regions with many corners do not hide the next ones', () => {
    const corners = Array.from({ length: 256 }, (_, index) => [
        index,
        index % 2 ? 100 : 101 + index
    ])
    const region = { LAYER: 'TOP', KIND: 0, HOLECOUNT: 0 }
    const { pcb } = TextBoard.parse([
        record('Region', { ...region, ...contour(corners) }),
        record('Region', { ...region, ...contour(corners.slice(0, 3)) })
    ])

    assert.equal(pcb.regions.length, 2)
    assert.equal(pcb.shapeBasedRegions.length, 2)
    assert.equal(pcb.regions[0].points.length, 256)
})

/**
 * Verifies the body of a part keeps its contour and height. A text board
 * holds no models, so none of its bodies refers to an embedded one.
 */
test('text boards keep the bodies of parts', () => {
    const { pcb } = TextBoard.parse([
        record('Component', {
            ID: 4,
            LAYER: 'TOP',
            X: '100mil',
            Y: '100mil',
            PATTERN: 'BOX',
            SOURCEDESIGNATOR: 'U1'
        }),
        record('ComponentBody', {
            COMPONENT: 4,
            LAYER: 'MECHANICAL1',
            MODELID: '{A}',
            'MODEL.EMBED': 'TRUE',
            'MODEL.MODELTYPE': 0,
            'MODEL.EXTRUDED.MINZ': '0mil',
            'MODEL.EXTRUDED.MAXZ': '30mil',
            BODYPROJECTION: 1,
            ...contour([
                [100, 100],
                [200, 100],
                [200, 200]
            ])
        })
    ])
    const [body] = pcb.componentBodies

    assert.deepEqual(
        [body.componentIndex, body.projectionSide, body.embedded],
        [0, 'bottom', false]
    )
    assert.equal(body.staticGeometry.status, 'complete')
    assert.equal(body.staticGeometry.heightMil, 30)
    assert.deepEqual(body.staticGeometry.verticesMil, [
        { x: 100, y: 900 },
        { x: 200, y: 900 },
        { x: 200, y: 800 }
    ])
})

/**
 * Verifies the tables of a text board: classes, polygons, and rules. Newer
 * files state a rule in two forms, which are one rule.
 */
test('text boards keep classes, polygons, and rules', () => {
    const rule = {
        RULEKIND: 'Clearance',
        NAME: 'R1',
        ENABLED: 'TRUE',
        PRIORITY: 1,
        GAP: '10mil'
    }
    const { pcb } = TextBoard.parse([
        record('Class', { ID: 0, KIND: 0, NAME: 'C1', M0: 'N1' }),
        record('Polygon', {
            ID: 0,
            LAYER: 'TOP',
            ...contour([
                [0, 0],
                [100, 0],
                [100, 100]
            ])
        }),
        record('Rule', rule),
        record('DXPRule', rule)
    ])

    assert.deepEqual(
        pcb.classes.map((row) => row.name),
        ['C1']
    )
    assert.equal(pcb.polygons.length, 1)
    assert.equal(pcb.rules.length, 1)
})

/**
 * Verifies the parameters of a part, which name it by its number in the file.
 */
test('text boards keep the parameters of parts', () => {
    const part = {
        LAYER: 'TOP',
        X: '100mil',
        Y: '100mil',
        PATTERN: 'BOX'
    }
    const { pcb } = TextBoard.parse([
        record('Component', {
            ...part,
            ID: 4,
            SOURCEDESIGNATOR: 'U1',
            UNIQUEID: 'AAAA'
        }),
        record('Component', {
            ...part,
            ID: 2,
            SOURCEDESIGNATOR: 'U2',
            UNIQUEID: 'BBBB'
        }),
        record('ParamItem', {
            PRIMITIVEINDEX: 'Component#2',
            NAME: 'Value',
            VALUE: '10k'
        })
    ])

    assert.deepEqual(
        pcb.components.map((row) => row.parameters),
        [undefined, { Value: '10k' }]
    )
})

/**
 * Verifies the notes of a text board do not speak of a binary file.
 */
test('the notes of a text board name the text format', () => {
    const { native } = TextBoard.parse([record('Track', TRACK)])
    const messages = native.diagnostics.map((note) => note.message)

    assert.ok(messages.some((message) => message.includes('text format')))
    assert.ok(messages.every((message) => !message.includes('compound')))
})

/**
 * Verifies damaged records neither stop the reader nor bring numbers into
 * the rows that are none.
 */
test('damaged records of text boards stay harmless', () => {
    const { pcb } = TextBoard.parse([
        record('Pad', { NAME: 'x'.repeat(400) }),
        record('Track', { ...TRACK, X1: '1E400mil', NET: 'none' }),
        record('Via', { X: '9'.repeat(30) + 'mil', NET: -4 }),
        record('Region', { VX0: 'NaN', HOLECOUNT: 4000000000 }),
        record('Text', { WIDESTRING: '72,,x' }),
        record('ComponentBody', {}),
        '|RECORD=',
        '|RECORD=Pad|=|||NAME'
    ])

    assert.equal(pcb.pads.length, 2)
    assert.equal(pcb.tracks[0].x1, 0)
    assert.ok(Number.isFinite(pcb.vias[0].x))
    assert.doesNotMatch(JSON.stringify(pcb), /NaN|Infinity/u)
})

/**
 * Verifies long runs of line ends and blanks take no noticeable time.
 */
test('long runs of blanks do not slow the reader down', () => {
    const run = 200000
    const start = performance.now()
    const { pcb } = TextBoard.parse([
        record('Track', TRACK) +
            '\n'.repeat(run) +
            'x' +
            ' '.repeat(run) +
            '|NET=' +
            ' '.repeat(run) +
            'x'
    ])

    assert.equal(pcb.tracks.length, 1)
    assert.ok(performance.now() - start < 5000)
})

/**
 * Verifies other sources do not pass for text boards.
 */
test('only text boards become streams', () => {
    const compound = OleCompoundDocumentWriter.write({
        streams: [['Tracks6/Data', Buffer.from('|RECORD=Track|X1=1mil')]]
    })

    assert.equal(
        AltiumPcbAsciiBoard.streams(
            compound.buffer.slice(
                compound.byteOffset,
                compound.byteOffset + compound.byteLength
            )
        ),
        null
    )
    assert.equal(AltiumPcbAsciiBoard.streams(bytes('no records')), null)
    assert.equal(AltiumPcbAsciiBoard.streams(bytes('')), null)
    assert.equal(AltiumPcbAsciiBoard.streams(bytes('|RECORD=31|SHEET=1')), null)
})
