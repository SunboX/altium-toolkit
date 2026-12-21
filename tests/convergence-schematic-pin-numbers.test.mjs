// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory

/**
 * Reads the pins of one fake part with the given numbers.
 * @param {string[]} numbers Pin numbers.
 * @param {(record: string) => string} [change] Change of every pin record.
 * @returns {Record<string, any>[]} Source ports.
 */
function ports(numbers, change = (record) => record) {
    return Records.parse(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60),
            ...numbers.map((number, index) =>
                change(Records.pin(1, number, 60, 100 + 20 * index))
            )
        ])
    ).model.filter((row) => row.type === 'source_port')
}

/**
 * Verifies every pin states its number: a plain one as `pin_number`, any
 * other one as a hint.
 */
test('pins state numbers that are not numeric as hints', () => {
    assert.deepEqual(
        ports(['1', 'A1', '01', '1E2', '12']).map((row) => [
            row.pin_number,
            row.port_hints
        ]),
        [
            [1, undefined],
            [undefined, ['A1']],
            [undefined, ['01']],
            [undefined, ['1E2']],
            [12, undefined]
        ]
    )
})

/**
 * Verifies the name of a pin never passes for its number.
 */
test('pins without a number state none', () => {
    const [port] = ports(['7'], (record) =>
        record
            .replace(/\|Designator=[^|]*/iu, '')
            .replace(/\|Name=[^|]*/iu, '|Name=3')
    )

    assert.equal(port.name, '3')
    assert.equal('pin_number' in port, false)
    assert.equal('port_hints' in port, false)
})
