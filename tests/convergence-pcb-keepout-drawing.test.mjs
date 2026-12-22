// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbKeepouts } from '../src/convergence/AltiumPcbKeepouts.mjs'
import { PcbPrimitiveOutline } from '../src/convergence/PcbPrimitiveOutline.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import {
    AltiumPcbBottomViewMirror,
    PcbInteractionIndex,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const TOP = 1
const INNER = 2
const BOTTOM = 32
const TOP_OVERLAY = 33
const KEEPOUT_LAYER = 56
const HEIGHT = 1000
const KINDS = ['tracks', 'arcs', 'fills', 'regions']
const NET = 0
const SQUARE = [
    { x: 700, y: 700 },
    { x: 800, y: 700 },
    { x: 800, y: 800 },
    { x: 700, y: 800 }
]

/**
 * Encodes one object of each kind.
 * @param {number} layer Layer number.
 * @returns {Record<string, Buffer>} Records by kind.
 */
function objects(layer) {
    return {
        tracks: FakePcbBoard.track([100, 100, 300, 100], { layer }),
        arcs: FakePcbBoard.arc([500, 500, 50], [0, 90], { layer }),
        fills: FakePcbBoard.fill([800, 100, 900, 200], { layer }),
        regions: FakeRegions.record(SQUARE, { layer })
    }
}

/**
 * Puts records on the net of the board.
 * @param {Buffer} record Encoded record.
 * @returns {Buffer}
 */
function connected(record) {
    const copy = Buffer.from(record)
    copy.writeUInt16LE(NET, 8)
    return copy
}

/**
 * Parses a board of 2000 by 1000 mil.
 * @param {Record<string, Buffer>[]} groups Records by kind, in their order.
 * @returns {ReturnType<typeof FakePcbBoard.parse>}
 */
function board(groups) {
    const records = Object.fromEntries(
        KINDS.map((kind) => [
            kind,
            groups.map((group) => group[kind]).filter(Boolean)
        ])
    )

    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER1NEXT: INNER,
            LAYER2NAME: 'Inner One',
            LAYER2PREV: TOP,
            LAYER2NEXT: BOTTOM,
            LAYER32NAME: 'Bottom Layer',
            LAYER32PREV: INNER,
            LAYER33NAME: 'Top Overlay',
            LAYER56NAME: 'Keep-Out Layer',
            ...FakePcbBoard.contour([
                [0, 0],
                [2000, 0],
                [2000, HEIGHT],
                [0, HEIGHT]
            ])
        },
        tracks: records.tracks,
        arcs: records.arcs,
        fills: records.fills,
        streams: [
            [
                'Nets6/Data',
                FakePcbBoard.fields({
                    SELECTION: 'FALSE',
                    LAYER: 'TOP',
                    NAME: 'SIGNAL'
                })
            ],
            ...FakeRegions.storage('Regions6', records.regions)
        ]
    })
}

/**
 * Applies a change to the record of every kind.
 * @param {Record<string, Buffer>} group Records by kind.
 * @param {(record: Buffer) => Buffer} change Change of one record.
 * @returns {Record<string, Buffer>}
 */
function each(group, change) {
    return Object.fromEntries(
        Object.entries(group).map(([kind, record]) => [kind, change(record)])
    )
}

const keepouts = (layer) => each(objects(layer), FakePcbBoard.keepout)

/**
 * Lists the drawn elements of one class.
 * @param {string} markup SVG markup.
 * @param {string} name Class name.
 * @returns {string[]}
 */
function drawn(markup, name) {
    return (markup.match(/<[a-z]+ [^>]*>/gu) || []).filter((element) =>
        new RegExp(`class="(?:[^"]* )?${name}(?: [^"]*)?"`, 'u').test(element)
    )
}

/**
 * Lists the drawn objects that look like copper.
 * @param {string} markup SVG markup.
 * @returns {string[]}
 */
function copper(markup) {
    return ['track', 'arc', 'fill', 'region'].flatMap((kind) =>
        drawn(markup, 'pcb-' + kind)
    )
}

/**
 * Reads an attribute.
 * @param {string} element Element.
 * @param {string} name Attribute name.
 * @returns {string | undefined}
 */
function attribute(element, name) {
    return new RegExp(` ${name}="([^"]*)"`, 'u').exec(element)?.[1]
}

