// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicNetLabelNormalizer } from '../src/convergence/AltiumSchematicNetLabelNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicContactSheetTestFactory } from './core/SchematicContactSheetTestFactory.mjs'
import { SchematicNetOutlineTestHelper } from './core/SchematicNetOutlineTestHelper.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory
const Sheet = SchematicContactSheetTestFactory
const { outline, openEnds } = SchematicNetOutlineTestHelper
// The text alignment of a port turns its arrow. The historical parser leaves
// out a net label on the left of a port that points to the left, and keeps
// the one beside a port that points to the right.
const LEFT = { alignment: 1 }
const RIGHT = { alignment: 2 }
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
 * Builds one fake port record that runs 40 units to the right of its place.
 * @param {string} name Port name.
 * @param {number} x Left end.
 * @param {number} y Height of the port.
 * @param {{ alignment: number }} direction Text alignment that turns the arrow.
 * @returns {string}
 */
function port(name, x, y, { alignment }) {
    return (
        `|RECORD=18|OwnerPartId=-1|Style=3|Alignment=${alignment}|Width=40` +
        `|Location.X=${x}|Location.Y=${y}|Color=128|AreaColor=8454143` +
        `|TextColor=128|Name=${name}|Height=10`
    )
}

/**
 * Builds a fake sheet on which every wire leads from a pin to a port and
 * carries a net label with the name of the port: a plain one, one that is
 * turned and justified, one between two grid points, and one that takes its
 * name from a parameter of the sheet.
 * @param {{ alignment: number }} direction Direction of the ports.
 * @returns {string[]}
 */
function labelledPorts(direction) {
    const names = ['LINE_A', 'LINE_B', 'LINE_C', 'LINE_D']
    const labels = [
        Records.netLabel(20, 'LINE_A', 90, 100),
        Records.netLabel(21, 'LINE_B', 90, 130) +
            '|Orientation=2|Justification=1',
        Records.netLabel(22, 'LINE_C', 90, 160) +
            '|Location.X_Frac=50000|Justification=8',
        Records.netLabel(23, '=NetOfSheet', 90, 190)
    ]

    return [
        ...Records.designatedPart(1, 'K1', 40),
        ...names.map((name, index) =>
            Records.pin(1, String(index + 1), 40, 100 + index * 30)
        ),
        ...names.map((name, index) =>
            Records.path('27', [
                [60, 100 + index * 30],
                [160, 100 + index * 30]
            ])
        ),
        ...names.map((name, index) =>
            port(name, 160, 100 + index * 30, direction)
        ),
        '|RECORD=41|IndexInSheet=-1|OwnerPartId=-1|Name=NetOfSheet' +
            '|Text=LINE_D|IsHidden=T',
        ...labels
    ]
}

/**
 * Lists the net label rows of one schematic by their place.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, any>[]}
 */
function labelRows(schematic) {
    return schematic.texts
        .filter((text) => text.recordType === '25')
        .sort((left, right) => left.y - right.y || left.x - right.x)
}

/**
 * Describes what a fake document says about its net labels and what follows
 * from them, without the order of the rows.
 * @param {Record<string, any>} document Canonical document with its native model.
 * @returns {Record<string, any>}
 */
function statements(document) {
    const { native } = document.extensions.altium
    const { schematic } = native
    const byId = (type) =>
        Probe.rows(document.model, type).sort((left, right) =>
            left[type + '_id'] < right[type + '_id'] ? -1 : 1
        )

    return {
        labels: labelRows(schematic),
        nets: schematic.nets.map(outline),
        report: schematic.connectivityQa,
        summary: native.summary,
        texts: byId('schematic_text'),
        sourceNets: byId('source_net'),
        traces: byId('source_trace'),
        ports: byId('source_port'),
        diagnostics: document.diagnostics
    }
}

/**
 * Counts how often the drawing of a fake document shows a text.
 * @param {Record<string, any>} document Canonical document with its native model.
 * @param {string} text Text to count.
 * @returns {number}
 */
