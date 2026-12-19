// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicComponentNameNormalizer } from '../src/convergence/AltiumSchematicComponentNameNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicNetOutlineTestHelper } from './core/SchematicNetOutlineTestHelper.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory
const { outline } = SchematicNetOutlineTestHelper
// The ways a document can store its records: in the frames of a compound
// document or as plain text, and with mixed-case or upper-case field names.
const STORAGE_FORMS = {
    'a compound document': (records) => Records.document(records),
    'a compound document with upper-case fields': (records) =>
        Records.document(records.map(Records.upperCased)),
    'plain record text': (records) => Records.recordText(records),
    'plain record text with upper-case fields': (records) =>
        Records.recordText(records.map(Records.upperCased))
}

/**
 * Builds the four records of one fake part: the part, a pin on its right
 * side, a parameter, and the designator behind them.
 * @param {number} objectNumber Native object number of the part record.
 * @param {string} designator Designator text.
 * @param {number} x Part x position.
 * @param {string} parameterName Name of the parameter.
 * @param {{ library?: string, partCount?: number, partId?: number }} [options] Library component, stated part count and number of the placed part.
 * @returns {string[]}
 */
function part(objectNumber, designator, x, parameterName, options = {}) {
    const [placed, label] = Records.designatedPart(
        objectNumber,
        designator,
        x,
        options
    )

    return [
        placed,
        Records.pin(objectNumber, '1', x, 120, options.partId),
        Records.parameter(
            objectNumber,
            parameterName,
            'BOX OF ' + objectNumber
        ),
        label
    ]
}

/**
 * Builds a fake sheet with three parts of one library component, two of them
 * with a further parameter, a wire that names its net, and a wire without a
 * name.
 * @param {string} parameterName Name of the further parameter.
 * @returns {string[]}
 */
function sheetRecords(parameterName) {
    return [
        ...part(1, 'K10', 40, parameterName),
        ...part(5, 'K2', 140, parameterName),
        ...part(9, 'K3', 240, 'Remark'),
        Records.path('27', [
            [60, 120],
            [60, 200]
        ]),
        Records.netLabel(14, 'LINE_A', 60, 200),
        Records.path('27', [
            [160, 120],
            [160, 200],
            [260, 200],
            [260, 120]
        ])
    ]
}

/**
 * Reads what a fake document says about its components: the component rows,
 * the parts list, the nets, the connectivity report, the canonical elements
 * and the drawing.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>}
 */
function statements(data) {
    const document = Records.parse(data)
    const { native } = document.extensions.altium
    const { components, texts, nets, connectivityQa } = native.schematic

    return {
        components,
        texts,
        nets,
        connectivityQa,
        bom: native.bom,
        summary: native.summary,
        model: document.model,
        markup: SchematicSvgRenderer.render(native)
    }
}

/**
 * Lists the designators of the components of one fake document.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {string[]}
 */
function designators(data) {
    return Records.schematic(data).components.map(
        (component) => component.designator
    )
}

/**
 * Freezes a value with everything in it.
 * @template T
 * @param {T} value Value to freeze.
 * @returns {T}
 */
function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value)
        Object.values(value).forEach(deepFreeze)
    }

    return value
}

/**
 * Verifies a parameter that is called like the designator names nothing: the
 * component, its pins on the nets, the aliases of a net without a name, the
 * parts list, the canonical elements and their ids follow the designator
 * record, in every form of storage.
 */
for (const [form, store] of Object.entries(STORAGE_FORMS)) {
    test(`a parameter called Designator does not name a part in ${form}`, () => {
        const { components, nets, bom, model } = statements(
            store(sheetRecords('Designator'))
        )

        assert.deepEqual(
            components.map((component) => component.designator),
            ['K10', 'K2', 'K3']
        )
        assert.deepEqual(nets.map(outline), [
            { name: 'LINE_A', labels: ['LINE_A'], pins: ['K10.1'] },
            {
                name: 'UnknownNet0',
                autoName: 'K2.1',
                autoNameSource: 'component-pin',
                aliasCandidates: ['K2.1', 'K2.SIG_1', 'K3.1', 'K3.SIG_1'],
                pins: ['K2.1', 'K3.1']
            }
        ])
        assert.deepEqual(bom, [
            {
                designators: ['K2', 'K3', 'K10'],
                quantity: 3,
                pattern: '',
                source: 'BOX',
                value: 'BOX'
            }
        ])
        assert.deepEqual(
            Probe.rows(model, 'source_component').map((row) => row.name),
            ['K10', 'K2', 'K3']
        )
        assert.deepEqual(Probe.ids(model, 'source_component'), [
            'k10',
            'k2',
            'k3'
        ])
        assert.deepEqual(Probe.ids(model, 'schematic_component'), [
            'k10',
            'k2',
            'k3'
        ])
        assert.deepEqual(
            Probe.rows(model, 'source_port').map(
                (port) => port.source_component_id
            ),
            Probe.rows(model, 'source_component').map(
                (component) => component.source_component_id
            )
        )
        assert.deepEqual(Probe.sharedIds(model), [])
        assert.deepEqual(Probe.looseReferences({ model }), [])
    })

    test(`the name of a parameter changes nothing in ${form}`, () => {
        assert.deepEqual(
            statements(store(sheetRecords('Designator'))),
            statements(store(sheetRecords('Remark')))
        )
    })
}

/**
 * Verifies a parameter that is shown on the sheet does not name its part
 * either, and stays on the sheet.
 */
