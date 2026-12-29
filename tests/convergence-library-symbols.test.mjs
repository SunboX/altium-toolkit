import assert from 'node:assert/strict'
import test from 'node:test'
import { unzlibSync } from 'fflate'
import {
    AltiumSchLibExporter,
    SchLibModelParser,
    SchLibStreamExtractor
} from '../src/extensions.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'

/**
 * Builds an invented part.
 * @param {object} symbol Fields of the symbol.
 * @param {object} [fields] Fields of the part.
 * @returns {object}
 */
function part(symbol, fields = {}) {
    return {
        id: 'part',
        name: 'Part',
        symbol: { name: 'FAKE_SYMBOL', pins: [], primitives: [], ...symbol },
        footprint: {
            name: 'FAKE_FOOTPRINT',
            pads: [{ number: '1', x: 0, y: 0 }]
        },
        ...fields
    }
}

/**
 * Exports a part and reads the records of its symbol.
 * @param {object} bundle Part to export.
 * @returns {{ records: Record<string, string>[], pins: object[], streams: Map<string, Uint8Array> }}
 */
function symbolOf(bundle) {
    const streams = AltiumLibraryReader.streams(
        AltiumSchLibExporter.export([bundle])
    )
    const blocks = AltiumLibraryReader.blocks(streams.get('FAKE_SYMBOL/Data'))
    return {
        streams,
        records: blocks.map(({ kind, bytes }) =>
            kind ? { RECORD: '2' } : AltiumLibraryReader.fields(bytes)
        ),
        pins: blocks
            .filter(({ kind }) => kind === 1)
            .map(({ bytes }) => AltiumLibraryReader.pin(bytes))
    }
}

test('symbol libraries list their symbols the way Altium Designer does', () => {
    const file = AltiumSchLibExporter.export([
        part({ name: 'FIRST', pins: [{ number: '1' }] }),
        part({ name: 'SECOND/B' }, { metadata: { description: 'Second part' } })
    ])
    const streams = AltiumLibraryReader.streams(file)
    const [header] = AltiumLibraryReader.blocks(streams.get('FileHeader'))
    const fields = AltiumLibraryReader.fields(header.bytes)
    const count = ['FIRST/Data', 'SECOND_B/Data'].reduce(
        (sum, name) =>
            sum + AltiumLibraryReader.blocks(streams.get(name)).length,
        0
    )

    assert.deepEqual([...streams.keys()].sort(), [
        'FIRST/Data',
        'FileHeader',
        'SECOND_B/Data',
        'SectionKeys',
        'Storage'
    ])
    assert.match(fields.HEADER, /Schematic Library Editor Binary File/u)
    assert.equal(fields.CompCount, '2')
    assert.equal(fields.LibRef0, 'FIRST')
    assert.equal(fields.LibRef1, 'SECOND/B')
    assert.equal(fields.CompDescr1, 'Second part')
    assert.equal(fields.Weight, String(count))

    const [keys] = AltiumLibraryReader.blocks(streams.get('SectionKeys'))
    assert.deepEqual(AltiumLibraryReader.fields(keys.bytes), {
        KeyCount: '1',
        LibRef0: 'SECOND/B',
        SectionKey0: 'SECOND_B'
    })
})

test('symbols keep the parts of a step of pins and drawings', () => {
    const { pins, records, streams } = symbolOf(
        part({
            pins: [
                { number: '1', name: 'A', x: -20, y: 10, length: 20 },
                {
                    number: '2',
                    name: 'B',
                    x: 20,
                    y: -7.5,
                    length: 12.5,
                    orientation: 'right',
                    electrical: 'power'
                }
            ],
            primitives: [{ type: 'line', x1: -10, y1: -2.5, x2: 10, y2: 2.5 }]
        })
    )

    assert.deepEqual(pins, [
        {
            type: 4,
            flags: 58,
            length: 20,
            x: -20,
            y: 10,
            name: 'A',
            number: '1'
        },
        { type: 7, flags: 56, length: 12, x: 20, y: -7, name: 'B', number: '2' }
    ])
    const line = records.find(({ RECORD }) => RECORD === '13')
    assert.equal(line['Location.Y'], '-2')
    assert.equal(line['Location.Y_Frac'], '-50000')
    assert.equal(line['Corner.Y_Frac'], '50000')
    assert.equal(line['Location.X_Frac'], undefined)

    // Only the second pin has a rest. Its entry names it by its place.
    const [head, ...entries] = AltiumLibraryReader.blocks(
        streams.get('FAKE_SYMBOL/PinFrac')
    )
    assert.equal(AltiumLibraryReader.fields(head.bytes).Weight, '1')
    assert.equal(entries.length, 1)
    const { bytes } = entries[0]
    assert.equal(bytes[0], 0xd0)
    assert.equal(AltiumLibraryReader.text(bytes.subarray(2, 3)), '1')
    const rests = AltiumLibraryReader.view(unzlibSync(bytes.subarray(7)))
    assert.deepEqual(
        [0, 4, 8].map((offset) => rests.getInt32(offset, true)),
        [0, -50000, 50000]
    )
})

