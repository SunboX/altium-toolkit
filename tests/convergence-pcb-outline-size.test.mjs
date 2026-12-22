// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbOutlineExtremes } from '../src/convergence/AltiumPcbOutlineExtremes.mjs'
import {
    AltiumPcbBottomViewMirror,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const MM_PER_MIL = 0.0254
const SQUARE = [
    [0, 0],
    [1000, 0],
    [1000, 1000],
    [0, 1000]
]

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
 * Parses a board with an outline.
 * @param {number[][]} corners Corners in mil.
 * @param {Record<string, string | number>[]} [arcs] Fields of its arcs.
 * @param {Record<string, any>} [records] Further records.
 * @returns {ReturnType<typeof FakePcbBoard.parse>}
 */
function board(corners, arcs = [], records = {}) {
    return FakePcbBoard.parse({
        ...records,
        board: Object.assign(
            { RECORD: 'Board', LAYER1NAME: 'Top Layer' },
            FakePcbBoard.contour(corners),
            ...arcs
        )
    })
}

/**
 * Compares two lists of numbers.
 * @param {number[]} actual Found numbers.
 * @param {number[]} expected Right numbers.
 * @param {string} message Explains the case.
 */
function assertNear(actual, expected, message) {
    assert.equal(actual.length, expected.length, message)
    for (const [index, value] of expected.entries()) {
        assert.ok(
            Math.abs(actual[index] - value) < 0.01,
            `${message}: ${actual} instead of ${expected}`
        )
    }
}

/**
 * Checks everything that states the size of a board.
 * @param {ReturnType<typeof board>} document Parsed board.
 * @param {[number, number, number, number]} expected Left edge, lower edge, width, and height in mil as Altium counts them.
 * @param {string} message Explains the case.
 */
function assertSize({ native, rows }, [x, y, width, height], message) {
    const { boardOutline, statistics } = native.pcb
    const size = [width, height]
    const [row] = rows('pcb_board')
    const { board: scene } = PcbScene3dBuilder.build(native)

    assertNear(
        [
            boardOutline.minX,
            boardOutline.minY,
            boardOutline.widthMil,
            boardOutline.heightMil
        ],
        [x, y, width, height],
        message + ', outline'
    )
    assertNear(
        [native.summary.boardWidthMil, native.summary.boardHeightMil],
        size.map(Math.round),
        message + ', summary'
    )
    assertNear(
        [statistics.board.widthMil, statistics.board.heightMil],
        size,
        message + ', statistics'
    )
    assertNear(
        [row.width, row.height],
        size.map((value) => value * MM_PER_MIL),
        message + ', row'
    )
    assertNear(
        [scene.widthMil, scene.heightMil, scene.centerX, scene.centerY],
        [width, height, x + width / 2, y + height / 2],
        message + ', scene'
    )
    for (const [view, side] of [
        [native, 'top'],
        [AltiumPcbBottomViewMirror.apply(native), 'bottom']
    ]) {
        const [left, top, frameWidth, frameHeight] = /viewBox="([^"]+)"/u
            .exec(PcbSvgRenderer.render(view, { side }))[1]
            .split(' ')
            .map(Number)
        const { minX, minY } = view.pcb.boardOutline

        assert.ok(
            left <= minX &&
                top <= minY &&
                left + frameWidth >= minX + width &&
                top + frameHeight >= minY + height,
            `${message}, view of the ${side}`
        )
    }
}

test('round boards have their size', () => {
    const circle = [500, 500, 500]

    assertSize(
        board(
            [
                [0, 500],
                [1000, 500]
            ],
            [arc(0, circle, [180, 0]), arc(1, circle, [0, 180])]
        ),
        [0, 0, 1000, 1000],
        'two arcs'
    )
    assertSize(
        board([[1000, 500]], [arc(0, circle, [0, 360])]),
        [0, 0, 1000, 1000],
        'one circle'
    )
})

test('arcs that bulge on one side widen the board on this side', () => {
    const cases = [
        ['right', 1, [1000, 500, 500], [270, 90], [0, 0, 1500, 1000]],
        ['up', 2, [500, 1000, 500], [0, 180], [0, 0, 1000, 1500]],
        ['left', 3, [0, 500, 500], [90, 270], [-500, 0, 1500, 1000]],
        ['down', 0, [500, 0, 500], [180, 360], [0, -500, 1000, 1500]]
    ]

    for (const [side, corner, circle, angles, size] of cases) {
        assertSize(board(SQUARE, [arc(corner, circle, angles)]), size, side)
    }
})

test('outlines may follow an arc from its end', () => {
    assertSize(
        board(SQUARE.toReversed(), [arc(0, [500, 1000, 500], [0, 180])]),
        [0, 0, 1000, 1500],
        'reversed'
    )
})

