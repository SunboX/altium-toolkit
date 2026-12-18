// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicReadModelKeyNormalizer } from '../src/convergence/AltiumSchematicReadModelKeyNormalizer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicReadModelKeyTestProbe } from './core/SchematicReadModelKeyTestProbe.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory
const Probe = SchematicReadModelKeyTestProbe

const LIBRARY_MODEL =
    '|ModelType=PCBLIB|DatafileCount=1|ModelDatafileEntity0=SHAPES' +
    '|ModelDatafileKind0=PCBLib|IsCurrent=T'
const SHARED_MODEL_KEY =
    'implementations.implementations.key schematic-implementation--1 names 2'

/**
 * Builds one fake model record the way native streams store it, without a
 * drawing order of its own.
 * @param {number} owner Owner index of the model.
 * @param {string} fields Model fields.
 * @returns {string}
 */
function model(owner, fields) {
    return '|RECORD=45|OwnerIndex=' + owner + '|IndexInSheet=-1' + fields
}

/**
 * Builds one fake current model record that names a model and its library.
 * @param {number} owner Owner index of the model.
 * @param {string} label Fake model label.
 * @returns {string}
 */
function libraryModel(owner, label) {
    return model(owner, '|ModelName=SHAPE_' + label + LIBRARY_MODEL)
}

// Parts A and B are native objects one and ten. Neither stores a drawing
// order, and their models store minus one in its place.
const PART_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    ...Streams.partRecords(10, 'B', 200)
]
// Parts C, D and E store the same drawing order. They are records two, five
// and nine; part C is native object one and part D is object four.
const SHARED_ORDER_RECORDS = [
    Records.part(7, 'C', 100),
    '|RECORD=44|OwnerIndex=1',
    libraryModel(2, 'C'),
    Records.part(7, 'D', 200),
    '|RECORD=44|OwnerIndex=4',
    libraryModel(5, 'D'),
    model(5, '|ModelName=TRACE_D|ModelType=SIM|DatafileCount=0'),
    Records.part(7, 'E', 300)
]
// Part A stores no drawing order and is record two. The drawing order of
// part B, record eleven and native object ten, is that record index, and the
// drawing order of part C is the record index of part B.
const RECORD_INDEX_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    Records.part(2, 'B', 200),
    '|RECORD=44|OwnerIndex=10',
    libraryModel(11, 'B'),
    Records.part(11, 'C', 300),
    Records.part(20, 'D', 400)
]
// The model lists are records three, six, nine, twelve and fifteen. Two of
// them store minus one in place of a drawing order, two store the same
// drawing order, and the last one stores none.
const MODEL_LIST_RECORDS = [
    Records.part(7, 'C', 100),
    '|RECORD=44|OwnerIndex=1|IndexInSheet=-1',
    libraryModel(2, 'C'),
    Records.part(8, 'D', 200),
    '|RECORD=44|OwnerIndex=4|IndexInSheet=-1',
    libraryModel(5, 'D'),
    Records.part(9, 'E', 300),
    '|RECORD=44|OwnerIndex=7|IndexInSheet=30',
    libraryModel(8, 'E'),
    Records.part(10, 'F', 400),
    '|RECORD=44|OwnerIndex=10|IndexInSheet=30',
    libraryModel(11, 'F'),
    Records.part(11, 'G', 500),
    '|RECORD=44|OwnerIndex=13',
    libraryModel(14, 'G')
]
// Records of a schematic that is not stored as a compound document address
// their owner by its drawing order: the model list by the order of parts F
// and G, which share it, and the models by the order of the list.
const TEXT_RECORDS = [
    Records.part(20, 'F', 80),
    '|RECORD=44|IndexInSheet=30|OwnerIndex=20',
    '|RECORD=45|OwnerIndex=30|IndexInSheet=-1|ModelName=SHAPE_F' +
        LIBRARY_MODEL,
    '|RECORD=45|OwnerIndex=30|IndexInSheet=-1|ModelName=TRACE_F' +
        '|ModelType=SIM|DatafileCount=0',
    Records.part(20, 'G', 180),
    Records.part(21, 'H', 280)
]
// Every part and every model stores a drawing order of its own.
const DISTINCT_RECORDS = [
    Records.part(7, 'C', 100),
    '|RECORD=44|OwnerIndex=1|IndexInSheet=3',
    '|RECORD=45|OwnerIndex=2|IndexInSheet=20|ModelName=SHAPE_C' + LIBRARY_MODEL,
    '|RECORD=45|OwnerIndex=2|IndexInSheet=21|ModelName=TRACE_C' +
        '|ModelType=SIM|DatafileCount=0',
    Records.part(8, 'D', 200),
    Records.parameterSet(9, 'RULES_A', 200)
]