function drawnCount(document, text) {
    const markup = SchematicSvgRenderer.render(
        document.extensions.altium.native
    )

    return markup.split('>' + text + '<').length - 1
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
 * Verifies a net label beside a port of its name has the row its record
 * describes, names its net, and is drawn, whichever way the port points and
 * in every form of storage.
 */
for (const [form, store] of Object.entries(STORAGE_FORMS)) {
    test(`a net label stays beside a port of its name in ${form}`, () => {
        const document = Records.parse(store(labelledPorts(LEFT)))
        const { native } = document.extensions.altium
        const { texts, nets } = native.schematic
        const rows = labelRows(native.schematic)

        assert.deepEqual(
            rows.map(({ text, x, y, anchor, verticalAnchor, renderOrder }) => ({
                text,
                x,
                y,
                anchor,
                verticalAnchor,
                renderOrder
            })),
            [
                ['LINE_A', 90, 100, 'start', undefined, 20],
                ['LINE_B', 90, 130, 'middle', 'top', 21],
                ['LINE_C', 90.5, 160, 'end', 'top', 22],
                ['LINE_D', 90, 190, 'start', undefined, 23]
            ].map(([text, x, y, anchor, verticalAnchor, renderOrder]) => ({
                text,
                x,
                y,
                anchor,
                verticalAnchor,
                renderOrder
            }))
        )
        assert.equal(native.summary.textCount, texts.length)

        for (const [index, net] of nets.entries()) {
            assert.equal(net.name, rows[index].text)
            assert.equal(net.labels.length, 1)
            assert.equal(net.labels[0], rows[index])
            assert.equal(net.pins.length, 1)
            assert.equal(net.ports[0].name, net.name)
            // The name on the wire and the name in the port.
            assert.equal(drawnCount(document, net.name), 2)
        }

        assert.deepEqual(
            Probe.rows(document.model, 'source_net').map((net) => net.name),
            ['LINE_A', 'LINE_B', 'LINE_C', 'LINE_D']
        )
        assert.deepEqual(Probe.sharedIds(document.model), [])
        assert.deepEqual(Probe.looseReferences(document), [])
    })

    test(`the direction of a port changes no net label in ${form}`, () => {
        assert.deepEqual(
            statements(Records.parse(store(labelledPorts(LEFT)))),
            statements(Records.parse(store(labelledPorts(RIGHT))))
        )
    })
}

/**
 * Verifies only the labels without a row get one when several labels of a
 * sheet have the same name and the same drawing order.
 */
test('labels of one name are all there once', () => {
    const sheet = (direction) =>
        new Sheet()
            .pins('K1', [60, 100], [60, 140])
            .wire(60, 100, 260, 100)
            .wire(60, 140, 260, 140)
            .netLabel('LINE_A', 220, 100)
            .netLabel('LINE_A', 100, 100)
            .netLabel('LINE_A', 220, 140)
            .netLabel('LINE_A', 100, 140)
            .port('LINE_A', 260, 100, direction)
            .port('LINE_A', 260, 140, direction)
    const schematic = sheet(LEFT).schematic()

    assert.deepEqual(
        labelRows(schematic).map(({ x, y }) => [x, y]),
        [
            [100, 100],
            [220, 100],
            [100, 140],
            [220, 140]
        ]
    )
    assert.deepEqual(
        schematic.nets.map((net) => [net.name, net.labels.length]),
        [
            ['LINE_A', 2],
            ['LINE_A', 2]
        ]
    )
    assert.deepEqual(labelRows(schematic), labelRows(sheet(RIGHT).schematic()))
})

/**
 * Verifies a label gets its row where it names no net as well, on a bus and
 * beside a wire, and that the connectivity report lists it like any other.
 */
test('a label that reaches no net has its row and its finding', () => {
    const sheet = (direction) =>
        new Sheet()
            .bus(60, 100, 160, 100)
            .netLabel('DATA[0..3]', 90, 100)
            .port('DATA[0..3]', 160, 100, direction)
            .pins('K1', [60, 200])
            .wire(60, 200, 160, 200)
            .netLabel('LINE_A', 90, 201)
            .port('LINE_A', 160, 200, direction)
    const { nets, texts, connectivityQa } = sheet(LEFT).schematic()

    assert.deepEqual(
        texts
            .filter((text) => text.recordType === '25')
            .map((text) => text.text),
        ['DATA[0..3]', 'LINE_A']
    )
    assert.deepEqual(nets.map(outline), [
        {
            name: 'UnknownNet0',
            autoName: 'K1.1',
            autoNameSource: 'component-pin',
            aliasCandidates: ['K1.1', 'K1.SIG_1'],
            pins: ['K1.1'],
            ports: ['LINE_A']
        }
    ])
    assert.equal(openEnds({ connectivityQa }).labels, 2)
    assert.deepEqual(
        statements(sheet(LEFT).parse()),
        statements(sheet(RIGHT).parse())
    )
})

/**
 * Verifies a label names the port it lies on where no wire is there.
 */
test('a label on the end of a port of its name makes a net with it', () => {
    const sheet = new Sheet()
        .netLabel('LINE_A', 160, 100)
        .port('LINE_A', 160, 100, LEFT)

    assert.deepEqual(sheet.schematic().nets.map(outline), [
        { name: 'LINE_A', labels: ['LINE_A'], ports: ['LINE_A'] }
    ])
})

/**
 * Verifies a net that another label names keeps that name, lists the further
 * one, and tells about both.
 */
test('a net keeps its name beside a further label', () => {
    const document = new Sheet()
        .pins('K1', [60, 100])
        .wire(60, 100, 260, 100)
        .netLabel('LINE_B', 220, 100)
        .netLabel('LINE_A', 100, 100)
        .port('LINE_B', 260, 100, LEFT)
        .parse()
    const { nets } = document.extensions.altium.native.schematic

    assert.deepEqual(nets.map(outline), [
        {
            name: 'LINE_A',
            labels: ['LINE_A', 'LINE_B'],
            pins: ['K1.1'],
            ports: ['LINE_B']
        }
    ])
    assert.deepEqual(
        document.diagnostics
            .filter((diagnostic) => diagnostic.severity === 'warning')
            .map((diagnostic) => diagnostic.message),
        [
            'Multiple explicit net names were recovered for one schematic' +
                ' net: LINE_A, LINE_B.'
        ]
    )
})

/**
 * Verifies no row appears for a label that the sheet does not show: a hidden
 * one, one without a text, and one that belongs to a symbol.
 */
test('a label that the sheet does not show has no row', () => {
    for (const store of Object.values(STORAGE_FORMS)) {
        const schematic = Records.schematic(
            store([
                ...Records.designatedPart(1, 'K1', 40),
                port('LINE_A', 160, 100, LEFT),
                Records.netLabel(20, 'LINE_A', 90, 100) + '|IsHidden=T',
                Records.netLabel(21, '', 100, 100),
                Records.netLabel(22, 'LINE_A', 110, 100) + '|OwnerIndex=1'
            ])
        )

        assert.deepEqual(labelRows(schematic), [])
    }
})

/**
 * Verifies the stage leaves its input alone, completes a document once, and
 * returns one whose labels all have their row as it is.
 */
test('net labels are completed once and without changing the input', () => {
    const historical = deepFreeze(
        Records.historicalDocument(Records.document(labelledPorts(LEFT)))
    )
    const completed = AltiumSchematicNetLabelNormalizer.normalize(historical)
    const { texts } = historical.schematic

    assert.deepEqual(labelRows(historical.schematic), [])
    assert.equal(labelRows(completed.schematic).length, 4)
    assert.deepEqual(completed.schematic.texts.slice(0, texts.length), texts)
    assert.equal(
        AltiumSchematicNetLabelNormalizer.normalize(completed),
        completed
    )

    for (const document of [
        undefined,
        { kind: 'pcb' },
        { schematic: { texts: [] } },
        { schematic: { texts: [], ownership: { records: [] } } }
    ]) {
        assert.equal(
            AltiumSchematicNetLabelNormalizer.normalize(document),
            document
        )
    }
})

/**
 * Verifies a model without a summary, a connectivity report and a sheet is
 * completed as well and gets none of them.
 */
test('net labels are completed in a model that holds only texts', () => {
    const records = [
        {
            recordType: '25',
            fields: {
                RECORD: '25',
                'Location.X': '90',
                'Location.Y': '100',
                Text: 'LINE_A'
            }
        }
    ]
    const { schematic, ...rest } = AltiumSchematicNetLabelNormalizer.normalize({
        schematic: { texts: [], ownership: { records } }
    })

    assert.deepEqual(rest, {})
    assert.deepEqual(Object.keys(schematic), ['texts', 'ownership'])
    assert.deepEqual(
        schematic.texts.map(({ text, x, y }) => ({ text, x, y })),
        [{ text: 'LINE_A', x: 90, y: 100 }]
    )
})
