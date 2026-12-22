// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbArcSweep } from '../src/convergence/AltiumPcbArcSweep.mjs'
import { AltiumPcbContourArcs } from '../src/convergence/AltiumPcbContourArcs.mjs'
import {
    AltiumPcbBottomViewMirror,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { PcbSvgRenderer as HistoricalRenderer } from '../src/ui/PcbSvgRenderer.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'
import { SvgArcs } from './helpers/SvgArcs.mjs'

const TOP = 1
const BOTTOM = 32
const TOP_OVERLAY = 33
const BOTTOM_OVERLAY = 34
const MECHANICAL = 57
const WIDTH = 2000
const HEIGHT = 1000
const RADIUS = 100
const ARC_CLASS = /^pcb-(?:arc|footprint-arc|detail-arc)$/u
const REGION_CLASS = /^pcb-(?:region|detail-region|footprint-region)$/u
const CORNERS = [
    [0, 0],
    [WIDTH, 0],
    [WIDTH, HEIGHT],
    [0, HEIGHT]
]
// First and last angle as Altium stores them, and the way between them.
const SHORT = [
    [0, 90, 90],
    [300, 30, 90],
    [10, 189, 179]
]
const HALF = [
    [0, 180, 180],
    [90, 270, 180],
    [180, 0, 180],
    [270, 90, 180]
]
const LONG = [
    [0, 270, 270],
    [90, 30, 300],
    [200, 100, 260],
    [0, 181, 181]
]
const CIRCLES = [
    [0, 360],
    [90, 90]
]

/**
 * Finds a point of a circle in native coordinates, which count Y down.
 * @param {number[]} circle Center and radius as Altium stores them.
 * @param {number} angle Angle as Altium stores it.
 * @returns {{ x: number, y: number }}
 */
function point([x, y, radius], angle) {
    const radians = (angle * Math.PI) / 180

    return {
        x: x + radius * Math.cos(radians),
        y: HEIGHT - y - radius * Math.sin(radians)
    }
}

/**
 * Parses a board of 2000 by 1000 mil with one net.
 * @param {Record<string, any>} [records] Arcs, tracks, regions, parts, and fields of the board.
 * @returns {Record<string, any>} Native document.
 */
function board({ regions = [], fields = {}, ...records } = {}) {
    return FakePcbBoard.parse({
        ...records,
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER1NEXT: BOTTOM,
            LAYER32NAME: 'Bottom Layer',
            LAYER32PREV: TOP,
            LAYER33NAME: 'Top Overlay',
            LAYER34NAME: 'Bottom Overlay',
            LAYER57NAME: 'Mechanical 1',
            ...FakePcbBoard.contour(CORNERS),
            ...fields
        },
        streams: [
            [
                'Nets6/Data',
                FakePcbBoard.fields({
                    SELECTION: 'FALSE',
                    LAYER: 'TOP',
                    NAME: 'SIGNAL'
                })
            ],
            ...FakeRegions.storage('ShapeBasedRegions6', regions)
        ]
    }).native
}

/**
 * Turns a board over for the view from below.
 * @param {Record<string, any>} native Native document.
 * @returns {string} SVG markup.
 */
function below(native) {
    return PcbSvgRenderer.render(AltiumPcbBottomViewMirror.apply(native), {
        side: 'bottom'
    })
}

/**
 * Draws only one layer.
 * @param {Record<string, any>} native Native document.
 * @param {number} layer Layer number.
 * @returns {string} SVG markup.
 */
function single(native, layer) {
    return PcbSvgRenderer.renderLayerSvgs(native).find(
        ({ layerId, legacyLayerId }) => [layerId, legacyLayerId].includes(layer)
    ).svg
}

/**
 * Compares two points.
 * @param {{ x: number, y: number }} actual Found point.
 * @param {{ x: number, y: number }} expected Right point.
 * @param {string} message Explains the case.
 */
function assertNear(actual, expected, message) {
    const distance = Math.hypot(actual.x - expected.x, actual.y - expected.y)

    assert.ok(distance < 1, `${message}: ${distance} mil away`)
}

/**
 * Checks that every arc of a drawing goes along its stored way.
 * @param {string} markup SVG markup.
 * @param {{ x: number, y: number, size: number }[]} expected Middles and sizes of the arcs.
 * @param {boolean} [isMirrored] Whether the board is seen from below.
 */
