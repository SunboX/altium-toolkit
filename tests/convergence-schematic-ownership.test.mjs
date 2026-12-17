// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicOwnerIndexResolver } from '../src/convergence/AltiumSchematicOwnerIndexResolver.mjs'
import { AltiumSchematicOwnershipNormalizer } from '../src/convergence/AltiumSchematicOwnershipNormalizer.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const SHEET_FIELDS =
    '|RECORD=31|CustomX=300|CustomY=180|VisibleGridSize=10|SnapGridSize=5' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=10|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0'

/**
 * Parses one fake schematic through the canonical parser and returns its
 * native ownership sidecar.
 * @param {string} fileName Fake file name.
 * @param {ArrayBuffer} data Fake schematic bytes.
 * @returns {Record<string, any>} Ownership sidecar.
 */
function parseOwnership(fileName, data) {
    const document = Parser.parse(
        { fileName, data },
        { extensions: ['altium.native-model'] }
    )

    return document.extensions.altium.native.schematic.ownership
}

/**
 * Lists the record types owned by one record.
 * @param {Record<string, any>} ownership Ownership sidecar.
 * @param {number} position Array position of the owner record.
 * @returns {string[]} Child record types in serialization order.
 */
function childTypes(ownership, position) {
    return (
        ownership.childrenByParentKey['schematic-record-' + position] || []
    ).map((child) => child.recordType)
}

/**
 * Resolves the parent key of one record.
 * @param {Record<string, any>} ownership Ownership sidecar.
 * @param {number} position Array position of the owned record.
 * @returns {string | undefined} Parent record key.
 */
function parentKey(ownership, position) {
    return ownership.parentsByChildKey['schematic-record-' + position]
        ?.parentKey
}

/**
 * Verifies an owner index counts objects from the record that follows the
 * stream header, so every owned record reaches the object that owns it.
 */
test('canonical parser resolves native owner numbers past the stream header', () => {
    const ownership = parseOwnership(
        'native-owners.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                ...Streams.partRecords(1, 'A', 100),
                '|RECORD=25|Location.X=60|Location.Y=60|Color=128|FontID=1' +
                    '|Text=NET_A',
                ...Streams.partRecords(11, 'B', 200)
            ]
        })
    )

    assert.deepEqual(childTypes(ownership, 2), ['2', '34', '44'])
    assert.deepEqual(childTypes(ownership, 5), ['45'])
    assert.deepEqual(childTypes(ownership, 6), ['46', '48'])
    assert.deepEqual(childTypes(ownership, 8), ['41', '41'])
    assert.deepEqual(childTypes(ownership, 11), [])
    assert.deepEqual(childTypes(ownership, 12), ['2', '34', '44'])
    assert.equal(parentKey(ownership, 13), 'schematic-record-12')
    assert.deepEqual(
        ownership.hierarchy
            .filter((record) => record.recordType)
            .map((record) => [record.key, record.recordType]),
        [
            ['schematic-record-1', '31'],
            ['schematic-record-2', '1'],
            ['schematic-record-11', '25'],
            ['schematic-record-12', '1']
        ]
    )
    assert.equal(Streams.hierarchyLevels(ownership.hierarchy), 5)
})

/**
 * Verifies a frame without a readable record still occupies its object
 * number, so the records after it keep addressing the right owner.
 */
test('canonical parser keeps object numbers across frames without readable records', () => {
    const ownership = parseOwnership(
        'opaque-frame.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                { frameType: 1, bytes: new Uint8Array([0x10, 0x20, 0x30]) },
                ...Streams.partRecords(2, 'C', 100)
            ]
        })
    )

    assert.deepEqual(childTypes(ownership, 2), ['2', '34', '44'])
    assert.deepEqual(childTypes(ownership, 5), ['45'])
    assert.deepEqual(childTypes(ownership, 8), ['41', '41'])
    assert.equal(Streams.hierarchyLevels(ownership.hierarchy), 5)
})

/**
 * Verifies object numbering continues into the auxiliary stream, while an
 * owner number flagged as an auxiliary-list number counts the objects of its
 * own stream.
 */
test('canonical parser resolves owner numbers of auxiliary stream records', () => {
    const ownership = parseOwnership(
        'auxiliary-owners.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                ...Streams.partRecords(1, 'D', 100)
            ],
            Additional: [
                Streams.streamHeader,
                '|RECORD=215|Location.X=220|Location.Y=200|XSize=60|YSize=40' +
                    '|Color=15254943|AreaColor=15911604',
                '|RECORD=215|Location.X=300|Location.Y=200|XSize=60|YSize=40' +
                    '|Color=15254943|AreaColor=15911604',
                '|RECORD=216|OwnerIndex=1|OwnerIndexAdditionalList=T' +
                    '|Name=LANE_A|Side=0|DistanceFromTop=1|Color=8388608',
                '|RECORD=216|OwnerIndexAdditionalList=T|Name=LANE_B|Side=0' +
                    '|DistanceFromTop=2|Color=8388608',
                '|RECORD=41|OwnerIndex=10|IndexInSheet=-1|OwnerPartId=-1' +
                    '|Name=NOTE_E|Text=GAMMA|IsHidden=T'
            ]
        })
    )

    assert.deepEqual(childTypes(ownership, 2), ['2', '34', '44'])
    assert.equal(parentKey(ownership, 14), 'schematic-record-13')
    assert.equal(parentKey(ownership, 15), undefined)
    assert.equal(parentKey(ownership, 16), 'schematic-record-12')
})

