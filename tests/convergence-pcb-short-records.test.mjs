// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { NativeStreamInventoryBuilder } from '../src/core/altium/NativeStreamInventoryBuilder.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { Parser } from '../src/parser.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const VIA = 3
const TRACK = 4
const FILL = 6
const BODY = 12
const TOP = 1
const BOTTOM = 32
const MULTI_LAYER = 74
const NOTHING = 0xffff
const LONG_VIA = 321
const SHORT_VIA = 203
const LONG_FILL = 50
const SHORT_FILLS = [42, 46]

/**
 * Encodes a number of four bytes.
 * @param {number} value Number.
 * @returns {Buffer}
 */
function uint32(value) {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32LE(value)

    return bytes
}

/**
 * Puts the type and the length of a record in front of it.
 * @param {number} type Type of the record.
 * @param {Buffer} block Block of the record.
 * @returns {Buffer}
 */
function framed(type, block) {
    return Buffer.concat([Buffer.from([type]), uint32(block.length), block])
}

/**
 * Creates a block with the head that all drawn objects share.
 * @param {number} layer Layer number.
 * @param {number} net Index of the net.
 * @param {number[]} lengths Lengths in mil behind the head.
 * @returns {Buffer} Block with room for the fields of all versions.
 */
function block(layer, net, lengths) {
    const bytes = Buffer.alloc(LONG_VIA)
    bytes[0] = layer
    bytes[1] = 4
    bytes.writeUInt16LE(net, 3)
    bytes.fill(0xff, 5, 13)
    lengths.forEach((value, index) =>
        bytes.writeInt32LE(value * 10000, 13 + index * 4)
    )

    return bytes
}

/**
 * Encodes a via.
 * @param {number} size Number of bytes that its version of the format holds.
 * @param {{ x?: number, net?: number, diameter?: number, hole?: number, first?: number, last?: number }} [options] Properties in mil.
 * @returns {Buffer}
 */
function via(
    size,
    {
        x = 100,
        net = 0,
        diameter = 30,
        hole = 14,
        first = TOP,
        last = BOTTOM
    } = {}
) {
    const bytes = block(MULTI_LAYER, net, [x, 200, diameter, hole])
    bytes[29] = first
    bytes[30] = last
    bytes.writeInt32LE(diameter * 10000, 75)
    bytes.writeInt32LE(diameter * 10000, 75 + 31 * 4)

    return framed(VIA, bytes.subarray(0, size))
}

/**
 * Encodes a fill.
 * @param {number} size Number of bytes that its version of the format holds.
 * @param {number} [layer] Layer number.
 * @returns {Buffer}
 */
function fill(size, layer = TOP) {
    const bytes = block(layer, NOTHING, [10, 20, 60, 90])
    bytes.writeUInt32LE(layer === BOTTOM ? 0x0100ffff : 0x01000000 + layer, 42)

    return framed(FILL, bytes.subarray(0, size))
}

/**
 * Parses a file made of streams.
 * @param {string} suffix Suffix of the file name.
 * @param {[string, Buffer][]} streams Streams by their names.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[] }}
 */
function parse(suffix, streams) {
    const file = OleCompoundDocumentWriter.write({ streams })
    const { extensions, model } = Parser.parse(
        {
            fileName: 'neutral.' + suffix,
            data: file.buffer.slice(
                file.byteOffset,
                file.byteOffset + file.byteLength
            )
        },
        { extensions: 'full' }
    )

    return {
        native: extensions.altium.native,
        rows: (type) => model.filter((row) => row.type === type)
    }
}

/**
 * Parses a board with two nets.
 * @param {{ vias?: Buffer[], fills?: Buffer[], viaCount?: number, streams?: [string, Buffer][] }} content Records, and the number of vias that the header states.
 * @returns {ReturnType<typeof parse>}
 */
