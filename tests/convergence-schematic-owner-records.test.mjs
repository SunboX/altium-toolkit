// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicNativeOwnership } from '../src/convergence/AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicOwnedReadModelNormalizer } from '../src/convergence/AltiumSchematicOwnedReadModelNormalizer.mjs'
import { AltiumSchematicOwnerIndexResolver } from '../src/convergence/AltiumSchematicOwnerIndexResolver.mjs'
import { AltiumSchematicRecordFields } from '../src/convergence/AltiumSchematicRecordFields.mjs'
import { ParserUtils } from '../src/core/altium/ParserUtils.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory

/**
 * Verifies a field is found under any spelling of its name, together with
 * the recovered UTF-8 value that belongs to it.
 */
test('record fields are read under any spelling of their name', () => {
    const fields = {
        RECORD: '41',
        OWNERINDEX: '7',
        TEXT: 'plain',
        'UTF8:TEXT': 'recovered'
    }

    assert.equal(AltiumSchematicRecordFields.read(fields, 'OwnerIndex'), '7')
    assert.equal(AltiumSchematicRecordFields.read(fields, 'RECORD'), '41')
    assert.equal(AltiumSchematicRecordFields.read(fields, 'Text'), 'recovered')
    assert.equal(AltiumSchematicRecordFields.read(fields, 'Name'), '')
    assert.equal(AltiumSchematicRecordFields.read(undefined, 'Name'), '')
})

/**
 * Verifies a field view answers the spellings the historical parsers ask
 * for, and that a replaced field loses every spelling it was stored under.
 */
test('record field views answer every spelling and replace all of them', () => {
    const fields = {
        RECORD: '16',
        OWNERINDEX: '7',
        'UTF8:OWNERINDEX': '8',
        ISHIDDEN: 'T',
        DISTANCEFROMTOP_FRAC1: '500000'
    }
    const view = AltiumSchematicRecordFields.view(fields, {
        OwnerIndex: '3',
        IsHidden: undefined
    })

    assert.equal(ParserUtils.getField(view, 'OwnerIndex'), '3')
    assert.equal(view.ownerindex, '3')
    assert.equal(view.DistanceFromTop_Frac1, '500000')
    assert.equal('DistanceFromTop_FRAC1' in view, true)
    assert.equal('IsHidden' in view, false)
    assert.equal(view.IsHidden, undefined)
    assert.deepEqual(Object.keys(view).sort(), [
        'DISTANCEFROMTOP_FRAC1',
        'OwnerIndex',
        'RECORD'
    ])
    // The source fields stay as the stream stored them.
    assert.equal(fields.OWNERINDEX, '7')
    assert.equal(
        ParserUtils.getField(
            AltiumSchematicRecordFields.view(fields),
            'OwnerIndex'
        ),
        '8'
    )
})

/**
 * Verifies the flag of an owner number that counts the objects of its own
 * stream is honored under any spelling, and that a flagged record without
 * an owner number belongs to the first object of its stream.
 */
test('owner index resolver gives flagged records without a number the first object of their stream', () => {
    const records = [
        { fields: { HEADER: 'Schematic Document' } },
        { fields: { RECORD: '31' } },
        { fields: { RECORD: '1' } },
        { fields: { HEADER: 'Schematic Document' } },
        { fields: { RECORD: '215' } },
        { fields: { RECORD: '215' } },
        { fields: { RECORD: '216', OWNERINDEXADDITIONALLIST: 'T' } },
        {
            ownerIndex: '1',
            fields: { RECORD: '216', OWNERINDEXADDITIONALLIST: 'T' }
        },
        {
            ownerIndex: 'x',
            fields: { RECORD: '216', OwnerIndexAdditionalList: 'T' }
        },
        { fields: { RECORD: '216', OWNERINDEX: '1' } },
        { fields: { RECORD: '27' } }
    ]

    assert.deepEqual(
        AltiumSchematicOwnerIndexResolver.resolveOwnerPositions(records),
        [-1, -1, -1, -1, -1, -1, 4, 5, -1, 2, -1]
    )
})

/**
 * Verifies the resolver tells a record without an owner from a record whose
 * owner number addresses no earlier object.
 */
