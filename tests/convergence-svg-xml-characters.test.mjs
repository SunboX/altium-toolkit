// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SvgXmlCharacters } from '../src/convergence/SvgXmlCharacters.mjs'

const LAST_CODE_UNIT = 0xffff

/**
 * Tells whether XML 1.0 can hold a character.
 * @param {number} code Code point.
 * @returns {boolean}
 */
function isAllowed(code) {
    return (
        [0x9, 0xa, 0xd].includes(code) ||
        (code >= 0x20 && code <= 0xd7ff) ||
        (code >= 0xe000 && code <= 0xfffd) ||
        code >= 0x10000
    )
}

test('every single character is kept or removed as XML asks for', () => {
    const wrong = []
    for (let code = 0; code <= LAST_CODE_UNIT; code += 1) {
        const text = 'a' + String.fromCharCode(code) + 'b'
        const expected = isAllowed(code) ? text : 'ab'
        if (SvgXmlCharacters.clean(text) !== expected) wrong.push(code)
    }

    assert.deepEqual(wrong, [])
})

test('pairs of surrogates stay, halves of them do not', () => {
    for (const [text, cleaned] of [
        ['\ud83d\ude00', '\ud83d\ude00'],
        ['\ud800\udc00 \udbff\udfff', '\ud800\udc00 \udbff\udfff'],
        ['\ud83d', ''],
        ['\ude00\ud83d', ''],
        ['\ud83d\ud83d\ude00\ude00', '\ud83d\ude00'],
        ['a\ud83d\ude00\u0001b\ud83d', 'a\ud83d\ude00b']
    ]) {
        assert.equal(SvgXmlCharacters.clean(text), cleaned)
    }
})

test('all of the forbidden characters of a long text are removed', () => {
    const plain = '<path d="M 0 0"/>\t\r\n Ω \u0085 '.repeat(2000)

    assert.equal(SvgXmlCharacters.clean(plain), plain)
    assert.equal(
        SvgXmlCharacters.clean(
            `\u0000${plain}\u000b\ufffe${plain}\u0006${plain}\udc00`
        ),
        plain + plain + plain
    )
})