/**
 * Verifies a sheet with many placed parts loads, because every part keeps
 * its own shallow ownership tree instead of chaining under earlier parts.
 */
test('canonical parser loads a native sheet with many placed parts', () => {
    const partCount = 96
    const frames = [Streams.streamHeader, Streams.sheetRecord]

    for (let index = 0; index < partCount; index += 1) {
        // The sheet is object zero and every part spans nine objects.
        frames.push(
            ...Streams.partRecords(1 + index * 9, 'P' + index, 40 + index * 3)
        )
    }

    const ownership = parseOwnership(
        'dense-sheet.SchDoc',
        Streams.document({ FileHeader: frames })
    )

    assert.equal(ownership.records.length, 2 + partCount * 9)
    assert.equal(Object.keys(ownership.parentsByChildKey).length, partCount * 8)
    assert.equal(
        ownership.hierarchy.filter((record) => record.recordType === '1')
            .length,
        partCount
    )
    assert.equal(Streams.hierarchyLevels(ownership.hierarchy), 5)
})

/**
 * Verifies a malformed owner chain cannot grow the nested hierarchy without
 * limit, while the flat parent links stay complete.
 */
test('canonical parser bounds the nested hierarchy of a malformed owner chain', () => {
    const chainLength = 200
    const frames = [Streams.streamHeader, Streams.sheetRecord]

    for (let index = 0; index < chainLength; index += 1) {
        // Every record names the object serialized directly before it.
        frames.push(
            '|RECORD=41|OwnerIndex=' +
                index +
                '|IndexInSheet=-1|OwnerPartId=-1|Name=LINK_' +
                index +
                '|Text=STEP_' +
                index +
                '|IsHidden=T'
        )
    }

    const ownership = parseOwnership(
        'owner-chain.SchDoc',
        Streams.document({ FileHeader: frames })
    )
    let deepest = ownership.hierarchy.find(
        (record) => record.recordType === '31'
    )

    while (deepest.children.length) {
        deepest = deepest.children[0]
    }

    assert.equal(Object.keys(ownership.parentsByChildKey).length, chainLength)
    assert.equal(
        Streams.hierarchyLevels(ownership.hierarchy),
        AltiumSchematicOwnershipNormalizer.MAX_HIERARCHY_DEPTH + 1
    )
    assert.equal(deepest.truncatedChildCount, 1)
    assert.equal(
        parentKey(ownership, chainLength + 1),
        'schematic-record-' + chainLength
    )
})

/**
 * Verifies record sets whose owner indexes carry `IndexInSheet` values keep
 * linking through those values.
 */
test('canonical parser links owner indexes that carry IndexInSheet values', () => {
    const ownership = parseOwnership(
        'linked-owners.SchDoc',
        new TextEncoder().encode(
            '|HEADER=Schematic Document' +
                SHEET_FIELDS +
                '|RECORD=1|IndexInSheet=20|Location.X=80|Location.Y=90' +
                '|LibReference=BOX_E|UniqueID=UIDE' +
                '|RECORD=2|OwnerIndex=20|OwnerPartID=1|PinConglomerate=58' +
                '|PinLength=20|Location.X=100|Location.Y=90|Name=SIG_E' +
                '|Designator=1|Color=255' +
                '|RECORD=41|OwnerIndex=20|Location.X=70|Location.Y=105' +
                '|Color=8388608|FontID=1|Text=E1|Name=Designator|IsHidden=F' +
                '|RECORD=15|IndexInSheet=40|Location.X=160|Location.Y=130' +
                '|XSize=80|YSize=50|UniqueId=UIDF' +
                '|RECORD=16|OwnerIndex=40|Name=CHILD_E|Side=0' +
                '|DistanceFromTop=2|IOType=2|Style=0'
        ).buffer
    )

    assert.deepEqual(childTypes(ownership, 1), ['2', '41'])
    assert.deepEqual(childTypes(ownership, 4), ['16'])
    assert.deepEqual(ownership.parentsByChildKey['schematic-record-2'], {
        parentKey: 'schematic-record-1',
        ownerIndex: '20'
    })
    assert.deepEqual(
        ownership.hierarchy.map((record) => [
            record.key,
            record.children.map((child) => child.key)
        ]),
        [
            ['schematic-record-0', []],
            [
                'schematic-record-1',
                ['schematic-record-2', 'schematic-record-3']
            ],
            ['schematic-record-4', ['schematic-record-5']]
        ]
    )
})