test('owner index resolver reports which records name an owner', () => {
    const links = AltiumSchematicOwnerIndexResolver.resolveSchematicOwnerLinks({
        ownership: {
            records: [
                { fields: { HEADER: 'Schematic Document' } },
                { recordType: '31', fields: { RECORD: '31' } },
                { recordType: '41', ownerIndex: '0', fields: {} },
                { recordType: '41', ownerIndex: '9', fields: {} },
                { recordType: '27', fields: { RECORD: '27' } }
            ]
        }
    })

    assert.deepEqual(links, [
        { owner: -1, namesOwner: false },
        { owner: -1, namesOwner: false },
        { owner: 1, namesOwner: true },
        { owner: -1, namesOwner: true },
        { owner: -1, namesOwner: false }
    ])
})

/**
 * Verifies native ownership is only read from record streams that were read
 * frame by frame, and lists the owned records of an owner by type.
 */
test('native ownership needs the records of a native record stream', () => {
    const records = [
        Records.sheetSymbol(1, 100, 250),
        Records.sheetEntry(1, 'PORT_A', 2),
        Records.sheetName(1, 'BLOCK_A', 100, 255),
        Records.part(4, 'A', 300)
    ]
    const native = AltiumSchematicNativeOwnership.of(
        Records.schematic(Records.document(records))
    )

    assert.equal(native.numbersNatively, true)
    assert.equal(native.ownsNatively('16', '32'), true)
    assert.deepEqual(native.positionsOf('15'), [2])
    assert.deepEqual(native.positionsOf('32', '16'), [3, 4])
    assert.deepEqual(native.childrenOf(2), [3, 4])
    assert.deepEqual(native.childrenOf(2, '32'), [4])
    assert.equal(native.typeOf(4), '32')
    assert.equal(native.ownerOf(4), 2)
    assert.equal(native.ownerOf(5), -1)
    assert.equal(native.ownerIndexOf(3), '1')
    assert.equal(native.record(3, { OwnerIndex: '2' }).fields.OwnerIndex, '2')
    assert.equal(native.record(3).recordIndex, 3)

    assert.equal(
        AltiumSchematicNativeOwnership.of(
            Records.schematic(Records.recordText(records))
        ),
        null
    )
    assert.equal(AltiumSchematicNativeOwnership.of(undefined), null)
    assert.equal(
        AltiumSchematicNativeOwnership.isReadFrameByFrame(
            Records.schematic(Records.document(records))
        ),
        true
    )
    assert.equal(
        AltiumSchematicNativeOwnership.isReadFrameByFrame(
            Records.schematic(Records.recordText(records))
        ),
        false
    )
    assert.equal(
        AltiumSchematicNativeOwnership.isReadFrameByFrame(undefined),
        false
    )
})

/**
 * Verifies a record stream that does not open with its stream header keeps
 * the historical read models, because its object numbers have no anchor.
 */
test('native ownership needs a record stream that opens with its header', () => {
    const data = Streams.document({
        FileHeader: [
            Streams.sheetRecord,
            Records.parameterSet(2, 'RULES_A', 200),
            Records.parameter(2, 'ClassName', 'LANES')
        ]
    })
    const schematic = Records.schematic(data)

    assert.equal(Boolean(schematic.nativeStreams), true)
    assert.equal(
        AltiumSchematicNativeOwnership.isReadFrameByFrame(schematic),
        false
    )
    assert.equal(AltiumSchematicNativeOwnership.of(schematic), null)
    assert.deepEqual(
        schematic.directiveSemantics,
        Records.historicalDocument(data).schematic.directiveSemantics
    )
    assert.deepEqual(
        schematic.directiveSemantics.parameterSets[0].parameterMap,
        { ClassName: 'LANES' }
    )
})

/**
 * Verifies owner indexes that address a record of another kind, or no
 * earlier object, show that a document does not number its objects natively.
 */
