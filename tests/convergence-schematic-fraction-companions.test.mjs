// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicFractionCompanions } from '../src/convergence/AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicRecordFields } from '../src/convergence/AltiumSchematicRecordFields.mjs'

const Companions = AltiumSchematicFractionCompanions

/**
 * Verifies a whole field and its companion read as one exact decimal number:
 * the companion counts hundred-thousandths, both carry the sign, and a
 * field that a record leaves out is zero.
 */
test('fraction companions join their whole field into an exact decimal number', () => {
    const joined = [
        ['250', '35000', '250.35'],
        ['246', '6299', '246.06299'],
        ['19', '68500', '19.685'],
        ['12', '00050', '12.0005'],
        ['7', '99999', '7.99999'],
        ['7', '0', '7'],
        ['0', '25000', '0.25'],
        ['-12', '-50000', '-12.5'],
        ['-3', '-1', '-3.00001'],
        [undefined, '50000', '0.5'],
        [undefined, '5', '0.00005'],
        [undefined, '-20000', '-0.2']
    ]

    for (const [whole, fraction, expected] of joined) {
        assert.equal(Companions.join(whole, fraction), expected)
        // The text is the number itself, not a rounded neighbour of it.
        assert.equal(Number(Companions.join(whole, fraction)), Number(expected))
    }
})

/**
 * Verifies values that are not two integers stay apart, as does a companion
 * that would add nothing to a field the record leaves out.
 */
test('fraction companions leave values alone that do not count a number', () => {
    for (const [whole, fraction] of [
        ['1.5', '20000'],
        ['SIDE', '20000'],
        ['3', 'HALF'],
        ['3', ''],
        ['3', '2.5'],
        ['3', ['1', '2']],
        [['3', '4'], '1'],
        [undefined, '0'],
        ['90071992547409930', '1']
    ]) {
        assert.equal(Companions.join(whole, fraction), null)
    }
})

/**
 * Verifies only the plain fraction suffix names a companion, in any
 * spelling, and never for a field that begins a record.
 */
test('fraction companions are recognized by their name ending alone', () => {
    assert.equal(Companions.wholeName('Location.X_Frac'), 'Location.X')
    assert.equal(Companions.wholeName('LOCATION.X_FRAC'), 'LOCATION.X')
    assert.equal(Companions.wholeName('x12_frac'), 'x12')
    assert.equal(Companions.wholeName('DistanceFromTop_Frac1'), '')
    assert.equal(Companions.wholeName('X1_Frac_Frac'), '')
    assert.equal(Companions.wholeName('Record_Frac'), '')
    assert.equal(Companions.wholeName('HEADER_FRAC'), '')
    assert.equal(Companions.wholeName('_Frac'), '')
    assert.equal(Companions.wholeName('Fraction'), '')
})

/**
 * Verifies joined fields keep the order and the spelling of the record: the
 * whole field stays where it is, and a companion without a whole field
 * becomes that field in its own place.
 */
test('fraction companions merge into the fields of their record in place', () => {
    assert.deepEqual(
        Object.entries(
            Companions.merge({
                RECORD: '13',
                'Corner.X_Frac': '00050',
                'Location.X': '7',
                'Corner.X': '12',
                Color: '3',
                'Location.Y_Frac': '-20000',
                DistanceFromTop: '3',
                DistanceFromTop_Frac1: '937008'
            })
        ),
        [
            ['RECORD', '13'],
            ['Location.X', '7'],
            ['Corner.X', '12.0005'],
            ['Color', '3'],
            ['Location.Y', '-0.2'],
            ['DistanceFromTop', '3'],
            ['DistanceFromTop_Frac1', '937008']
        ]
    )
    assert.deepEqual(
        Companions.merge({
            RECORD: '27',
            X1: '270',
            X1_FRAC: '3500',
            Y1_FRAC: '6299'
        }),
        { RECORD: '27', X1: '270.035', Y1: '0.06299' }
    )
})

/**
 * Verifies a record without joinable companions is returned as it is, and a
 * field that a record names more than once keeps its companion: nothing
 * tells which of its values the companion completes.
 */
