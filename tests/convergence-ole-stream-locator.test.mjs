// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumOleStreamLocator } from '../src/convergence/AltiumOleStreamLocator.mjs'
import { OleCompoundDocument } from '../src/core/ole/OleCompoundDocument.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { ScatteredOleTestFactory } from './core/ScatteredOleTestFactory.mjs'

/**
 * Builds fake stream bytes that differ from byte to byte and from stream to
 * stream.
 * @param {number} length Number of bytes.
 * @param {number} seed First value.
 * @returns {Uint8Array}
 */
function pattern(length, seed) {
    return Uint8Array.from(
        { length },
        (_, index) => (seed + index * 7 + (index >> 8)) & 0xff
    )
}

/**
 * Reads the bytes that file ranges hold.
 * @param {ArrayBuffer} buffer Compound document bytes.
 * @param {number[]} ranges File ranges as offsets followed by lengths.
 * @returns {Uint8Array}
 */
function bytesAt(buffer, ranges) {
    const source = new Uint8Array(buffer)
    const chunks = []

    for (let index = 0; index < ranges.length; index += 2) {
        chunks.push(
            ...source.subarray(ranges[index], ranges[index] + ranges[index + 1])
        )
    }

    return Uint8Array.from(chunks)
}

/**
 * Fake streams of every kind a schematic container holds: short and long
 * ones, an empty one, one that ends on a sector boundary and one inside a
 * storage.
 */
const STREAMS = [
    ['FileHeader', pattern(9000, 3)],
    ['Storage', pattern(150, 40)],
    ['Additional', pattern(4096, 90)],
    ['Blank', new Uint8Array(0)],
    ['Unit/Data', pattern(700, 120)],
    ['Unit/Extra', pattern(64, 200)]
]

/**
 * Verifies the located ranges hold exactly the bytes the historical reader
 * returns when short streams share small sectors and no chain lies in file
 * order.
 */
test('stream locator finds every stream of a scattered container where the reader reads it', () => {
    const buffer = ScatteredOleTestFactory.write(STREAMS)
    const reader = OleCompoundDocument.fromArrayBuffer(buffer)
    const located = AltiumOleStreamLocator.locate(buffer)

    assert.deepEqual(
        [...located.keys()].sort(),
        STREAMS.map(([path]) => path).sort()
    )
    assert.deepEqual(reader.listStreams(), [...located.keys()].sort())

    for (const [path, bytes] of STREAMS) {
        assert.deepEqual(reader.getStream(path), bytes, path)
        assert.deepEqual(bytesAt(buffer, located.get(path)), bytes, path)
    }

    // The layout is the point of this container: the long stream lies in
    // more than one piece, and a short stream lies outside whole sectors.
    assert.ok(located.get('FileHeader').length > 2)
    assert.ok(located.get('Storage').length > 2)
    assert.deepEqual(located.get('Blank'), [])
})

/**
 * Verifies the locator agrees with the historical reader on the compact
 * containers of the repository writer, which keep every stream in whole
 * sectors.
 */
test('stream locator finds every stream of a compact container where the reader reads it', () => {
    const bytes = OleCompoundDocumentWriter.write({ streams: new Map(STREAMS) })
    const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
    )
    const reader = OleCompoundDocument.fromArrayBuffer(buffer)
    const located = AltiumOleStreamLocator.locate(buffer)

    assert.deepEqual(reader.listStreams(), [...located.keys()].sort())

    for (const path of reader.listStreams()) {
        assert.deepEqual(
            bytesAt(buffer, located.get(path)),
            reader.getStream(path),
            path
        )
    }
})

/**
 * Verifies a container that does not describe its streams consistently has
 * no located streams at all, so nothing is ever written into it.
 */
test('stream locator declines a container whose tables do not fit the file', () => {
    const buffer = ScatteredOleTestFactory.write(STREAMS)
    const cut = buffer.slice(0, buffer.byteLength - 100)
    const looped = buffer.slice(0)
    const view = new DataView(looped)
    // The first sector of the allocation table follows the last data sector.
    const table = 512 + view.getInt32(76, true) * 512

    // Sector zero opens the directory chain; naming itself as its successor
    // makes the chain run in a circle.
    view.setInt32(table, 0, true)

    assert.equal(AltiumOleStreamLocator.locate(cut), null)
    assert.equal(AltiumOleStreamLocator.locate(looped), null)
    assert.equal(AltiumOleStreamLocator.locate(new ArrayBuffer(16)), null)
})
