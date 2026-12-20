// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { GitLfsPointer } from '../src/convergence/GitLfsPointer.mjs'

const OBJECT_ID = '0f1e2d3c4b5a6978'.repeat(4)
const VERSION = 'version https://git-lfs.github.com/spec/v1\n'
const OID = 'oid sha256:' + OBJECT_ID + '\n'
const SIZE = 'size 2048\n'

/**
 * Encodes text as the bytes of a file.
 * @param {string} text File text.
 * @returns {Uint8Array} File bytes.
 */
function bytes(text) {
    return new TextEncoder().encode(text)
}

test('Git LFS pointers name their object and size', () => {
    const expected = { oid: 'sha256:' + OBJECT_ID, size: 2048 }

    assert.deepEqual(GitLfsPointer.parse(bytes(VERSION + OID + SIZE)), expected)
    assert.deepEqual(
        GitLfsPointer.parse(bytes(VERSION + OID + SIZE).buffer),
        expected
    )
    assert.deepEqual(
        GitLfsPointer.parse(
            bytes((VERSION + OID + SIZE).replaceAll('\n', '\r\n'))
        ),
        expected
    )
    assert.deepEqual(
        GitLfsPointer.parse(
            bytes(
                'version https://hawser.github.com/spec/v1\n' +
                    OID +
                    SIZE +
                    'ext-0-sample sha256:' +
                    OBJECT_ID +
                    '\n'
            )
        ),
        expected
    )
})

test('other text is no Git LFS pointer', () => {
    const cases = {
        empty: '',
        'other version':
            'version https://example.invalid/spec/v1\n' + OID + SIZE,
        'version not first': OID + VERSION + SIZE,
        'missing object id': VERSION + SIZE,
        'short object id': VERSION + 'oid sha256:abc\n' + SIZE,
        'other hash': VERSION + 'oid md5:' + OBJECT_ID + '\n' + SIZE,
        'missing size': VERSION + OID,
        'signed size': VERSION + OID + 'size -1\n',
        'padded size': VERSION + OID + 'size 02048\n',
        'repeated key': VERSION + OID + OID + SIZE,
        'no final line end': VERSION + OID + 'size 2048',
        'two spaces':
            'version  https://git-lfs.github.com/spec/v1\n' + OID + SIZE,
        'free text': 'Example notes\nwith two lines\n'
    }
    for (const [label, text] of Object.entries(cases)) {
        assert.equal(GitLfsPointer.parse(bytes(text)), null, label)
    }
})

test('large or binary files are no Git LFS pointer', () => {
    const padded = VERSION + OID + SIZE + 'x-note ' + 'a'.repeat(1024) + '\n'
    const binary = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a])

    assert.equal(GitLfsPointer.parse(bytes(padded)), null)
    assert.equal(GitLfsPointer.parse(binary), null)
    assert.equal(GitLfsPointer.parse(null), null)
    assert.equal(GitLfsPointer.parse('version text'), null)
})
