// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumFootprintRecords } from '../src/convergence/AltiumFootprintRecords.mjs'
import { PcbLayerIdCodec } from '../src/core/altium/PcbLayerIdCodec.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import {
    AltiumPcbBottomViewMirror,
    AltiumPcbLibExporter,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const TOP = 1
const BOTTOM = 32
const TOP_OVERLAY = 33
const MASK = 37
const HEIGHT = 1000
// Center 300, 400, with sides of 100 and 20 mil.
const CORNERS = [250, 390, 350, 410]
const SIN_30 = 0.5
const COS_30 = Math.sqrt(3) / 2

/**
 * Parses a board of 2000 by 1000 mil.
 * @param {Buffer[]} fills Fill records.
 * @param {Record<string, any>} [records] Further records.
 * @returns {ReturnType<typeof FakePcbBoard.parse>}
 */
function board(fills, records = {}) {
    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER32NAME: 'Bottom Layer',
            LAYER33NAME: 'Top Overlay',
            LAYER37NAME: 'Top Solder',
            ...FakePcbBoard.contour([
                [0, 0],
                [2000, 0],
                [2000, HEIGHT],
                [0, HEIGHT]
            ])
        },
        fills,
        ...records
    })
}

/**
 * Parses a library with one footprint.
 * @param {Buffer[]} records Records of the footprint.
 * @returns {Record<string, any>} Native footprint.
 */
function footprint(records) {
    const uint32 = (value) => {
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32LE(value)
        return bytes
    }
    const title = Buffer.concat([uint32(4), Buffer.from('\x03BOX')])
    const file = OleCompoundDocumentWriter.write({
        streams: [
            ['Library/Header', uint32(1)],
            [
                'Library/Data',
                Buffer.concat([
                    FakePcbBoard.fields({
                        KIND: 'Protel_Advanced_PCB_Library'
                    }),
                    uint32(1),
                    title
                ])
            ],
            ['BOX/Header', uint32(records.length)],
            ['BOX/Data', Buffer.concat([title, ...records])]
        ]
    })
    const { extensions } = Parser.parse(
        { fileName: 'neutral.PcbLib', data: new Uint8Array(file) },
        { extensions: 'full' }
    )

    return extensions.altium.native.pcbLibrary.footprints[0]
}

/**
 * Returns the box of a fill.
 * @param {Record<string, any>} fill Native fill.
 * @returns {number[]}
 */
function box({ x1, y1, x2, y2 }) {
    return [x1, y1, x2, y2]
}

/**
 * Compares lists of numbers.
 * @param {number[]} actual Numbers.
 * @param {number[]} expected Expected numbers.
 * @returns {void}
 */
function assertNear(actual, expected) {
    assert.equal(actual.length, expected.length)
    actual.forEach((value, index) =>
        assert.ok(
            Math.abs(value - expected[index]) < 1e-6,
            `${value} is not ${expected[index]}`
        )
    )
}

/**
 * Returns the corners of the fill `CORNERS` after 30 degrees against the
 * clock.
 * @param {(y: number) => number} [place] Turns the way up into the wanted Y.
 * @returns {number[]}
 */
function turnedBy30(place = (y) => y) {
    return [
        [-50, -10],
        [50, -10],
        [50, 10],
        [-50, 10]
    ].flatMap(([x, y]) => [
        300 + x * COS_30 - y * SIN_30,
        place(400 + x * SIN_30 + y * COS_30)
    ])
}

/**
 * Returns the drawn element of a fill.
 * @param {string} markup SVG markup.
 * @param {number} index Index of the fill.
 * @returns {string}
 */
function drawn(markup, index) {
    const elements = markup.match(/<rect [^>]*>/gu) || []
    return elements.find((element) =>
        element.includes(`data-element-key="pcb-fill-${index}"`)
    )
}

const down = (y) => HEIGHT - y
const place = (element) =>
    /x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*"/u.exec(element)[0]

test('fills that a turn does not change keep their rows', () => {
    const square = [250, 350, 350, 450]
    const { fills } = board([
        FakePcbBoard.fill(CORNERS),
        FakePcbBoard.fill(CORNERS, { rotation: 180 }),
        FakePcbBoard.fill(CORNERS, { rotation: 360 }),
        FakePcbBoard.fill(CORNERS, { rotation: NaN }),
        FakePcbBoard.fill(square, { rotation: 90 })
    ]).native.pcb

    for (const fill of fills.slice(0, 4)) assert.deepEqual(fill, fills[0])
    assert.deepEqual(box(fills[0]), [250, 590, 350, 610])
    assert.deepEqual(box(fills[4]), [250, 550, 350, 650])
    assert.ok(fills.every((fill) => !('points' in fill)))
})