function board({
    vias = [],
    fills = [],
    viaCount = vias.length,
    streams = []
}) {
    return parse('PcbDoc', [
        ['Board6/Data', FakePcbBoard.fields({ RECORD: 'Board' })],
        [
            'Nets6/Data',
            Buffer.concat(
                ['ALPHA', 'BETA'].map((name) =>
                    FakePcbBoard.fields({
                        SELECTION: 'FALSE',
                        LAYER: 'TOP',
                        LOCKED: 'FALSE',
                        NAME: name
                    })
                )
            )
        ],
        ['Components6/Data', FakePcbBoard.component('U1')],
        ['Pads6/Header', uint32(1)],
        ['Pads6/Data', FakePcbBoard.pad('1')],
        ['Vias6/Header', uint32(viaCount)],
        ['Vias6/Data', Buffer.concat(vias)],
        ['Fills6/Header', uint32(fills.length)],
        ['Fills6/Data', Buffer.concat(fills)],
        ...streams
    ])
}

/**
 * Parses a library with one footprint.
 * @param {Buffer[]} records Records of the footprint.
 * @param {number} [count] Number of records that the header states.
 * @returns {{ footprint: Record<string, any>, native: Record<string, any>, streams: [string, Buffer][] }}
 */
function library(records, count = records.length) {
    const name = Buffer.from('\x03BOX')
    const title = Buffer.concat([uint32(name.length), name])
    const streams = [
        ['Library/Header', uint32(1)],
        [
            'Library/Data',
            Buffer.concat([
                FakePcbBoard.fields({ KIND: 'Protel_Advanced_PCB_Library' }),
                uint32(1),
                title
            ])
        ],
        ['BOX/Header', uint32(count)],
        ['BOX/Data', Buffer.concat([title, ...records])]
    ]
    const { native } = parse('PcbLib', streams)

    return { footprint: native.pcbLibrary.footprints[0], native, streams }
}

/**
 * Returns the bytes of the listed records of one type.
 * @param {Record<string, any>[]} rows Listed records.
 * @param {string} type Type name.
 * @returns {Buffer[]}
 */
function sources(rows, type) {
    return rows
        .filter((row) => row.type === type)
        .map((row) => Buffer.from(row.rawBase64, 'base64'))
}

test('vias of an earlier version are read with place, size, layers, and net', () => {
    const properties = [
        {},
        { x: 300, net: 1, diameter: 40, hole: 20 },
        { x: 500, net: NOTHING, first: 2, last: 5 }
    ]
    const short = board({ vias: properties.map((row) => via(SHORT_VIA, row)) })
    const long = board({ vias: properties.map((row) => via(LONG_VIA, row)) })

    assert.equal(short.native.pcb.vias.length, 3)
    assert.deepEqual(short.native.pcb.vias, long.native.pcb.vias)
    assert.deepEqual(short.rows('pcb_via'), long.rows('pcb_via'))

    const [first, second, third] = short.native.pcb.vias
    assert.equal(first.netName, 'ALPHA')
    assert.equal(second.netName, 'BETA')
    assert.equal(second.diameter, 40)
    assert.equal(second.holeDiameter, 20)
    assert.deepEqual([third.layerStartId, third.layerEndId], [2, 5])
    assert.equal(third.netIndex, undefined)
    assert.deepEqual(
        first.diameterByLayer.map((entry) => entry.layerNumber),
        [1, 32]
    )

    const row = short.rows('pcb_via')[1]
    const net = short
        .rows('source_net')
        .find((candidate) => candidate.source_net_id === row.source_net_id)
    assert.equal(net.name, 'BETA')
    assert.ok(Math.abs(row.outer_diameter - 1.016) < 1e-9)
    assert.ok(Math.abs(row.hole_diameter - 0.508) < 1e-9)
})

test('one short via takes no other via with it', () => {
    // Together these records are as long as the same number of records
    // without frames, which must not be taken for the older fixed layout.
    const sizes = [325, 325, 325, SHORT_VIA, ...Array(40).fill(325)]
    const { native } = board({
        vias: sizes.map((size, index) => via(size, { x: 100 + index * 50 }))
    })

    assert.deepEqual(
        native.pcb.vias.map(({ x }) => x),
        sizes.map((_, index) => 100 + index * 50)
    )
    assert.equal(sources(native.pcb.rawRecords, 'via').length, sizes.length)
})

test('a via that ends behind its layers is read without a stack', () => {
    const { native } = board({ vias: [via(31, { net: 1 })] })
    const [only] = native.pcb.vias

    assert.equal(only.diameter, 30)
    assert.equal(only.layerEndId, BOTTOM)
    assert.equal(only.netName, 'BETA')
    assert.equal(only.diameterByLayer, undefined)
})

