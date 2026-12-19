// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicHarnessNormalizer } from '../src/convergence/AltiumSchematicHarnessNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory
// Fake sheet of 400 by 300 units without a border, so a point at the height
// y is drawn at 300 - y.
const SHEET =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|UseCustomSheet=T' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=20|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0'
// One fake harness connector of 60 by 80 units at 220/220 per stored side.
// It spans 220 to 280 across and is drawn from 80 down to 160. A case names
// the field that stores the side, the side to read, the side field of the
// two entries on the opposite edge, the primary connection position, the
// signal harness that leaves at the primary connection, where the tip of
// the brace is drawn, and where the entries are drawn.
const SIDE_CASES = [
    {
        stored: '',
        side: 'left',
        entrySide: '|Side=1',
        primary: 40,
        harness: [220, 180, 140, 180],
        tip: { x: 220, y: 120 },
        entries: [
            { x: 280, y: 100 },
            { x: 280, y: 120 }
        ]
    },
    {
        stored: '|HarnessConnectorSide=0',
        side: 'left',
        entrySide: '|Side=1',
        primary: 40,
        harness: [220, 180, 140, 180],
        tip: { x: 220, y: 120 },
        entries: [
            { x: 280, y: 100 },
            { x: 280, y: 120 }
        ]
    },
    {
        stored: '|HarnessConnectorSide=1',
        side: 'right',
        entrySide: '',
        primary: 40,
        harness: [280, 180, 360, 180],
        tip: { x: 280, y: 120 },
        entries: [
            { x: 220, y: 100 },
            { x: 220, y: 120 }
        ]
    },
    {
        stored: '|HarnessConnectorSide=2',
        side: 'top',
        entrySide: '|Side=3',
        primary: 30,
        harness: [250, 220, 250, 270],
        tip: { x: 250, y: 80 },
        entries: [
            { x: 240, y: 160 },
            { x: 260, y: 160 }
        ]
    },
    {
        stored: '|HarnessConnectorSide=3',
        side: 'bottom',
        entrySide: '|Side=2',
        primary: 30,
        harness: [250, 140, 250, 60],
        tip: { x: 250, y: 160 },
        entries: [
            { x: 240, y: 80 },
            { x: 260, y: 80 }
        ]
    }
]

/**
 * Builds the record of one fake harness connector of 60 by 80 units.
 * @param {string} stored Field that stores the side, or an empty string.
 * @param {number} [primary] Primary connection position.
 * @param {number} [x] Left edge.
 * @returns {string}
 */
function connectorRecord(stored, primary = 40, x = 220) {
    return (
        '|RECORD=215|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=220|XSize=60|YSize=80|LineWidth=1|Color=15254943' +
        '|AreaColor=15911604|PrimaryConnectionPosition=' +
        primary +
        stored
    )
}

/**
 * Builds the fake compound document of one side case: the signal harness in
 * the primary stream, and the connector with its two entries in the
 * auxiliary stream, whose first connector owns the records without an owner
 * number. The entries sit 20 and 40 units along their edge.
 * @param {{ stored: string, entrySide: string, primary: number, harness: number[] }} sideCase Side case.
 * @param {(record: string) => string} [spelled] Spelling of the field names.
 * @returns {ArrayBuffer}
 */
function sideDocument(sideCase, spelled = (record) => record) {
    const [x1, y1, x2, y2] = sideCase.harness

    return Streams.document({
        FileHeader: [
            Streams.streamHeader,
            SHEET,
            spelled(
                '|RECORD=218|OwnerPartId=-1|LineWidth=1|Color=15254943' +
                    '|LocationCount=2|X1=' +
                    x1 +
                    '|Y1=' +
                    y1 +
                    '|X2=' +
                    x2 +
                    '|Y2=' +
                    y2
            )
        ],
        Additional: [
            Streams.streamHeader,
            spelled(connectorRecord(sideCase.stored, sideCase.primary)),
            ...['LANE_A', 'LANE_B'].map((name, index) =>
                spelled(
                    '|RECORD=216|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
                        sideCase.entrySide +
                        '|DistanceFromTop=' +
                        (2 + index * 2) +
                        '|Color=8388608|AreaColor=15911604' +
                        '|TextColor=8388608|TextFontID=1|TextStyle=Full' +
                        '|Name=' +
                        name
                )
            )
        ]
    })
}

