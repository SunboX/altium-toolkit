// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import { PcbEdgeFacingGlyphNormalizer } from '../../src/ui/PcbEdgeFacingGlyphNormalizer.mjs'

const OUTLINE = { minX: 0, minY: 0, widthMil: 4000, heightMil: 4000 }
const RADIUS = 28
// Lines of a screw around the center of its head: the shaft with its thread,
// and the two lines of the tip, which point to the right.
const SHAFT = [
    [-80, -20, 0, -20],
    [-80, 20, 0, 20],
    [-80, -20, -80, 20],
    [-70, -18, -60, 18],
    [-50, -18, -40, 18],
    [-30, -18, -20, 18]
]
const TIP = [
    [0, 0, 40, -25],
    [0, 0, 40, 25]
]

/**
 * Builds the lines of a drawing around a point.
 * @param {[number, number]} center Point.
 * @param {number[][]} lines Ends of the lines, relative to the point.
 * @returns {object[]}
 */
function tracks([x, y], lines) {
    return lines.map(([x1, y1, x2, y2]) => ({
        x1: x + x1,
        y1: y + y1,
        x2: x + x2,
        y2: y + y2,
        width: 8,
        layerId: 33
    }))
}

/**
 * Builds an arc. Without angles it is the left half of a circle, which is the
 * head of a screw on the side away from its tip.
 * @param {[number, number]} center Center.
 * @param {{ radius?: number, startAngle?: number, endAngle?: number }} [fields] Radius and angles.
 * @returns {object}
 */
function arc([x, y], fields) {
    return {
        x,
        y,
        radius: RADIUS,
        startAngle: 90,
        endAngle: 270,
        width: 8,
        layerId: 33,
        ...fields
    }
}

/**
 * Lists which arcs of a drawing are turned, and checks that all else stays.
 * @param {object[]} drawnTracks Tracks.
 * @param {object[]} drawnArcs Arcs.
 * @returns {boolean[]} Whether the arc of this index is turned.
 */
function turned(drawnTracks, drawnArcs) {
    const drawing = { tracks: drawnTracks, arcs: drawnArcs }
    const before = structuredClone(drawing)
    const normalized = PcbEdgeFacingGlyphNormalizer.normalize(drawing, OUTLINE)

    assert.deepEqual(drawing, before)
    assert.deepEqual(normalized.tracks, drawnTracks)
    return normalized.arcs.map((found, index) => {
        const { endAngle, ...rest } = drawnArcs[index]
        assert.deepEqual({ ...found, endAngle }, { ...rest, endAngle })
        assert.ok([0, -360].includes(found.endAngle - endAngle))
        return found.endAngle !== endAngle
    })
}

test('PcbEdgeFacingGlyphNormalizer flips right-pointing screw heads onto the tip-facing half', () => {
    const normalized = PcbEdgeFacingGlyphNormalizer.normalize(
        {
            fills: [],
            tracks: [
                { x1: 400, y1: 380, x2: 480, y2: 380, width: 8, layerId: 33 },
                { x1: 400, y1: 420, x2: 480, y2: 420, width: 8, layerId: 33 },
                { x1: 400, y1: 380, x2: 400, y2: 420, width: 8, layerId: 33 },
                { x1: 410, y1: 382, x2: 420, y2: 418, width: 8, layerId: 33 },
                { x1: 430, y1: 382, x2: 440, y2: 418, width: 8, layerId: 33 },
                { x1: 450, y1: 382, x2: 460, y2: 418, width: 8, layerId: 33 },
                { x1: 480, y1: 400, x2: 520, y2: 375, width: 8, layerId: 33 },
                { x1: 480, y1: 400, x2: 520, y2: 425, width: 8, layerId: 33 }
            ],
            arcs: [
                {
                    x: 480,
                    y: 400,
                    radius: 28,
                    startAngle: 90,
                    endAngle: 270,
                    width: 8,
                    layerId: 33
                },
                {
                    x: 340,
                    y: 400,
                    radius: 30,
                    startAngle: 0,
                    endAngle: 0,
                    width: 8,
                    layerId: 33
                }
            ]
        },
        {
            minX: 0,
            minY: 0,
            widthMil: 1200,
            heightMil: 500
        }
    )

    assert.deepEqual(normalized.tracks, [
        { x1: 400, y1: 380, x2: 480, y2: 380, width: 8, layerId: 33 },
        { x1: 400, y1: 420, x2: 480, y2: 420, width: 8, layerId: 33 },
        { x1: 400, y1: 380, x2: 400, y2: 420, width: 8, layerId: 33 },
        { x1: 410, y1: 382, x2: 420, y2: 418, width: 8, layerId: 33 },
        { x1: 430, y1: 382, x2: 440, y2: 418, width: 8, layerId: 33 },
        { x1: 450, y1: 382, x2: 460, y2: 418, width: 8, layerId: 33 },
        { x1: 480, y1: 400, x2: 520, y2: 375, width: 8, layerId: 33 },
        { x1: 480, y1: 400, x2: 520, y2: 425, width: 8, layerId: 33 }
    ])
    assert.deepEqual(normalized.arcs, [
        {
            x: 480,
            y: 400,
            radius: 28,
            startAngle: 90,
            endAngle: -90,
            width: 8,
            layerId: 33
        },
        {
            x: 340,
            y: 400,
            radius: 30,
            startAngle: 0,
            endAngle: 0,
            width: 8,
            layerId: 33
        }
    ])
})

