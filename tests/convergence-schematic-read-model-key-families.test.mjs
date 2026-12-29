// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicReadModelKeyNormalizer } from '../src/convergence/AltiumSchematicReadModelKeyNormalizer.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicReadModelKeyTestProbe } from './core/SchematicReadModelKeyTestProbe.mjs'

const Records = SchematicOwnedRecordTestFactory
const Probe = SchematicReadModelKeyTestProbe

const UNLINKED_SIGNAL = 'schematic.connectivity.harness-entry-unlinked-signal'

/**
 * Builds one fake code marker record without a drawing order.
 * @param {number} x Marker x position.
 * @param {string} name Marker name.
 * @returns {string}
 */
function codeMarker(x, name) {
    return (
        '|RECORD=210|IndexInSheet=-1|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=10|Color=128|Name=' +
        name
    )
}

/**
 * Builds one fake wire record with two corners.
 * @param {number} x1 Start x position.
 * @param {number} y Position of both corners on the y axis.
 * @param {number} x2 End x position.
 * @returns {string}
 */
function wire(x1, y, x2) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608' +
        '|LocationCount=2|X1=' +
        x1 +
        '|Y1=' +
        y +
        '|X2=' +
        x2 +
        '|Y2=' +
        y
    )
}

/**
 * Builds one fake cross-sheet connector record.
 * @param {number} indexInSheet Stored `IndexInSheet` value.
 * @param {number} x Connector x position.
 * @param {number} y Connector y position.
 * @param {string} text Connector name.
 * @returns {string}
 */
function connector(indexInSheet, x, y, text) {
    return (
        '|RECORD=17|IndexInSheet=' +
        indexInSheet +
        '|OwnerPartId=-1|Style=1|IsCrossSheetConnector=T|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Color=128|Text=' +
        text
    )
}

/**
 * Builds one fake hyperlink record.
 * @param {number | null} indexInSheet Stored `IndexInSheet` value; null stores none.
 * @param {number} x Link x position.
 * @param {string} text Link text.
 * @returns {string}
 */
function hyperlink(indexInSheet, x, text) {
    return (
        '|RECORD=226' +
        (indexInSheet === null ? '' : '|IndexInSheet=' + indexInSheet) +
        '|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=50|FontID=1|Color=128|Text=' +
        text +
        '|URL=https://example.invalid/' +
        text
    )
}

/**
 * Builds one fake record that suppresses the rule checks at its position.
 * @param {number} indexInSheet Stored `IndexInSheet` value.
 * @param {number} x Record x position.
 * @returns {string}
 */
function noErc(indexInSheet, x) {
    return (
        '|RECORD=22|IndexInSheet=' +
        indexInSheet +
        '|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=60|Color=255'
    )
}

