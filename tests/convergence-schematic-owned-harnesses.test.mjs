// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicFidelityNormalizer } from '../src/convergence/AltiumSchematicFidelityNormalizer.mjs'
import { AltiumSchematicHarnessQaNormalizer } from '../src/convergence/AltiumSchematicHarnessQaNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory

const SIGNAL_HARNESS =
    '|RECORD=218|IndexInSheet=3|OwnerPartId=-1|LineWidth=1|Color=15254943' +
    '|LocationCount=2|X1=280|Y1=180|X2=340|Y2=180'
// The sheet symbol is native object ten; its entries name harness types.
const PRIMARY_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    Records.sheetSymbol(1, 100, 250),
    Records.sheetEntry(10, 'PORT_A', 2, '|HarnessType=BUS_A'),
    Records.sheetEntry(10, 'PORT_X', 4, '|HarnessType=BUS_X')
]
// The auxiliary stream numbers its own objects: the connectors are objects
// zero and one. Records of the first connector store no owner number.
const HARNESS_RECORDS = [
    Records.harnessConnector(220),
    Records.harnessConnector(300),
    Records.harnessEntry(null, 'LANE_A', 1),
    Records.harnessEntry(1, 'LANE_B', 2, '|HarnessType=BUS_Z'),
    Records.harnessEntry(null, 'LANE_C', 3),
    Records.harnessTypeLabel(null, 'BUS_A', 230),
    Records.harnessTypeLabel(1, 'BUS_B', 310)
]
const UNRESOLVED_TYPE =
    'schematic.connectivity.harness-sheet-entry-unresolved-type'
const UNLINKED_SIGNAL = 'schematic.connectivity.harness-entry-unlinked-signal'
const TYPE_MISMATCH = 'schematic.connectivity.harness-type-mismatch'

/**
 * Lists the entries and the type label of every harness connector.
 * @param {Record<string, any>} harnesses Harness read model.
 * @returns {[string[], string | undefined][]} Entry names and type per connector.
 */
function connectorContents(harnesses) {
    return harnesses.connectors.map((connector) => [
        (connector.entries || []).map((entry) => entry.name),
        connector.typeLabel?.text
    ])
}

/**
 * Lists the harness findings of one connectivity report.
 * @param {Record<string, any>} report Connectivity report.
 * @returns {[string, string][]} Finding code and name per harness finding.
 */
function harnessFindings(report) {
    return report.findings
        .filter((finding) => finding.code.includes('.harness-'))
        .map((finding) => [finding.code, finding.name])
}

/**
 * Lists the texts the renderer draws for the harnesses of one document.
 * @param {Record<string, any>} documentModel Native renderer document.
 * @returns {string[]} Harness texts in drawing order.
 */
function drawnHarnessTexts(documentModel) {
    const markup = SchematicSvgRenderer.render(documentModel)
    const harnessMarkup = markup.slice(
        markup.indexOf('<g class="schematic-harnesses">'),
        markup.indexOf('<g class="schematic-images">')
    )

    return [...harnessMarkup.matchAll(/>([A-Z_]+)</g)].map((match) => match[1])
}

/**
 * Verifies a harness connector carries the entries and the type label that
 * address it within the auxiliary stream, including the records of the
 * first connector, which store no owner number.
 */
test('canonical parser hands harness connectors the records they own', () => {
    const data = Records.document(PRIMARY_RECORDS, [
        ...HARNESS_RECORDS,
        SIGNAL_HARNESS
    ])
    const { harnesses } = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic.harnesses

    assert.deepEqual(connectorContents(harnesses), [
        [['LANE_A', 'LANE_C'], 'BUS_A'],
        [['LANE_B'], 'BUS_B']
    ])
    assert.deepEqual(
        harnesses.connectors[0].entries.map((entry) => [
            entry.key,
            entry.recordKey,
            entry.distanceFromTop
        ]),
        [
            ['harness-entry-17', 'schematic-record-17', 100],
            ['harness-entry-19', 'schematic-record-19', 300]
        ]
    )
    assert.deepEqual(harnesses.bundleLinks, [
        {
            key: 'harness-bundle-0',
            connectorKey: 'harness-connector-15',
            harnessType: 'BUS_A',
            entries: ['LANE_A', 'LANE_C'],
            signalHarnessKeys: ['signal-harness-22']
        },
        {
            key: 'harness-bundle-1',
            connectorKey: 'harness-connector-16',
            harnessType: 'BUS_B',
            entries: ['LANE_B'],
            signalHarnessKeys: ['signal-harness-22']
        }
    ])
    assert.deepEqual(harnesses.signalHarnesses, historical.signalHarnesses)
    // The historical parser resolves owner numbers that count the objects
    // of the auxiliary stream the same way.
    assert.deepEqual(connectorContents(historical), [
        [['LANE_A', 'LANE_C'], 'BUS_A'],
        [['LANE_B'], 'BUS_B']
    ])
})

/**
 * Verifies the harness records of a stream that spells its field names in
 * upper case, as native streams spell the auxiliary owner flag, resolve the
 * same way.
 */
