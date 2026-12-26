// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbObjectMarks } from '../../src/ui/PcbObjectMarks.mjs'

test('PcbObjectMarks tells no part from the first part', () => {
    const sides = PcbObjectMarks.componentSides({
        components: [
            { componentIndex: 0, layer: 'TOP' },
            { componentIndex: 1, layer: ' Bottom Layer ' },
            { componentIndex: 2, layer: 'BOT' },
            { componentIndex: 3 },
            { layer: 'BOTTOM' }
        ]
    })
    const side = (componentIndex) =>
        PcbObjectMarks.componentSide({ componentIndex }, sides)

    assert.deepEqual([0, 1, 2, 3].map(side), ['top', 'bottom', 'bottom', 'top'])
    assert.equal(side('1'), 'bottom')
    for (const none of [null, undefined, '', 0.5, 'x', 4]) {
        assert.equal(side(none), undefined, String(none))
    }
    assert.equal(PcbObjectMarks.componentSide(null, sides), undefined)
    assert.equal(PcbObjectMarks.componentSide({ componentIndex: 0 }), undefined)
})

test('PcbObjectMarks takes the sides of parts that a side leaves out', () => {
    const componentSides = new Map([[4, 'bottom']])

    assert.equal(
        PcbObjectMarks.componentSides({ components: [], componentSides }),
        componentSides
    )
    assert.equal(PcbObjectMarks.componentSides(null).size, 0)
})