// The code symbols are records two and five and native objects one and
// four. No record of the family stores a drawing order.
const UNORDERED_CODE_RECORDS = [
    Records.codeSymbol(-1, 40),
    Records.codeEntry(1, -1, 'IN_A', 1),
    Records.codeTitle(1, -1, 'BLOCK_A'),
    Records.codeSymbol(-1, 240),
    Records.codeEntry(4, -1, 'IN_B', 2),
    Records.codeTitle(4, -1, 'BLOCK_B'),
    codeMarker(10, 'MARK_A'),
    codeMarker(20, 'MARK_B')
]
// Both code symbols store the same drawing order; their entries and titles
// store one of their own.
const SHARED_ORDER_CODE_RECORDS = [
    Records.codeSymbol(30, 40),
    Records.codeEntry(1, 50, 'IN_A', 1),
    Records.codeTitle(1, 52, 'BLOCK_A'),
    Records.codeSymbol(30, 240),
    Records.codeEntry(4, 51, 'IN_B', 2),
    Records.codeTitle(4, 53, 'BLOCK_B')
]
// Records of a schematic that is not stored as a compound document: the
// entry and the title address the drawing order both code symbols share.
const TEXT_CODE_RECORDS = [
    Records.codeSymbol(30, 40),
    Records.codeSymbol(30, 240),
    Records.codeEntry(30, 50, 'IN_A', 1),
    Records.codeTitle(30, 52, 'BLOCK_A')
]
// The connectors are records three, four and five, and objects zero, one
// and two of the auxiliary stream. Two of them store the same drawing order
// and the third stores minus one in its place.
const HARNESS_RECORDS = [
    Records.harnessConnector(100) + '|IndexInSheet=9',
    Records.harnessConnector(300) + '|IndexInSheet=9',
    Records.harnessConnector(500) + '|IndexInSheet=-1',
    Records.harnessEntry(null, 'LANE_A', 1),
    Records.harnessEntry(1, 'LANE_B', 1),
    Records.harnessEntry(2, 'LANE_C', 1),
    Records.harnessTypeLabel(null, 'BUS_A', 110),
    Records.harnessTypeLabel(1, 'BUS_B', 310),
    Records.harnessTypeLabel(2, 'BUS_C', 510)
]
// The connectors are records three, five, six and seven. The first two
// share a drawing order and end a wire each.
const CONNECTOR_RECORDS = [
    wire(100, 100, 200),
    connector(40, 100, 100, 'LINK_A'),
    wire(100, 200, 200),
    connector(40, 100, 200, 'LINK_B'),
    connector(-1, 300, 300, 'LINK_C'),
    connector(-1, 300, 340, 'LINK_D')
]
// The connectors are records three and four and equal one another.
const EQUAL_CONNECTOR_RECORDS = [
    wire(100, 100, 200),
    connector(-1, 100, 100, 'LINK_A'),
    connector(-1, 100, 100, 'LINK_A')
]
// The hyperlinks are records two to six.
const HYPERLINK_RECORDS = [
    hyperlink(-1, 10, 'ONE'),
    hyperlink(-1, 60, 'TWO'),
    hyperlink(40, 110, 'THREE'),
    hyperlink(40, 160, 'FOUR'),
    hyperlink(null, 210, 'FIVE')
]
// The sheet symbols are records two and five and native objects one and
// four. Both store the same drawing order and repeat a channel.
const CHANNEL_RECORDS = [
    Records.sheetSymbol(4, 100, 250),
    Records.sheetName(1, 'Repeat(CHAN,1,2)', 100, 255),
    Records.sheetEntry(1, 'Repeat(DATA)', 2),
    Records.sheetSymbol(4, 300, 250),
    Records.sheetName(4, 'Repeat(LANE,1,3)', 300, 255),
    Records.sheetEntry(4, 'Repeat(CLK)', 2)
]
// The template is record two and stores no drawing order. The drawing order
// of three of the directives after it is that record index.
const RECORD_ID_RECORDS = [
    '|RECORD=39|OwnerPartId=-1|UniqueID=FRAME1',
    Records.parameterSet(2, 'RULES_A', 200),
    noErc(2, 50),
    noErc(-1, 70),
    Records.parameterSet(2, 'DiffPair', 260),
    Records.parameterSet(30, 'RULES_B', 320)
]

/**
 * Lists the key, the record id and the owned rows of every code symbol.
 * @param {Record<string, any>} codeSymbols Code symbol read model.
 * @returns {[string, string, string[], string[]][]} Key, record id, entry keys and text keys per symbol.
 */
function symbolRows(codeSymbols) {
    return codeSymbols.symbols.map((symbol) => [
        symbol.key,
        symbol.recordId,
        symbol.entryKeys,
        symbol.textKeys
    ])
}

/**
 * Lists the key, the symbol and the label of every row a code symbol owns.
 * @param {Record<string, any>[]} rows Code entries or code texts.
 * @returns {[string, string | undefined, string][]} Key, symbol key and name or text per row.
 */
function ownedRows(rows) {
    return rows.map((row) => [
        row.key,
        row.ownerSymbolKey,
        row.name || row.text
    ])
}

/**
 * Verifies the code symbols, entries, texts and markers of a document are
 * named by their record where they store no drawing order, and every entry
 * and text names the symbol that owns it. The historical parser names all
 * rows of a family alike.
 */
