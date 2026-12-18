// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory

/**
 * Builds one fake model record the way native streams store it, without a
 * drawing order of its own.
 * @param {number} owner Object number of the model list.
 * @param {string} fields Model fields.
 * @returns {string}
 */
function model(owner, fields) {
    return '|RECORD=45|OwnerIndex=' + owner + '|IndexInSheet=-1' + fields
}

// Part C is native object one and owns two models through its model list,
// object two. The drawing order of part D equals that object number. Part E
// is object ten; its current model names no model and no library.
const MODEL_RECORDS = [
    Records.part(7, 'C', 100),
    '|RECORD=44|OwnerIndex=1',
    model(
        2,
        '|ModelName=SHAPE_C|ModelType=PCBLIB|Description=Outline' +
            '|DatafileCount=1|ModelDatafileEntity0=SHAPES' +
            '|ModelDatafileKind0=PCBLib|IsCurrent=T'
    ),
    '|RECORD=46|OwnerIndex=3',
    '|RECORD=47|OwnerIndex=4|DesIntf=1|DesImpCount=1|DesImp0=A1',
    '|RECORD=48|OwnerIndex=3',
    Records.parameter(6, 'GRADE', 'FINE'),
    model(2, '|ModelName=TRACE_C|ModelType=SIM|DatafileCount=0'),
    Records.part(2, 'D', 200),
    Records.part(5, 'E', 300),
    '|RECORD=44|OwnerIndex=10',
    model(11, '|ModelType=PCBLIB|DatafileCount=0|IsCurrent=T')
]

/**
 * Lists the part and the owned records of every model of one schematic.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {object[]} Record key, part, map definers and parameters per model.
 */
