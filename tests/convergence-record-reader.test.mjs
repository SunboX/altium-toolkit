// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumByteText } from '../src/convergence/AltiumByteText.mjs'
import { AltiumRecordFieldView } from '../src/convergence/AltiumRecordFieldView.mjs'
import { AltiumRecordReader } from '../src/convergence/AltiumRecordReader.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'

/**
 * Parts that random fake texts are put together from: markers of records,
 * fields in all their spellings, separators, breaks, bytes beyond ASCII and
 * bytes that end a printable run.
 */
const TEXT_PARTS = Object.freeze([
    '|RECORD=1',
    '|RECORD=27',
    '|HEADER=Schematic Document',
    '|HEADER=Fake Board File',
    '|SELECTION=T',
    '|KIND=0',
    '|UNICODE=EXISTS',
    '|Name=Lane A',
    '|NAME=lane b',
    '| Text = spaced out \t',
    '|Text=a=b=c',
    '|Text=',
    '|=value',
    '|flag',
    '|%UTF8%Text=Gr\u00c3\u00b6\u00c3\u009fe',
    '|%UTF8%=nameless',
    '|Text=Gr\u00f6\u00dfe',
    '|Text=broken\r\nvalue',
    '|',
    '||',
    '\r\n',
    ' ',
    '\u0000',
    '\u0001\u0002',
    'plain words without a separator',
    '|Location.X=120|Location.Y=80|Color=255'
])

/**
 * Creates a generator of repeatable pseudo random numbers.
 * @param {number} seed Start value.
 * @returns {(limit: number) => number} Returns an integer below the limit.
 */
function repeatable(seed) {
    let state = seed

    return (limit) => {
        state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff

        return state % limit
    }
}

/**
 * Returns the bytes of a text with one character per byte.
 * @param {string} text Fake document text.
 * @returns {ArrayBuffer}
 */
function buffer(text) {
    return AltiumByteText.bytes(text).buffer
}

/**
 * Copies records out of their field views, in the order of the fields.
 * @param {{ raw: string, fields: Record<string, string | string[]> }[]} records Records.
 * @returns {[string, [string, string | string[]][]][]}
 */
function plain(records) {
    return records.map(({ raw, fields }) => [raw, Object.entries(fields)])
}

/**
 * Verifies that both parsers read the same records from one fake text.
 * @param {string} text Fake document text with one character per byte.
 * @returns {void}
 */
function assertSameRecords(text) {
    assert.deepEqual(
        plain(AltiumRecordReader.read(buffer(text))),
        plain(AsciiRecordParser.parse(buffer(text))),
        JSON.stringify(text)
    )
}

test('byte text keeps every byte across the borders of its chunks', () => {
    for (const length of [0, 1, 0x1fff, 0x2000, 0x2001, 0x4003]) {
        const bytes = Uint8Array.from({ length }, (_, index) => index * 7)
        const text = AltiumByteText.read(bytes)

        assert.equal(text.length, length)
        assert.deepEqual(AltiumByteText.bytes(text), bytes)
    }
})

test('record reader reads the records of a text like the historical parser', () => {
    for (const text of [
        '',
        '|RECORD=1|Name=A|Text=B',
        // The fields behind the header belong to the first record.
        '|HEADER=Schematic Document|Weight=3|Layer=2\r\n|RECORD=31|A=1|B=2',
        // Fields without a marker belong to the record after them.
        '|X=1|Y=2|Z=3|RECORD=1|Name=A|Text=B',
        '|X=1\u0000|RECORD=1|Name=A|Text=B',
        // Fields after the last record stay on their own.
        '|RECORD=1|Name=A|Text=B\u0000|LONG_NAME_1=1|LONG_NAME_2=2',
        // A repeated field keeps all of its values.
        '|RECORD=1|Item=A|Item=B|Item=C|item=D',
        // Spaces and tabs around names and values do not count.
        '|RECORD=1| \tName\t = \tA B\t |Text= ',
        // A line break within a record is no part of its values.
        '|RECORD=1|Name=first\r\nsecond|Text=B',
        // A value may hold the sign that ends its name.
        '|RECORD=1|Formula=a=b=c|Text=B',
        // Neither a nameless nor a valueless part is a field.
        '|RECORD=1|=x|flag|Name=A||Text=B|',
        // Values are UTF-8 text, or Windows text when they are not.
        '|RECORD=1|Name=Gr\u00c3\u00b6\u00c3\u009fe|Text=Gr\u00f6\u00dfe',
        // A value that is marked as UTF-8 text is kept under two names.
        '|RECORD=1|%UTF8%Name=\u00c3\u0084|Name=\u00c4|Text=B',
        // Both short runs and runs without fields are no records.
        '|A=1|\u0000|RECORD=9\u0000just some words that are long enough'
    ]) {
        assertSameRecords(text)
    }
})