test('canonical parser names code symbol rows without drawing order by their record', () => {
    const data = Records.document(UNORDERED_CODE_RECORDS)
    const schematic = Records.schematic(data)
    const { codeSymbols } = schematic

    assert.deepEqual(symbolRows(codeSymbols), [
        [
            'schematic-code-symbol-2',
            'record-2',
            ['schematic-code-entry-3'],
            ['schematic-code-text-4']
        ],
        [
            'schematic-code-symbol-5',
            'record-5',
            ['schematic-code-entry-6'],
            ['schematic-code-text-7']
        ]
    ])
    assert.deepEqual(ownedRows(codeSymbols.entries), [
        ['schematic-code-entry-3', 'schematic-code-symbol-2', 'IN_A'],
        ['schematic-code-entry-6', 'schematic-code-symbol-5', 'IN_B']
    ])
    assert.deepEqual(ownedRows(codeSymbols.texts), [
        ['schematic-code-text-4', 'schematic-code-symbol-2', 'BLOCK_A'],
        ['schematic-code-text-7', 'schematic-code-symbol-5', 'BLOCK_B']
    ])
    assert.deepEqual(
        codeSymbols.markers.map((marker) => [
            marker.key,
            marker.recordId,
            marker.name
        ]),
        [
            ['schematic-code-marker-8', 'record-8', 'MARK_A'],
            ['schematic-code-marker-9', 'record-9', 'MARK_B']
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
    assert.deepEqual(
        Probe.sharedKeys(Records.historicalDocument(data).schematic),
        [
            'codeSymbols.symbols.key schematic-code-symbol--1 names 2',
            'codeSymbols.entries.key schematic-code-entry--1 names 2',
            'codeSymbols.texts.key schematic-code-text--1 names 2',
            'codeSymbols.markers.key schematic-code-marker--1 names 2',
            'recordId record--1 names 4'
        ]
    )
})

/**
 * Verifies a drawing order names the first code symbol that carries it, and
 * the entries and texts of the later symbol follow it to its new key while
 * their own keys stay.
 */
test('canonical parser keeps a drawing order on the first code symbol that carries it', () => {
    const schematic = Records.schematic(
        Records.document(SHARED_ORDER_CODE_RECORDS)
    )
    const { codeSymbols } = schematic

    assert.deepEqual(symbolRows(codeSymbols), [
        [
            'schematic-code-symbol-30',
            'record-30',
            ['schematic-code-entry-50'],
            ['schematic-code-text-52']
        ],
        [
            'schematic-code-symbol-5',
            'record-5',
            ['schematic-code-entry-51'],
            ['schematic-code-text-53']
        ]
    ])
    assert.deepEqual(ownedRows(codeSymbols.entries), [
        ['schematic-code-entry-50', 'schematic-code-symbol-30', 'IN_A'],
        ['schematic-code-entry-51', 'schematic-code-symbol-5', 'IN_B']
    ])
    assert.deepEqual(ownedRows(codeSymbols.texts), [
        ['schematic-code-text-52', 'schematic-code-symbol-30', 'BLOCK_A'],
        ['schematic-code-text-53', 'schematic-code-symbol-5', 'BLOCK_B']
    ])
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies a row stays with the owner that lists it where its records name
 * no native owner: the historical parser lists the entry and the title on
 * the later of two code symbols with one drawing order, and they follow
 * that symbol to its new key.
 */
test('canonical parser keeps owned rows on the code symbol that lists them', () => {
    const text = Records.recordText(TEXT_CODE_RECORDS)
    const schematic = Records.schematic(text)
    const historical = Records.historicalDocument(text).schematic

    assert.deepEqual(symbolRows(historical.codeSymbols), [
        ['schematic-code-symbol-30', 'record-30', [], []],
        [
            'schematic-code-symbol-30',
            'record-30',
            ['schematic-code-entry-50'],
            ['schematic-code-text-52']
        ]
    ])
    assert.deepEqual(symbolRows(schematic.codeSymbols), [
        ['schematic-code-symbol-30', 'record-30', [], []],
        [
            'schematic-code-symbol-2',
            'record-2',
            ['schematic-code-entry-50'],
            ['schematic-code-text-52']
        ]
    ])
    assert.deepEqual(ownedRows(schematic.codeSymbols.entries), [
        ['schematic-code-entry-50', 'schematic-code-symbol-2', 'IN_A']
    ])
    assert.deepEqual(ownedRows(schematic.codeSymbols.texts), [
        ['schematic-code-text-52', 'schematic-code-symbol-2', 'BLOCK_A']
    ])
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies every harness connector carries a key and a record id of its
 * own, and the bundle links and the harness findings of the connectivity
 * report name the connectors by those keys.
 */
test('canonical parser names every harness connector once', () => {
    const data = Records.document([], HARNESS_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic
    const keys = [
        'harness-connector-9',
        'harness-connector-4',
        'harness-connector-5'
    ]

    assert.deepEqual(
        schematic.harnesses.connectors.map((harnessConnector) => [
            harnessConnector.key,
            harnessConnector.recordKey,
            harnessConnector.recordId,
            harnessConnector.typeLabel?.text
        ]),
        [
            [keys[0], 'schematic-record-3', 'record-9', 'BUS_A'],
            [keys[1], 'schematic-record-4', 'record-4', 'BUS_B'],
            [keys[2], 'schematic-record-5', 'record-5', 'BUS_C']
        ]
    )
    assert.deepEqual(
        schematic.harnesses.bundleLinks.map((link) => [
            link.key,
            link.connectorKey,
            link.entries
        ]),
        [
            ['harness-bundle-0', keys[0], ['LANE_A']],
            ['harness-bundle-1', keys[1], ['LANE_B']],
            ['harness-bundle-2', keys[2], ['LANE_C']]
        ]
    )
    assert.deepEqual(
        schematic.connectivityQa.findings.map((finding) => [
            finding.code,
            finding.connectorKey,
            finding.name
        ]),
        [
            [UNLINKED_SIGNAL, keys[0], 'LANE_A'],
            [UNLINKED_SIGNAL, keys[1], 'LANE_B'],
            [UNLINKED_SIGNAL, keys[2], 'LANE_C']
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
    assert.deepEqual(Probe.sharedKeys(historical), [
        'harnesses.connectors.key harness-connector-9 names 2',
        'recordId record-9 names 2'
    ])
    assert.deepEqual(Probe.looseReferences(historical), [
        'harnesses.bundleLinks.connectorKey harness-connector-9 names 2',
        'connectivityQa.findings.connectorKey harness-connector-9 names 2'
    ])
})

/**
 * Verifies every cross-sheet connector carries a key and a record id of its
 * own, and a net names the connectors on it by those keys.
 */
test('canonical parser names every cross-sheet connector once', () => {
    const data = Records.document(CONNECTOR_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic

    assert.deepEqual(
        schematic.crossSheetConnectors.connectors.map((row) => [
            row.key,
            row.recordId,
            row.name
        ]),
        [
            ['cross-sheet-connector-40', 'record-40', 'LINK_A'],
            ['cross-sheet-connector-5', 'record-5', 'LINK_B'],
            ['cross-sheet-connector-6', 'record-6', 'LINK_C'],
            ['cross-sheet-connector-7', 'record-7', 'LINK_D']
        ]
    )
    assert.deepEqual(
        schematic.nets.map((net) => [
            net.name,
            net.crossSheetConnectors.map((row) => row.key)
        ]),
        [
            ['LINK_A', ['cross-sheet-connector-40']],
            ['LINK_B', ['cross-sheet-connector-5']]
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
    assert.deepEqual(Probe.looseReferences(historical), [
        'nets.crossSheetConnectors.key cross-sheet-connector-40 names 2'
    ])
})

/**
 * Verifies a net names the connectors on it by their own keys in whatever
 * order it lists them, and a connector it lists twice by one key.
 */
test('connector copies on a net are named in any order', () => {
    const historical = Records.historicalDocument(
        Records.document(CONNECTOR_RECORDS)
    )
    const [first, second, , fourth] =
        historical.schematic.crossSheetConnectors.connectors.map(
            ({ key, name, x, y, style }) => ({ key, name, x, y, style })
        )
    const [net, ...nets] = historical.schematic.nets
    const { schematic } = AltiumSchematicReadModelKeyNormalizer.normalize({
        ...historical,
        schematic: {
            ...historical.schematic,
            nets: [
                {
                    ...net,
                    crossSheetConnectors: [fourth, second, first, fourth]
                },
                ...nets
            ]
        }
    })

    assert.deepEqual(
        schematic.nets[0].crossSheetConnectors.map((row) => [
            row.key,
            row.name
        ]),
        [
            ['cross-sheet-connector-7', 'LINK_D'],
            ['cross-sheet-connector-5', 'LINK_B'],
            ['cross-sheet-connector-40', 'LINK_A'],
            ['cross-sheet-connector-7', 'LINK_D']
        ]
    )
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies a net names each of two connectors that equal one another.
 */
test('equal connectors on a net are named one by one', () => {
    const schematic = Records.schematic(
        Records.document(EQUAL_CONNECTOR_RECORDS)
    )

    assert.deepEqual(
        schematic.nets.map((net) =>
            net.crossSheetConnectors.map((row) => row.key)
        ),
        [['cross-sheet-connector-3', 'cross-sheet-connector-4']]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies every hyperlink carries a key of its own and keeps the value its
 * record stores as drawing order.
 */
test('canonical parser names every hyperlink once', () => {
    const data = Records.document(HYPERLINK_RECORDS)
    const schematic = Records.schematic(data)

    assert.deepEqual(
        schematic.hyperlinks.map((link) => [
            link.key,
            link.indexInSheet,
            link.text
        ]),
        [
            ['schematic-hyperlink-2', -1, 'ONE'],
            ['schematic-hyperlink-3', -1, 'TWO'],
            ['schematic-hyperlink-40', 40, 'THREE'],
            ['schematic-hyperlink-5', 40, 'FOUR'],
            ['schematic-hyperlink-6', undefined, 'FIVE']
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(
        Probe.sharedKeys(Records.historicalDocument(data).schematic),
        [
            'hyperlinks.key schematic-hyperlink--1 names 2',
            'hyperlinks.key schematic-hyperlink-40 names 2'
        ]
    )
})

/**
 * Verifies the rooms of two sheet symbols with one drawing order carry a
 * key each.
 */
test('canonical parser names every repeated channel room once', () => {
    const schematic = Records.schematic(Records.document(CHANNEL_RECORDS))

    assert.deepEqual(
        schematic.repeatedChannels.rooms.map((room) => [
            room.key,
            room.sheetSymbolKey,
            room.channelName
        ]),
        [
            ['repeated-channel-4', 'schematic-record-2', 'CHAN'],
            ['repeated-channel-5', 'schematic-record-5', 'LANE']
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
})

/**
 * Verifies a record id names one record of the whole document: the
 * template keeps its record index, the directives whose drawing order is
 * that number are named by their own record, and a directive row that two
 * lists share stays one row.
 */
test('canonical parser names one record of the document by a record id', () => {
    const data = Records.document(RECORD_ID_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic
    const { directiveSemantics } = schematic

    assert.equal(schematic.template.identity.recordId, 'record-2')
    assert.deepEqual(
        directiveSemantics.noErc.map((row) => row.recordId),
        ['record-4', 'record-5']
    )
    assert.deepEqual(
        directiveSemantics.parameterSets.map((row) => [row.name, row.recordId]),
        [
            ['RULES_A', 'record-3'],
            ['DiffPair', 'record-6'],
            ['RULES_B', 'record-30']
        ]
    )
    assert.deepEqual(
        directiveSemantics.differentialPairs.map((row) => row.recordId),
        ['record-6']
    )
    assert.equal(
        directiveSemantics.differentialPairs[0],
        directiveSemantics.parameterSets[1]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.sharedKeys(historical), [
        'recordId record-2 names 4'
    ])
})

/**
 * Verifies the rows of streams that spell their field names in upper case
 * are named the same way in every record family.
 */
test('canonical parser names the rows of every family under any field spelling', () => {
    const documents = [
        [UNORDERED_CODE_RECORDS],
        [SHARED_ORDER_CODE_RECORDS],
        [[], HARNESS_RECORDS],
        [CONNECTOR_RECORDS],
        [HYPERLINK_RECORDS],
        [CHANNEL_RECORDS],
        [RECORD_ID_RECORDS]
    ]

    for (const streams of documents) {
        const schematic = Records.schematic(Records.document(...streams))
        const upperCased = Records.schematic(
            Records.document(
                ...streams.map((records) => records.map(Records.upperCased))
            )
        )

        assert.notEqual(Probe.keys(schematic).length, 0)
        assert.deepEqual(Probe.keys(upperCased), Probe.keys(schematic))
        assert.deepEqual(Probe.sharedKeys(upperCased), [])
        assert.deepEqual(Probe.looseReferences(upperCased), [])
    }
})