/**
 * Lists the side of every harness connector of one schematic model.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {string[]}
 */
function connectorSides(schematic) {
    return schematic.harnesses.connectors.map((connector) => connector.side)
}

/**
 * Reads where the renderer draws the tip of the brace of the harness
 * connector, the start of the signal harness, and the entries.
 * @param {Record<string, any>} documentModel Native renderer document.
 * @returns {{ tip: { x: number, y: number }, harnessStart: { x: number, y: number }, entries: { x: number, y: number }[] }}
 */
function drawnConnector(documentModel) {
    const markup = SchematicSvgRenderer.render(documentModel)
    // The brace runs through two curves that meet in its tip, so the tip is
    // the fourth point of the path.
    const brace = (
        markup
            .match(
                /<path class="schematic-harness-connector__bracket" d="([^"]*)"/
            )?.[1]
            .match(/-?\d+(?:\.\d+)?/g) || []
    ).map(Number)
    const [startX, startY] = (
        markup.match(
            /<polyline class="schematic-signal-harness__rail" points="([^" ]*)/
        )?.[1] || ''
    )
        .split(',')
        .map(Number)

    return {
        tip: { x: brace[6], y: brace[7] },
        harnessStart: { x: startX, y: startY },
        entries: [
            ...markup.matchAll(
                /<circle class="schematic-harness-entry-dot" cx="([^"]*)" cy="([^"]*)"/g
            )
        ].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }))
    }
}

/**
 * Verifies a harness connector carries the side its own record stores under
 * any spelling of the field name, and that the stored side changes nothing
 * else: the connector keeps its primary connection position and its entries,
 * and the harness findings stay as they are. The historical parser reads
 * every connector as a left one.
 */
test('canonical parser reads the side of a harness connector from its own record', () => {
    for (const sideCase of SIDE_CASES) {
        const unsided = Records.schematic(
            sideDocument({ ...sideCase, stored: '' })
        )

        for (const spelled of [(record) => record, Records.upperCased]) {
            const data = sideDocument(sideCase, spelled)
            const schematic = Records.schematic(data)
            const [connector] = schematic.harnesses.connectors

            assert.equal(connector.side, sideCase.side)
            assert.equal(connector.primaryConnectionPosition, sideCase.primary)
            assert.deepEqual(
                connector.entries.map((entry) => entry.name),
                ['LANE_A', 'LANE_B']
            )
            assert.deepEqual(schematic.harnesses, {
                ...unsided.harnesses,
                connectors: [
                    { ...unsided.harnesses.connectors[0], side: sideCase.side }
                ]
            })
            assert.deepEqual(schematic.connectivityQa, unsided.connectivityQa)
            assert.deepEqual(
                connectorSides(Records.historicalDocument(data).schematic),
                ['left']
            )
        }
    }
})

/**
 * Verifies every harness connector of a document reads the side of its own
 * record, in a compound document as in a schematic that is not stored as
 * one.
 */
test('canonical parser reads the side of every harness connector of a document', () => {
    const connectors = SIDE_CASES.map((sideCase, index) =>
        connectorRecord(sideCase.stored, sideCase.primary, 20 + index * 70)
    )
    const sides = SIDE_CASES.map((sideCase) => sideCase.side)

    assert.deepEqual(
        connectorSides(
            Records.schematic(
                Streams.document({
                    FileHeader: [Streams.streamHeader, SHEET],
                    Additional: [Streams.streamHeader, ...connectors]
                })
            )
        ),
        sides
    )
    assert.deepEqual(
        connectorSides(Records.schematic(Records.recordText(connectors))),
        sides
    )
})

