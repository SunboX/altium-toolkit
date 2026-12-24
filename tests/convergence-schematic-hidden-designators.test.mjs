// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumNativeDocumentReader } from '../src/convergence/AltiumNativeDocumentReader.mjs'
import { AltiumSchematicHiddenDesignators } from '../src/convergence/AltiumSchematicHiddenDesignators.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'
import { SchematicRandomSheetTestFactory } from './core/SchematicRandomSheetTestFactory.mjs'

const FILE_NAME = 'hidden-designators.SchDoc'

/**
 * Builds one fake part record.
 * @param {string} id Unique id, or an empty string for a part without one.
 * @returns {string}
 */
function part(id) {
    return (
        '|RECORD=1|LibReference=BOX|PartCount=2|DisplayModeCount=1' +
        '|OwnerPartId=-1|Location.X=100|Location.Y=120|CurrentPartId=1' +
        (id ? '|UniqueID=' + id : '')
    )
}

/**
 * Builds one fake designator record.
 * @param {string} text Designator.
 * @param {string} [fields] Further fields.
 * @returns {string}
 */
function designator(text, fields = '') {
    return (
        '|RECORD=34|OwnerPartId=-1|Location.X=100|Location.Y=150|FontID=1' +
        fields +
        '|Text=' +
        text +
        '|Name=Designator'
    )
}

/**
 * Lists the unique ids of the parts that are marked as hidden.
 * @param {string[]} records Record texts in file order.
 * @returns {string[]}
 */
function hidden(records) {
    const components = ['ONE', 'TWO', 'THREE'].map((uniqueId) => ({
        uniqueId
    }))

    AltiumSchematicHiddenDesignators.mark(
        [...components, {}],
        records.map((text) => AsciiRecordParser.parseRecord(text))
    )

    return components
        .filter((component) => component.schematicDesignatorVisible === false)
        .map((component) => component.uniqueId)
}

/**
 * Verifies a part counts as hidden when it has designators and none of them
 * shows, and that a designator belongs to the part in front of it.
 */
test('parts are marked whose designators are all hidden', () => {
    const wire = '|RECORD=27|LocationCount=2|X1=0|Y1=0|X2=50|Y2=0'

    assert.deepEqual(
        hidden([
            designator('U0', '|IsHidden=T'),
            part('ONE'),
            wire,
            designator('U1', '|IsHidden=T'),
            part('TWO'),
            designator('U2'),
            part('THREE')
        ]),
        ['ONE']
    )
    // One designator that shows is enough.
    assert.deepEqual(
        hidden([
            part('ONE'),
            designator('U1', '|IsHidden=T'),
            designator('U1'),
            part('TWO'),
            designator('U2', '|IsHidden=T'),
            designator('U2', '|IsHidden=T'),
            part('THREE'),
            designator('U3', '|IsHidden=F')
        ]),
        ['TWO']
    )
    assert.deepEqual(hidden([designator('U1', '|IsHidden=T')]), [])
    assert.deepEqual(hidden([part(''), designator('U1', '|IsHidden=T')]), [])
    assert.deepEqual(hidden([]), [])
})

/**
 * Verifies names and values are read in the spelling of the file.
 */
test('hidden designators are found under any spelling', () => {
    assert.deepEqual(
        hidden([
            part('ONE').replace('UniqueID', 'UNIQUEID'),
            '|RECORD=34|ISHIDDEN= t |TEXT=U1|NAME= DESIGNATOR ',
            part('TWO'),
            '|RECORD=41|IsHidden=T|Text=U2|Name=Designator Prefix'
        ]),
        ['ONE']
    )
})

/**
 * Verifies the designators are found wherever a file keeps the bytes of its
 * records: as text, in streams, and in streams whose sectors lie out of
 * order, so that a record is torn apart in the file.
 */
test('hidden designators are found in every form of a file', () => {
    const count = 40
    const records = Array.from({ length: count }, (_, index) => [
        part('PART' + index),
        designator('U' + index, index % 3 ? '|IsHidden=T' : '')
    ]).flat()

    for (const buffer of [
        SchematicRandomSheetTestFactory.text(records),
        SchematicRandomSheetTestFactory.compound(records),
        SchematicRandomSheetTestFactory.compound(records, { scattered: true })
    ]) {
        const { components } = AltiumNativeDocumentReader.read(
            FILE_NAME,
            buffer
        ).schematic

        assert.equal(components.length, count)
        assert.deepEqual(
            components.map((component) => component.schematicDesignatorVisible),
            Array.from({ length: count }, (_, index) =>
                index % 3 ? false : undefined
            )
        )
    }
})