test('symbols on whole steps need no stream for the rest', () => {
    const { streams } = symbolOf(part({ pins: [{ number: '1', x: 0, y: 0 }] }))
    assert.equal(streams.has('FAKE_SYMBOL/PinFrac'), false)
})

test('symbols hold every kind of drawing', () => {
    const { records } = symbolOf(
        part({
            pins: [{ number: '1', x: 0, y: 0 }],
            primitives: [
                { type: 'rectangle', x: -20, y: -10, width: 40, height: 20 },
                {
                    type: 'arc',
                    x: 0,
                    y: 0,
                    radius: 5,
                    startAngle: 90,
                    endAngle: 180
                },
                { type: 'ellipse', x: 3, y: 4, radius: 2 },
                {
                    type: 'polygon',
                    points: [
                        { x: 0, y: 0 },
                        { x: 5, y: 0 },
                        { x: 5, y: 5 }
                    ]
                },
                {
                    type: 'text',
                    x: 1,
                    y: 2,
                    text: 'NOTE',
                    rotation: 90,
                    anchor: { x: 0.5, y: 0.5 }
                }
            ]
        })
    )
    const [box, arc, ellipse, polygon, text] = ['14', '12', '8', '7', '4'].map(
        (kind) => records.find(({ RECORD }) => RECORD === kind)
    )

    assert.deepEqual(
        ['Location.X', 'Location.Y', 'Corner.X', 'Corner.Y'].map(
            (key) => box[key]
        ),
        ['-20', '-10', '20', '10']
    )
    assert.equal(arc.StartAngle, '90.000')
    assert.equal(arc.EndAngle, '180.000')
    assert.equal(ellipse.SecondaryRadius, '2')
    assert.equal(polygon.LocationCount, '3')
    assert.equal(text.Text, 'NOTE')
    assert.equal(text.Orientation, '1')
    // The middle of the nine places.
    assert.equal(text.Justification, '4')
})

test('rectangles with round corners are drawings of their own kind', () => {
    const shapeOf = (fields) => {
        const { records } = symbolOf(
            part({
                pins: [{ number: '1', x: 0, y: 0 }],
                primitives: [
                    {
                        type: 'rectangle',
                        x: -20,
                        y: -10,
                        width: 40,
                        height: 20,
                        color: '#28a03c',
                        fillColor: '#ffffb0',
                        filled: true,
                        ...fields
                    }
                ]
            })
        )
        return records.find(({ RECORD }) => ['10', '14'].includes(RECORD))
    }
    const cornersOf = (fields) => {
        const shape = shapeOf(fields)
        return [
            shape.RECORD,
            ...['X', 'Y'].flatMap((axis) => [
                shape[`Corner${axis}Radius`],
                shape[`Corner${axis}Radius_Frac`]
            ])
        ]
    }
    const none = undefined

    assert.deepEqual(shapeOf({ cornerRadius: 4 }), {
        ...shapeOf({}),
        RECORD: '10',
        CornerXRadius: '4',
        CornerYRadius: '4'
    })
    assert.deepEqual(cornersOf({ cornerRadius: 2.5 }), [
        '10',
        ...['2', '50000', '2', '50000']
    ])
    assert.deepEqual(cornersOf({ cornerRadius: 0.5 }), [
        '10',
        ...[none, '50000', none, '50000']
    ])
    // A radius reaches at most to the middle of the shorter side.
    assert.deepEqual(cornersOf({ cornerRadius: 30 }), [
        '10',
        ...['10', none, '10', none]
    ])
    for (const cornerRadius of [0, -3, none, null, 'round']) {
        assert.deepEqual(cornersOf({ cornerRadius }), [
            '14',
            ...[none, none, none, none]
        ])
    }
})

