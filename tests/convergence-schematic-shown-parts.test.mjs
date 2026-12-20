// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicShownPartNormalizer } from '../src/convergence/AltiumSchematicShownPartNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory
// Packed flags of a pin on the left side of its part that shows its name and
// its number, as most files store them.
const LEFT_PIN = 58
// Row lists of a native schematic that hold what the records of a part draw.
const ROW_KINDS = ['lines', 'rectangles', 'texts', 'pins']

/**
 * Writes one fake record. A field whose value is undefined is left out.
 * @param {number} recordType Record type.
 * @param {Record<string, string | number | undefined>} fields Fields by name.
 * @returns {string}
 */
function record(recordType, fields) {
    return (
        '|RECORD=' +
        recordType +
        Object.entries(fields)
            .filter(([, value]) => value !== undefined)
            .map(([name, value]) => '|' + name + '=' + value)
            .join('')
    )
}

/**
 * Builds one placed part of a fake symbol of two parts, and its designator.
 * Both parts of the symbol store a body and two pins at the same places;
 * the pins of the second part have the numbers 3 and 4.
 * @param {number} owner Native object number of the part record.
 * @param {number} x Place of the part.
 * @param {number} currentPartId Part that the record names.
 * @returns {string[]}
 */
function twoPartSymbol(owner, x, currentPartId) {
    return [
        record(1, {
            LibReference: 'AMP',
            PartCount: 3,
            DisplayModeCount: 1,
            OwnerPartId: -1,
            CurrentPartId: currentPartId,
            'Location.X': x,
            'Location.Y': 100,
            UniqueID: 'AMP' + owner
        }),
        record(34, {
            OwnerIndex: owner,
            OwnerPartId: -1,
            'Location.X': x,
            'Location.Y': 150,
            Text: 'U1',
            Name: 'Designator'
        }),
        ...[1, 2].flatMap((partId) => [
            record(14, {
                OwnerIndex: owner,
                OwnerPartId: partId,
                'Location.X': x,
                'Location.Y': 100,
                'Corner.X': x + 20 + 20 * partId,
                'Corner.Y': 140
            }),
            ...[1, 2].map((step) =>
                record(2, {
                    OwnerIndex: owner,
                    OwnerPartId: partId,
                    PinConglomerate: LEFT_PIN,
                    PinLength: 10,
                    'Location.X': x,
                    'Location.Y': 100 + 10 * step,
                    Name: 'IO' + partId + step,
                    Designator: 2 * partId + step - 2
                })
            )
        ])
    ]
}

/**
 * Builds a fake sheet with the symbol of two parts placed twice, as part 1
 * and part 2, and a resistor placed on the second one. A wire joins the
 * first pin of the first placed part with the place of the first pin of
 * the second. The historical parser lets the resistor take the owner of the
 * second placed part and shows its first part there as well.
 * @returns {{ records: string[], owners: number[] }} Records after the sheet and the object numbers of the two placed parts.
 */
function overlappingParts() {
    const first = twoPartSymbol(1, 100, 1)
    const second = twoPartSymbol(1 + first.length, 300, 2)
    const resistor = 1 + first.length + second.length

    return {
        owners: [1, 1 + first.length],
        records: [
            ...first,
            ...second,
            record(1, {
                LibReference: 'RES',
                PartCount: 2,
                DisplayModeCount: 1,
                OwnerPartId: -1,
                CurrentPartId: 1,
                'Location.X': 300,
                'Location.Y': 100,
                UniqueID: 'RES1'
            }),
            record(34, {
                OwnerIndex: resistor,
                OwnerPartId: -1,
                'Location.X': 300,
                'Location.Y': 90,
                Text: 'R1',
                Name: 'Designator'
            }),
            record(27, {
                LocationCount: 2,
                X1: 90,
                Y1: 110,
                X2: 290,
                Y2: 110
            }),
            record(25, { 'Location.X': 200, 'Location.Y': 110, Text: 'SIG' })
        ]
    }
}

/**
 * Builds one fake part of a symbol with a body, a line and a pin in each of
 * the given display modes. The body of a mode is 20 units wider than the
 * body of the mode before, and its pin has the next number.
 * @param {Record<string, string | number | undefined>} partFields Fields of the part record that differ from the plain ones.
 * @param {(number | undefined)[]} modes Stored `OwnerPartDisplayMode` of every mode; undefined leaves the field out.
 * @returns {string[]}
 */
