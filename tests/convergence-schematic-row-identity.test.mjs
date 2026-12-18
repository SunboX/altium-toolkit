// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicRowIdentity } from '../src/convergence/AltiumSchematicRowIdentity.mjs'

/**
 * Builds one fake ownership row.
 * @param {number} recordIndex Record index of the row.
 * @param {number} [indexInSheet] Stored `IndexInSheet` value; none stores none.
 * @returns {{ recordIndex: number, indexInSheet?: number }}
 */
function row(recordIndex, indexInSheet) {
    return {
        recordIndex,
        ...(indexInSheet === undefined ? {} : { indexInSheet })
    }
}

/**
 * Lists the number that identifies every row of one namespace.
 * @param {{ recordIndex: number }[]} rows Fake ownership rows.
 * @returns {[number, number][]} Record index and identifying number, by record index.
 */
function numbers(rows) {
    return [...AltiumSchematicRowIdentity.numbers(rows)]
}

/**
 * Verifies a record that stores no drawing order, or a negative value in its
 * place, is identified by its record index, and a drawing order of zero or
 * above identifies the record that carries it.
 */
test('row identity names a record without drawing order by its record index', () => {
    assert.deepEqual(numbers([row(2), row(3, -1), row(4, -7), row(5, 0)]), [
        [2, 2],
        [3, 3],
        [4, 4],
        [5, 0]
    ])
})

/**
 * Verifies a drawing order identifies the first record that carries it in
 * serialization order, whatever the order of the rows, and every later
 * record with that drawing order is identified by its record index.
 */
test('row identity keeps a drawing order on the first record that carries it', () => {
    assert.deepEqual(numbers([row(9, 40), row(3, 40), row(6, 40), row(7, 1)]), [
        [3, 40],
        [6, 6],
        [7, 1],
        [9, 9]
    ])
})

/**
 * Verifies a record whose drawing order is the record index that identifies
 * another record gives way to its own record index, and so does every record
 * whose drawing order that record index is in turn. A drawing order no
 * record index claims stays.
 */
test('row identity gives one number to one record only', () => {
    assert.deepEqual(numbers([row(2), row(8, 2)]), [
        [2, 2],
        [8, 8]
    ])
    assert.deepEqual(
        numbers([row(2, -1), row(5, 2), row(9, 5), row(11, 7), row(12, 9)]),
        [
            [2, 2],
            [5, 5],
            [9, 9],
            [11, 7],
            [12, 12]
        ]
    )
    // The second record with drawing order six is record six itself, so
    // the first one cannot keep that number either.
    assert.deepEqual(numbers([row(3, 6), row(6, 6)]), [
        [3, 3],
        [6, 6]
    ])
})

/**
 * Verifies records that their drawing order or record index tells apart
 * already keep those numbers.
 */
test('row identity keeps the numbers of records that are told apart', () => {
    assert.deepEqual(numbers([row(2, 10), row(3), row(4, 11), row(5, 0)]), [
        [2, 10],
        [3, 3],
        [4, 11],
        [5, 0]
    ])
    assert.deepEqual(numbers([]), [])
})

/**
 * Verifies the drawing order is read from the row or else from its fields
 * under any spelling of the field name, as the historical parsers read it.
 */
test('row identity reads the drawing order under any field spelling', () => {
    assert.equal(AltiumSchematicRowIdentity.storedOrder(row(2, -1)), -1)
    assert.equal(AltiumSchematicRowIdentity.drawingOrder(row(2, -1)), null)
    assert.equal(
        AltiumSchematicRowIdentity.storedOrder({
            recordIndex: 2,
            fields: { INDEXINSHEET: '4' }
        }),
        4
    )
    assert.equal(
        AltiumSchematicRowIdentity.drawingOrder({
            recordIndex: 2,
            fields: { IndexInSheet: '-1' }
        }),
        null
    )
    assert.equal(
        AltiumSchematicRowIdentity.storedOrder({ recordIndex: 2, fields: {} }),
        null
    )
    assert.deepEqual(
        numbers([
            { recordIndex: 2, fields: { INDEXINSHEET: '7' } },
            { recordIndex: 3, fields: { IndexInSheet: '7' } }
        ]),
        [
            [2, 7],
            [3, 3]
        ]
    )
})