test('fills of earlier versions equal those of the current one', () => {
    const long = board({ fills: [fill(LONG_FILL), fill(LONG_FILL, BOTTOM)] })

    assert.equal(long.native.pcb.fills.length, 2)
    for (const size of SHORT_FILLS) {
        const short = board({ fills: [fill(size), fill(size, BOTTOM)] })

        assert.deepEqual(short.native.pcb.fills, long.native.pcb.fills)
    }
})

test('records are listed with the bytes of the file', () => {
    const vias = [via(SHORT_VIA), via(LONG_VIA, { x: 300 })]
    const fills = [fill(42)]
    const { native } = board({ vias, fills })
    const { rawRecords } = native.pcb
    const rows = rawRecords.filter((row) => row.type === 'via')

    assert.deepEqual(sources(rawRecords, 'via'), vias)
    assert.deepEqual(sources(rawRecords, 'fill'), fills)
    assert.deepEqual(
        rows.map((row) => [row.offset, row.byteLength, row.payloadByteLength]),
        [
            [0, SHORT_VIA + 5, SHORT_VIA],
            [SHORT_VIA + 5, LONG_VIA + 5, LONG_VIA]
        ]
    )
    assert.ok(rows.every((row) => row.parsed))
    assert.deepEqual(
        [...new Set(rawRecords.map((row) => row.type))],
        ['via', 'fill', 'pad']
    )
})

test('mask openings reach the fills of an earlier version', () => {
    const { native } = board({
        fills: [fill(42)],
        streams: [
            ['ExtendedPrimitiveInformation/Header', uint32(1)],
            [
                'ExtendedPrimitiveInformation/Data',
                FakePcbBoard.fields({
                    PRIMITIVEINDEX: 0,
                    PRIMITIVEOBJECTID: FILL,
                    TYPE: 'Mask',
                    SOLDERMASKEXPANSIONMODE: 2
                })
            ]
        ]
    })

    assert.ok(native.pcb.fills[0].extendedPrimitiveInformation)
})

test('streams that do not consist of whole vias yield none', () => {
    const cut = via(SHORT_VIA).subarray(0, -1)

    assert.deepEqual(board({ vias: [cut] }).native.pcb.vias, [])
    assert.deepEqual(board({ vias: [via(30)] }).native.pcb.vias, [])
    assert.deepEqual(
        board({ vias: [via(SHORT_VIA)], viaCount: 2 }).native.pcb.vias,
        []
    )
})

test('a footprint keeps what follows its short records', () => {
    const line = block(TOP, NOTHING, [0, 0, 50, 0, 10]).subarray(0, 49)
    const rest = [framed(TRACK, line), framed(BODY, Buffer.from('BODY'))]
    const short = library([
        framed(TRACK, line),
        fill(42),
        via(SHORT_VIA),
        ...rest
    ])
    const long = library([
        framed(TRACK, line),
        fill(LONG_FILL),
        via(LONG_VIA),
        ...rest
    ])

    for (const kind of ['tracks', 'fills', 'vias']) {
        assert.equal(short.footprint[kind].length, kind === 'tracks' ? 2 : 1)
        assert.deepEqual(short.footprint[kind], long.footprint[kind])
    }
})

test('a library lists records and streams as the file holds them', () => {
    const line = block(TOP, NOTHING, [0, 0, 50, 0, 10]).subarray(0, 49)
    const records = [fill(46), framed(TRACK, line), via(SHORT_VIA)]
    const { footprint, native, streams } = library(records)
    let offset = 8

    assert.equal(footprint.rawRecords.length, records.length)
    for (const [index, row] of footprint.rawRecords.entries()) {
        assert.equal(row.offset, offset)
        assert.equal(row.byteLength, records[index].length)
        assert.deepEqual(Buffer.from(row.rawBase64, 'base64'), records[index])
        offset += records[index].length
    }

    const lengths = (inventory) =>
        inventory.streams.map((row) => [row.sourceStream, row.checksum])
    assert.deepEqual(
        lengths(native.pcbLibrary.nativeStreams),
        lengths(NativeStreamInventoryBuilder.buildFromStreams(new Map(streams)))
    )
})

test('a footprint whose number of records does not fit stays as it is', () => {
    const { footprint } = library([via(SHORT_VIA)], 2)

    assert.deepEqual(footprint.vias, [])
})
