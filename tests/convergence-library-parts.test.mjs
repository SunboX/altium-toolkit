import assert from 'node:assert/strict'
import test from 'node:test'
import {
    AltiumLibraryBatchExporter,
    PcbLibModelParser,
    PcbLibStreamExtractor,
    SelectedPartAltiumExportAdapter
} from '../src/extensions.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'

/**
 * Builds an invented part as a host selects it.
 * @returns {object}
 */
function selectedPart() {
    return {
        designator: 'U7',
        symbol: {
            name: 'FAKE_SYMBOL',
            value: 'FAKE_VALUE',
            description: 'Invented part',
            pins: [
                { number: '1', name: 'A', x: -20, y: 0, orientation: 'left' }
            ],
            texts: [
                { x: -15, y: 25, text: 'U7', rotation: 0 },
                { x: -15, y: -40, text: 'FAKE_VALUE', rotation: 0 },
                { x: 0, y: 0, text: 'NOTE', rotation: 0 }
            ]
        },
        footprint: {
            name: 'FAKE_FOOTPRINT',
            component: { x: 0, y: 0, rotation: 0, layer: 'top' },
            pads: [{ number: '1', x: 0, y: 0, width: 20, height: 20 }],
            texts: [
                { x: 0, y: 40, text: 'U7', height: 40, layerId: 33 },
                { x: 0, y: 0, text: 'U7', height: 40, layerId: 69 },
                { x: 0, y: -40, text: 'FAKE_VALUE', height: 40, layerId: 69 },
                { x: 0, y: -80, text: 'NOTE', height: 40, layerId: 33 }
            ]
        }
    }
}

/**
 * Exports the invented part.
 * @returns {Map<string, Uint8Array>} Files by their path.
 */
function exportedPart() {
    const { entries } = SelectedPartAltiumExportAdapter.export(selectedPart(), {
        models: [],
        partName: 'FAKE_PART',
        libraryBasePath: 'altium',
        sourceBasePath: 'source'
    })
    return new Map(entries.map(({ path, bytes }) => [path, bytes]))
}

test('selected parts leave designator and value to the placed part', () => {
    const files = exportedPart()
    const library = (extension) =>
        AltiumLibraryReader.streams(
            files.get(
                [...files.keys()].find((path) => path.endsWith(extension))
            )
        )
    const records = AltiumLibraryReader.blocks(
        library('.SchLib').get('FAKE_SYMBOL/Data')
    )
        .filter(({ kind }) => kind === 0)
        .map(({ bytes }) => AltiumLibraryReader.fields(bytes))
    const texts = (kind) => records.filter(({ RECORD }) => RECORD === kind)

    // Both stay where the symbol shows them, and only once.
    assert.deepEqual(
        texts('4').map(({ Text }) => Text),
        ['NOTE']
    )
    assert.equal(texts('34')[0].Text, 'U?')
    assert.equal(texts('34')[0]['Location.Y'], '25')
    assert.equal(texts('41')[0]['Location.Y'], '-40')
    assert.equal(records[0].ComponentDescription, 'Invented part')

    const footprint = AltiumLibraryReader.footprint(
        library('.PcbLib').get('FAKE_FOOTPRINT/Data')
    )
    assert.deepEqual(
        footprint.records
            .filter(({ kind }) => kind === 5)
            .map(({ parts }) => AltiumLibraryReader.text(parts[1].subarray(1))),
        ['.Designator', '.Comment', 'NOTE']
    )
})

