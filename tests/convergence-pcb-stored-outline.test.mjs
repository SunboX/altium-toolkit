// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbOutlinePath } from '../src/convergence/AltiumPcbOutlinePath.mjs'
import { AltiumPcbStoredOutline } from '../src/convergence/AltiumPcbStoredOutline.mjs'
import {
    AltiumPcbBottomViewMirror,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const MIL_PER_MM = 1 / 0.0254
const MECHANICAL_LAYER = 57
const SQUARE = [
    [0, 0],
    [1000, 0],
    [1000, 1000],
    [0, 1000]
]
// Slots in the lower edge that are narrow enough for the recovery to fill.
const COMB = [
    [0, 0],
    ...[100, 300, 500, 700, 900].flatMap((x) => [
        [x, 0],
        [x, 60],
        [x + 30, 60],
        [x + 30, 0]
    ]),
    [1500, 0],
    [1500, 1000],
    [0, 1000]
]
const COMB_AREA = 1500 * 1000 - 5 * 30 * 60

/**
 * States an arc from a corner of the outline to the next one.
 * @param {number} index Number of the corner.
 * @param {[number, number, number]} circle Center and radius in mil.
 * @param {[number, number]} angles First and last angle against the clock.
 * @returns {Record<string, string | number>}
 */
function arc(index, [x, y, radius], [first, last]) {
    return {
        ['KIND' + index]: 1,
        ['CX' + index]: x + 'mil',
        ['CY' + index]: y + 'mil',
        ['R' + index]: radius + 'mil',
        ['SA' + index]: first,
        ['EA' + index]: last
    }
}

/**
 * Encodes the lines around a box on a mechanical layer.
 * @param {[number, number, number, number]} box Left, lower, right, and upper edge in mil.
 * @returns {Buffer[]}
 */
function frame([left, low, right, high]) {
    return [
        [left, low, right, low],
        [right, low, right, high],
        [right, high, left, high],
        [left, high, left, low]
    ].map((ends) => FakePcbBoard.track(ends, { layer: MECHANICAL_LAYER }))
}

/**
 * Parses a board with an outline and two parts.
 * @param {Record<string, string | number>} outline Fields of the outline.
 * @param {Record<string, any>} [records] Further records.
 * @returns {ReturnType<typeof FakePcbBoard.parse>}
 */
function board(outline, records = {}) {
    return FakePcbBoard.parse({
        components: [
            FakePcbBoard.component('U1', { X: '400mil', Y: '300mil' }),
            FakePcbBoard.component('U2', { X: '600mil', Y: '700mil' })
        ],
        ...records,
        board: { RECORD: 'Board', LAYER1NAME: 'Top Layer', ...outline }
    })
}

/**
 * Compares two lists of numbers.
 * @param {number[]} actual Found numbers.
 * @param {number[]} expected Right numbers.
 * @param {string} message Explains the case.
 * @param {number} [tolerance] Largest difference.
 */
function assertNear(actual, expected, message, tolerance = 0.01) {
    assert.equal(actual.length, expected.length, message)
    for (const [index, value] of expected.entries()) {
        assert.ok(
            Math.abs(actual[index] - value) <= tolerance,
            `${message}: ${actual} instead of ${expected}`
        )
    }
}

/**
 * Lists the edges of a native outline.
 * @param {Record<string, any>} native Native document.
 * @returns {number[]} Left edge, lower edge, width, and height in mil.
 */
function box({ pcb: { boardOutline } }) {
    const { minX, minY, widthMil, heightMil } = boardOutline
    return [minX, minY, widthMil, heightMil]
}

/**
 * Measures the outline of the row of a board.
 * @param {Record<string, any>} row Row of the board.
 * @returns {number} Area in square mil.
 */
function rowArea({ outline }) {
    return (
        Math.abs(
            outline.reduce((sum, { x, y }, index) => {
                const next = outline[(index + 1) % outline.length]
                return sum + (x * next.y - next.x * y) / 2
            }, 0)
        ) *
        MIL_PER_MM ** 2
    )
}

test('boards keep the small slots of their outline', () => {
    const { native, rows } = board(FakePcbBoard.contour(COMB))
    const { segments } = native.pcb.boardOutline

    assertNear(box(native), [0, 0, 1500, 1000], 'size')
    // The outline repeats its first corner at the end.
    assert.equal(segments.length, COMB.length + 1)
    assertNear(
        segments.flatMap(({ x1, y1 }) => [x1, y1]),
        // Native coordinates count Y down.
        [...COMB, COMB[0]].flatMap(([x, y]) => [x, 1000 - y]),
        'corners'
    )
    assertNear([rowArea(rows('pcb_board')[0])], [COMB_AREA], 'area', 1)
})

test('boards keep long arcs in their outline', () => {
    const { native } = board({
        ...FakePcbBoard.contour(SQUARE),
        ...arc(1, [1000, 500, 500], [90, 270])
    })
    const arcs = native.pcb.boardOutline.segments.filter(
        ({ type }) => type === 'arc'
    )

    assertNear(box(native), [0, 0, 1000, 1000], 'size')
    assert.equal(arcs.length, 1)
    assertNear([arcs[0].cx, arcs[0].cy, arcs[0].radius], [1000, 500, 500], '')
})

test('frames on mechanical layers do not replace a stored outline', () => {
    const { native, rows } = board(FakePcbBoard.contour(SQUARE), {
        tracks: frame([-200, -300, 1500, 1400])
    })
    const [row] = rows('pcb_board')

    assertNear(box(native), [0, 0, 1000, 1000], 'outline')
    assertNear(
        [row.width, row.height].map((value) => value * MIL_PER_MM),
        [1000, 1000],
        'row'
    )
})

test('everything that reads the outline agrees on it', () => {
    const { native, rows } = board(FakePcbBoard.contour(COMB), {
        tracks: frame([-200, -300, 1800, 1400])
    })
    const { summary, pcb } = native
    const { board: scene } = PcbScene3dBuilder.build(native)
    const [row] = rows('pcb_board')
    const count = COMB.length + 1

    assert.deepEqual(
        [summary.boardWidthMil, summary.boardHeightMil],
        [1500, 1000]
    )
    assert.deepEqual(
        [pcb.statistics.board.widthMil, pcb.statistics.board.heightMil],
        [1500, 1000]
    )
    assert.deepEqual(
        [
            summary.outlineSegmentCount,
            pcb.statistics.board.outlineSegmentCount,
            pcb.boardOutline.segments.length,
            row.outline.length - 1
        ],
        [count, count, count, count]
    )
    assertNear(
        [scene.widthMil, scene.heightMil, scene.centerX, scene.centerY],
        [1500, 1000, 750, 500],
        'scene'
    )
    for (const [view, side] of [
        [native, 'top'],
        [AltiumPcbBottomViewMirror.apply(native), 'bottom']
    ]) {
        assert.match(PcbSvgRenderer.render(view, { side }), /viewBox="/u, side)
    }
})

test('objects are turned over by the stored outline', () => {
    const place = (tracks) => {
        const { native } = board(FakePcbBoard.contour(COMB), {
            pads: [FakePcbBoard.pad('1', { owner: 0, x: 400, y: 300 })],
            tracks: [FakePcbBoard.track([100, 200, 400, 200]), ...tracks]
        })
        const { components, pads, tracks: drawn } = native.pcb

        return [components[0].y, pads[0].y, drawn[0].y1]
    }

    assertNear(place([]), [700, 700, 800], 'slots')
    assertNear(place(frame([-200, -300, 1800, 1400])), [700, 700, 800], 'frame')
})

test('boards in the text format keep their outline as well', () => {
    const { native } = TextBoard.parseText(
        TextBoard.record('Board', FakePcbBoard.contour(COMB))
    )

    assertNear(box(native), [0, 0, 1500, 1000], 'size')
    assert.equal(native.pcb.boardOutline.segments.length, COMB.length + 1)
})

test('boards without a usable outline still get one from their frame', () => {
    const edges = [-200, -300, 1500, 1400]
    const cases = [
        ['no outline', {}],
        [
            'corners on one line',
            FakePcbBoard.contour([
                [0, 0],
                [500, 500],
                [1000, 1000]
            ])
        ],
        [
            'arc apart from its corners',
            {
                ...FakePcbBoard.contour(SQUARE),
                ...arc(1, [3000, 500, 500], [270, 90])
            }
        ]
    ]

    for (const [name, outline] of cases) {
        const { native } = board(outline, { tracks: frame(edges) })
        // The recovery follows the frame on a grid.
        assertNear(box(native), [-200, -300, 1700, 1700], name, 20)
        assert.ok(
            native.diagnostics.some(({ message }) =>
                message.startsWith('Recovered board outline from mechanical')
            ),
            name
        )
    }
})

test('a stored outline is not reported as recovered', () => {
    for (const corners of [SQUARE, COMB]) {
        const { diagnostics } = board(FakePcbBoard.contour(corners), {
            tracks: frame([-200, -300, 1800, 1400])
        }).native

        assert.ok(diagnostics.length)
        assert.ok(
            diagnostics.every(({ message }) => !/board outline/iu.test(message))
        )
    }
})

test('the records of the file stay as they are', () => {
    const fields = Object.fromEntries(
        Object.entries(FakePcbBoard.contour(COMB)).map(([name, value]) => [
            name,
            String(value)
        ])
    )
    const copy = { ...fields }
    const records = [
        { fields: { NAME: 'other' }, sourceStream: 'Nets6/Data' },
        { fields, sourceStream: 'Board6/Data' }
    ]
    const outline = AltiumPcbStoredOutline.read(records)

    assert.equal(records[1].fields, fields)
    assert.deepEqual(fields, copy)
    assert.equal(outline.records[0], records[0])
    assert.equal(outline.records.length, records.length)
    assert.equal(
        AltiumPcbStoredOutline.read([
            { fields, sourceStream: 'Polygons6/Data' }
        ]),
        null
    )
})

test('the row of a board follows the arcs of its outline', () => {
    const circle = [500, 500, 500]
    const cases = [
        [
            'round board',
            [
                [0, 500],
                [1000, 500]
            ],
            [arc(0, circle, [180, 0]), arc(1, circle, [0, 180])],
            Math.PI * 500 ** 2
        ],
        [
            // It counts as a straight edge.
            'arc apart from its corners',
            SQUARE,
            [arc(1, [1000, 500, 300], [90, 270])],
            1000 ** 2
        ],
        [
            'half round notch',
            SQUARE,
            [arc(1, [1000, 500, 500], [90, 270])],
            1000 ** 2 - (Math.PI * 500 ** 2) / 2
        ],
        [
            'round corner',
            [
                [0, 0],
                [1000, 0],
                [1000, 700],
                [700, 1000],
                [0, 1000]
            ],
            [arc(2, [700, 700, 300], [0, 90])],
            1000 ** 2 - (1 - Math.PI / 4) * 300 ** 2
        ]
    ]

    for (const [name, corners, arcs, area] of cases) {
        const { rows } = board(
            Object.assign({}, FakePcbBoard.contour(corners), ...arcs)
        )
        const [row] = rows('pcb_board')
        const xs = row.outline.map(({ x }) => x)
        const ys = row.outline.map(({ y }) => y)

        assertNear([rowArea(row) / area], [1], name, 0.001)
        assertNear(
            [
                Math.max(...xs) - Math.min(...xs),
                Math.max(...ys) - Math.min(...ys)
            ],
            [row.width, row.height],
            name,
            0.0001
        )
        for (const [x, y] of corners) {
            assert.ok(
                row.outline.some(
                    (point) =>
                        Math.hypot(
                            point.x * MIL_PER_MM - x,
                            point.y * MIL_PER_MM - (1000 - y)
                        ) < 0.01
                ),
                `${name}, corner ${x} ${y}`
            )
        }
    }
})

test('outlines without segments have no corners and no area', () => {
    assert.deepEqual(AltiumPcbOutlinePath.corners([]), [])
    assert.equal(AltiumPcbOutlinePath.area([]), 0)
})