test('canonical parser reads harness owners under any field spelling', () => {
    const upperCased = Records.schematic(
        Records.document(
            PRIMARY_RECORDS.map(Records.upperCased),
            HARNESS_RECORDS.map(Records.upperCased)
        )
    )

    assert.deepEqual(
        upperCased.harnesses,
        Records.schematic(Records.document(PRIMARY_RECORDS, HARNESS_RECORDS))
            .harnesses
    )
    assert.deepEqual(connectorContents(upperCased.harnesses), [
        [['LANE_A', 'LANE_C'], 'BUS_A'],
        [['LANE_B'], 'BUS_B']
    ])
})

/**
 * Verifies the ownership sidecar links a harness record that stores an
 * owner number of its own stream to that connector under any spelling of
 * the flag.
 */
test('canonical parser links numbered auxiliary records in the ownership sidecar', () => {
    const { ownership } = Records.schematic(
        Records.document(
            PRIMARY_RECORDS.map(Records.upperCased),
            HARNESS_RECORDS.map(Records.upperCased)
        )
    )

    assert.equal(
        ownership.parentsByChildKey['schematic-record-18'].parentKey,
        'schematic-record-16'
    )
    assert.equal(
        ownership.parentsByChildKey['schematic-record-21'].parentKey,
        'schematic-record-16'
    )
})

/**
 * Verifies the ownership sidecar and the harness read model hand every
 * connector the same records under any field spelling, including the
 * records of the first connector, which store no owner number.
 */
test('canonical parser links harness records in the ownership sidecar as their connector owns them', () => {
    for (const spelled of [(record) => record, Records.upperCased]) {
        const { harnesses, ownership } = Records.schematic(
            Records.document(
                PRIMARY_RECORDS.map(spelled),
                HARNESS_RECORDS.map(spelled)
            )
        )
        const ownedKeys = harnesses.connectors.map((connector) =>
            ownership.childrenByParentKey[connector.recordKey].map(
                (child) => child.key
            )
        )

        assert.deepEqual(ownedKeys, [
            [
                'schematic-record-17',
                'schematic-record-19',
                'schematic-record-20'
            ],
            ['schematic-record-18', 'schematic-record-21']
        ])
        assert.deepEqual(
            ownedKeys,
            harnesses.connectors.map((connector) => [
                ...connector.entries.map((entry) => entry.recordKey),
                connector.typeLabel.recordKey
            ])
        )
    }
})

/**
 * Verifies the harness findings of the connectivity report describe the
 * sheet entries and harness connectors of the normalized model: a harness
 * type is known once its type label sits on a connector, and a type label
 * can disagree with an entry of the same connector.
 */
test('canonical parser reports harness findings of the owned records', () => {
    const data = Records.document(PRIMARY_RECORDS, [
        ...HARNESS_RECORDS,
        SIGNAL_HARNESS
    ])
    const { connectivityQa } = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic.connectivityQa

    assert.deepEqual(harnessFindings(connectivityQa), [
        [UNRESOLVED_TYPE, 'PORT_X'],
        [TYPE_MISMATCH, 'LANE_B']
    ])
    assert.deepEqual(connectivityQa.summary, {
        ...historical.summary,
        findingCount: 3,
        harnessFindingCount: 2,
        unresolvedHarnessTypeCount: 1,
        unlinkedHarnessEntryCount: 0,
        harnessTypeMismatchCount: 1
    })
    assert.deepEqual(
        connectivityQa.findings.filter(
            (finding) => !finding.code.includes('.harness-')
        ),
        historical.findings.filter(
            (finding) => !finding.code.includes('.harness-')
        )
    )
    assert.deepEqual(harnessFindings(historical), [[TYPE_MISMATCH, 'LANE_B']])
})

/**
 * Verifies every entry of a connector without a signal harness is reported
 * once the entries sit on their connector.
 */
test('canonical parser reports owned harness entries without a signal harness', () => {
    const { connectivityQa } = Records.schematic(
        Records.document(PRIMARY_RECORDS, HARNESS_RECORDS)
    )

    assert.deepEqual(harnessFindings(connectivityQa), [
        [UNRESOLVED_TYPE, 'PORT_X'],
        [UNLINKED_SIGNAL, 'LANE_A'],
        [UNLINKED_SIGNAL, 'LANE_C'],
        [UNLINKED_SIGNAL, 'LANE_B'],
        [TYPE_MISMATCH, 'LANE_B']
    ])
    assert.equal(connectivityQa.summary.harnessFindingCount, 5)
    assert.equal(connectivityQa.summary.unlinkedHarnessEntryCount, 3)
})

/**
 * Verifies the report normalizer replaces stale harness findings in place:
 * ahead of the pin findings and their counters, as the historical report
 * orders them, and shares a report that already matches the model.
 */