test('fraction companions leave ambiguous and plain records untouched', () => {
    const plain = { RECORD: '27', X1: '270', Y1: '246', X1_Frac1: '5' }
    const repeated = { RECORD: '27', X1: ['270', '274'], X1_Frac: '3500' }
    const respelled = { RECORD: '27', X1: '270', x1: '274', X1_Frac: '3500' }
    const recovered = {
        RECORD: '41',
        'UTF8:Size': '12',
        Size: '12',
        Size_Frac: '50000'
    }
    const twice = { RECORD: '27', X1: '270', X1_Frac: '1', x1_frac: '2' }

    for (const fields of [plain, repeated, respelled, recovered, twice]) {
        assert.equal(Companions.merge(fields), fields)
    }
})

/**
 * Verifies records with the same field names each join their own numbers, and
 * that a companion joins or stays with the values of its own record.
 */
test('fraction companions join by the values of every single record', () => {
    const wire = (X1, X1_Frac) => ({ RECORD: '27', X1, X1_Frac, Y1: '4' })

    assert.deepEqual(Companions.merge(wire('270', '3500')), {
        RECORD: '27',
        X1: '270.035',
        Y1: '4'
    })
    assert.deepEqual(Companions.merge(wire('-8', '-50000')), {
        RECORD: '27',
        X1: '-8.5',
        Y1: '4'
    })

    for (const fields of [wire('8', 'HALF'), wire(['8', '9'], '5')]) {
        assert.equal(Companions.merge(fields), fields)
    }

    // One of two companions joins, the other one stays.
    assert.deepEqual(
        Companions.merge({ ...wire('270', '3500'), Y1_Frac: 'HALF' }),
        { RECORD: '27', X1: '270.035', Y1: '4', Y1_Frac: 'HALF' }
    )
})

/**
 * Verifies names with a separator in them are not taken for the two names
 * they read like, whichever of both records comes first.
 */
test('fraction companions tell names with a separator apart', () => {
    for (const letter of ['X', 'Y']) {
        const one = { [`${letter}|${letter}_Frac`]: '5' }
        const two = { [letter]: '270', [`${letter}_Frac`]: '3500' }
        const records = letter === 'X' ? [one, two, one] : [two, one, two]

        for (const fields of records) {
            assert.deepEqual(
                Companions.merge(fields),
                fields === one
                    ? { [`${letter}|${letter}`]: '0.00005' }
                    : { [letter]: '270.035' }
            )
        }
    }
})

/**
 * Verifies records with more names, and more kinds of records, than are
 * remembered join like any other.
 */
test('fraction companions join in more kinds of records than are remembered', () => {
    const long = Object.fromEntries(
        Array.from({ length: 90 }, (_, index) => ['Z' + index, '1'])
    )

    assert.deepEqual(Companions.merge({ ...long, Z89_Frac: '50000' }), {
        ...long,
        Z89: '1.5'
    })

    for (let round = 0; round < 2; round += 1) {
        for (let kind = 0; kind < 1_100; kind += 1) {
            assert.deepEqual(
                Companions.merge({
                    ['K' + kind]: '2',
                    ['K' + kind + '_Frac']: '5'
                }),
                { ['K' + kind]: '2.00005' }
            )
        }
    }
})

/**
 * Verifies the fields that the convergence code re-reads from an ownership
 * row carry joined numbers and still answer every spelling of a name.
 */
test('record field view joins fraction companions', () => {
    const view = AltiumSchematicRecordFields.view({
        RECORD: '15',
        'LOCATION.X': '250',
        'LOCATION.X_FRAC': '35000',
        XSIZE_FRAC: '68500',
        DISTANCEFROMTOP: '3',
        DISTANCEFROMTOP_FRAC1: '937008'
    })

    assert.equal(view['Location.X'], '250.35')
    assert.equal(view['location.x'], '250.35')
    assert.equal(view.XSize, '0.685')
    assert.equal(view['Location.X_Frac'], undefined)
    assert.equal(view.XSize_Frac, undefined)
    assert.equal(view.DistanceFromTop, '3')
    assert.equal(view.DistanceFromTop_Frac1, '937008')
    assert.deepEqual(Object.keys(view), [
        'RECORD',
        'LOCATION.X',
        'XSIZE',
        'DISTANCEFROMTOP',
        'DISTANCEFROMTOP_FRAC1'
    ])
})