test('PcbEdgeFacingGlyphNormalizer indexes disconnected glyph candidates without quadratic scan', () => {
    const tracks = Array.from({ length: 16000 }, (_value, index) => ({
        x1: index * 20,
        y1: 0,
        x2: index * 20 + 1,
        y2: 1,
        width: 1,
        layerId: 33
    }))
    const start = performance.now()
    const normalized = PcbEdgeFacingGlyphNormalizer.normalize(
        { fills: [], tracks, arcs: [], regions: [] },
        {
            minX: 0,
            minY: 0,
            widthMil: tracks.length * 20,
            heightMil: 20
        }
    )
    const elapsed = performance.now() - start

    assert.equal(normalized.tracks.length, tracks.length)
    assert.ok(elapsed < 500, `normalization took ${elapsed.toFixed(1)}ms`)
})

test('PcbEdgeFacingGlyphNormalizer keeps left-pointing screw heads on the tip-facing half', () => {
    const normalized = PcbEdgeFacingGlyphNormalizer.normalize(
        {
            fills: [],
            tracks: [
                { x1: 100, y1: 180, x2: 180, y2: 180, width: 8, layerId: 33 },
                { x1: 100, y1: 220, x2: 180, y2: 220, width: 8, layerId: 33 },
                { x1: 180, y1: 180, x2: 180, y2: 220, width: 8, layerId: 33 },
                { x1: 120, y1: 182, x2: 130, y2: 218, width: 8, layerId: 33 },
                { x1: 140, y1: 182, x2: 150, y2: 218, width: 8, layerId: 33 },
                { x1: 160, y1: 182, x2: 170, y2: 218, width: 8, layerId: 33 },
                { x1: 60, y1: 175, x2: 100, y2: 200, width: 8, layerId: 33 },
                { x1: 60, y1: 225, x2: 100, y2: 200, width: 8, layerId: 33 }
            ],
            arcs: [
                {
                    x: 100,
                    y: 200,
                    radius: 28,
                    startAngle: 270,
                    endAngle: 90,
                    width: 8,
                    layerId: 33
                },
                {
                    x: 260,
                    y: 200,
                    radius: 30,
                    startAngle: 0,
                    endAngle: 0,
                    width: 8,
                    layerId: 33
                }
            ]
        },
        {
            minX: 0,
            minY: 0,
            widthMil: 1000,
            heightMil: 500
        }
    )

    assert.deepEqual(normalized.tracks, [
        { x1: 100, y1: 180, x2: 180, y2: 180, width: 8, layerId: 33 },
        { x1: 100, y1: 220, x2: 180, y2: 220, width: 8, layerId: 33 },
        { x1: 180, y1: 180, x2: 180, y2: 220, width: 8, layerId: 33 },
        { x1: 120, y1: 182, x2: 130, y2: 218, width: 8, layerId: 33 },
        { x1: 140, y1: 182, x2: 150, y2: 218, width: 8, layerId: 33 },
        { x1: 160, y1: 182, x2: 170, y2: 218, width: 8, layerId: 33 },
        { x1: 60, y1: 175, x2: 100, y2: 200, width: 8, layerId: 33 },
        { x1: 60, y1: 225, x2: 100, y2: 200, width: 8, layerId: 33 }
    ])
    assert.deepEqual(normalized.arcs, [
        {
            x: 100,
            y: 200,
            radius: 28,
            startAngle: 270,
            endAngle: 90,
            width: 8,
            layerId: 33
        },
        {
            x: 260,
            y: 200,
            radius: 30,
            startAngle: 0,
            endAngle: 0,
            width: 8,
            layerId: 33
        }
    ])
})