/**
 * Lists the key, the record and the part of every model of one schematic.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {[string, string, string | undefined][]} Key, record key and part key per model.
 */
function modelRows(schematic) {
    return schematic.implementations.implementations.map((implementation) => [
        implementation.key,
        implementation.recordKey,
        implementation.ownerComponentKey
    ])
}

/**
 * Lists the key, the record and the model keys of every part row.
 * @param {Record<string, any>[]} components Part rows of one read model.
 * @returns {[string, string, string[]][]} Key, record key and model keys per part.
 */
function partRows(components) {
    return components.map((component) => [
        component.componentKey,
        component.recordKey,
        component.implementationKeys
    ])
}

/**
 * Lists the binding status and the model count of every part.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {[string, string, number][]} Part key, status and model count.
 */
function bindingStatuses(schematic) {
    return schematic.bindings.components.map((component) => [
        component.componentKey,
        component.status,
        component.implementationKeys.length
    ])
}

/**
 * Verifies a model that stores no drawing order is named by its record, so
 * the models of a document carry a key each, and the parts list the models
 * they own by those keys. The historical parser names all of them alike.
 */
test('canonical parser names every model of a part by its record', () => {
    const data = Records.document(PART_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic
    const parts = [
        [
            'schematic-component-2',
            'schematic-record-2',
            ['schematic-implementation-6']
        ],
        [
            'schematic-component-11',
            'schematic-record-11',
            ['schematic-implementation-15']
        ]
    ]

    assert.deepEqual(modelRows(schematic), [
        [
            'schematic-implementation-6',
            'schematic-record-6',
            'schematic-component-2'
        ],
        [
            'schematic-implementation-15',
            'schematic-record-15',
            'schematic-component-11'
        ]
    ])
    assert.deepEqual(partRows(schematic.implementations.components), parts)
    assert.deepEqual(partRows(schematic.bindings.components), parts)
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
    assert.deepEqual(Probe.sharedKeys(historical), [SHARED_MODEL_KEY])
})

/**
 * Verifies a drawing order names the first part that carries it and every
 * later part with that drawing order is named by its record. Each part is
 * bound through the models it owns alone, and a part without a model stays
 * external.
 */
test('canonical parser keeps a drawing order on the first part that carries it', () => {
    const schematic = Records.schematic(Records.document(SHARED_ORDER_RECORDS))

    assert.deepEqual(modelRows(schematic), [
        [
            'schematic-implementation-4',
            'schematic-record-4',
            'schematic-component-7'
        ],
        [
            'schematic-implementation-7',
            'schematic-record-7',
            'schematic-component-5'
        ],
        [
            'schematic-implementation-8',
            'schematic-record-8',
            'schematic-component-5'
        ]
    ])
    assert.deepEqual(partRows(schematic.implementations.components), [
        [
            'schematic-component-7',
            'schematic-record-2',
            ['schematic-implementation-4']
        ],
        [
            'schematic-component-5',
            'schematic-record-5',
            ['schematic-implementation-7', 'schematic-implementation-8']
        ]
    ])
    assert.deepEqual(bindingStatuses(schematic), [
        ['schematic-component-7', 'resolved', 1],
        ['schematic-component-5', 'resolved', 2],
        ['schematic-component-9', 'external', 0]
    ])
    assert.deepEqual(schematic.bindings.summary, {
        componentCount: 3,
        resolvedCount: 2,
        unresolvedCount: 0,
        staleCount: 0,
        externalCount: 1
    })
    assert.deepEqual(
        schematic.displayModes.components.map((component) => [
            component.componentKey,
            component.recordKey
        ]),
        [
            ['schematic-component-7', 'schematic-record-2'],
            ['schematic-component-5', 'schematic-record-5'],
            ['schematic-component-9', 'schematic-record-9']
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies a number names one part only: a part whose drawing order is the
 * record index that names another part is named by its own record index,
 * and so is the part whose drawing order that record index is in turn. A
 * drawing order that no record index claims stays, and every model follows
 * the part that owns it.
 */
test('canonical parser names one part only by a record index', () => {
    const schematic = Records.schematic(Records.document(RECORD_INDEX_RECORDS))

    assert.deepEqual(bindingStatuses(schematic), [
        ['schematic-component-2', 'stale', 1],
        ['schematic-component-11', 'resolved', 1],
        ['schematic-component-14', 'external', 0],
        ['schematic-component-20', 'external', 0]
    ])
    assert.deepEqual(modelRows(schematic), [
        [
            'schematic-implementation-6',
            'schematic-record-6',
            'schematic-component-2'
        ],
        [
            'schematic-implementation-13',
            'schematic-record-13',
            'schematic-component-11'
        ]
    ])
    assert.deepEqual(schematic.bindings.summary, {
        componentCount: 4,
        resolvedCount: 1,
        unresolvedCount: 0,
        staleCount: 1,
        externalCount: 2
    })
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
})

/**
 * Verifies the model list a model names is told apart the same way: a list
 * that stores no drawing order of zero or above is named by its record, a
 * drawing order names the first list that carries it, and a list that
 * stores nothing stays unnamed, as the historical parser leaves it.
 */
test('canonical parser names every model list once', () => {
    const { implementations } = Records.schematic(
        Records.document(MODEL_LIST_RECORDS)
    )

    assert.deepEqual(
        implementations.implementations.map((implementation) => [
            implementation.modelName,
            implementation.ownerComponentKey,
            implementation.ownerListKey
        ]),
        [
            [
                'SHAPE_C',
                'schematic-component-7',
                'schematic-implementation-list-3'
            ],
            [
                'SHAPE_D',
                'schematic-component-8',
                'schematic-implementation-list-6'
            ],
            [
                'SHAPE_E',
                'schematic-component-9',
                'schematic-implementation-list-30'
            ],
            [
                'SHAPE_F',
                'schematic-component-10',
                'schematic-implementation-list-12'
            ],
            ['SHAPE_G', 'schematic-component-11', undefined]
        ]
    )
})

/**
 * Verifies the rows of a schematic that is not stored as a compound
 * document are named by the same rule. Its records name no native owner, so
 * the models stay with the part that keeps the drawing order they address,
 * and the other part with that drawing order carries no model.
 */
test('canonical parser names the rows of a record text by the same rule', () => {
    const text = Records.recordText(TEXT_RECORDS)
    const schematic = Records.schematic(text)
    const historical = Records.historicalDocument(text).schematic
    const models = ['schematic-implementation-3', 'schematic-implementation-4']

    assert.deepEqual(
        schematic.implementations.implementations.map((implementation) => [
            implementation.key,
            implementation.ownerComponentKey,
            implementation.ownerListKey
        ]),
        models.map((key) => [
            key,
            'schematic-component-20',
            'schematic-implementation-list-30'
        ])
    )
    assert.deepEqual(partRows(schematic.implementations.components), [
        ['schematic-component-20', 'schematic-record-1', models]
    ])
    assert.deepEqual(bindingStatuses(schematic), [
        ['schematic-component-20', 'resolved', 2],
        ['schematic-component-5', 'external', 0],
        ['schematic-component-21', 'external', 0]
    ])
    assert.deepEqual(
        schematic.displayModes.components.map(
            (component) => component.componentKey
        ),
        [
            'schematic-component-20',
            'schematic-component-5',
            'schematic-component-21'
        ]
    )
    assert.deepEqual(Probe.sharedKeys(schematic), [])
    assert.deepEqual(Probe.looseReferences(schematic), [])
    // The historical parser binds both parts with that drawing order
    // through the same models.
    assert.deepEqual(bindingStatuses(historical), [
        ['schematic-component-20', 'resolved', 2],
        ['schematic-component-20', 'resolved', 2],
        ['schematic-component-21', 'external', 0]
    ])
})

/**
 * Verifies the rows of a stream that spells its field names in upper case
 * are named the same way.
 */
test('canonical parser names rows the same under any field spelling', () => {
    for (const records of [SHARED_ORDER_RECORDS, RECORD_INDEX_RECORDS]) {
        const schematic = Records.schematic(Records.document(records))
        const upperCased = Records.schematic(
            Records.document(records.map(Records.upperCased))
        )

        assert.deepEqual(modelRows(upperCased), modelRows(schematic))
        assert.deepEqual(
            partRows(upperCased.bindings.components),
            partRows(schematic.bindings.components)
        )
        assert.deepEqual(
            partRows(upperCased.implementations.components),
            partRows(schematic.implementations.components)
        )
        assert.deepEqual(Probe.sharedKeys(upperCased), [])
    }
})

/**
 * Verifies a document whose keys name one row each keeps them: the parser
 * names its rows as the historical parser does, and the normalizer hands
 * back the model it was given.
 */
test('key normalizer keeps a document whose keys name one row each', () => {
    const data = Records.document(DISTINCT_RECORDS)
    const native = Records.parse(data).extensions.altium.native
    const historical = Records.historicalDocument(data)

    assert.equal(
        AltiumSchematicReadModelKeyNormalizer.normalize(historical),
        historical
    )
    assert.equal(
        AltiumSchematicReadModelKeyNormalizer.normalize(native),
        native
    )
    assert.deepEqual(
        modelRows(native.schematic).map(([key]) => key),
        ['schematic-implementation-20', 'schematic-implementation-21']
    )
    assert.deepEqual(
        modelRows(native.schematic).map(([key]) => key),
        modelRows(historical.schematic).map(([key]) => key)
    )
    assert.deepEqual(
        native.schematic.bindings.components.map(
            (component) => component.componentKey
        ),
        ['schematic-component-7', 'schematic-component-8']
    )
    assert.deepEqual(
        native.schematic.directiveSemantics.parameterSets.map(
            (parameterSet) => parameterSet.recordId
        ),
        ['record-9']
    )
})

/**
 * Verifies the normalizer renames a historical model as a structurally
 * shared view: read models without a renamed row stay the ones it was
 * given, a second pass changes nothing, and a model without ownership rows
 * is left alone.
 */
test('key normalizer shares the read models it does not rename', () => {
    const historical = Records.historicalDocument(
        Records.document(PART_RECORDS)
    )
    const normalized =
        AltiumSchematicReadModelKeyNormalizer.normalize(historical)
    const unowned = { schematic: { lines: [] } }

    assert.notEqual(normalized, historical)
    assert.deepEqual(Probe.sharedKeys(historical.schematic), [SHARED_MODEL_KEY])
    assert.deepEqual(Probe.sharedKeys(normalized.schematic), [])
    assert.deepEqual(
        modelRows(normalized.schematic).map(([key]) => key),
        ['schematic-implementation-6', 'schematic-implementation-15']
    )
    assert.equal(normalized.schematic.ownership, historical.schematic.ownership)
    assert.equal(
        normalized.schematic.displayModes,
        historical.schematic.displayModes
    )
    assert.equal(
        normalized.schematic.implementations.components,
        historical.schematic.implementations.components
    )
    assert.equal(
        AltiumSchematicReadModelKeyNormalizer.normalize(normalized),
        normalized
    )
    assert.equal(
        AltiumSchematicReadModelKeyNormalizer.normalize(unowned),
        unowned
    )
    assert.equal(
        AltiumSchematicReadModelKeyNormalizer.normalize(undefined),
        undefined
    )
})