test('harness report normalizer keeps the order of the historical report', () => {
    const harnesses = {
        connectors: [
            {
                key: 'harness-connector-5',
                entries: [{ key: 'harness-entry-6', name: 'LANE_A' }],
                typeLabel: { text: 'BUS_A' }
            }
        ],
        bundleLinks: [
            {
                key: 'harness-bundle-0',
                connectorKey: 'harness-connector-5',
                harnessType: 'BUS_A',
                entries: ['LANE_A']
            }
        ]
    }
    const pinFinding = { code: 'schematic.pin.hidden-name', name: 'SIG_A' }
    const netFinding = { code: 'schematic.connectivity.dangling-label' }
    const schematic = {
        sheetEntries: [{ name: 'PORT_A', harnessType: 'BUS_A', x: 1, y: 2 }],
        harnesses,
        connectivityQa: {
            schema: 'altium-toolkit.schematic.connectivity-qa.a1',
            summary: {
                netCount: 4,
                findingCount: 3,
                danglingLabelCount: 1,
                harnessFindingCount: 1,
                unresolvedHarnessTypeCount: 1,
                unlinkedHarnessEntryCount: 0,
                hiddenPinLabelCount: 1
            },
            findings: [
                netFinding,
                { code: UNRESOLVED_TYPE, name: 'PORT_A', harnessType: 'BUS_A' },
                pinFinding
            ]
        }
    }
    const normalized = AltiumSchematicHarnessQaNormalizer.normalize(schematic)

    assert.deepEqual(
        normalized.connectivityQa.findings.map((finding) => finding.code),
        [netFinding.code, UNLINKED_SIGNAL, pinFinding.code]
    )
    assert.deepEqual(Object.entries(normalized.connectivityQa.summary), [
        ['netCount', 4],
        ['findingCount', 3],
        ['danglingLabelCount', 1],
        ['harnessFindingCount', 1],
        ['unresolvedHarnessTypeCount', 0],
        ['unlinkedHarnessEntryCount', 1],
        ['hiddenPinLabelCount', 1]
    ])
    assert.equal(normalized.harnesses, harnesses)
    assert.equal(
        AltiumSchematicHarnessQaNormalizer.normalize(normalized),
        normalized
    )
    assert.equal(
        AltiumSchematicHarnessQaNormalizer.normalize({ lines: [] })
            .connectivityQa,
        undefined
    )
})

/**
 * Verifies the renderer draws every harness entry and type label on the
 * connector that owns it, with entry distances in sheet units, whether the
 * document was normalized on import or comes from the historical parser.
 */
test('schematic renderer draws harness records on the connector that owns them', () => {
    const data = Records.document(
        PRIMARY_RECORDS.map(Records.upperCased),
        [...HARNESS_RECORDS, SIGNAL_HARNESS].map(Records.upperCased)
    )
    const documents = [
        Records.parse(data).extensions.altium.native,
        Records.historicalDocument(data)
    ]

    for (const documentModel of documents) {
        const drawn =
            AltiumSchematicFidelityNormalizer.normalize(documentModel).schematic
                .harnesses

        assert.deepEqual(
            drawn.connectors.map((connector) => [
                connector.entries.map((entry) => [
                    entry.name,
                    entry.distanceFromTop
                ]),
                connector.typeLabel.text
            ]),
            [
                [
                    [
                        ['LANE_A', 10],
                        ['LANE_C', 30]
                    ],
                    'BUS_A'
                ],
                [[['LANE_B', 20]], 'BUS_B']
            ]
        )
        assert.deepEqual(
            drawn.bundleLinks.map((link) => [link.harnessType, link.entries]),
            [
                ['BUS_A', ['LANE_A', 'LANE_C']],
                ['BUS_B', ['LANE_B']]
            ]
        )
        assert.deepEqual(drawnHarnessTexts(documentModel), [
            'LANE_A',
            'LANE_C',
            'BUS_A',
            'LANE_B',
            'BUS_B'
        ])
    }
})

/**
 * Verifies a connector that owns no record natively is drawn without the
 * entries a tolerant owner lookup handed it.
 */
test('schematic renderer drops harness records a connector does not own', () => {
    const documentModel = Records.historicalDocument(
        Records.document(
            [],
            [
                Records.harnessConnector(220),
                Records.harnessConnector(300),
                Records.harnessEntry(1, 'LANE_B', 2),
                Records.harnessTypeLabel(1, 'BUS_B', 310)
            ]
        )
    )
    const stale = {
        ...documentModel,
        schematic: {
            ...documentModel.schematic,
            harnesses: {
                ...documentModel.schematic.harnesses,
                connectors: documentModel.schematic.harnesses.connectors.map(
                    (connector) => ({
                        ...connector,
                        entries: [{ name: 'LANE_STALE', distanceFromTop: 100 }],
                        typeLabel: { text: 'BUS_STALE' }
                    })
                )
            }
        }
    }
    const drawn =
        AltiumSchematicFidelityNormalizer.normalize(stale).schematic.harnesses

    assert.deepEqual(connectorContents(drawn), [
        [[], undefined],
        [['LANE_B'], 'BUS_B']
    ])
    assert.equal('entries' in drawn.connectors[0], false)
    assert.equal('typeLabel' in drawn.connectors[0], false)
})