test('fills turned by quarters swap their sides around the center', () => {
    const { fills } = board([
        FakePcbBoard.fill(CORNERS, { rotation: 90 }),
        FakePcbBoard.fill(CORNERS, { rotation: 270, layer: BOTTOM }),
        FakePcbBoard.fill(CORNERS, { rotation: -90, size: 42 })
    ]).native.pcb

    for (const fill of fills) {
        assert.deepEqual(box(fill), [290, 550, 310, 650])
        assert.ok(!('points' in fill))
    }
})

test('fills at an angle list their corners inside the stated box', () => {
    const { fills } = board([
        FakePcbBoard.fill(CORNERS, { rotation: 30 }),
        FakePcbBoard.fill(CORNERS, { rotation: 210, layer: BOTTOM }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, size: 42 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, size: 46 })
    ]).native.pcb
    const reachX = 50 * COS_30 + 10 * SIN_30
    const reachY = 50 * SIN_30 + 10 * COS_30

    for (const fill of fills) {
        assertNear(
            fill.points.flatMap(({ x, y }) => [x, y]),
            turnedBy30(down)
        )
        assertNear(box(fill), [
            300 - reachX,
            600 - reachY,
            300 + reachX,
            600 + reachY
        ])
    }
})

test('the angle of a part does not turn its fills again', () => {
    const { pcb } = board(
        [FakePcbBoard.fill(CORNERS, { rotation: 30, owner: 0 })],
        {
            components: [FakePcbBoard.component('U1', { ROTATION: 30 })],
            pads: [FakePcbBoard.pad('1')]
        }
    ).native
    const [group] = pcb.componentPrimitiveGroups

    assert.equal(pcb.components[0].rotation, 330)
    assertNear(
        pcb.fills[0].points.flatMap(({ x, y }) => [x, y]),
        turnedBy30(down)
    )
    assert.deepEqual(group.fills, pcb.fills)
})

test('boards in the text format turn their fills alike', () => {
    const [x1, y1, x2, y2] = CORNERS.map((value) => value + 'mil')
    const angles = [0, 90, 30]
    const text = TextBoard.parse(
        angles.map((angle) =>
            TextBoard.record('Fill', {
                LAYER: 'TOP',
                X1: x1,
                Y1: y1,
                X2: x2,
                Y2: y2,
                ROTATION: ' ' + angle.toExponential(14)
            })
        )
    )
    const binary = board(
        angles.map((rotation) => FakePcbBoard.fill(CORNERS, { rotation }))
    )
    const places = ({ fills }) =>
        fills.map((fill) => [box(fill), fill.points ?? null])

    assert.deepEqual(places(text.pcb), places(binary.native.pcb))
    assert.deepEqual(box(text.pcb.fills[1]), [290, 550, 310, 650])
    assert.equal(text.pcb.fills[2].points.length, 4)
})

test('footprints of libraries turn their fills with Y counting up', () => {
    const { fills } = footprint([
        FakePcbBoard.fill(CORNERS),
        FakePcbBoard.fill(CORNERS, { rotation: 90 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, size: 42 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30 })
    ])

    assert.deepEqual(box(fills[0]), CORNERS)
    assert.deepEqual(box(fills[1]), [290, 350, 310, 450])
    for (const { points } of fills.slice(2)) {
        assertNear(
            points.flatMap(({ x, y }) => [x, y]),
            turnedBy30()
        )
    }
})

test('exported libraries hold the turned fills of a read footprint', () => {
    const { fills } = footprint(
        [0, 90, 30, 135].map((rotation) =>
            FakePcbBoard.fill(CORNERS, { rotation })
        )
    )
    const file = AltiumPcbLibExporter.export([
        { name: 'Part', footprint: { name: 'BOX', pads: [], fills } }
    ])
    const { records } = AltiumLibraryReader.footprint(
        AltiumLibraryReader.streams(file).get('BOX/Data')
    )
    const stated = records.map(({ parts: [block] }) => [
        ...AltiumLibraryReader.mils(block, 13, 4),
        AltiumLibraryReader.view(block).getFloat64(29, true)
    ])

    assert.deepEqual(stated[0], [...CORNERS, 0])
    // Swapped sides without an angle cover the same place.
    assert.deepEqual(stated[1], [290, 350, 310, 450, 0])
    assertNear(stated[2], [...CORNERS, 30])
    assertNear(stated[3], [...CORNERS, 135])
})