/**
 * Verifies a harness connector whose record stores no side code is read as
 * the same record without the field.
 */
test('canonical parser keeps a harness connector without a side code as it is', () => {
    const [sideCase] = SIDE_CASES
    const unsided = Records.schematic(sideDocument(sideCase))

    for (const code of ['', '4', '-1', '1.5', 'T']) {
        const schematic = Records.schematic(
            sideDocument({
                ...sideCase,
                stored: '|HarnessConnectorSide=' + code
            })
        )

        assert.deepEqual(connectorSides(schematic), ['left'])
        assert.deepEqual(schematic.harnesses, unsided.harnesses)
    }
})

/**
 * Verifies the normalizer only replaces the side a harness connector record
 * stores: a connector whose record stores none keeps the side of the model,
 * as does one without a record, a field of that name on another record is
 * no connector side, and a model that is settled is shared.
 */
test('harness normalizer keeps the side of a connector that stores none', () => {
    const connectors = [
        { key: 'harness-connector-1', recordKey: 'schematic-record-1' },
        { recordKey: 'schematic-record-2', side: 'top' },
        { recordKey: 'schematic-record-3', side: 'left' },
        { recordKey: 'schematic-record-4', side: 'bottom' },
        { recordKey: 'schematic-record-9', side: 'right' }
    ]
    const schematic = {
        harnesses: { connectors, bundleLinks: [] },
        ownership: {
            records: [
                { key: 'schematic-record-1', recordType: '215', fields: {} },
                { key: 'schematic-record-2', recordType: '215', fields: {} },
                {
                    key: 'schematic-record-3',
                    recordType: '215',
                    fields: { HARNESSCONNECTORSIDE: '1' }
                },
                {
                    key: 'schematic-record-4',
                    recordType: '216',
                    fields: { HarnessConnectorSide: '2' }
                }
            ]
        }
    }
    const normalized =
        AltiumSchematicHarnessNormalizer.normalizeConnectorSides(schematic)

    assert.deepEqual(connectorSides(normalized), [
        undefined,
        'top',
        'right',
        'bottom',
        'right'
    ])
    assert.deepEqual(normalized.harnesses.connectors[2], {
        recordKey: 'schematic-record-3',
        side: 'right'
    })
    assert.equal(normalized.harnesses.connectors[1], connectors[1])
    assert.equal(
        normalized.harnesses.bundleLinks,
        schematic.harnesses.bundleLinks
    )
    assert.equal(normalized.ownership, schematic.ownership)
    assert.equal(
        AltiumSchematicHarnessNormalizer.normalizeConnectorSides(normalized),
        normalized
    )

    const recordless = { harnesses: { connectors } }
    const empty = { lines: [] }

    assert.equal(
        AltiumSchematicHarnessNormalizer.normalizeConnectorSides(recordless),
        recordless
    )
    assert.equal(
        AltiumSchematicHarnessNormalizer.normalizeConnectorSides(empty),
        empty
    )
    assert.equal(
        AltiumSchematicHarnessNormalizer.normalizeConnectorSides(undefined),
        undefined
    )
})

/**
 * Verifies the renderer draws the brace of a harness connector on the side
 * its record stores, with the tip at the primary connection position, where
 * the signal harness starts, and the entries on the opposite edge, whether
 * the document was normalized on import or comes from the historical parser.
 */
test('schematic renderer draws the brace of a harness connector on its stored side', () => {
    for (const sideCase of SIDE_CASES) {
        const data = sideDocument(sideCase)
        const documents = [
            Records.parse(data).extensions.altium.native,
            Records.historicalDocument(data)
        ]

        for (const documentModel of documents) {
            assert.deepEqual(drawnConnector(documentModel), {
                tip: sideCase.tip,
                harnessStart: sideCase.tip,
                entries: sideCase.entries
            })
        }
    }
})
