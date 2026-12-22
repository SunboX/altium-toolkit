// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbPadNames } from '../src/convergence/AltiumPcbPadNames.mjs'
import { AltiumPcbPadProjection } from '../src/convergence/AltiumPcbPadProjection.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { Parser } from '../src/parser.mjs'

const NOTHING = 0xffff
const TOP = 1
const BOTTOM = 32
const MULTI_LAYER = 74

/**
 * Puts the length of a block in front of it.
 * @param {Buffer} block Block bytes.
 * @returns {Buffer}
 */
function framed(block) {
    const length = Buffer.alloc(4)
    length.writeUInt32LE(block.length)

    return Buffer.concat([length, block])
}

/**
 * Encodes a text as a block that starts with the length of the text.
 * @param {string | Buffer} text Text or its bytes.
 * @returns {Buffer}
 */
function textBlock(text) {
    const bytes = Buffer.from(text)

    return framed(Buffer.concat([Buffer.from([bytes.length]), bytes]))
}

/**
 * Encodes the record of one fake component.
 * @param {string} designator Component designator.
 * @returns {Buffer}
 */
function component(designator) {
    return framed(
        Buffer.from(
            '|LAYER=TOP|X=100mil|Y=100mil|ROTATION=0|PATTERN=BOX' +
                '|SOURCELIBREFERENCE=BOX|SOURCEDESIGNATOR=' +
                designator +
                '\0'
        )
    )
}

/**
 * Encodes the record of one fake pad.
 * @param {string | Buffer | null} name Pad name, or null for a record without one.
 * @param {{ owner?: number, x?: number, layer?: number, hole?: number, plated?: boolean }} [options] Properties of the pad.
 * @returns {Buffer}
 */
function pad(
    name,
    { owner = 0, x = 100, layer = TOP, hole = 0, plated = true } = {}
) {
    const main = Buffer.alloc(61)
    main[0] = layer
    main.writeUInt16LE(NOTHING, 3)
    main.writeUInt16LE(NOTHING, 5)
    main.writeUInt16LE(owner, 7)
    main.writeInt32LE(x * 10000, 13)
    main.writeInt32LE(100 * 10000, 17)
    for (let offset = 21; offset < 45; offset += 4) {
        main.writeInt32LE(40 * 10000, offset)
    }
    main.writeInt32LE(hole * 10000, 45)
    main.fill(2, 49, 52)
    main[60] = Number(plated)

    return Buffer.concat([
        Buffer.from([2]),
        name === null ? framed(Buffer.alloc(0)) : textBlock(name),
        textBlock(''),
        textBlock('|&|0'),
        textBlock(''),
        framed(main),
        framed(Buffer.alloc(0))
    ])
}

/**
 * Encodes the count that a header stream states.
 * @param {number} count Number of records.
 * @returns {Buffer}
 */
function count(count) {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32LE(count)

    return bytes
}

/**
 * Parses a compound document made of fake streams.
 * @param {string} fileName Fake file name.
 * @param {[string, Buffer][]} streams Streams by name.
 * @returns {Record<string, any>} Canonical document with its native model.
 */
function parse(fileName, streams) {
    const file = OleCompoundDocumentWriter.write({ streams })

    return Parser.parse(
        {
            fileName,
            data: file.buffer.slice(
                file.byteOffset,
                file.byteOffset + file.byteLength
            )
        },
        { extensions: 'full' }
    )
}

/**
 * Parses a fake board.
 * @param {string[]} designators Designators of the components.
 * @param {Buffer[]} pads Pad records.
 * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[] }} Native board and canonical rows by type.
 */
function board(designators, pads) {
    const document = parse('neutral-board.PcbDoc', [
        ['Components6/Data', Buffer.concat(designators.map(component))],
        ['Pads6/Header', count(pads.length)],
        ['Pads6/Data', Buffer.concat(pads)]
    ])

    return {
        native: document.extensions.altium.native.pcb,
        rows: (type) => document.model.filter((row) => row.type === type)
    }
}

/**
 * Verifies the names reach the native pads, the pads and holes of the
 * canonical model, and their pins, and start again with every component.
 */
