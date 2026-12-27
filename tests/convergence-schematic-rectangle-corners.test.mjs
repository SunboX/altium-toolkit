// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicRenderOpsSidecarBuilder } from '../src/ui/SchematicRenderOpsSidecarBuilder.mjs'
import { SchematicOwnedRecordTestFactory as Records } from './core/SchematicOwnedRecordTestFactory.mjs'

const BOX = '|RECORD=10|Location.X=30|Location.Y=50|Corner.X=90|Corner.Y=70'

for (const [storage, write] of [
    ['plain text', Records.recordText],
    ['a compound document', Records.document]
]) {
    test(`rounded rectangles honour zero and separate corner radii in ${storage}`, () => {
        const document = Records.parse(
            write([
                Records.upperCased(
                    BOX + '|CornerXRadius=0|CornerYRadius=0|CornerRadius=3'
                ),
                Records.upperCased(
                    BOX +
                        '|CornerXRadius=7|CornerXRadius_Frac=50000|CornerYRadius_Frac=25000'
                )
            ])
        )
        const { native } = document.extensions.altium
        const { schematic } = native
        const [square, ellipse] = schematic.roundedRectangles
        assert.equal(square.radius, 0)
        assert.equal(ellipse.radius, 7.5)
        assert.equal(ellipse.radiusY, 0.25)

        const markup = SchematicSvgRenderer.render(native)
        assert.match(
            markup,
            /class="schematic-rounded-rectangle"[^>]+rx="0" ry="0"/
        )
        assert.match(
            markup,
            /class="schematic-rounded-rectangle"[^>]+rx="7.50" ry="0.25"/
        )

        const metadata = SchematicRenderOpsSidecarBuilder.build(schematic, {
            contentHeight: 300
        })
        const operations = metadata.records.map(
            (record) => record.operations[0]
        )
        assert.equal(operations[0].radius, 0)
        assert.equal(operations[1].radius, 7.5)
        assert.equal(operations[1].radiusY, 0.25)

        const paths = document.model.filter(
            (row) => row.type === 'schematic_path'
        )
        assert.deepEqual(paths[0].points, [
            { x: 30, y: 250 },
            { x: 90, y: 250 },
            { x: 90, y: 230 },
            { x: 30, y: 230 },
            { x: 30, y: 250 }
        ])
        const { points } = paths[1]
        assert.deepEqual(points[0], { x: 82.5, y: 250 })
        assert.deepEqual(points[8], { x: 90, y: 249.75 })
        assert.deepEqual(points[9], { x: 90, y: 230.25 })
        assert.deepEqual(points.at(-1), points[0])
    })
}

test('rounded rectangles clamp each axis and preserve single-radius records and defaults', () => {
    const { roundedRectangles } = Records.schematic(
        Records.recordText([
            BOX + '|CornerXRadius=90|CornerYRadius=90',
            BOX + '|CornerXRadius=5|CornerYRadius=0',
            BOX + '|CornerXRadius=0',
            BOX + '|CornerYRadius=3',
            BOX + '|CornerRadius=20',
            BOX + '|Radius=5',
            BOX + '|CornerRadius.X=8|CornerRadius.Y=2',
            BOX + '|CornerRadius.X=3',
            BOX
        ])
    )
    assert.deepEqual(
        roundedRectangles.map(({ radius, radiusY }) => [
            radius,
            radiusY ?? radius
        ]),
        [
            [30, 10],
            [5, 0],
            [0, 0],
            [3, 3],
            [10, 10],
            [5, 5],
            [8, 2],
            [3, 3],
            [4, 4]
        ]
    )
})