function modeSymbol(partFields, modes) {
    return [
        record(1, {
            LibReference: 'BOX',
            PartCount: 2,
            DisplayModeCount: 2,
            OwnerPartId: -1,
            CurrentPartId: 1,
            'Location.X': 100,
            'Location.Y': 100,
            UniqueID: 'BOX1',
            ...partFields
        }),
        record(34, {
            OwnerIndex: 1,
            OwnerPartId: -1,
            'Location.X': 100,
            'Location.Y': 150,
            Text: 'U1',
            Name: 'Designator'
        }),
        ...modes.flatMap((OwnerPartDisplayMode, index) => [
            record(14, {
                OwnerIndex: 1,
                OwnerPartId: 1,
                OwnerPartDisplayMode,
                'Location.X': 100,
                'Location.Y': 100,
                'Corner.X': 140 + 20 * index,
                'Corner.Y': 140
            }),
            record(13, {
                OwnerIndex: 1,
                OwnerPartId: 1,
                OwnerPartDisplayMode,
                'Location.X': 100,
                'Location.Y': 100,
                'Corner.X': 140 + 20 * index,
                'Corner.Y': 100
            }),
            record(2, {
                OwnerIndex: 1,
                OwnerPartId: 1,
                OwnerPartDisplayMode,
                PinConglomerate: LEFT_PIN,
                PinLength: 10,
                'Location.X': 100,
                'Location.Y': 110 + 10 * index,
                Name: 'MODE' + index,
                Designator: index + 1
            })
        ])
    ]
}

/**
 * Parses fake records as a compound document in both spellings of their
 * field names, and as record text.
 * @param {string[]} records Records after the sheet.
 * @returns {Record<string, any>[]} Native schematic model of every reading.
 */
function everyReading(records) {
    return [
        Records.document(records),
        Records.document(records.map(Records.upperCased)),
        Records.recordText(records)
    ].map((data) => Records.schematic(data))
}

/**
 * Tells what the placed parts of a native schematic show: the owner and the
 * number of every pin, the width of every body, and every designator.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {{ pins: string[], bodies: number[], designators: string[] }}
 */
function shownOf(schematic) {
    return {
        pins: schematic.pins.map(
            (pin) => pin.ownerIndex + ':' + pin.designator
        ),
        bodies: schematic.rectangles.map((rectangle) => rectangle.width),
        designators: schematic.texts
            .filter((text) => /^designator$/iu.test(text.name || ''))
            .map((text) => text.text)
    }
}

/**
 * Lists the nets of a native schematic with the owner and the number of
 * every pin on them.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {[string, string[]][]}
 */
function netsOf(schematic) {
    return schematic.nets.map((net) => [
        net.name,
        net.pins.map((pin) => pin.ownerIndex + ':' + pin.designator)
    ])
}

/**
 * Verifies a placed part shows the part of its symbol that its record names,
 * also where the historical parser lets a later part take its owner: the
 * body, the pins and the letter of the designator follow the record.
 */
test('a placed part shows the part that its record names', () => {
    const { records, owners } = overlappingParts()
    const [first, second] = owners

    assert.deepEqual(
        shownOf(
            Records.historicalDocument(Records.document(records)).schematic
        ),
        {
            pins: [first + ':1', first + ':2', second + ':1', second + ':2'],
            bodies: [40, 40],
            designators: ['U1A', 'U1A', 'R1']
        }
    )
    for (const schematic of everyReading(records)) {
        assert.deepEqual(shownOf(schematic), {
            pins: [first + ':1', first + ':2', second + ':3', second + ':4'],
            bodies: [40, 60],
            designators: ['U1A', 'U1B', 'R1']
        })
    }
})

/**
 * Verifies a placed part shows the display mode that its record names. A
 * missing field is 0, on the part and on its objects, whether a record
 * leaves it out or states it, and a mode that the symbol does not have,
 * such as a text, is the first one.
 */
test('a placed part shows the display mode that its record names', () => {
    const cases = [
        ['mode 1, mode 0 left out', { DisplayMode: 1 }, [undefined, 1], 1],
        ['mode 1, both stated', { DisplayMode: 1 }, [0, 1], 1],
        ['mode 0 stated', { DisplayMode: 0 }, [0, 1], 0],
        ['mode left out', { DisplayMode: undefined }, [0, 1], 0],
        ['text', { DisplayMode: 'Normal' }, [0, 1], 0],
        ['mode the symbol lacks', { DisplayMode: 2 }, [0, 1], 0],
        [
            'one mode, 0 stated',
            { DisplayMode: undefined, DisplayModeCount: 1 },
            [0],
            0
        ],
        [
            'no count, 0 stated',
            { DisplayMode: undefined, DisplayModeCount: undefined },
            [0],
            0
        ],
        [
            'no count, mode 1',
            { DisplayMode: 1, DisplayModeCount: undefined },
            [undefined, 1],
            0
        ]
    ]

    for (const [label, partFields, modes, mode] of cases) {
        for (const schematic of everyReading(modeSymbol(partFields, modes))) {
            assert.deepEqual(
                {
                    pins: schematic.pins.map((pin) => pin.designator),
                    bodies: schematic.rectangles.map(
                        (rectangle) => rectangle.width
                    ),
                    lines: schematic.lines.map((line) => line.x2)
                },
                {
                    pins: [String(mode + 1)],
                    bodies: [40 + 20 * mode],
                    lines: [140 + 20 * mode]
                },
                label
            )
        }
    }
})

/**
 * Verifies the bodies the historical parser leaves out: a record text that
 * states the display mode 0 of every object, where the parts state none.
 */