test('the box of a footprint surrounds its turned fills', () => {
    const [x1, y1, x2, y2] = CORNERS
    const around = (fill) => {
        const { left, bottom, right, top } = AltiumFootprintRecords.box({
            pads: [],
            tracks: [],
            arcs: [],
            fills: [fill]
        })
        return [left, bottom, right, top]
    }
    const [turned] = footprint([
        FakePcbBoard.fill(CORNERS, { rotation: 30 })
    ]).fills

    assertNear(around({ x1, y1, x2, y2 }), CORNERS)
    assertNear(around({ x1, y1, x2, y2, rotation: 90 }), [290, 350, 310, 450])
    assertNear(around(turned), box(turned))
})

test('drawings turn the fills on both sides of the board', () => {
    const { native } = board([
        FakePcbBoard.fill(CORNERS),
        FakePcbBoard.fill(CORNERS, { rotation: 90 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, layer: BOTTOM }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, layer: TOP_OVERLAY }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, layer: MASK })
    ])
    const front = PcbSvgRenderer.render(native)

    assert.ok(!drawn(front, 0).includes('transform'))
    assert.ok(!drawn(front, 1).includes('transform'))
    assert.equal(
        place(drawn(front, 0)),
        'x="250" y="590" width="100" height="20"'
    )
    assert.equal(
        place(drawn(front, 1)),
        'x="290" y="550" width="20" height="100"'
    )
    for (const index of [2, 3, 4, 5]) {
        const element = drawn(front, index)
        // The way up is negative in a drawing.
        assert.match(element, / transform="rotate\(-30 300 600\)"/u)
        assert.equal(place(element), place(drawn(front, 0)))
    }

    const mirrored = AltiumPcbBottomViewMirror.apply(native)
    const back = drawn(PcbSvgRenderer.render(mirrored), 3)
    const angle = Number(/rotate\((\S+) 1700 600\)/u.exec(back)[1])
    assert.equal(((angle % 180) + 180) % 180, 30)
    assert.equal(place(back), 'x="1650" y="590" width="100" height="20"')

    const layer = PcbSvgRenderer.renderLayerSvgs(native).find(
        ({ layerId }) => layerId === TOP
    )
    assert.match(drawn(layer.svg, 2), / transform="rotate\(-30 300 600\)"/u)
    assert.ok(!drawn(layer.svg, 1).includes('transform'))
})

test('drawings of a single layer turn the fills of this layer', () => {
    const { native } = board([
        FakePcbBoard.fill([500, 100, 600, 120], { rotation: 45 }),
        FakePcbBoard.fill(CORNERS, { layer: MASK }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, layer: MASK })
    ])
    // Later Altium versions save the mask layer under a longer identifier.
    const views = [
        { layerId: MASK },
        { layerId: 0x01030006, legacyLayerId: MASK },
        { layerId: PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(MASK) }
    ]

    for (const view of views) {
        const mask = PcbSvgRenderer.render(native, {
            layerView: { ...view, name: 'Top Solder' }
        })

        // The fills of a single layer are numbered on their own.
        assert.ok(!drawn(mask, 0).includes('transform'))
        assert.equal(
            place(drawn(mask, 0)),
            'x="250" y="590" width="100" height="20"'
        )
        assert.match(drawn(mask, 1), / transform="rotate\(-30 300 600\)"/u)
    }
})

test('scenes hold the corners of turned fills', () => {
    const { native } = board([
        FakePcbBoard.fill(CORNERS, { rotation: 30 }),
        FakePcbBoard.fill(CORNERS, { rotation: 30, layer: TOP_OVERLAY })
    ])
    const { detail } = PcbScene3dBuilder.build(native)

    for (const fill of [detail.fills[0], detail.silkscreen.top.fills[0]]) {
        assertNear(
            fill.points.flatMap(({ x, y }) => [x, y]),
            turnedBy30(down)
        )
    }
})