function assertWays(markup, expected, isMirrored = false) {
    const drawn = SvgArcs.elements(markup, ARC_CLASS)
        .filter((element) => element.startsWith('<path'))
        .flatMap(SvgArcs.measure)

    assert.equal(drawn.length, expected.length)
    for (const { x, y, size } of expected) {
        const place = { x: isMirrored ? WIDTH - x : x, y }
        const nearest = drawn.toSorted(
            (first, second) =>
                Math.hypot(first.x - place.x, first.y - place.y) -
                Math.hypot(second.x - place.x, second.y - place.y)
        )[0]

        assertNear(nearest, place, `${size} degrees`)
        assert.ok(Math.abs(nearest.size - size) < 1, `${size} degrees`)
    }
}

/**
 * Places an arc for each pair of angles on a layer.
 * @param {number[][]} angles First and last angles.
 * @param {number} layer Layer number.
 * @returns {{ records: Buffer[], middles: { x: number, y: number, size: number }[] }}
 */
function row(angles, layer) {
    const circle = (index) => [150 + 150 * index, 500, 50]

    return {
        records: angles.map(([first, last], index) =>
            FakePcbBoard.arc(circle(index), [first, last], { layer })
        ),
        middles: angles.map(([first, , size], index) => ({
            ...point(circle(index), first + size / 2),
            size
        }))
    }
}

test('arcs run along their way in every view', () => {
    const angles = [...SHORT, ...HALF, ...LONG]
    for (const layer of [
        TOP,
        BOTTOM,
        TOP_OVERLAY,
        BOTTOM_OVERLAY,
        MECHANICAL
    ]) {
        const { records, middles } = row(angles, layer)
        const native = board({ arcs: records })

        if (layer !== BOTTOM_OVERLAY) {
            assertWays(PcbSvgRenderer.render(native), middles)
            assertWays(below(native), middles, true)
        }
        assertWays(single(native, layer), middles)
    }
})

test('circles stay circles', () => {
    const { records } = row(CIRCLES, TOP_OVERLAY)
    const native = board({ arcs: records })

    for (const markup of [
        PcbSvgRenderer.render(native),
        below(native),
        single(native, TOP_OVERLAY)
    ]) {
        const drawn = SvgArcs.elements(markup, ARC_CLASS)

        assert.equal(drawn.length, CIRCLES.length)
        assert.ok(drawn.every((element) => element.startsWith('<circle')))
    }
    for (const arc of PcbScene3dBuilder.build(native).detail.arcs) {
        assert.ok(!('sweepAngle' in arc))
    }
})

test('boards of short arcs and circles are drawn as before', () => {
    const native = board({
        arcs: [TOP, TOP_OVERLAY, MECHANICAL].flatMap(
            (layer) => row([...SHORT, ...CIRCLES], layer).records
        )
    })

    assert.equal(
        PcbSvgRenderer.render(native),
        HistoricalRenderer.render(native)
    )
    assert.deepEqual(
        PcbSvgRenderer.renderLayerSvgs(native),
        HistoricalRenderer.renderLayerSvgs(native)
    )
})

test('long arcs keep their net and leave no mark', () => {
    const { records } = row([SHORT[0], LONG[0], HALF[1]], TOP)
    const connected = records.map((record) => {
        const copy = Buffer.from(record)
        copy.writeUInt16LE(0, 8)
        return copy
    })
    const native = board({ arcs: connected })

    for (const markup of [
        PcbSvgRenderer.render(native),
        below(native),
        single(native, TOP)
    ]) {
        const drawn = SvgArcs.elements(markup, ARC_CLASS)

        assert.equal(drawn.length, 3)
        assert.ok(!markup.includes('"arc-'))
        for (const element of drawn) {
            assert.equal(SvgArcs.attribute(element, 'data-net'), 'SIGNAL')
            assert.equal(SvgArcs.attribute(element, 'data-net-index'), '0')
        }
    }
    const [{ netIndex }] = board({ arcs: [records[1]] }).pcb.arcs
    const [free] = SvgArcs.elements(
        PcbSvgRenderer.render(board({ arcs: [records[1]] })),
        ARC_CLASS
    )
    assert.equal(
        SvgArcs.attribute(free, 'data-net-index'),
        netIndex == null ? undefined : String(netIndex)
    )
})