test('a visible parameter called Designator does not name its part', () => {
    const [placed, pin, parameter, label] = part(1, 'K1', 40, 'Designator')
    const { components, texts } = Records.schematic(
        Records.document([
            placed,
            pin,
            parameter.replace(
                '|IsHidden=T',
                '|Location.X=40|Location.Y=160|FontID=1'
            ),
            label
        ])
    )

    assert.deepEqual(
        components.map((component) => component.designator),
        ['K1']
    )
    assert.deepEqual(
        texts.map((text) => text.text),
        ['BOX OF 1', 'K1']
    )
})

/**
 * Verifies the parts of a multi-part component share the designator of their
 * records, while the labels on the sheet keep the letter of each part.
 */
test('the parts of one component share their name and keep their letters', () => {
    const options = { partCount: 3 }
    const { components, texts, bom, model } = statements(
        Records.document([
            ...part(1, 'K1', 40, 'Designator', { ...options, partId: 1 }),
            ...part(5, 'K1', 140, 'Designator', { ...options, partId: 2 })
        ])
    )

    assert.deepEqual(
        components.map((component) => component.designator),
        ['K1', 'K1']
    )
    assert.deepEqual(
        texts.map((text) => text.text),
        ['K1A', 'K1B']
    )
    assert.deepEqual(
        bom.map((row) => row.designators),
        [['K1', 'K1']]
    )
    assert.deepEqual(Probe.ids(model, 'source_component'), ['k1'])
    assert.deepEqual(Probe.ids(model, 'schematic_component'), ['k1', 'k1_uid5'])
})

/**
 * Verifies a component without a designator record keeps the name it has: the
 * one of a parameter, or the placeholder.
 */
test('a component without a designator record keeps its name', () => {
    for (const store of Object.values(STORAGE_FORMS)) {
        const named = part(1, 'K1', 40, 'Designator').slice(0, 3)
        const unnamed = part(4, 'K2', 140, 'Remark').slice(0, 3)

        assert.deepEqual(
            designators(
                store([
                    ...named,
                    ...unnamed,
                    ...part(7, 'K3', 240, 'Designator')
                ])
            ),
            ['BOX OF 1', 'U?', 'K3']
        )
    }
})

/**
 * Verifies a designator record that states no name is not replaced by a
 * parameter, and is settled like on a sheet without such a parameter: a part
 * has no name without a text, the one its label shows where the text stands
 * for another one, and the placeholder where no label shows it.
 */
test('a designator record without a name does not yield to a parameter', () => {
    const cases = [
        { text: '', name: '' },
        { text: '*', name: '' },
        { text: '=Remark', name: 'K7' },
        { text: '=Remark', fields: '|IsHidden=T', name: 'U?' }
    ]

    for (const store of Object.values(STORAGE_FORMS)) {
        for (const { text, fields = '', name } of cases) {
            for (const parameterName of ['Designator', 'Comment']) {
                const records = part(1, text, 40, parameterName)

                assert.deepEqual(
                    designators(
                        store([
                            ...records.slice(0, -1),
                            records.at(-1) + fields,
                            Records.parameter(1, 'Remark', 'K7')
                        ])
                    ),
                    [name],
                    JSON.stringify({ text, fields, parameterName })
                )
            }
        }
    }
})

/**
 * Verifies the type of a record makes it the designator, so a designator
 * record that stores no field name names its part as well.
 */
test('a designator record names its part without a field name', () => {
    for (const store of Object.values(STORAGE_FORMS)) {
        for (const parameterName of ['Designator', 'Comment']) {
            assert.deepEqual(
                designators(
                    store(
                        part(1, 'K1', 40, parameterName).map((record) =>
                            record.startsWith('|RECORD=34')
                                ? record.replace('|Name=Designator', '')
                                : record
                        )
                    )
                ),
                ['K1']
            )
        }
    }
})

/**
 * Verifies a component finds its own record through the native object number,
 * also where the record stands far from the component and the drawing order
 * of the component equals the number of another one.
 */
test('a designator far from its component names it', () => {
    const [placed, label] = Records.designatedPart(1, 'K1', 40)
    const [other, pin, , otherLabel] = part(3, 'K2', 100, 'Remark')

    assert.deepEqual(
        designators(
            Records.document([
                placed + '|IndexInSheet=2',
                label.replace('|Location.X=40', '|Location.X=390'),
                other,
                pin,
                otherLabel
            ])
        ),
        ['K1', 'K2']
    )
})

/**
 * Verifies the stage leaves its input alone, shares what it does not change,
 * and returns a document whose components have their own names as it is.
 */
test('component names are settled once and without changing the input', () => {
    const historical = deepFreeze(
        Records.historicalDocument(Records.document(sheetRecords('Designator')))
    )
    const named = AltiumSchematicComponentNameNormalizer.normalize(historical)
    const [first, second, third] = historical.schematic.components

    assert.deepEqual(
        [first, second, third].map((component) => component.designator),
        ['BOX OF 1', 'BOX OF 5', 'K3']
    )
    assert.deepEqual(named.schematic.components[0], {
        ...first,
        designator: 'K10'
    })
    assert.equal(named.schematic.components[2], third)
    assert.equal(named.schematic.texts, historical.schematic.texts)
    assert.equal(AltiumSchematicComponentNameNormalizer.normalize(named), named)

    for (const document of [
        undefined,
        { kind: 'pcb' },
        { schematic: {} },
        { schematic: { components: [{ designator: 'K1' }] } }
    ]) {
        assert.equal(
            AltiumSchematicComponentNameNormalizer.normalize(document),
            document
        )
    }
})