test('areas of symbols keep their fill', () => {
    const points = [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 5 }
    ]
    const fillOf = (drawing) => {
        const { records } = symbolOf(
            part({
                pins: [{ number: '1', x: 0, y: 0 }],
                primitives: [{ x: 3, y: 4, radius: 2, points, ...drawing }]
            })
        )
        const { AreaColor, IsSolid } = records.find(({ RECORD }) =>
            ['7', '8'].includes(RECORD)
        )
        return [Number(AreaColor), IsSolid]
    }
    const [body, line, green] = [0xb0ffff, 0x000080, 0x3ca028]

    for (const type of ['ellipse', 'polygon']) {
        const filled = { type, filled: true }
        assert.deepEqual(fillOf({ ...filled, fillColor: '#28a03c' }), [
            green,
            'T'
        ])
        assert.deepEqual(fillOf({ ...filled, fillStyle: 'body' }), [body, 'T'])
        assert.deepEqual(fillOf({ ...filled, fillStyle: 'line' }), [line, 'T'])
        assert.deepEqual(
            fillOf({ ...filled, fillStyle: 'line', color: '#28a03c' }),
            [green, 'T']
        )
        assert.equal(fillOf({ type })[1], undefined)
    }
})

test('drawings without a color look like the outline of the symbol', () => {
    const drawings = [
        { type: 'rectangle', x: -20, y: -10, width: 40, height: 20 },
        { type: 'line', x1: 0, y1: 0, x2: 5, y2: 5 },
        { type: 'arc', x: 0, y: 0, radius: 5, startAngle: 0, endAngle: 90 },
        { type: 'ellipse', x: 3, y: 4, radius: 2 },
        {
            type: 'polygon',
            points: [
                { x: 0, y: 0 },
                { x: 5, y: 0 },
                { x: 5, y: 5 }
            ]
        },
        { type: 'text', x: 1, y: 2, text: 'NOTE' }
    ]
    const colorsOf = (color) => {
        const { records } = symbolOf(
            part({
                pins: [{ number: '1', x: 0, y: 0 }],
                primitives: drawings.map((drawing) => ({ ...drawing, color }))
            })
        )
        return ['14', '13', '12', '8', '7', '4'].map((kind) =>
            Number(records.find(({ RECORD }) => RECORD === kind).Color)
        )
    }

    assert.deepEqual(colorsOf(undefined), Array(6).fill(0x000080))
    assert.deepEqual(colorsOf('#28a03c'), Array(6).fill(0x3ca028))
})

test('symbols name their designator, comment, and footprint', () => {
    const { records } = symbolOf(
        part(
            { pins: [{ number: '1', x: 0, y: 0 }] },
            { metadata: { designator: 'R12', partNumber: '10k' } }
        )
    )
    const of = (kind) => records.findIndex(({ RECORD }) => RECORD === kind)

    assert.equal(records[0].RECORD, '1')
    assert.equal(records[0].LibReference, 'FAKE_SYMBOL')
    assert.equal(records[of('34')].Text, 'R?')
    assert.equal(records[of('41')].Text, '10k')
    // Links of a record count all records from the symbol on.
    assert.equal(records[of('45')].OwnerIndex, String(of('44')))
    assert.equal(records[of('45')].ModelName, 'FAKE_FOOTPRINT')
    assert.equal(records[of('46')].OwnerIndex, String(of('45')))
    assert.equal(records[of('48')].OwnerIndex, String(of('45')))
})

test('symbols without places get their pins at a box', () => {
    const { pins, records } = symbolOf(
        part({ pins: ['1', '2', '3'].map((number) => ({ number })) })
    )
    const box = records.find(({ RECORD }) => RECORD === '14')

    assert.deepEqual(
        pins.map(({ x, y }) => [x, y]),
        [
            [-30, 0],
            [-30, -10],
            [30, 0]
        ]
    )
    assert.ok(box)
    for (const { x, y } of pins) {
        assert.ok(
            x === Number(box['Location.X']) || x === Number(box['Corner.X'])
        )
        assert.ok(y > Number(box['Location.Y']) && y < Number(box['Corner.Y']))
    }
})

test('the toolkit reads exported symbol libraries', () => {
    const file = AltiumSchLibExporter.export([
        part({
            pins: [
                { number: '1', name: 'IN', x: -20, y: 0 },
                { number: '2', name: 'OUT', x: 20, y: 0 }
            ],
            primitives: [
                { type: 'rectangle', x: -20, y: -10, width: 40, height: 20 }
            ]
        })
    ])
    const { schematicLibrary } = SchLibModelParser.parse(
        'made.SchLib',
        SchLibStreamExtractor.extractFromStreams(
            AltiumLibraryReader.streams(file)
        )
    )
    const [symbol] = schematicLibrary.symbols

    assert.equal(schematicLibrary.symbols.length, 1)
    assert.equal(symbol.name, 'FAKE_SYMBOL')
    // Its reader keeps the pins of libraries as bytes, also those that Altium
    // Designer wrote.
    assert.equal(symbol.opaqueRecords.length, 2)
    assert.equal(symbol.implementations[0].modelName, 'FAKE_FOOTPRINT')
})