test('half circles of parts stay on the side where they were drawn', () => {
    // A tip on the right and a head that opens to either side.
    const tracks = [
        [400, 480, 480, 480],
        [400, 520, 480, 520],
        [400, 480, 400, 520],
        [410, 482, 420, 518],
        [430, 482, 440, 518],
        [450, 482, 460, 518],
        [480, 500, 520, 475],
        [480, 500, 520, 525]
    ].map((ends) =>
        FakePcbBoard.track(ends, { layer: TOP_OVERLAY, owner: 0, width: 8 })
    )
    for (const [first, last] of [
        [90, 270],
        [270, 90]
    ]) {
        const circle = [480, 500, 28]
        const native = board({
            components: [
                FakePcbBoard.component('U1', { X: '460mil', Y: '500mil' })
            ],
            tracks,
            arcs: [
                FakePcbBoard.arc(circle, [first, last], {
                    layer: TOP_OVERLAY,
                    owner: 0,
                    width: 8
                })
            ]
        })
        const middle = { ...point(circle, first + 90), size: 180 }

        assertWays(PcbSvgRenderer.render(native), [middle])
        assertWays(below(native), [middle], true)
        const [arc] = PcbScene3dBuilder.build(native).detail.silkscreen.top.arcs
        const sweep = arc.sweepAngle ?? arc.endAngle - arc.startAngle
        const radians = ((arc.startAngle + sweep / 2) * Math.PI) / 180
        assertNear(
            {
                x: arc.x + arc.radius * Math.cos(radians),
                y: arc.y + arc.radius * Math.sin(radians)
            },
            middle,
            'scene'
        )
    }
})

test('keepouts along long arcs surround them', () => {
    const { records, middles } = row([LONG[0]], TOP)
    const native = board({ arcs: records.map(FakePcbBoard.keepout) })
    const [area] = SvgArcs.elements(
        PcbSvgRenderer.render(native),
        /^pcb-keepout$/u
    )
    const [outer] = SvgArcs.measure(area)

    // Half the width of the arc farther out.
    assert.ok(
        Math.abs(
            Math.hypot(outer.x - middles[0].x, outer.y - middles[0].y) - 5
        ) < 0.1
    )
})

test('scenes state the way of arcs that angles do not tell', () => {
    const angles = [...SHORT, ...HALF, ...LONG]
    for (const [layer, side] of [
        [TOP_OVERLAY, 'top'],
        [BOTTOM_OVERLAY, 'bottom']
    ]) {
        const { records, middles } = row(angles, layer)
        const native = board({ arcs: records })
        const before = JSON.stringify(native.pcb)
        const { detail } = PcbScene3dBuilder.build(native)

        assert.equal(JSON.stringify(native.pcb), before)
        for (const arcs of [detail.arcs, detail.silkscreen[side].arcs]) {
            assert.equal(arcs.length, angles.length)
            for (const [index, arc] of arcs.entries()) {
                const difference = arc.endAngle - arc.startAngle
                const sweep = arc.sweepAngle ?? difference
                const radians = ((arc.startAngle + sweep / 2) * Math.PI) / 180

                assert.ok(Math.abs(sweep + angles[index][2]) < 1e-9)
                assert.equal(
                    'sweepAngle' in arc,
                    index >= SHORT.length || difference > 0
                )
                assertNear(
                    {
                        x: arc.x + arc.radius * Math.cos(radians),
                        y: arc.y + arc.radius * Math.sin(radians)
                    },
                    middles[index],
                    'scene'
                )
            }
        }
    }
})

/**
 * Describes a square whose upper right corner is rounded, or cut out.
 * @param {boolean} isCutOut Whether the contour follows the arc from its end.
 * @returns {{ corners: Record<string, any>[], middle: { x: number, y: number } }}
 */
function rounded(isCutOut) {
    const circle = isCutOut ? [500, 500, RADIUS] : [400, 400, RADIUS]
    const angles = isCutOut ? [180, 270] : [0, 90]
    const start = isCutOut ? { x: 500, y: 400 } : { x: 500, y: 400 }

    return {
        corners: [
            { x: 300, y: 300 },
            { x: 500, y: 300 },
            { ...start, arc: { circle, angles } },
            { x: 400, y: 500 },
            { x: 300, y: 500 }
        ],
        middle: point(circle, isCutOut ? 225 : 45)
    }
}

