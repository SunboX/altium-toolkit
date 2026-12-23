import assert from 'node:assert/strict'
import test from 'node:test'
import { AltiumPcbLibExporter } from '../src/extensions.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'

const REGION = 11
const SQUARE = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 40 },
    { x: 0, y: 40 }
]

/** Places in the last part of a pad: offsets of the copper for 32 layers. */
const OFFSETS = Object.freeze({ x: 275, y: 403, layers: 32 })

/**
 * Exports an invented footprint and reads it.
 * @param {object} footprint Fields of the footprint.
 * @param {object} [fields] Fields of the part.
 * @returns {{ records: { kind: number, parts: Uint8Array[] }[], streams: Map<string, Uint8Array> }}
 */
function footprintOf(footprint, fields = {}) {
    const streams = AltiumLibraryReader.streams(
        AltiumPcbLibExporter.export([
            {
                id: 'part',
                name: 'Part',
                symbol: { name: 'FAKE_SYMBOL' },
                footprint: { name: 'FAKE', pads: [], ...footprint },
                ...fields
            }
        ])
    )
    return {
        streams,
        ...AltiumLibraryReader.footprint(streams.get('FAKE/Data'))
    }
}

/**
 * Reads the settings of masks beside a footprint.
 * @param {Map<string, Uint8Array>} streams Streams of a library.
 * @returns {{ count: number, rows: Record<string, string>[] }}
 */
function masksOf(streams) {
    const storage = 'FAKE/ExtendedPrimitiveInformation/'
    return {
        count: AltiumLibraryReader.view(
            streams.get(storage + 'Header')
        ).getUint32(0, true),
        rows: AltiumLibraryReader.blocks(streams.get(storage + 'Data')).map(
            ({ bytes }) => AltiumLibraryReader.fields(bytes)
        )
    }
}

test('copper beside its hole moves on all layers', () => {
    const pad = {
        number: '1',
        x: 100,
        y: 50,
        width: 90,
        height: 60,
        holeDiameter: 20,
        rotation: 90
    }
    const { records } = footprintOf({
        pads: [
            { ...pad, copperOffset: { x: 12.5, y: -4 } },
            pad,
            { ...pad, holeDiameter: 0, copperOffset: { x: 12.5, y: -4 } }
        ]
    })
    const [moved, plain, surface] = records.map(({ parts }) => parts)

    // The place stays the one of the hole.
    assert.deepEqual(AltiumLibraryReader.mils(moved[4], 13, 2), [100, 50])
    assert.equal(moved[5].length, 596)
    assert.deepEqual(
        AltiumLibraryReader.mils(moved[5], OFFSETS.x, OFFSETS.layers),
        Array(OFFSETS.layers).fill(12.5)
    )
    assert.deepEqual(
        AltiumLibraryReader.mils(moved[5], OFFSETS.y, OFFSETS.layers),
        Array(OFFSETS.layers).fill(-4)
    )
    assert.equal(plain[5].length, 0)
    // Altium Designer knows no such offset for pads without a hole.
    assert.equal(surface[5].length, 0)
})

test('slots and round corners keep their places beside moved copper', () => {
    const [{ parts }] = footprintOf({
        pads: [
            {
                x: 0,
                y: 0,
                width: 90,
                height: 60,
                holeDiameter: 20,
                holeLength: 40,
                holeRotation: 90,
                cornerRadius: 15,
                copperOffset: { x: 3, y: 0 }
            }
        ]
    }).records
    const view = AltiumLibraryReader.view(parts[5])

    assert.equal(parts[5][262], 2)
    assert.deepEqual(AltiumLibraryReader.mils(parts[5], 263), [40])
    assert.equal(view.getFloat64(267, true), 90)
    assert.deepEqual(AltiumLibraryReader.mils(parts[5], OFFSETS.x), [3])
    assert.equal(parts[5][532], 9)
    assert.equal(parts[5][564], 50)
})