test('pads carry the name that their record states', () => {
    const { native, rows } = board(
        ['U1', 'U2'],
        [
            pad('1'),
            pad('A1', { x: 200 }),
            pad('1', { owner: 1, x: 300 }),
            pad('2', {
                owner: 1,
                x: 400,
                layer: MULTI_LAYER,
                hole: 20
            })
        ]
    )

    assert.deepEqual(
        native.pads.map((row) => row.name),
        ['1', 'A1', '1', '2']
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.port_hints),
        [['1'], ['A1'], ['1']]
    )
    assert.deepEqual(rows('pcb_plated_hole')[0].port_hints, ['2'])
    assert.deepEqual(
        rows('source_port').map((row) => [
            row.name,
            row.port_hints,
            row.pin_number
        ]),
        [
            ['1', ['1'], 1],
            ['A1', ['A1'], undefined],
            ['1', ['1'], 1],
            ['2', ['2'], 2]
        ]
    )
})

/**
 * Verifies a number stays as it is written. Read as a number, `01` and `1E2`
 * would name other pins.
 */
test('only plain numbers become pin numbers', () => {
    const names = ['0', '01', '1E2', '1.5', '-1', '12']
    const { rows } = board(
        ['U1'],
        names.map((name, index) => pad(name, { x: 100 * index }))
    )

    assert.deepEqual(
        rows('source_port').map((row) => [row.port_hints[0], row.pin_number]),
        [
            ['0', 0],
            ['01', undefined],
            ['1E2', undefined],
            ['1.5', undefined],
            ['-1', undefined],
            ['12', 12]
        ]
    )
})

/**
 * Verifies pads of one component that share a name are one pin with a board
 * port for each of them, while the same name on another component is another
 * pin.
 */
test('pads of one part that share a name are one pin', () => {
    const { rows } = board(
        ['U1', 'U2'],
        [pad('EP'), pad('EP', { x: 200 }), pad('EP', { owner: 1, x: 300 })]
    )
    const [first, second] = rows('source_port').map((row) => row.source_port_id)

    assert.equal(rows('source_port').length, 2)
    assert.notEqual(first, second)
    assert.deepEqual(
        rows('pcb_port').map((row) => row.source_port_id),
        [first, first, second]
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.pcb_port_id),
        rows('pcb_port').map((row) => row.pcb_port_id)
    )
    assert.equal(
        new Set(rows('pcb_port').map((row) => row.pcb_port_id)).size,
        3
    )
})

/**
 * Verifies names that lose their difference in an id still name pins of
 * their own.
 */
test('names that differ in their signs are different pins', () => {
    const { rows } = board(
        ['D1'],
        [pad('+'), pad('-', { x: 200 }), pad('a1', { x: 300 }), pad('A1')]
    )

    assert.deepEqual(
        rows('source_port').map((row) => row.name),
        ['+', '-', 'a1', 'A1']
    )
    assert.equal(
        new Set(rows('source_port').map((row) => row.source_port_id)).size,
        4
    )
})

/**
 * Verifies a pad without a name says that it has none, and states neither a
 * running number nor the number of another pad.
 */
test('pads without a name state no number', () => {
    const { native, rows } = board(
        ['U1'],
        [pad('1'), pad('', { x: 200 }), pad(null, { x: 300 })]
    )

    assert.deepEqual(
        native.pads.map((row) => row.name),
        ['1', '', '']
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.port_hints),
        [['1'], [], []]
    )
    assert.deepEqual(
        rows('source_port').map((row) => [
            row.name,
            row.port_hints,
            row.pin_number
        ]),
        [
            ['1', ['1'], 1],
            ['Pad 2', [], undefined],
            ['Pad 3', [], undefined]
        ]
    )
    assert.equal(
        new Set(rows('source_port').map((row) => row.source_port_id)).size,
        3
    )
})

/**
 * Verifies only a pad that is known to have no name says so. One whose record
 * cannot be told says nothing about it.
 */
test('pads whose name is not known do not claim to have none', () => {
    const native = {
        fileName: 'neutral-board.PcbDoc',
        fileType: 'PcbDoc',
        pcb: { pads: [{ layerId: TOP }, { layerId: TOP, name: '' }] }
    }
    const rows = native.pcb.pads.flatMap(() => [
        { type: 'source_port' },
        { type: 'pcb_port', layers: ['top'] },
        { type: 'pcb_smtpad' }
    ])
    const projected = AltiumPcbPadProjection.project(rows, native)

    for (const type of ['source_port', 'pcb_smtpad']) {
        assert.deepEqual(
            projected
                .filter((row) => row.type === type)
                .map((row) => row.port_hints),
            [undefined, []]
        )
    }
})

/**
 * Verifies the side follows from the layer number, which is all that a
 * native pad states about its layer.
 */
