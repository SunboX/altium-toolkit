// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonDistinctIds } from '../../src/core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonSchematicRowIdentity } from '../../src/core/circuit-json/CircuitJsonSchematicRowIdentity.mjs'

/**
 * Verifies an id stays with the first element that asks for it, also where
 * the ordinal of an earlier element would form the same id.
 */
test('distinct ids keep every id that one element asks for', () => {
    assert.deepEqual(
        CircuitJsonDistinctIds.assign([['a'], ['b'], ['a'], ['a_2'], ['a']]),
        ['a', 'b', 'a_3', 'a_2', 'a_4']
    )
    assert.deepEqual(CircuitJsonDistinctIds.assign([]), [])
})

/**
 * Verifies a later element takes a further id of its own before it falls
 * back to an ordinal, and never an id that is in use elsewhere.
 */
test('distinct ids prefer a further id over an ordinal', () => {
    assert.deepEqual(
        CircuitJsonDistinctIds.assign([
            ['a', 'a_x'],
            ['a', 'a_y'],
            ['a', 'a_y'],
            ['a']
        ]),
        ['a', 'a_y', 'a_y_2', 'a_2']
    )
    assert.deepEqual(
        CircuitJsonDistinctIds.assign([['a', 'a_x'], ['b']], ['a', 'a_x']),
        ['a_x_2', 'b']
    )
})

/**
 * Verifies the projection of a model replaces only the later schematic rows
 * of a shared id and returns every other row as it is.
 */
test('distinct ids replace only the later row of a shared id', () => {
    const model = [
        { type: 'schematic_line', schematic_line_id: 'one', x1: 1 },
        { type: 'schematic_text', schematic_text_id: 'one' },
        { type: 'schematic_line', schematic_line_id: 'one', x1: 2 },
        { type: 'source_trace', source_trace_id: 'one' },
        { type: 'source_trace', source_trace_id: 'one' },
        { type: 'schematic_line' }
    ]
    const projected = CircuitJsonDistinctIds.project(model)

    assert.deepEqual(projected[2], {
        type: 'schematic_line',
        schematic_line_id: 'one_2',
        x1: 2
    })
    for (const position of [0, 1, 3, 4, 5]) {
        assert.equal(projected[position], model[position])
    }
    assert.equal(model[2].schematic_line_id, 'one')
})

/**
 * Verifies what names a drawn row: its own identity first, then its drawing
 * order within its owner, and its name where it takes no part in the order.
 */
test('drawn rows are named by their owner and their place in it', () => {
    const cases = [
        [{ uniqueId: 'ABC', ownerIndex: '4', renderOrder: 7 }, ['ABC']],
        [{ renderOrder: 7 }, [7]],
        [{ renderOrder: 0 }, [0]],
        [{}, [3]],
        [{ ownerIndex: '4', renderOrder: 7 }, ['owner', '4', 7]],
        [{ ownerIndex: '4', renderOrder: 0 }, ['owner', '4', 0]],
        [{ ownerIndex: '', renderOrder: 7 }, [7]],
        [
            { ownerIndex: '4', renderOrder: -1, name: 'Comment' },
            ['owner', '4', 'Comment']
        ],
        [
            { ownerIndex: '4', renderOrder: -1, recordType: '33' },
            ['owner', '4', 'record', '33']
        ],
        [{ ownerIndex: '4', renderOrder: -1 }, ['owner', '4', 3]]
    ]

    for (const [row, parts] of cases) {
        assert.deepEqual(
            CircuitJsonSchematicRowIdentity.withinSheet(row, 3),
            parts
        )
    }
    assert.deepEqual(
        CircuitJsonSchematicRowIdentity.withinOwner(
            { ownerIndex: '4', renderOrder: 7 },
            3
        ),
        [7]
    )
})