test('record reader reads random texts like the historical parser', () => {
    const random = repeatable(20_261_221)

    for (let round = 0; round < 600; round += 1) {
        const parts = Array.from(
            { length: 1 + random(24) },
            () => TEXT_PARTS[random(TEXT_PARTS.length)]
        )

        assertSameRecords(parts.join(''))
    }
})

test('record reader stores a field that is named like an inherited property', () => {
    const { fields } = AltiumRecordReader.readRecord(
        '|RECORD=1|constructor=A|toString=B|__proto__=C|toString=D'
    )

    assert.deepEqual(Object.entries(fields), [
        ['RECORD', '1'],
        ['constructor', 'A'],
        ['toString', ['B', 'D']]
    ])
    assert.equal(Object.getPrototypeOf(fields), Object.prototype)
})

test('field views answer every spelling of a stored name', () => {
    const fields = AltiumRecordFieldView.of({
        OwnerIndex: '4',
        Name: 'first',
        NAME: 'second'
    })

    for (const name of ['OwnerIndex', 'ownerindex', 'OWNERINDEX']) {
        assert.equal(fields[name], '4')
        assert.equal(name in fields, true)
    }
    // A stored name answers itself, any other spelling the first of them.
    assert.equal(fields.NAME, 'second')
    assert.equal(fields.Name, 'first')
    assert.equal(fields.name, 'first')
    assert.equal(fields.Missing, undefined)
    assert.equal('Missing' in fields, false)
    assert.equal(typeof fields.hasOwnProperty, 'function')
    assert.equal(Symbol.iterator in fields, false)
    assert.deepEqual(Object.keys(fields), ['OwnerIndex', 'Name', 'NAME'])
    assert.deepEqual({ ...fields }, AltiumRecordFieldView.stored(fields))
})

test('field views of one kind of record keep their own values', () => {
    const views = Array.from({ length: 50 }, (_, index) =>
        AltiumRecordFieldView.of({ RECORD: '2', Name: 'pin ' + index })
    )

    for (const [index, view] of views.entries()) {
        assert.equal(view.record, '2')
        assert.equal(view.NAME, 'pin ' + index)
        assert.equal(view.absent, undefined)
    }
})

test('field views tell names with a separator apart from two names', () => {
    const joined = AltiumRecordFieldView.of({ 'a|b': 'one name' })
    const separate = AltiumRecordFieldView.of({ a: 'first', b: 'second' })

    assert.equal(joined['A|B'], 'one name')
    assert.equal(joined.A, undefined)
    assert.equal(separate.A, 'first')
    assert.equal(separate.B, 'second')
    assert.equal(separate['A|B'], undefined)
})

test('field views read records with more kinds and names than they remember', () => {
    for (let kind = 0; kind < 2_100; kind += 1) {
        const view = AltiumRecordFieldView.of({ ['Field' + kind]: 'x' + kind })

        assert.equal(view['FIELD' + kind], 'x' + kind)
        assert.equal(view['FIELD' + (kind + 1)], undefined)
    }

    const wide = AltiumRecordFieldView.of(
        Object.fromEntries(
            Array.from({ length: 1_500 }, (_, index) => ['N' + index, 'v'])
        )
    )
    for (let index = 0; index < 3_000; index += 1) {
        assert.equal(wide['n' + index], index < 1_500 ? 'v' : undefined)
    }
})

test('stored fields of a view and of a plain object are the same objects', () => {
    const fields = { Name: 'A' }

    assert.equal(
        AltiumRecordFieldView.stored(AltiumRecordFieldView.of(fields)),
        fields
    )
    assert.equal(AltiumRecordFieldView.stored(fields), fields)
})