test('pads state the side they lie on', () => {
    const { rows } = board(
        ['U1'],
        [
            pad('1'),
            pad('2', { layer: BOTTOM }),
            pad('3', { layer: MULTI_LAYER, hole: 20 })
        ]
    )

    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.layer),
        ['top', 'bottom']
    )
    assert.deepEqual(
        rows('pcb_port').map((row) => row.layers),
        [['top'], ['bottom'], ['top', 'bottom']]
    )
})

/**
 * Verifies pads, holes, and their ports that belong to no component do not
 * join the first one.
 */
test('pads without a component name none', () => {
    const { rows } = board(
        ['U1'],
        [
            pad('1'),
            pad('1', { owner: NOTHING, x: 200 }),
            pad('1', { owner: 7, x: 300 }),
            pad('', {
                owner: NOTHING,
                x: 400,
                layer: MULTI_LAYER,
                hole: 40,
                plated: false
            })
        ]
    )
    const owner = rows('pcb_component')[0]
    const sources = rows('source_port').map((row) => row.source_component_id)
    const owners = (type) => rows(type).map((row) => row.pcb_component_id)

    assert.deepEqual(sources, [
        owner.source_component_id,
        undefined,
        undefined,
        undefined
    ])
    assert.deepEqual(owners('pcb_port'), [
        owner.pcb_component_id,
        undefined,
        undefined,
        undefined
    ])
    assert.deepEqual(owners('pcb_smtpad'), [
        owner.pcb_component_id,
        undefined,
        undefined
    ])
    assert.deepEqual(owners('pcb_hole'), [undefined])
    assert.equal(
        new Set(rows('source_port').map((row) => row.source_port_id)).size,
        4
    )
})

/**
 * Verifies the pads of library footprints carry their names as well, each
 * footprint its own ones.
 */
test('pads of library footprints carry their names', () => {
    const names = ['BOX_A', 'BOX_B']
    const footprint = (name, pads) => [
        [name + '/Header', count(pads.length)],
        [name + '/Data', Buffer.concat([textBlock(name), ...pads])]
    ]
    const document = parse('neutral-library.PcbLib', [
        [
            'Library/Data',
            Buffer.concat([
                framed(Buffer.from('|KIND=LIBRARY\0')),
                count(names.length),
                ...names.map(textBlock)
            ])
        ],
        ...footprint(names[0], [pad('1'), pad('B2', { x: 200 })]),
        ...footprint(names[1], [pad('1'), pad('', { x: 200 })])
    ])

    assert.deepEqual(
        document.extensions.altium.native.pcbLibrary.footprints.map((row) => [
            row.name,
            row.pads.map((entry) => entry.name)
        ]),
        [
            ['BOX_A', ['1', 'B2']],
            ['BOX_B', ['1', '']]
        ]
    )
})

/**
 * Verifies the reader copes with damaged records, foreign characters, and
 * names of the greatest length, and names no pad when it cannot tell which
 * record belongs to it.
 */
test('pad names are read within the bounds of their record', () => {
    const read = (bytes) =>
        AltiumPcbPadNames.read(Buffer.from(bytes).toString('base64'))
    const long = 'P'.repeat(255)

    assert.equal(read(pad(long)), long)
    assert.equal(read(pad(' A1 ')), 'A1')
    assert.equal(read(pad(Buffer.from([0x31, 0xb5]))), '1µ')
    assert.equal(read(pad('')), '')
    assert.equal(read(pad('0')), '0')
    assert.equal(read([]), null)
    assert.equal(read([2, 9, 0]), null)
    assert.equal(read([3, 2, 0, 0, 0, 1, 0x31]), null)
    // The text claims more bytes than its block holds.
    assert.equal(read([2, 2, 0, 0, 0, 9, 0x31, 0x32, 0x33]), '1')
    assert.equal(AltiumPcbPadNames.read(undefined), null)

    const pads = [{}, {}]
    const record = {
        family: 'pads',
        parsed: true,
        rawBase64: pad('1').toString('base64')
    }
    AltiumPcbPadNames.apply(pads, [record])
    AltiumPcbPadNames.apply(pads, [record, { ...record, parsed: false }])
    AltiumPcbPadNames.apply(pads, undefined)
    assert.deepEqual(pads, [{}, {}])
    AltiumPcbPadNames.apply(pads, [record, { family: 'vias' }, record])
    assert.deepEqual(pads, [{ name: '1' }, { name: '1' }])
})