test('long and flat arcs count as far as they reach', () => {
    const long = 300 / Math.SQRT1_2
    const flat = Math.hypot(500, 1200)
    const angle = (Math.atan2(500, 1200) * 180) / Math.PI

    assertSize(
        board(
            [
                [0, 0],
                [1000, 0],
                [1000, 200],
                [1000, 800],
                [1000, 1000],
                [0, 1000]
            ],
            [arc(2, [1300, 500, long], [225, 135])]
        ),
        [0, 0, 1300 + long, 1000],
        'three quarters of a circle'
    )
    assertSize(
        board(SQUARE, [arc(1, [-200, 500, flat], [360 - angle, angle])]),
        [0, 0, flat - 200, 1000],
        'flat arc'
    )
})

test('round corners and notches keep the size and the stored corners', () => {
    const cases = [
        [
            'round corner',
            [
                [0, 0],
                [1000, 0],
                [1000, 700],
                [700, 1000],
                [0, 1000]
            ],
            arc(2, [700, 700, 300], [0, 90])
        ],
        ['notch', SQUARE, arc(1, [1000, 500, 500], [90, 270])]
    ]

    for (const [name, corners, fields] of cases) {
        const parsed = board(corners, [fields])

        assertSize(parsed, [0, 0, 1000, 1000], name)
        // The outline repeats its first corner at the end.
        assert.equal(
            parsed.native.pcb.boardOutline.segments.length,
            corners.length + 1,
            name
        )
    }
})

test('outlines keep their way when an arc is divided', () => {
    const { segments } = board(SQUARE, [arc(1, [1000, 500, 500], [270, 90])])
        .native.pcb.boardOutline

    for (const [index, { x1, y1 }] of segments.entries()) {
        const { x2, y2 } = segments.at(index - 1)
        assertNear([x1, y1], [x2, y2], 'corner ' + index)
    }
    const arcs = segments.filter(({ type }) => type === 'arc')
    assert.equal(arcs.length, 2)
    for (const { x1, y1, x2, y2, cx, cy, radius } of arcs) {
        assertNear(
            [Math.hypot(x1 - cx, y1 - cy), Math.hypot(x2 - cx, y2 - cy)],
            [radius, radius],
            'distance to the center'
        )
    }
})

test('objects keep their place on boards whose arcs widen them', () => {
    const place = (arcs) => {
        const { native } = board(SQUARE, arcs, {
            components: [
                FakePcbBoard.component('U1', { X: '300mil', Y: '200mil' })
            ],
            pads: [
                FakePcbBoard.pad('1', {
                    owner: 0,
                    x: 300,
                    y: 200,
                    width: 60,
                    height: 60
                })
            ],
            tracks: [FakePcbBoard.track([100, 200, 400, 200], { layer: 1 })]
        })
        const { boardOutline, components, pads, tracks } = native.pcb
        // Native coordinates count Y down from the upper edge.
        const above = ({ y, y1 }) =>
            boardOutline.minY + boardOutline.heightMil - (y ?? y1)

        return [
            components[0].x,
            pads[0].x,
            ...[components[0], pads[0], tracks[0]].map(above)
        ]
    }

    // They lie 200 mil above the lower edge, so as far from the upper one as
    // the board is high.
    assertNear(place([]), [300, 300, 200, 200, 200], 'square board')
    assertNear(
        place([arc(2, [500, 1000, 500], [0, 180])]),
        [300, 300, 200, 200, 200],
        'round upper edge'
    )
})

test('boards in the text format get their size in the same way', () => {
    const outline = {
        ...FakePcbBoard.contour(SQUARE),
        ...arc(1, [1000, 500, 500], [270, 90])
    }

    assertSize(
        TextBoard.parseText(TextBoard.record('Board', outline)),
        [0, 0, 1500, 1000],
        'text format'
    )
})

test('records without an arc that reaches out stay untouched', () => {
    const lines = FakePcbBoard.contour(SQUARE)
    // Fields that were read are texts.
    const texts = (fields) =>
        Object.fromEntries(
            Object.entries(fields).map(([name, value]) => [name, String(value)])
        )
    const cases = [
        ['lines', lines, 'Board6/Data'],
        [
            'arc apart from its corners',
            { ...lines, ...arc(1, [3000, 500, 500], [270, 90]) },
            'Board6/Data'
        ],
        [
            'copper polygon',
            { ...lines, ...arc(1, [1000, 500, 500], [270, 90]) },
            'Polygons6/Data'
        ],
        ['no outline', {}, 'Board6/Data']
    ]

    for (const [name, stated, sourceStream] of cases) {
        const fields = texts(stated)
        const record = { fields, sourceStream }
        AltiumPcbOutlineExtremes.apply([record])
        assert.equal(record.fields, fields, name)
    }
})