test('native ownership rejects owner indexes that carry another identity', () => {
    const wrongKind = AltiumSchematicNativeOwnership.of(
        Records.schematic(
            Records.document([
                Records.part(1, 'A', 300),
                Records.sheetSymbol(1, 100, 250),
                // Object one is the part, so the entry names the drawing
                // order of its sheet symbol.
                Records.sheetEntry(1, 'PORT_A', 2)
            ])
        )
    )
    const noObject = AltiumSchematicNativeOwnership.of(
        Records.schematic(
            Records.document([
                Records.parameterSet(40, 'RULES_A', 200),
                Records.parameter(40, 'ClassName', 'LANES')
            ])
        )
    )

    assert.equal(wrongKind.ownsNatively('16'), false)
    assert.equal(wrongKind.ownsNatively('32', '33'), true)
    assert.equal(wrongKind.numbersNatively, false)
    assert.equal(noObject.ownsNatively('16'), true)
    assert.equal(noObject.numbersNatively, false)
})

/**
 * Verifies the normalizer leaves documents alone whose records were not
 * read from native record streams.
 */
test('owned read model normalizer shares documents without native record streams', () => {
    const boardDocument = { kind: 'pcb', pcb: {} }
    const textDocument = Records.historicalDocument(
        Records.recordText([
            Records.parameterSet(40, 'RULES_A', 200),
            Records.parameter(40, 'ClassName', 'LANES')
        ])
    )

    assert.equal(
        AltiumSchematicOwnedReadModelNormalizer.normalize(boardDocument),
        boardDocument
    )
    assert.equal(
        AltiumSchematicOwnedReadModelNormalizer.normalize(textDocument),
        textDocument
    )
    assert.equal(
        AltiumSchematicOwnedReadModelNormalizer.normalize(undefined),
        undefined
    )
})

/**
 * Verifies the stages that leave the ownership rows of one schematic alone
 * share one index of them, and that it ends with their work: another
 * schematic, other rows, and any later reading get an index of their own.
 */
test('native ownership is indexed once for work that keeps its rows', () => {
    const read = (label) =>
        Records.schematic(Records.document([Records.part(7, label, 100)]))
    const schematic = read('A')
    const other = read('B')
    const { records } = schematic.ownership
    const index = AltiumSchematicNativeOwnership.of
    const shared = AltiumSchematicNativeOwnership.sharing(records, () => {
        const first = index(schematic)

        assert.equal(index(schematic), first)
        assert.equal(index({ ...schematic, texts: [] }), first)
        assert.notEqual(index(other), index(other))
        assert.notEqual(
            index({
                ...schematic,
                ownership: { ...schematic.ownership, records: [...records] }
            }),
            first
        )

        return first
    })

    assert.equal(shared.typeOf(2), '1')
    assert.notEqual(index(schematic), shared)
    assert.notEqual(index(schematic), index(schematic))
    assert.throws(
        () =>
            AltiumSchematicNativeOwnership.sharing(records, () => {
                index(schematic)
                throw new RangeError('The work fails.')
            }),
        { name: 'RangeError', message: 'The work fails.' }
    )
    assert.notEqual(index(schematic), index(schematic))
    // A document without ownership rows has nothing to share.
    assert.equal(
        AltiumSchematicNativeOwnership.sharing(undefined, () => 'done'),
        'done'
    )
})

/**
 * Verifies the normalized native model stays plain data that can be cloned,
 * with no field view left in a read model.
 */
test('owned read models stay plain data', () => {
    const schematic = Records.schematic(
        Records.document(
            [
                Records.part(7, 'A', 100),
                '|RECORD=44|OwnerIndex=1',
                '|RECORD=45|OwnerIndex=2|IndexInSheet=-1|ModelName=SHAPE_A' +
                    '|ModelType=PCBLIB|DatafileCount=0|IsCurrent=T',
                Records.parameterSet(3, 'RULES_A', 200),
                Records.parameter(4, 'ClassName', 'LANES'),
                Records.sheetSymbol(5, 100, 250),
                Records.sheetName(6, 'BLOCK_A', 100, 255)
            ],
            [
                Records.harnessConnector(220),
                Records.harnessEntry(null, 'LANE_A', 1)
            ]
        )
    )

    assert.equal(
        schematic.implementations.implementations[0].ownerComponentKey,
        'schematic-component-7'
    )
    assert.equal(
        schematic.directiveSemantics.parameterSets[0].parameters.length,
        1
    )
    assert.equal(schematic.sheetSymbols[0].name, 'BLOCK_A')
    assert.equal(schematic.harnesses.connectors[0].entries.length, 1)
    assert.doesNotThrow(() => structuredClone(schematic))
})
