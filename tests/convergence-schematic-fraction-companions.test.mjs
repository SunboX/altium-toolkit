// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicFractionCompanions } from '../src/convergence/AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicFractionRecordText } from '../src/convergence/AltiumSchematicFractionRecordText.mjs'
import { AltiumSchematicRecordFields } from '../src/convergence/AltiumSchematicRecordFields.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'

const Companions = AltiumSchematicFractionCompanions
const RecordText = AltiumSchematicFractionRecordText

/**
 * Reads one record text the way the historical parser reads it.
 * @param {string} text Record text.
 * @returns {Record<string, string | string[]>} Plain copy of the record fields.
 */
function fieldsOf(text) {
    return { ...AsciiRecordParser.parseRecord(text).fields }
}

/**
 * Counts the field separators of one record text.
 * @param {string} text Record text.
 * @returns {number}
 */
function separators(text) {
    return text.split('|').length - 1
}

/**
 * Writes every field name of one record text in capital letters.
 * @param {string} text Record text.
 * @returns {string}
 */
function capitalNames(text) {
    return text.replace(/\|([^=|]+)=/gu, (_, name) => `|${name.toUpperCase()}=`)
}

/**
 * Writes a count of hundred-thousandths with its exponent as the decimal
 * number it stands for.
 * @param {string} value Field value.
 * @returns {string}
 */
function decimal(value) {
    return /E-5$/u.test(value)
        ? Companions.join(undefined, value.slice(0, -3))
        : value
}

/**
 * Fake records that split numbers into whole fields and fraction
 * companions in every way a record does: next to each other, apart, the
 * companion first, without a whole field, with signs, with leading zeros,
 * with space around a field and with a line break inside the record.
 */
const SPLIT_RECORDS = [
    '|RECORD=15|Location.X=250|Location.X_Frac=35000|Location.Y=285' +
        '|Location.Y_Frac=43307|XSize=19|XSize_Frac=68500|YSize=60|Color=128',
    '|RECORD=27|LocationCount=2|X1=270|X1_Frac=3500|Y1=246|Y1_Frac=6299' +
        '|X2=330|Y2=246|Y2_Frac=6299',
    '|RECORD=4|Location.X=-12|Location.X_Frac=-50000|Location.Y_Frac=-20000' +
        '|Text=NOTE_A',
    '|RECORD=12|Location.X=40|Radius_Frac=50000|SecondaryRadius_Frac=5' +
        '|LineWidth=1',
    '|RECORD=13|Corner.X_Frac=00050|Location.X=7|Corner.X=12|Location.Y=9' +
        '|Color=3|Corner.Y=20|Corner.Y_Frac=75000',
    '|RECORD=28| Location.X=200 |\tLocation.X_Frac=50000\t|TextMargin_Frac=-5' +
        '|Text=NOTE_B',
    '|RECORD=6|LocationCount=2|X1=10|X1_Frac=25000\r\n|Y1=20|Y1_Frac=5000' +
        '\r\n|X2=30|Y2=40'
]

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

    assert.equal(Companions.joinCompact('5'), '5E-5')
    assert.equal(Companions.joinCompact('-5'), '-5E-5')
    assert.equal(Number(Companions.joinCompact('50000')), 0.5)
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

    assert.equal(Companions.joinCompact('0'), null)
    assert.equal(Companions.joinCompact('HALF'), null)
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
 * Verifies the rewritten record text reads through the historical record
 * parser as the original record with its companions joined, while it keeps
 * its length and its field separators, so every record keeps its place in
 * its stream.
 */
test('record text joins companions in place and keeps its length', () => {
    for (const original of [
        ...SPLIT_RECORDS,
        ...SPLIT_RECORDS.map(capitalNames)
    ]) {
        const joined = RecordText.join(original)

        assert.notEqual(joined, original)
        assert.equal(joined.length, original.length)
        assert.equal(separators(joined), separators(original))
        assert.doesNotMatch(joined, /_frac=/iu)
        assert.deepEqual(
            Object.entries(fieldsOf(joined)).map(([key, value]) => [
                key,
                decimal(value)
            ]),
            Object.entries(Companions.merge(fieldsOf(original)))
        )
    }
})

/**
 * Verifies the joined field fills the span of the fields it replaces with
 * space in front of its name, and a companion whose decimal text is longer
 * than the companion itself is written as its count with an exponent, which
 * the historical number reader reads as the same number.
 */
test('record text fills the span of the fields it joins', () => {
    assert.equal(
        RecordText.join('|RECORD=12|Radius_Frac=5|Color=1'),
        '|RECORD=12|' + ' '.repeat(2) + 'Radius=5E-5|Color=1'
    )
    assert.equal(
        RecordText.join('|RECORD=12|RADIUS_FRAC=-5|COLOR=1'),
        '|RECORD=12|' + ' '.repeat(2) + 'RADIUS=-5E-5|COLOR=1'
    )
    assert.equal(
        RecordText.join('|RECORD=12|Radius_Frac=50000|Color=1'),
        '|RECORD=12|' + ' '.repeat(7) + 'Radius=0.5|Color=1'
    )
    assert.equal(
        RecordText.join(
            '|RECORD=13|Location.X=7|Location.X_Frac=50000|Color=1'
        ),
        '|RECORD=13|' + ' '.repeat(19) + 'Location.X=7.5||Color=1'
    )
})

/**
 * Verifies record text without a joinable companion is returned unchanged:
 * other name endings, values that are not integers, fields named more than
 * once and fields that repeat their value as recovered text.
 */
test('record text leaves records alone that hold no joinable companion', () => {
    for (const text of [
        '|RECORD=27|LocationCount=2|X1=270|Y1=246|X2=330|Y2=246',
        '|RECORD=16|DistanceFromTop=3|DistanceFromTop_Frac1=937008',
        '|RECORD=27|X1=270|X1_Frac=HALF',
        '|RECORD=27|X1=27.5|X1_Frac=3500',
        '|RECORD=27|X1=270|X1=274|X1_Frac=3500',
        '|RECORD=27|X1=270|X1_Frac=3500|X1_FRAC=5',
        '|RECORD=41|%UTF8%Size=12|Size=12|Size_Frac=50000',
        '|RECORD=27|Record_Frac=5|Header_Frac=7',
        '|RECORD=27|X1_Frac=0',
        'X1_Frac'
    ]) {
        assert.equal(RecordText.join(text), text)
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