test('native objects of all kinds say that they are keepouts', () => {
    for (const layer of [TOP, INNER, BOTTOM, KEEPOUT_LAYER]) {
        const { pcb } = board([objects(layer), keepouts(layer)]).native

        for (const kind of KINDS) {
            assert.deepEqual(
                pcb[kind].map(({ isKeepout }) => Boolean(isKeepout)),
                [false, true],
                kind
            )
        }
        // Rows of other objects stay as they are.
        assert.ok(!('isKeepout' in pcb.arcs[0]))
        assert.ok(!('isKeepout' in pcb.fills[0]))
    }
})

test('records without a length hold their flags at the start', () => {
    const bytes = (layer, flags) =>
        Buffer.from([layer, 0, flags, 0xff, 0xff, 0xff]).toString('base64')
    const record = (rawBase64, encoding = 'fixed') => ({
        family: 'arcs',
        parsed: true,
        encoding,
        rawBase64
    })
    const arcs = [{ layerId: TOP }, { layerId: TOP }, { layerId: INNER }]
    const records = [bytes(TOP, 2), bytes(TOP, 1), bytes(TOP, 2)].map((head) =>
        record(head)
    )

    AltiumPcbKeepouts.apply({ arcs }, records.slice(1))
    assert.ok(arcs.every((arc) => !('isKeepout' in arc)))
    AltiumPcbKeepouts.apply({ arcs }, records)
    assert.deepEqual(
        arcs.map(({ isKeepout }) => isKeepout),
        [true, undefined, undefined]
    )
})

test('other flags do not make an arc or a fill a keepout', () => {
    const marked = each(objects(TOP), (record) => {
        const copy = Buffer.from(record)
        copy[6] = 0xff
        copy[7] = 0xfd
        return copy
    })
    const { pcb } = board([{ arcs: marked.arcs, fills: marked.fills }]).native

    assert.ok(!('isKeepout' in pcb.arcs[0]))
    assert.ok(!('isKeepout' in pcb.fills[0]))
})

test('boards in the text format mark their arcs and fills alike', () => {
    const fields = { LAYER: 'TOP', KEEPOUT: 'TRUE' }
    const { pcb } = TextBoard.parse([
        TextBoard.record('Arc', {
            ...fields,
            'LOCATION.X': '500mil',
            'LOCATION.Y': '500mil',
            RADIUS: '50mil',
            STARTANGLE: ' 0.00000000000000E+0000',
            ENDANGLE: ' 9.00000000000000E+0001',
            WIDTH: '10mil'
        }),
        TextBoard.record('Fill', {
            ...fields,
            X1: '800mil',
            Y1: '100mil',
            X2: '900mil',
            Y2: '200mil',
            ROTATION: ' 0.00000000000000E+0000'
        })
    ])

    assert.equal(pcb.arcs[0].isKeepout, true)
    assert.equal(pcb.fills[0].isKeepout, true)
})

test('footprints of libraries mark their arcs and fills', () => {
    const uint32 = (value) => {
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32LE(value)
        return bytes
    }
    const title = Buffer.concat([uint32(4), Buffer.from('\x03BOX')])
    const { arcs, fills } = objects(TOP)
    const records = [arcs, FakePcbBoard.keepout(arcs), fills].concat(
        FakePcbBoard.keepout(fills)
    )
    const file = OleCompoundDocumentWriter.write({
        streams: [
            [
                'Library/Data',
                Buffer.concat([
                    FakePcbBoard.fields({ KIND: 'LIBRARY' }),
                    uint32(1),
                    title
                ])
            ],
            ['BOX/Header', uint32(records.length)],
            ['BOX/Data', Buffer.concat([title, ...records])]
        ]
    })
    const [footprint] = Parser.parse(
        { fileName: 'neutral.PcbLib', data: new Uint8Array(file) },
        { extensions: 'full' }
    ).extensions.altium.native.pcbLibrary.footprints

    for (const kind of ['arcs', 'fills']) {
        assert.deepEqual(
            footprint[kind].map(({ isKeepout }) => Boolean(isKeepout)),
            [false, true]
        )
    }
})