test('3D models lie over copper that lies beside its hole', () => {
    const model = {
        name: 'body.step',
        format: 'step',
        bytes: new TextEncoder().encode('ISO-10303-21;\nEND-ISO-10303-21;')
    }
    const text = (copperOffset, rotation) => {
        const { records } = footprintOf(
            {
                pads: [
                    {
                        x: 0,
                        y: 0,
                        width: 40,
                        height: 40,
                        holeDiameter: 20,
                        rotation,
                        copperOffset
                    }
                ]
            },
            { models: [model] }
        )
        return AltiumLibraryReader.text(
            records.find(({ kind }) => kind === 12).parts[0]
        )
    }

    // A quarter turn takes the way to the right up.
    assert.equal(text({ x: 30, y: 0 }, 90), text({ x: 0, y: 30 }, 0))
    assert.notEqual(text({ x: 30, y: 0 }, 0), text({ x: 0, y: 0 }, 0))
})

test('copper areas open the masks that they name', () => {
    const { records, streams } = footprintOf({
        pads: [{ x: 5, y: 5, width: 10, height: 10, layerId: 1 }],
        tracks: [{ x1: 0, y1: 0, x2: 9, y2: 0, layerId: 33 }],
        regions: [
            { points: SQUARE, layerId: 1, solderMask: true, pasteMask: true },
            { points: SQUARE, layerId: 1 },
            { points: SQUARE, layerId: 32, solderMask: true, pasteMask: false },
            { points: SQUARE, layerId: 1, solderMask: true, isKeepout: true }
        ]
    })
    const { count, rows } = masksOf(streams)

    assert.equal(count, 2)
    assert.deepEqual(rows, [
        {
            PRIMITIVEINDEX: '2',
            PRIMITIVEOBJECTID: 'Region',
            TYPE: 'Mask',
            SOLDERMASKEXPANSIONMODE: 'Rule',
            PASTEMASKEXPANSIONMODE: 'Rule'
        },
        {
            PRIMITIVEINDEX: '4',
            PRIMITIVEOBJECTID: 'Region',
            TYPE: 'Mask',
            SOLDERMASKEXPANSIONMODE: 'Rule',
            PASTEMASKEXPANSIONMODE: 'None'
        }
    ])
    // The numbers count all records of the footprint, from zero.
    for (const { PRIMITIVEINDEX: index } of rows) {
        assert.equal(records[index].kind, REGION)
    }
})

test('mask settings count the 3D models before the drawings', () => {
    const { records, streams } = footprintOf(
        {
            regions: [{ points: SQUARE, layerId: 1, solderMask: true }]
        },
        {
            models: [
                {
                    name: 'body.step',
                    format: 'step',
                    bytes: new TextEncoder().encode(
                        'ISO-10303-21;\nEND-ISO-10303-21;'
                    )
                }
            ]
        }
    )
    const [{ PRIMITIVEINDEX: index }] = masksOf(streams).rows

    assert.deepEqual(
        records.map(({ kind }) => kind),
        [12, REGION]
    )
    assert.equal(index, '1')
})

test('footprints without such areas have no mask settings', () => {
    const { streams } = footprintOf({
        regions: [{ points: SQUARE, layerId: 1 }]
    })

    assert.deepEqual(
        [...streams.keys()].filter((name) => name.includes('Extended')),
        []
    )
})

test('pads can close the masks over them', () => {
    const { records } = footprintOf({
        pads: [
            {},
            { pasteMask: false },
            { solderMask: false },
            { pasteMask: true, solderMask: true }
        ].map((masks) => ({
            x: 0,
            y: 0,
            width: 30,
            height: 50,
            layerId: 1,
            ...masks
        }))
    })
    const settings = records.map(({ parts: [, , , , main] }) => [
        ...AltiumLibraryReader.mils(main, 86, 2),
        main[101],
        main[102]
    ])

    // One follows the rules of the board, two takes the stated distance. An
    // opening that shrinks by the size of the pad is none.
    assert.deepEqual(settings, [
        [0, 4, 1, 1],
        [-50, 4, 2, 1],
        [0, -50, 1, 2],
        [0, 4, 1, 1]
    ])
})