function modelOwners(schematic) {
    return schematic.implementations.implementations.map((implementation) => ({
        recordKey: implementation.recordKey,
        part: implementation.ownerComponentKey,
        mapDefiners: (implementation.mapDefiners || []).map(
            (mapDefiner) => mapDefiner.recordKey
        ),
        parameters: (implementation.parameters || []).map((parameter) => [
            parameter.name,
            parameter.value
        ])
    }))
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
 * Verifies a model belongs to the part whose model list its owner index
 * addresses as a native object number, and carries the map definers and
 * parameters of its own lists. The historical lookup hands the models of
 * one part to the part whose drawing order equals that object number.
 */
test('canonical parser hands parts the models they own', () => {
    const data = Records.document(MODEL_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic

    assert.deepEqual(modelOwners(schematic), [
        {
            recordKey: 'schematic-record-4',
            part: 'schematic-component-7',
            mapDefiners: ['schematic-record-6'],
            parameters: [['GRADE', 'FINE']]
        },
        {
            recordKey: 'schematic-record-9',
            part: 'schematic-component-7',
            mapDefiners: [],
            parameters: []
        },
        {
            recordKey: 'schematic-record-13',
            part: 'schematic-component-5',
            mapDefiners: [],
            parameters: []
        }
    ])
    assert.deepEqual(
        schematic.implementations.components.map((component) => [
            component.componentKey,
            component.recordKey,
            component.libReference,
            component.implementationKeys.length
        ]),
        [
            ['schematic-component-7', 'schematic-record-2', 'BOX_C', 2],
            ['schematic-component-5', 'schematic-record-11', 'BOX_E', 1]
        ]
    )
    assert.deepEqual(
        modelOwners(historical).map((owner) => [owner.recordKey, owner.part]),
        [
            ['schematic-record-4', 'schematic-component-2'],
            ['schematic-record-9', 'schematic-component-2'],
            ['schematic-record-13', undefined]
        ]
    )
    assert.deepEqual(
        modelOwners(historical).flatMap((owner) => [
            ...owner.mapDefiners,
            ...owner.parameters
        ]),
        []
    )
})

/**
 * Verifies a model keeps every field the historical parser reads from its
 * own record, in the same order, next to its native part. Its key names
 * that model alone, where the historical parser names every model that
 * stores no drawing order alike.
 */
test('canonical parser keeps the fields of an owned model', () => {
    const data = Records.document(MODEL_RECORDS)
    const [implementation] =
        Records.schematic(data).implementations.implementations
    const [historical] =
        Records.historicalDocument(data).schematic.implementations
            .implementations

    assert.deepEqual(Object.keys(implementation), [
        'key',
        'recordKey',
        'ownerComponentKey',
        'modelName',
        'modelType',
        'description',
        'isCurrent',
        'targetLibraries',
        'mapDefiners',
        'parameters'
    ])
    assert.deepEqual(implementation.mapDefiners, [
        {
            recordKey: 'schematic-record-6',
            designatorInterface: '1',
            implementationDesignators: ['A1']
        }
    ])
    assert.equal(implementation.key, 'schematic-implementation-4')
    assert.equal(historical.key, 'schematic-implementation--1')
    assert.deepEqual(
        {
            ...implementation,
            key: undefined,
            ownerComponentKey: undefined,
            mapDefiners: undefined,
            parameters: undefined
        },
        {
            ...historical,
            key: undefined,
            ownerComponentKey: undefined,
            mapDefiners: undefined,
            parameters: undefined
        }
    )
})

/**
 * Verifies the binding of a part follows the models it owns: a part with a
 * current model and its library is resolved, a part without a model stays
 * external, and a current model that names nothing is stale.
 */
test('canonical parser derives part bindings from the owned models', () => {
    const data = Records.document(MODEL_RECORDS)
    const { bindings } = Records.schematic(data)

    assert.deepEqual(bindingStatuses({ bindings }), [
        ['schematic-component-7', 'resolved', 2],
        ['schematic-component-2', 'external', 0],
        ['schematic-component-5', 'stale', 1]
    ])
    assert.deepEqual(bindings.summary, {
        componentCount: 3,
        resolvedCount: 1,
        unresolvedCount: 0,
        staleCount: 1,
        externalCount: 1
    })
    assert.deepEqual(bindings.components[0].targetLibraries, [
        { entity: 'SHAPES', kind: 'pcblib', fileName: 'SHAPES.PcbLib' }
    ])
    assert.deepEqual(bindings.components[2].reasons, [
        'current model name is missing',
        'current model target library is missing'
    ])
    // The historical lookup binds the models to the part whose drawing
    // order equals the object number of the model list.
    assert.deepEqual(
        bindingStatuses(Records.historicalDocument(data).schematic),
        [
            ['schematic-component-7', 'external', 0],
            ['schematic-component-2', 'resolved', 2],
            ['schematic-component-5', 'external', 0]
        ]
    )
})

/**
 * Verifies a model list that carries a drawing order is still named on its
 * models, as the historical parser names it.
 */
test('canonical parser names the model list of an owned model', () => {
    const { implementations } = Records.schematic(
        Records.document([
            Records.part(7, 'C', 100),
            '|RECORD=44|OwnerIndex=1|IndexInSheet=3',
            model(2, '|ModelName=SHAPE_C|ModelType=PCBLIB|DatafileCount=0'),
            Records.part(2, 'D', 200),
            '|RECORD=44|OwnerIndex=4',
            model(5, '|ModelName=SHAPE_D|ModelType=PCBLIB|DatafileCount=0')
        ])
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
            ['SHAPE_D', 'schematic-component-2', undefined]
        ]
    )
})

/**
 * Verifies the models and bindings of a stream that spells its field names
 * in upper case resolve the same way.
 */
test('canonical parser reads model owners under any field spelling', () => {
    const schematic = Records.schematic(Records.document(MODEL_RECORDS))
    const upperCased = Records.schematic(
        Records.document(MODEL_RECORDS.map(Records.upperCased))
    )

    assert.deepEqual(upperCased.implementations, schematic.implementations)
    assert.deepEqual(upperCased.bindings, schematic.bindings)
})