test('boards show keepouts on copper layers as areas above the copper', () => {
    for (const layer of [TOP, INNER, BOTTOM]) {
        const { native } = board([
            each(objects(layer), connected),
            each(keepouts(layer), connected)
        ])
        const markup = PcbSvgRenderer.render(native)
        const areas = drawn(markup, 'pcb-keepout')

        assert.equal(copper(markup).length, KINDS.length)
        assert.equal(areas.length, KINDS.length)
        assert.ok(!markup.includes('"keepout-'))
        for (const area of areas) {
            assert.equal(attribute(area, 'data-primitive'), 'keepout')
            assert.equal(attribute(area, 'data-layer-id'), String(layer))
            assert.ok(attribute(area, 'data-layer-key'))
            assert.ok(attribute(area, 'data-layer-display-name'))
            assert.equal(attribute(area, 'pointer-events'), 'none')
            assert.ok(!/ data-(?:net|component)/u.test(area))
            // Only the shown side is drawn at full strength.
            assert.equal(area.includes('--opposite'), layer !== TOP)
            assert.equal(attribute(area, 'opacity') === '0.45', layer !== TOP)
        }
        for (const element of copper(markup)) {
            assert.equal(attribute(element, 'data-net'), 'SIGNAL')
        }
        assert.ok(
            markup.indexOf('class="pcb-keepouts"') >
                Math.max(...copper(markup).map((one) => markup.indexOf(one)))
        )
    }
})

test('areas of keepouts surround their objects', () => {
    const areas = drawn(
        PcbSvgRenderer.render(board([keepouts(TOP)]).native),
        'pcb-keepout'
    )
    const path = (kind) =>
        attribute(
            areas.find((area) =>
                attribute(area, 'data-element-key').includes(kind)
            ),
            'd'
        )

    assert.equal(
        path('track'),
        'M 100 905 L 300 905 A 5 5 0 0 0 300 895 L 100 895 A 5 5 0 0 0 100 905 Z'
    )
    // A quarter above and right of the center.
    assert.equal(
        path('arc'),
        'M 500 445 A 55 55 0 0 1 555 500 A 5 5 0 0 1 545 500' +
            ' A 45 45 0 0 0 500 455 A 5 5 0 0 1 500 445 Z'
    )
    assert.equal(path('fill'), 'M 800 800 L 900 800 L 900 900 L 800 900 Z')
    assert.match(path('region'), /700 300.*800 200/u)
})

test('outlines cover points, circles, long arcs, and turned fills', () => {
    const arc = { x: 0, y: 0, radius: 20, width: 10 }
    const circle = 'M -25 0 A 25 25 0 1 1 25 0 A 25 25 0 1 1 -25 0 Z'

    assert.equal(
        PcbPrimitiveOutline.track({ x1: 0, y1: 0, x2: 0, y2: 0, width: 50 }),
        circle
    )
    for (const [startAngle, endAngle] of [
        [0, 360],
        [360, 0],
        [90, 90]
    ]) {
        assert.equal(
            PcbPrimitiveOutline.arc({ ...arc, startAngle, endAngle }, false),
            circle + ' M -15 0 A 15 15 0 1 1 15 0 A 15 15 0 1 1 -15 0 Z'
        )
    }
    // Three quarters are longer than half a circle on both sides.
    const long = { ...arc, startAngle: 0, endAngle: 90 }
    assert.match(PcbPrimitiveOutline.arc(long, false), / 25 25 0 1 1 25 0 /u)
    assert.match(PcbPrimitiveOutline.arc(long, true), / 25 25 0 0 1 0 25 /u)
    assert.equal(
        PcbPrimitiveOutline.fill({
            points: [
                { x: 0, y: 1 },
                { x: 1, y: 2 },
                { x: 2, y: 1 },
                { x: 1, y: 0 }
            ]
        }),
        'M 0 1 L 1 2 L 2 1 L 1 0 Z'
    )
})

test('the view from below shows its own keepouts at full strength', () => {
    const { native } = board([keepouts(TOP), keepouts(BOTTOM)])
    const areas = drawn(
        PcbSvgRenderer.render(AltiumPcbBottomViewMirror.apply(native), {
            side: 'bottom'
        }),
        'pcb-keepout'
    )

    assert.equal(areas.length, 2 * KINDS.length)
    for (const area of areas) {
        assert.equal(
            area.includes('--opposite'),
            attribute(area, 'data-layer-id') === String(TOP)
        )
    }
    // The quarter now lies left of the mirrored center.
    assert.ok(
        areas.some((area) =>
            attribute(area, 'd').startsWith(
                'M 1445 500 A 55 55 0 0 1 1500 445 '
            )
        )
    )
})