test('regions follow their arcs from either end', () => {
    for (const layer of [TOP, TOP_OVERLAY, MECHANICAL]) {
        for (const isCutOut of [false, true]) {
            const { corners, middle } = rounded(isCutOut)
            const native = board({
                regions: [
                    FakeRegions.record(corners, { shapeBased: true, layer })
                ]
            })
            for (const [markup, x] of [
                [PcbSvgRenderer.render(native), middle.x],
                [below(native), WIDTH - middle.x],
                [single(native, layer), middle.x]
            ]) {
                const [element, ...others] = SvgArcs.elements(
                    markup,
                    REGION_CLASS
                )
                const [arc, ...more] = SvgArcs.measure(element)

                assert.equal(others.length + more.length, 0)
                assertNear(arc, { x, y: middle.y }, 'region')
                assert.ok(Math.abs(arc.size - 90) < 0.1)
            }
            if (layer !== TOP_OVERLAY) continue

            const [fill] =
                PcbScene3dBuilder.build(native).detail.silkscreen.top.fills
            const arc = fill.points.find(({ isArc }) => isArc)
            const radians = ((arc.startAngle + arc.endAngle) * Math.PI) / 360
            const first = (arc.startAngle * Math.PI) / 180
            assertNear(
                {
                    x: arc.centerX + arc.radius * Math.cos(radians),
                    y: arc.centerY + arc.radius * Math.sin(radians)
                },
                middle,
                'scene region'
            )
            assertNear(
                {
                    x: arc.centerX + arc.radius * Math.cos(first),
                    y: arc.centerY + arc.radius * Math.sin(first)
                },
                arc,
                'scene region starts at its corner'
            )
        }
    }
})

test('round regions of two corners are drawn', () => {
    const circle = [500, 500, RADIUS]
    const native = board({
        regions: [
            FakeRegions.record(
                [
                    { x: 600, y: 500, arc: { circle, angles: [0, 180] } },
                    { x: 400, y: 500, arc: { circle, angles: [180, 0] } }
                ],
                { shapeBased: true }
            )
        ]
    })
    for (const markup of [PcbSvgRenderer.render(native), below(native)]) {
        const [element] = SvgArcs.elements(markup, REGION_CLASS)
        const arcs = SvgArcs.measure(element)
        const x = markup === below(native) ? WIDTH - 500 : 500

        assert.equal(arcs.length, 4)
        assert.ok(arcs.every(({ size }) => Math.abs(size - 90) < 0.1))
        for (const arc of arcs) {
            assert.ok(Math.abs(Math.hypot(arc.x - x, arc.y - 500) - 100) < 0.1)
        }
    }
})

test('a line that is left out between two arcs is drawn', () => {
    const arc = (x, y, first) => ({
        circle: [x, y, RADIUS],
        angles: [first, first + 90]
    })
    const native = board({
        regions: [
            FakeRegions.record(
                [
                    { x: 300, y: 300 },
                    { x: 800, y: 300 },
                    { x: 800, y: 400, arc: arc(700, 400, 0) },
                    { x: 400, y: 500, arc: arc(400, 400, 90) }
                ],
                { shapeBased: true }
            )
        ]
    })
    const [element] = SvgArcs.elements(
        PcbSvgRenderer.render(native),
        REGION_CLASS
    )

    assert.equal(
        SvgArcs.attribute(element, 'd'),
        'M 300 700 L 800 700 L 800 600 A 100 100 0 0 0 700 500' +
            ' L 400 500 A 100 100 0 0 0 300 600 Z'
    )
})

/**
 * Lists the fields of a board that is a half circle above a rectangle.
 * @param {boolean} isReversed Whether the contour follows the arc from its end.
 * @returns {Record<string, string | number>}
 */
function dome(isReversed) {
    const corners = [
        [0, 0],
        [WIDTH, 0],
        [WIDTH, HEIGHT / 2],
        [0, HEIGHT / 2]
    ]
    const arc = isReversed ? 0 : 2
    const order = isReversed ? [3, 2, 1, 0] : [0, 1, 2, 3]

    return {
        ...FakePcbBoard.contour(order.map((index) => corners[index])),
        ['KIND' + arc]: 1,
        ['CX' + arc]: WIDTH / 2 + 'mil',
        ['CY' + arc]: HEIGHT / 2 + 'mil',
        ['R' + arc]: WIDTH / 2 + 'mil',
        ['SA' + arc]: 0,
        ['EA' + arc]: 180
    }
}

test('outlines with half circles bulge to the right side', () => {
    for (const isReversed of [false, true]) {
        const native = board({ fields: dome(isReversed) })
        const { segments } = native.pcb.boardOutline
        const stored = segments.find(({ type }) => type === 'arc')
        const top = { x: stored.cx, y: stored.cy - stored.radius }

        for (const markup of [PcbSvgRenderer.render(native), below(native)]) {
            const arcs = SvgArcs.elements(markup, /^board-outline$/u).flatMap(
                SvgArcs.measure
            )

            // The area and its edge are drawn on their own.
            assert.equal(arcs.length, 4)
            for (const { y } of arcs) {
                assertNear({ x: 0, y }, { x: 0, y: top.y + 293 }, 'outline')
            }
        }
        const { board: scene } = PcbScene3dBuilder.build(native)
        const pieces = scene.segments.filter(({ type }) => type === 'arc')
        assert.equal(pieces.length, 2)
        assertNear({ x: pieces[0].x2, y: pieces[0].y2 }, top, 'scene outline')
        assertNear({ x: pieces[1].x1, y: pieces[1].y1 }, top, 'scene outline')
    }
})