/**
 * Verifies a native object number stays authoritative when another record
 * happens to carry the same `IndexInSheet` value.
 */
test('canonical parser prefers the native object number over a matching IndexInSheet value', () => {
    const ownership = parseOwnership(
        'number-priority.SchDoc',
        new TextEncoder().encode(
            '|HEADER=Schematic Document' +
                SHEET_FIELDS +
                '|RECORD=25|IndexInSheet=2|Location.X=60|Location.Y=60' +
                '|Color=128|FontID=1|Text=NET_G' +
                '|RECORD=1|IndexInSheet=7|Location.X=80|Location.Y=90' +
                '|LibReference=BOX_G|UniqueID=UIDG' +
                '|RECORD=2|OwnerIndex=2|OwnerPartID=1|PinConglomerate=58' +
                '|PinLength=20|Location.X=100|Location.Y=90|Name=SIG_G' +
                '|Designator=1|Color=255'
        ).buffer
    )

    assert.deepEqual(childTypes(ownership, 1), [])
    assert.deepEqual(childTypes(ownership, 2), ['2'])
})

/**
 * Verifies object numbers skip stream headers, count frames without readable
 * records, and restart for owner numbers that count their own stream.
 */
test('owner index resolver numbers objects across headers, unreadable frames, and streams', () => {
    const owners = AltiumSchematicOwnerIndexResolver.resolveOwnerPositions(
        [
            { fields: { HEADER: 'Schematic Document' } },
            { fields: { RECORD: '31' } },
            { ownerIndex: '0', fields: { RECORD: '41' } },
            { ownerIndex: '2', fields: { RECORD: '41' } },
            { fields: { HEADER: 'Schematic Document' } },
            { ownerIndex: '3', fields: { RECORD: '41' } },
            { ownerIndex: '5', fields: { RECORD: '41' } },
            {
                ownerIndex: '0',
                fields: { RECORD: '216', OwnerIndexAdditionalList: 'T' }
            }
        ],
        // The primary stream holds one unreadable frame after the sheet and
        // one after its last record.
        [[2, 5]]
    )

    assert.deepEqual(owners, [-1, -1, 1, 2, -1, 3, 5, 5])
})

/**
 * Verifies an owner number that addresses the record itself, a later record,
 * or no object at all is not treated as a native owner reference.
 */
test('owner index resolver rejects owner numbers that address no earlier object', () => {
    const owners = AltiumSchematicOwnerIndexResolver.resolveOwnerPositions([
        { fields: { HEADER: 'Schematic Document', RECORD: '31' } },
        { ownerIndex: '1', fields: { RECORD: '41' } },
        { ownerIndex: '3', fields: { RECORD: '41' } },
        { ownerIndex: 'x', fields: { RECORD: '41' } },
        { ownerIndex: '0', fields: { RECORD: '41' } },
        { fields: { RECORD: '41', OwnerIndex: '4' } }
    ])

    assert.deepEqual(owners, [-1, -1, -1, -1, 0, 4])
})

/**
 * Verifies the normalizer leaves documents without an ownership sidecar and
 * the rows of a rebuilt sidecar untouched.
 */
test('ownership normalizer shares unchanged document parts', () => {
    const boardDocument = { kind: 'pcb', pcb: {} }
    const records = [
        { key: 'schematic-record-0', recordIndex: 0, recordType: '31' },
        {
            key: 'schematic-record-1',
            recordIndex: 1,
            recordType: '41',
            ownerIndex: '0',
            name: 'NOTE_H'
        }
    ]
    const schematicDocument = {
        kind: 'schematic',
        schematic: {
            lines: [],
            ownership: {
                schema: 'altium-toolkit.schematic.ownership.a1',
                records,
                hierarchy: [],
                childrenByParentKey: {},
                parentsByChildKey: {}
            }
        }
    }
    const normalized =
        AltiumSchematicOwnershipNormalizer.normalize(schematicDocument)

    assert.equal(
        AltiumSchematicOwnershipNormalizer.normalize(boardDocument),
        boardDocument
    )
    assert.equal(normalized.schematic.lines, schematicDocument.schematic.lines)
    assert.equal(normalized.schematic.ownership.records, records)
    assert.deepEqual(schematicDocument.schematic.ownership.hierarchy, [])
    assert.deepEqual(normalized.schematic.ownership.childrenByParentKey, {
        'schematic-record-0': [
            {
                key: 'schematic-record-1',
                recordIndex: 1,
                recordType: '41',
                ownerIndex: '0',
                name: 'NOTE_H'
            }
        ]
    })
    assert.deepEqual(normalized.schematic.ownership.hierarchy, [
        { ...records[0], children: [{ ...records[1], children: [] }] }
    ])
})