test('drawings of a single layer hold the keepouts of this layer', () => {
    const { native } = board([
        each(objects(TOP), connected),
        keepouts(TOP),
        keepouts(INNER),
        keepouts(BOTTOM)
    ])
    const views = PcbSvgRenderer.renderLayerSvgs(native)

    for (const layer of [TOP, INNER, BOTTOM]) {
        const markups = [
            views.find(({ layerId }) => layerId === layer).svg,
            PcbSvgRenderer.render(native, {
                layerView: { layerId: layer, name: 'Layer' }
            })
        ]
        for (const markup of markups) {
            const areas = drawn(markup, 'pcb-keepout')

            assert.equal(areas.length, KINDS.length)
            assert.equal(copper(markup).length, layer === TOP ? 4 : 0)
            assert.ok(!markup.includes('"keepout-'))
            for (const area of areas) {
                assert.equal(attribute(area, 'data-layer-id'), String(layer))
                assert.ok(!area.includes('opposite'))
            }
        }
    }
})

test('keepouts leave the places of turned fills alone', () => {
    const corners = [250, 390, 350, 410]
    const { native } = board([
        { fills: FakePcbBoard.keepout(FakePcbBoard.fill(corners)) },
        { fills: FakePcbBoard.fill(corners, { rotation: 30 }) },
        {
            fills: FakePcbBoard.keepout(
                FakePcbBoard.fill(corners, { rotation: 30 })
            )
        }
    ])
    const layer = PcbSvgRenderer.renderLayerSvgs(native).find(
        ({ layerId }) => layerId === TOP
    )

    for (const markup of [PcbSvgRenderer.render(native), layer.svg]) {
        const [fill, ...others] = drawn(markup, 'pcb-fill')

        assert.equal(others.length, 0)
        assert.equal(attribute(fill, 'transform'), 'rotate(-30 300 600)')
        assert.equal(
            attribute(drawn(markup, 'pcb-keepout')[1], 'd').split('L').length,
            4
        )
    }
})

test('boards without keepouts on copper keep their drawings', () => {
    const plain = board([objects(TOP), objects(KEEPOUT_LAYER)]).native
    const marked = board([objects(TOP), keepouts(KEEPOUT_LAYER)]).native

    assert.equal(PcbSvgRenderer.render(marked), PcbSvgRenderer.render(plain))
    assert.deepEqual(
        PcbSvgRenderer.renderLayerSvgs(marked),
        PcbSvgRenderer.renderLayerSvgs(plain)
    )
    assert.ok(!PcbSvgRenderer.render(marked).includes('pcb-keepout'))
})

test('scenes hold no keepouts of copper layers', () => {
    const plain = [objects(TOP), objects(BOTTOM), objects(TOP_OVERLAY)]
    const scene = (groups) => PcbScene3dBuilder.build(board(groups).native)
    const { detail } = scene([
        ...plain,
        keepouts(TOP),
        keepouts(INNER),
        keepouts(BOTTOM)
    ])

    assert.deepEqual(detail, scene(plain).detail)
    assert.ok(detail.tracks.length && detail.arcs.length && detail.fills.length)
})

test('keepouts on copper layers are nothing to select', () => {
    const { native } = board([keepouts(TOP), each(objects(BOTTOM), connected)])
    const items = PcbInteractionIndex.build(native)
    const point = { x: 750, y: 250 }

    assert.ok(items.length)
    assert.ok(items.every(({ source }) => source?.isKeepout !== true))
    assert.equal(new Set(items.map(({ id }) => id)).size, items.length)
    const below = { side: 'back' }
    for (const hits of [
        PcbInteractionIndex.hitTest(native, point, below),
        PcbInteractionIndex.hitTestItems(items, point, below),
        [PcbInteractionIndex.pick(native, point, below)]
    ]) {
        assert.equal(hits.length, 1)
        assert.equal(hits[0].source.layerId, BOTTOM)
    }
    assert.deepEqual(PcbInteractionIndex.hitTest(native, point), [])
    assert.equal(PcbInteractionIndex.pick(native, point), null)
})