test('copper polygons with half circles bulge to the right side', () => {
    const empty = board()
    const arc = {
        type: 'arc',
        x1: 600,
        y1: 500,
        x2: 400,
        y2: 500,
        cx: 500,
        cy: 500,
        radius: RADIUS,
        startAngle: 0,
        endAngle: 180
    }
    const line = { type: 'line', x1: 400, y1: 500, x2: 600, y2: 500 }
    const native = {
        ...empty,
        pcb: {
            ...empty.pcb,
            polygons: [{ layer: 'TOP', segments: [arc, line] }]
        }
    }
    const pieces = (markup) =>
        SvgArcs.elements(markup, /^pcb-polygon$/u).flatMap(SvgArcs.measure)

    for (const markup of [PcbSvgRenderer.render(native), below(native)]) {
        assert.equal(pieces(markup).length, 2)
        assert.ok(pieces(markup).every(({ y }) => y < 500))
    }
    const [{ segments }] = PcbScene3dBuilder.build(native).detail.polygons
    assert.deepEqual(
        segments.map(({ sweepAngle }) => sweepAngle),
        [-90, -90, undefined]
    )
    assert.equal(native.pcb.polygons[0].segments[0], arc)
})

test('segments are stated from their first corner on', () => {
    const quarter = {
        type: 'arc',
        x1: 100,
        y1: 0,
        x2: 0,
        y2: -100,
        cx: 0,
        cy: 0,
        radius: RADIUS
    }
    const state = (segment, isMirrored) =>
        AltiumPcbContourArcs.segments([segment], isMirrored)
    const told = { ...quarter, startAngle: 0, endAngle: -90 }
    const wrapped = { ...quarter, startAngle: 0, endAngle: 270 }
    const reversed = {
        ...quarter,
        x1: quarter.x2,
        y1: quarter.y2,
        x2: quarter.x1,
        y2: quarter.y1,
        startAngle: 0,
        endAngle: 270
    }

    assert.equal(state(told)[0], told)
    assert.deepEqual(state(wrapped), [
        { ...quarter, startAngle: 0, endAngle: -90, sweepAngle: -90 }
    ])
    const [{ startAngle, endAngle, sweepAngle }] = state(reversed)
    assert.deepEqual([startAngle, endAngle, sweepAngle], [270, 360, 90])
    // Three quarters the other way, which no reader can tell from the ends.
    const long = state({ ...quarter, startAngle: 270, endAngle: 0 })
    assert.deepEqual(
        long.map((piece) => piece.sweepAngle),
        [90, 90, 90]
    )
    assert.equal(long[0].x1, 100)
    assert.equal(long[2].y2, -100)
    // A closed circle has pieces as well.
    const circle = { ...quarter, x2: 100, y2: 0, startAngle: 0, endAngle: 360 }
    assert.equal(state(circle).length, 4)
    // Corners away from the stated arc leave it as it is.
    for (const strange of [
        { ...wrapped, x1: 150 },
        { ...wrapped, x2: 50 },
        { ...wrapped, cx: undefined },
        { ...quarter, startAngle: 0, endAngle: 0 }
    ]) {
        assert.equal(state(strange)[0], strange)
    }
})

test('ways of arcs count from the start angle', () => {
    const measure = (startAngle, endAngle, isMirrored) =>
        AltiumPcbArcSweep.measure({ startAngle, endAngle }, isMirrored)

    assert.equal(measure(90, 0), -90)
    assert.equal(measure(0, 90), -270)
    assert.equal(measure(0, 90, true), 90)
    assert.equal(measure(180, 540), -360)
    assert.equal(measure(10, 10.0005), -360)
    assert.equal(measure(undefined, undefined), -360)
    // Rounded angles of a half circle still leave its way open.
    assert.ok(AltiumPcbArcSweep.isAmbiguous(measure(180.0005, 0)))
    assert.ok(!AltiumPcbArcSweep.isLarge(measure(180.0005, 0)))
})