test('objects that state the first display mode have a body', () => {
    const records = modeSymbol(
        { DisplayMode: undefined, DisplayModeCount: 1 },
        [0]
    )

    assert.deepEqual(
        shownOf(
            Records.historicalDocument(Records.recordText(records)).schematic
        ),
        { pins: [], bodies: [], designators: ['U1'] }
    )
    assert.deepEqual(shownOf(Records.schematic(Records.recordText(records))), {
        pins: ['1:1'],
        bodies: [40],
        designators: ['U1']
    })
})

/**
 * Verifies a wire ends on the pin of the part that a placed part shows, in
 * the nets of the native model and in the canonical model.
 */
test('the nets connect the pins of the shown part', () => {
    const { records, owners } = overlappingParts()
    const [first, second] = owners
    const data = Records.document(records)
    const document = Records.parse(data)
    const { model, extensions } = document
    const netIds = new Map(
        Probe.rows(model, 'source_net').map((net) => [
            net.source_net_id,
            net.name
        ])
    )

    assert.deepEqual(netsOf(Records.historicalDocument(data).schematic), [
        ['SIG', [first + ':1', second + ':1']]
    ])
    assert.deepEqual(netsOf(extensions.altium.native.schematic), [
        ['SIG', [first + ':1', second + ':3']]
    ])
    assert.deepEqual(
        Probe.rows(model, 'source_port').map((port) => [
            port.pin_number,
            (port.connected_source_net_ids || []).map((id) => netIds.get(id))
        ]),
        [
            [1, ['SIG']],
            [2, []],
            [3, ['SIG']],
            [4, []]
        ]
    )
    assert.deepEqual(Probe.sharedIds(model), [])
    assert.deepEqual(Probe.looseReferences(document), [])
})

/**
 * Verifies the rows of other parts and of the sheet keep their place: the
 * rows of the shown part take the place of the rows it had.
 */
test('rows of other parts keep their place', () => {
    const { records, owners } = overlappingParts()
    const data = Records.document(records)
    const historical = Records.historicalDocument(data).schematic
    const shown = AltiumSchematicShownPartNormalizer.normalize({
        schematic: historical
    }).schematic
    const others = (rows) =>
        rows
            .map((row, index) => [index, row])
            .filter(([, row]) => String(row.ownerIndex) !== String(owners[1]))

    for (const kind of ROW_KINDS) {
        assert.deepEqual(others(shown[kind]), others(historical[kind]), kind)
    }
    assert.deepEqual(
        shown.pins.map((pin) => pin.designator),
        ['1', '2', '3', '4']
    )
})

/**
 * Verifies the viewer draws a model of the historical parser as the
 * canonical parser reads it: every placed part shows the part and the
 * display mode that its record names.
 */
test('the drawing of a historical model shows the named parts', () => {
    const sheets = [
        [overlappingParts().records, ['IO11', 'IO12', 'IO21', 'IO22']],
        [modeSymbol({ DisplayMode: 1 }, [undefined, 1]), ['MODE1']]
    ]

    for (const [records, names] of sheets) {
        const data = Records.document(records)
        // The id of the clip path of the content counts the rows.
        const [historical, canonical] = [
            Records.historicalDocument(data),
            Records.parse(data).extensions.altium.native
        ].map((document) =>
            SchematicSvgRenderer.render(document).replace(
                /schematic-content-clip-[\w.-]+/gu,
                'clip'
            )
        )

        assert.equal(historical, canonical)
        assert.deepEqual(
            [...historical.matchAll(/>(IO\d+|MODE\d+)</gu)].map(
                ([, name]) => name
            ),
            names
        )
    }
})

/**
 * Verifies the stage shows a part once: a shown model, one of another kind
 * and one without records stay the same object, and the source of a shown
 * model stays untouched.
 */
test('the stage changes nothing but the rows of wrongly shown parts', () => {
    const { records } = overlappingParts()
    const data = Records.document(records)
    const historical = Records.historicalDocument(data)
    const source = structuredClone(historical)
    const shown = AltiumSchematicShownPartNormalizer.normalize(historical)
    const { ownership, ...withoutRecords } = historical.schematic
    const plain = Records.historicalDocument(
        Records.document(twoPartSymbol(1, 100, 2))
    )

    assert.notEqual(shown, historical)
    assert.deepEqual(historical, source)
    // Every model is passed twice: a second pass must give the same answer.
    for (const pass of [1, 2]) {
        for (const unchanged of [
            shown,
            Records.parse(data).extensions.altium.native,
            plain,
            { schematic: withoutRecords },
            { schematic: { ownership } },
            { kind: 'pcb' }
        ]) {
            assert.equal(
                AltiumSchematicShownPartNormalizer.normalize(unchanged),
                unchanged,
                `pass ${pass}`
            )
        }
    }
    assert.deepEqual(
        AltiumSchematicShownPartNormalizer.normalize(historical),
        shown
    )
    assert.equal(shown.schematic.components, historical.schematic.components)
    assert.equal(shown.schematic.ownership, historical.schematic.ownership)
})