test('PcbEdgeFacingGlyphNormalizer.normalizeForBoardEdge flips corner-adjacent right-pointing heads', () => {
    const normalized = PcbEdgeFacingGlyphNormalizer.normalizeForBoardEdge(
        {
            fills: [],
            tracks: [
                { x1: 100, y1: 900, x2: 180, y2: 900, width: 8, layerId: 33 },
                { x1: 100, y1: 940, x2: 180, y2: 940, width: 8, layerId: 33 },
                { x1: 100, y1: 900, x2: 100, y2: 940, width: 8, layerId: 33 },
                { x1: 110, y1: 902, x2: 120, y2: 938, width: 8, layerId: 33 },
                { x1: 130, y1: 902, x2: 140, y2: 938, width: 8, layerId: 33 },
                { x1: 150, y1: 902, x2: 160, y2: 938, width: 8, layerId: 33 },
                { x1: 180, y1: 920, x2: 220, y2: 895, width: 8, layerId: 33 },
                { x1: 180, y1: 920, x2: 220, y2: 945, width: 8, layerId: 33 }
            ],
            arcs: [
                {
                    x: 180,
                    y: 920,
                    radius: 28,
                    startAngle: 90,
                    endAngle: 270,
                    width: 8,
                    layerId: 33
                }
            ]
        },
        {
            minX: 0,
            minY: 0,
            widthMil: 1000,
            heightMil: 1000
        }
    )

    assert.deepEqual(normalized.tracks, [
        { x1: 100, y1: 900, x2: 180, y2: 900, width: 8, layerId: 33 },
        { x1: 100, y1: 940, x2: 180, y2: 940, width: 8, layerId: 33 },
        { x1: 100, y1: 900, x2: 100, y2: 940, width: 8, layerId: 33 },
        { x1: 110, y1: 902, x2: 120, y2: 938, width: 8, layerId: 33 },
        { x1: 130, y1: 902, x2: 140, y2: 938, width: 8, layerId: 33 },
        { x1: 150, y1: 902, x2: 160, y2: 938, width: 8, layerId: 33 },
        { x1: 180, y1: 920, x2: 220, y2: 895, width: 8, layerId: 33 },
        { x1: 180, y1: 920, x2: 220, y2: 945, width: 8, layerId: 33 }
    ])
    assert.deepEqual(normalized.arcs, [
        {
            x: 180,
            y: 920,
            radius: 28,
            startAngle: 90,
            endAngle: -90,
            width: 8,
            layerId: 33
        }
    ])
})

test('PcbEdgeFacingGlyphNormalizer keeps downward-pointing screw heads on the tip-facing half', () => {
    const normalized = PcbEdgeFacingGlyphNormalizer.normalize(
        {
            fills: [],
            tracks: [
                { x1: 180, y1: 100, x2: 220, y2: 100, width: 8, layerId: 33 },
                { x1: 180, y1: 120, x2: 220, y2: 120, width: 8, layerId: 33 },
                { x1: 180, y1: 100, x2: 180, y2: 120, width: 8, layerId: 33 },
                { x1: 182, y1: 90, x2: 218, y2: 80, width: 8, layerId: 33 },
                { x1: 182, y1: 110, x2: 218, y2: 100, width: 8, layerId: 33 },
                { x1: 182, y1: 130, x2: 218, y2: 120, width: 8, layerId: 33 },
                { x1: 200, y1: 120, x2: 175, y2: 160, width: 8, layerId: 33 },
                { x1: 200, y1: 120, x2: 225, y2: 160, width: 8, layerId: 33 }
            ],
            arcs: [
                {
                    x: 200,
                    y: 120,
                    radius: 28,
                    startAngle: 180,
                    endAngle: 0,
                    width: 8,
                    layerId: 33
                }
            ]
        },
        {
            minX: 0,
            minY: 0,
            widthMil: 1000,
            heightMil: 500
        }
    )

    assert.deepEqual(normalized.tracks, [
        { x1: 180, y1: 100, x2: 220, y2: 100, width: 8, layerId: 33 },
        { x1: 180, y1: 120, x2: 220, y2: 120, width: 8, layerId: 33 },
        { x1: 180, y1: 100, x2: 180, y2: 120, width: 8, layerId: 33 },
        { x1: 182, y1: 90, x2: 218, y2: 80, width: 8, layerId: 33 },
        { x1: 182, y1: 110, x2: 218, y2: 100, width: 8, layerId: 33 },
        { x1: 182, y1: 130, x2: 218, y2: 120, width: 8, layerId: 33 },
        { x1: 200, y1: 120, x2: 175, y2: 160, width: 8, layerId: 33 },
        { x1: 200, y1: 120, x2: 225, y2: 160, width: 8, layerId: 33 }
    ])
    assert.deepEqual(normalized.arcs, [
        {
            x: 200,
            y: 120,
            radius: 28,
            startAngle: 180,
            endAngle: 0,
            width: 8,
            layerId: 33
        }
    ])
})