test('selected parts keep their areas', () => {
    const area = (layerId, more) => ({
        layerId,
        points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 50 },
            // Some sources repeat the first corner.
            { x: 0, y: 0 }
        ],
        ...more
    })
    const hole = [
        { x: 60, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 30 }
    ]
    const source = selectedPart()
    source.footprint.regions = [
        area(33, { holes: [hole] }),
        area(69),
        area(33, { isKeepout: true }),
        area(33, { kind: 1 }),
        { layerId: 33, points: hole.slice(1) }
    ]
    const { entries } = SelectedPartAltiumExportAdapter.export(source, {
        partName: 'FAKE_PART'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.PcbLib'))
    const streams = AltiumLibraryReader.streams(bytes)
    const { pcbLibrary } = PcbLibModelParser.parse(
        'made.PcbLib',
        PcbLibStreamExtractor.extractFromStreams(streams)
    )
    const corners = (points) => points.map(({ x, y }) => [x, y])
    const { regions } = pcbLibrary.footprints[0]

    assert.deepEqual(
        regions.map((region) => [
            region.layerId,
            region.kind,
            region.properties.V7_LAYER
        ]),
        [
            [33, 0, 'TOPOVERLAY'],
            [69, 0, 'MECHANICAL13'],
            [33, 0, 'TOPOVERLAY']
        ]
    )
    // A keepout stays one.
    assert.deepEqual(
        regions.map((region) => region.isKeepout),
        [false, false, true]
    )
    assert.deepEqual(corners(regions[0].points), [
        [0, 0],
        [100, 0],
        [100, 50]
    ])
    assert.deepEqual(regions[0].holes.map(corners), [corners(hole)])
    assert.deepEqual(regions[1].holes, [])
})

test('areas of selected parts hide no other drawing', () => {
    const source = selectedPart()
    const box = { x: 0, y: 0, width: 10, height: 10 }
    Object.assign(source.symbol, {
        rectangles: [{ ...box, filled: true, fillColor: '#28a03c' }, box],
        lines: [{ x1: 0, y1: 0, x2: 10, y2: 0 }],
        arcs: [],
        ellipses: [
            { x: 5, y: 5, radius: 2 },
            { x: 5, y: 5, radius: 3, filled: true, fillStyle: 'line' }
        ],
        polygons: [
            {
                points: [
                    { x: 0, y: 0 },
                    { x: 20, y: 0 },
                    { x: 0, y: 20 }
                ],
                filled: true,
                fillStyle: 'body'
            }
        ]
    })
    const { primitives } =
        SelectedPartAltiumExportAdapter.buildBundle(source).symbol

    // Bodies come first, then other areas, then everything without a fill.
    assert.deepEqual(
        primitives
            .filter(({ type }) => type !== 'text')
            .map(({ type, filled }) => [type, filled]),
        [
            ['rectangle', undefined],
            ['polygon', true],
            ['rectangle', true],
            ['ellipse', true],
            ['line', undefined],
            ['ellipse', undefined]
        ]
    )
})

test('selected parts export the same bytes every time', () => {
    const [first, second] = [exportedPart(), exportedPart()]
    assert.deepEqual([...first.keys()], [...second.keys()])
    for (const [path, bytes] of first) {
        assert.ok(
            Buffer.from(bytes).equals(Buffer.from(second.get(path))),
            path
        )
    }
})

test('batches write libraries that hold all parts', async () => {
    const bundle = (id) => ({
        id,
        name: id,
        symbol: { name: 'SYMBOL', pins: [{ number: '1' }] },
        footprint: { name: 'FOOTPRINT', pads: [{ number: '1', x: 0, y: 0 }] }
    })
    const exporter = new AltiumLibraryBatchExporter({
        client: { fetchComponentBundle: async (id) => bundle(id) }
    })
    const { entries, checkpoint } = await exporter.exportIds(['a', 'b'], {
        includeSchLib: true,
        merged: true
    })
    const merged = AltiumLibraryReader.streams(
        entries.find(({ path }) => path === 'merged/library.PcbLib').bytes
    )

    assert.deepEqual(checkpoint.completedIds, ['a', 'b'])
    assert.ok(entries.some(({ path }) => path === 'a/library.SchLib'))
    // Parts with one name stay apart.
    assert.ok(merged.has('FOOTPRINT/Data'))
    assert.ok(merged.has('FOOTPRINT_2/Data'))
})
