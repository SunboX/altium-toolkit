// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbSvgUtils } from '../../src/ui/PcbSvgUtils.mjs'
import { SchematicSvgUtils } from '../../src/ui/SchematicSvgUtils.mjs'

// Values that callers hand over although they are no plain numbers.
const OTHER_VALUES = [
    '12',
    '12.50',
    ' 3.1 ',
    '1e3',
    '0x10',
    '',
    'none',
    null,
    undefined,
    true,
    false,
    [],
    [3],
    [1, 2],
    {}
]

/**
 * Lists numbers of every size, with the places where rounding changes.
 * @returns {number[]}
 */
function numbers() {
    const values = [
        0,
        -0,
        2 ** 53,
        2 ** 60,
        -(2 ** 64),
        1e21,
        5e-324,
        Number.MAX_VALUE,
        Number.NaN,
        Infinity,
        -Infinity
    ]
    for (let cents = -1000; cents <= 1000; cents += 1) {
        values.push(cents / 100, cents / 1000, cents / 7)
    }
    for (let exponent = -6; exponent <= 12; exponent += 1) {
        for (const digits of [1, 1.005, 4.995, 9.994999, 9.995, 3.14159]) {
            values.push(digits * 10 ** exponent, -digits * 10 ** exponent)
        }
    }

    return values
}

test('PcbSvgUtils formats numbers with two decimals or none', () => {
    for (const [value, text] of [
        [12, '12'],
        [-7, '-7'],
        [12.5, '12.50'],
        [12.004, '12'],
        [0.996, '1'],
        [-0, '0'],
        ['3.14159', '3.14'],
        [undefined, 'NaN']
    ]) {
        assert.equal(PcbSvgUtils.formatNumber(value), text)
    }
})

/**
 * Verifies a board states its numbers as before, when the schematic helpers
 * wrote them.
 */
test('PcbSvgUtils formats every value like the schematic helpers', () => {
    for (const value of [...numbers(), ...OTHER_VALUES]) {
        assert.equal(
            PcbSvgUtils.formatNumber(value),
            SchematicSvgUtils.formatNumber(value),
            `${typeof value} ${String(value)}`
        )
    }
})

test('PcbSvgUtils escapes every value like the schematic helpers', () => {
    assert.equal(
        PcbSvgUtils.escapeHtml('A&B <1> "$1" \'x\''),
        "A&amp;B &lt;1&gt; &quot;$1&quot; 'x'"
    )
    for (const value of [
        'plain',
        '&',
        '<',
        '>',
        '"',
        '&amp;',
        '&&<<>>""',
        'Ω "Ω"',
        '\u0000&\ud83d',
        ...numbers().slice(0, 40),
        ...OTHER_VALUES
    ]) {
        assert.equal(
            PcbSvgUtils.escapeHtml(value),
            SchematicSvgUtils.escapeHtml(value)
        )
    }
})

test('PcbSvgUtils leaves out attributes without a value', () => {
    assert.equal(
        PcbSvgUtils.attributes({
            'data-text': 'A "B"',
            'data-empty': '',
            'data-zero': 0,
            'data-no': false,
            'data-null': null,
            'data-missing': undefined,
            'data-list': ['A', '<B>'],
            'data-empty-list': []
        }),
        ' data-text="A &quot;B&quot;" data-zero="0" data-no="false"' +
            ' data-list="A,&lt;B&gt;"'
    )
    for (const nothing of [{}, null, undefined]) {
        assert.equal(PcbSvgUtils.attributes(nothing), '')
    }
})