test('PcbEdgeFacingGlyphNormalizer turns nothing but the heads of screws', () => {
    const center = [1000, 1000]
    const screw = [...SHAFT, ...TIP]
    const moved = (x) => TIP.map(([x1, ...rest]) => [x1 + x, ...rest])
    const short = (length) => [
        [0, 0, length, -1],
        [0, 0, length, 1]
    ]

    for (const [name, lines, head, isTurned] of [
        ['a screw', screw, {}, true],
        ['a head on the side of the tip', screw, { endAngle: -90 }, false],
        ['a quarter of a circle', screw, { endAngle: 180 }, false],
        ['a circle', screw, { endAngle: 450 }, false],
        ['a shaft without a tip', SHAFT, {}, false],
        ['a tip without a shaft', TIP, {}, false],
        ['five lines', [...SHAFT.slice(0, 3), ...TIP], {}, true],
        ['four lines', [...SHAFT.slice(0, 2), ...TIP], {}, false],
        ['a tip near the center', [...SHAFT, ...moved(1)], {}, true],
        ['a tip beside the center', [...SHAFT, ...moved(2)], {}, false],
        ['a long tip', [...SHAFT, ...short(20)], {}, true],
        ['a short tip', [...SHAFT, ...short(19)], {}, false],
        [
            'a short tip on a small head',
            [...SHAFT, ...short(17)],
            { radius: 9 },
            false
        ],
        ['no line at all', [], {}, false]
    ]) {
        assert.deepEqual(
            turned(tracks(center, lines), [arc(center, head)]),
            [isTurned],
            name
        )
    }
    assert.deepEqual(turned(tracks(center, screw), []), [])
})

/**
 * Verifies a drawing with a second arc is no screw. Circles around it do not
 * count.
 */
test('PcbEdgeFacingGlyphNormalizer finds tips at the largest distance from their head', () => {
    // The tips start 1.5 mil beside the center, up to the rounding of numbers.
    for (const [centerX, tipX] of [
        [0.1, 1.6],
        [0.2, -1.3],
        [0.3, 1.8],
        [480, 481.5]
    ]) {
        assert.deepEqual(
            turned(
                [...tracks([centerX, 400], SHAFT), ...tracks([tipX, 400], TIP)],
                [arc([centerX, 400])]
            ),
            [true],
            String(centerX)
        )
    }
})

test('PcbEdgeFacingGlyphNormalizer leaves drawings of several arcs alone', () => {
    const center = [1000, 1000]
    const screw = tracks(center, [...SHAFT, ...TIP])
    const beside = [1040, 1000]

    for (const [other, isTurned] of [
        [arc(beside, { endAngle: 180 }), false],
        [arc(beside), false],
        [arc(beside, { startAngle: 0, endAngle: 360 }), true],
        [arc([1400, 1000], { endAngle: 180 }), true]
    ]) {
        assert.deepEqual(turned(screw, [arc(center), other]), [isTurned, false])
        assert.deepEqual(turned(screw, [other, arc(center)]), [false, isTurned])
    }
})

/**
 * Verifies the search finds every screw among much other artwork, and that a
 * line across the board joins what its box touches, however large it is.
 */
test('PcbEdgeFacingGlyphNormalizer finds screws in large drawings', () => {
    const centers = [
        [300, 300],
        [2000, 700],
        [3600, 3500]
    ]
    const dots = Array.from({ length: 3000 }, (_, index) =>
        tracks(
            [20 + (index % 100) * 39, 1000 + Math.floor(index / 100) * 60],
            [[0, 0, 2, 2]]
        )
    ).flat()
    const drawn = (lines) => [
        ...lines,
        ...dots.slice(0, 1500),
        ...centers.flatMap((center) => tracks(center, [...SHAFT, ...TIP])),
        ...dots.slice(1500)
    ]
    const arcs = centers.flatMap((center) => [
        arc(center),
        arc([center[0] + 200, center[1]])
    ])
    const line = (...ends) => tracks([0, 0], [ends])

    assert.deepEqual(turned(drawn([]), arcs), [
        ...[true, false],
        ...[true, false],
        ...[true, false]
    ])
    // Joins the first screw with the half circle beside it.
    assert.deepEqual(turned(drawn(line(300, 200, 520, 400)), arcs), [
        ...[false, false],
        ...[true, false],
        ...[true, false]
    ])
    // Joins all of them.
    assert.deepEqual(
        turned(drawn(line(0, 0, 4000, 4000)), arcs),
        arcs.map(() => false)
    )
    // Crosses the shaft of one screw only.
    assert.deepEqual(
        turned(
            [
                ...line(0, 0, 4000, 4000),
                ...tracks([600, 300], [...SHAFT, ...TIP])
            ],
            [arc([600, 300])]
        ),
        [true]
    )
})
