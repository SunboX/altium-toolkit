// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { component, contour, frame, pad, parse, text } = FakePcbBoard
const DESIGNATOR = { designator: true }
const BOARD = contour([
    [0, 0],
    [1000, 0],
    [1000, 500],
    [0, 500]
])

/**
 * Lists the designators of the native parts.
 * @param {Buffer[]} components Component records.
 * @param {Buffer[]} texts Text records.
 * @returns {string[]}
 */
function designators(components, texts) {
    return parse({ components, texts }).native.pcb.components.map(
        (row) => row.designator
    )
}

/**
 * Verifies a part that was placed on the board by hand shows up everywhere
 * with the designator of its text, and that its pads name it.
 */
test('parts without a stated designator take the one of their text', () => {
    const { native, rows } = parse({
        board: BOARD,
        components: [
            component('R1', { X: '200mil', Y: '100mil' }),
            component(null, {
                X: '600mil',
                Y: '400mil',
                PATTERN: 'MARK',
                LAYER: 'BOTTOM',
                ROTATION: 90
            })
        ],
        texts: [
            text(0, 'R1', DESIGNATOR),
            text(1, 'NOTE'),
            text(1, 'MK1', DESIGNATOR),
            text(1, 'ROUND', { comment: true })
        ],
        pads: [
            pad('1', { x: 200 }),
            pad('1', { owner: 1, x: 600, y: 380, layer: 32 })
        ]
    })
    const [shown, stated] = native.pcb.components

    assert.deepEqual(
        [shown.designator, shown.pattern, shown.layer, shown.rotation],
        ['MK1', 'MARK', 'BOTTOM', 270]
    )
    assert.deepEqual([shown.x, shown.y], [600, 100])
    assert.equal(shown.designatorSource, 'Texts6/Data')
    assert.equal(shown.provenance?.sourceDesignator, undefined)
    assert.notEqual(stated.designatorSource, 'Texts6/Data')

    assert.deepEqual(
        native.bom.map((row) => [row.pattern, row.designators]),
        [
            ['BOX', ['R1']],
            ['MARK', ['MK1']]
        ]
    )
    const entry = native.pnp.entries.find((row) => row.designator === 'MK1')
    assert.deepEqual(
        [entry.componentOriginX, entry.componentOriginY],
        [600, 100]
    )

    assert.deepEqual(
        rows('source_component').map((row) => [row.name, row.display_value]),
        [
            ['MK1', 'ROUND'],
            ['R1', '']
        ]
    )
    const part = rows('pcb_component')[0]
    assert.deepEqual(
        [part.center, part.layer],
        [{ x: 15.24, y: 2.54 }, 'bottom']
    )
    assert.equal(rows('pcb_smtpad')[1].pcb_component_id, part.pcb_component_id)
    assert.deepEqual(
        PcbScene3dBuilder.build(native).components.map((row) => row.designator),
        ['MK1', 'R1']
    )
})

/**
 * Verifies the placement data of a part without pads gives its own origin.
 */
test('placement data of parts without pads give their place', () => {
    const { native } = parse({
        board: BOARD,
        components: [
            component('R1'),
            component(null, { X: '700mil', Y: '50mil' })
        ],
        texts: [text(1, 'MK1', DESIGNATOR)]
    })

    for (const entries of [
        native.pnp.entries,
        native.pnp.modes.componentOrigin.entries
    ]) {
        const entry = entries.find((row) => row.designator === 'MK1')
        assert.deepEqual([entry.x, entry.y], [700, 450])
    }
})

/**
 * Verifies a stated designator and a name that is taken stay as they are.
 */
test('texts neither rename parts nor repeat a name', () => {
    assert.deepEqual(
        designators(
            [
                component(null),
                component('R1'),
                component('R2'),
                component(null),
                component(null)
            ],
            [
                text(0, 'R1', DESIGNATOR),
                text(1, 'R1', DESIGNATOR),
                text(2, 'R7', DESIGNATOR),
                text(3, 'MK1', DESIGNATOR),
                text(4, 'MK1', DESIGNATOR)
            ]
        ),
        ['MK1', 'R1', 'R7']
    )
})

/**
 * Verifies only the flag of the text decides. Records of older versions end
 * before it.
 */
test('parts without a designator text stay out', () => {
    assert.deepEqual(
        designators(
            [
                component('R1'),
                component(null),
                component(null),
                component(null),
                component(null, { PATTERN: '' })
            ],
            [
                text(1, 'MK1'),
                text(1, 'MK2', { comment: true }),
                text(2, '  ', DESIGNATOR),
                text(3, 'MK3', { ...DESIGNATOR, size: 112 }),
                text(4, 'MK4', DESIGNATOR),
                text(FakePcbBoard.NOTHING, 'MK5', DESIGNATOR)
            ]
        ),
        ['R1']
    )
})

/**
 * Verifies a part beside the board does not make a drawing frame the edge of
 * the board, and that a board with such parts only keeps its edge as well.
 */
test('parts beside the board leave its outline alone', () => {
    const tracks = frame(57, [
        [-1000, -1000],
        [4000, -1000],
        [4000, 4000],
        [-1000, 4000]
    ])
    const beside = component(null, { X: '3000mil', Y: '3000mil' })
    const inside = component('R1', { X: '500mil', Y: '250mil' })

    for (const components of [[beside], [beside, inside]]) {
        const { native } = parse({
            board: BOARD,
            components,
            texts: [text(0, 'MK1', DESIGNATOR)],
            tracks
        })
        const { minX, minY, widthMil, heightMil } = native.pcb.boardOutline

        assert.deepEqual([minX, minY, widthMil, heightMil], [0, 0, 1000, 500])
        assert.equal(native.pcb.components.length, components.length)
        const part = native.pcb.components.find(
            (row) => row.designator === 'MK1'
        )
        assert.deepEqual([part.x, part.y], [3000, -2500])
    }
})
