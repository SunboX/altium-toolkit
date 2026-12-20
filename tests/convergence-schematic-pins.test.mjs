// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicPinNormalizer } from '../src/convergence/AltiumSchematicPinNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicConnectivityQaBuilder } from '../src/core/altium/SchematicConnectivityQaBuilder.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
// The side of a pin by the lowest two bits of its stored `PinConglomerate`.
const SIDES = ['right', 'top', 'left', 'bottom']
const [RIGHT, TOP, LEFT, BOTTOM] = [0, 1, 2, 3]
// Higher bits: a hidden pin, a shown name, and a shown number. The last one
// is set in the records of most files. The historical parser reads every pin
// that has it and shows both labels, and no pin at all that does not have it.
const HIDDEN = 4
const NAME = 8
const NUMBER = 16
const USUAL = 32
const BOTH = NAME + NUMBER
const LABEL_MODES = new Map([
    [0, 'hidden'],
    [NAME, 'name-only'],
    [NUMBER, 'number-only'],
    [BOTH, 'name-and-number']
])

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
 * Builds the record of one fake part.
 * @param {Record<string, string | number | undefined>} [fields] Fields that differ from those of a plain part.
 * @returns {string}
 */
function part(fields = {}) {
    return record(1, {
        LibReference: 'BOX',
        PartCount: 2,
        DisplayModeCount: 1,
        OwnerPartId: -1,
        CurrentPartId: 1,
        'Location.X': 100,
        'Location.Y': 100,
        UniqueID: 'BOX1',
        ...fields
    })
}

/**
 * Builds the record of one fake pin of 10 units, which belongs to the first
 * object behind the sheet.
 * @param {number} number Pin number.
 * @param {number | undefined} flags Stored `PinConglomerate`.
 * @param {Record<string, string | number | undefined>} [fields] Fields that differ from those of a plain pin.
 * @returns {string}
 */
function pin(number, flags, fields = {}) {
    return record(2, {
        OwnerIndex: 1,
        OwnerPartId: 1,
        PinConglomerate: flags,
        PinLength: 10,
        'Location.X': 100,
        'Location.Y': 10 * number,
        Name: 'SIG_' + number,
        Designator: number,
        ...fields
    })
}

/**
 * Lists the numbers of the pins of one native schematic model.
 * @param {{ pins: Record<string, any>[] }} schematic Native schematic model.
 * @returns {number[]} Numbers in rising order.
 */
function numbersOf({ pins }) {
    return pins.map((row) => Number(row.designator)).sort((a, b) => a - b)
}

/**
 * Parses fake records in both spellings of their field names.
 * @param {string[]} records Records after the sheet.
 * @returns {Record<string, any>[]} Native schematic model by spelling.
 */
function bothSpellings(records) {
    return [records, records.map(Records.upperCased)].map((spelled) =>
        Records.schematic(Records.document(spelled))
    )
}

/**
 * Verifies every stored value that shows a pin gives the pin its row, with
 * the side and the labels of its bits. A pin that stores no value has none of
 * the bits.
 */
test('canonical parser reads pins with every value of their flags', () => {
    const values = Array.from({ length: 64 }, (_, value) => value).filter(
        (value) => !(value & HIDDEN)
    )
    const records = [
        part(),
        ...values.map((value, index) =>
            pin(index + 1, value, { 'Location.Y': 3 * value })
        ),
        pin(values.length + 1, undefined, { 'Location.Y': 200 })
    ]
    const expected = [...values, 0].map((value, index) => ({
        number: String(index + 1),
        name: 'SIG_' + (index + 1),
        orientation: SIDES[value & 3],
        place: [100, index < values.length ? 3 * value : 200, 10],
        labelMode: LABEL_MODES.get(value & BOTH)
    }))
    const historical = Records.historicalDocument(Records.document(records))

    assert.equal(historical.schematic.pins.length, 14)
    assert.equal(expected.length, 33)
    for (const { pins } of bothSpellings(records)) {
        assert.deepEqual(
            pins
                .toSorted((a, b) => a.designator - b.designator)
                .map((row) => ({
                    number: row.designator,
                    name: row.name,
                    orientation: row.orientation,
                    place: [row.x, row.y, row.length],
                    labelMode: row.labelMode
                })),
            expected
        )
    }
})

/**
 * Verifies a pin with flags the historical parser does not know ends up in
 * the model, the nets, the canonical elements, and the drawing just like one
 * with the usual flags.
 */
test('a pin with rare flags equals one with the usual flags', () => {
    const sheet = (usual) => [
        part(),
        pin(1, usual + BOTH + LEFT, {
            Name: 'R\\S\\T\\',
            Electrical: 4,
            SymBol_Outer: 1,
            Color: 255,
            TextColor: 128
        }),
        pin(2, usual + BOTH + RIGHT, { 'Location.X': 160, Electrical: 7 }),
        pin(3, usual + BOTH + TOP, { 'Location.X': 130, Name: undefined }),
        pin(4, usual + BOTH + BOTTOM, { 'Location.X': 140, FormalType: 1 }),
        // A wire leads from one pin to a power port, and another part
        // touches the next pin with its own.
        Records.path('27', [
            [90, 10],
            [40, 10]
        ]),
        record(17, {
            OwnerPartId: -1,
            Style: 2,
            ShowNetName: 'T',
            Orientation: 2,
            'Location.X': 40,
            'Location.Y': 10,
            Color: 128,
            Text: 'RAIL'
        }),
        part({ 'Location.X': 200, UniqueID: 'BOX2' }),
        pin(5, usual + BOTH + LEFT, {
            OwnerIndex: 8,
            'Location.X': 180,
            'Location.Y': 20
        })
    ]
    const [usual, rare] = [USUAL, 0].map((bit) =>
        Records.parse(Records.document(sheet(bit)))
    )
    const [expected, schematic] = [usual, rare].map(
        ({ extensions }) => extensions.altium.native.schematic
    )

    assert.equal(
        Records.historicalDocument(Records.document(sheet(0))).schematic.pins
            .length,
        0
    )
    assert.equal(schematic.pins.length, 5)
    assert.deepEqual(schematic.pins, expected.pins)
    assert.deepEqual(schematic.nets, expected.nets)
    assert.deepEqual(
        schematic.nets.map((net) => [
            net.powerPorts.map((powerPort) => powerPort.text),
            net.pins.map((row) => row.designator)
        ]),
        [
            [['RAIL'], ['1']],
            [[], ['2', '5']]
        ]
    )
    assert.deepEqual(schematic.connectivityQa, expected.connectivityQa)
    assert.deepEqual(rare.model, usual.model)
    assert.equal(
        SchematicSvgRenderer.render({ schematic }),
        SchematicSvgRenderer.render({ schematic: expected })
    )
})

/**
 * Verifies the new rows stand behind the others: the position of a pin is
 * part of the ids of its canonical elements.
 */
test('rows of other pins keep their place and their ids', () => {
    const known = [
        pin(2, USUAL + BOTH + LEFT),
        pin(4, USUAL + BOTH + RIGHT, { 'Location.X': 160 })
    ]
    const before = Records.parse(Records.document([part(), ...known]))
    const after = Records.parse(
        Records.document([
            part(),
            pin(1, BOTH + LEFT),
            known[0],
            pin(3, NUMBER + LEFT),
            known[1]
        ])
    )
    const rows = after.extensions.altium.native.schematic.pins
    const portsOf = ({ model }) =>
        model.filter((element) => element.type === 'source_port')

    assert.deepEqual(
        rows.map((row) => row.designator),
        ['2', '4', '1', '3']
    )
    assert.deepEqual(
        rows.slice(0, 2),
        before.extensions.altium.native.schematic.pins
    )
    assert.deepEqual(portsOf(after).slice(0, 2), portsOf(before))
    assert.equal(portsOf(after).length, 4)
})

/**
 * Verifies a hidden pin is neither in the model nor on a net, and that a part
 * whose option shows its hidden pins has them with their stored labels.
 */
test('hidden pins have a row when their part shows them', () => {
    const flags = [USUAL, 0].flatMap((usual) =>
        SIDES.flatMap((_, side) =>
            [...LABEL_MODES.keys()].map(
                (labels) => usual + HIDDEN + labels + side
            )
        )
    )
    const sheet = (fields) => [
        part(fields),
        ...flags.map((value, index) =>
            pin(index + 1, value, { 'Location.Y': 4 * index })
        ),
        // A wire along the ends of the pins that point to the left.
        Records.path('27', [
            [90, 0],
            [90, 200]
        ])
    ]

    for (const fields of [{}, { ShowHiddenPins: 'F' }]) {
        for (const schematic of bothSpellings(sheet(fields))) {
            assert.deepEqual(schematic.pins, [])
            assert.deepEqual(
                schematic.nets.flatMap((net) => net.pins),
                []
            )
        }
    }
    for (const { pins, nets } of bothSpellings(
        sheet({ ShowHiddenPins: 'T' })
    )) {
        assert.deepEqual(
            pins.map((row) => [row.orientation, row.labelMode]),
            flags.map((value) => [
                SIDES[value & 3],
                LABEL_MODES.get(value & BOTH)
            ])
        )
        assert.deepEqual(
            nets
                .filter((net) => net.segments.length)
                .map((net) => net.pins.map((row) => row.orientation)),
            [Array(8).fill('left')]
        )
    }
})

/**
 * Verifies the fields that a record leaves out because they are zero: a pin
 * without a length ends where it stands, and a pin without one of its
 * coordinates stands on the edge of the sheet. A record without any place is
 * incomplete.
 */
test('missing numbers of a pin record are zero', () => {
    const records = [
        part(),
        pin(1, USUAL + BOTH + LEFT, { PinLength: undefined }),
        pin(2, USUAL + BOTH + TOP, { PinLength: 0 }),
        pin(3, USUAL + BOTH + RIGHT, { 'Location.X': undefined }),
        pin(4, USUAL + BOTH + BOTTOM, { 'Location.Y': undefined }),
        pin(5, USUAL + BOTH + LEFT, {
            'Location.X': undefined,
            'Location.Y': undefined
        }),
        Records.path('27', [
            [100, 10],
            [60, 10]
        ]),
        Records.netLabel(9, 'LINE', 70, 10)
    ]

    for (const { pins, nets } of bothSpellings(records)) {
        assert.deepEqual(
            pins.map((row) => [row.designator, row.x, row.y, row.length]),
            [
                ['1', 100, 10, 0],
                ['2', 100, 20, 0],
                ['3', 0, 30, 10],
                ['4', 100, 0, 10]
            ]
        )
        assert.deepEqual(
            nets
                .filter((net) => net.name === 'LINE')
                .map((net) => net.pins.map((row) => row.designator)),
            [['1']]
        )
    }
})

/**
 * Verifies only the pins of the part that a placed part shows are read, and
 * those that all parts of its symbol have in common, whichever of them the
 * historical parser reads on its own.
 */
test('only the shown part of a symbol gives pins a row', () => {
    const owners = [1, 2, 3, 0, -1, undefined]
    const cases = [
        [1, [1, 4, 5, 6]],
        [2, [2, 4, 5, 6]],
        [3, [3, 4, 5, 6]],
        // A part that does not tell which one it shows has the pins of all.
        [undefined, [1, 2, 3, 4, 5, 6]],
        ['A', [1, 2, 3, 4, 5, 6]]
    ]

    for (const [CurrentPartId, numbers] of cases) {
        for (const isRare of [
            () => true,
            ...owners.map((_, rare) => (index) => index === rare),
            ...owners.map((_, usual) => (index) => index !== usual)
        ]) {
            const records = [
                part({ PartCount: 4, CurrentPartId }),
                ...owners.map((OwnerPartId, index) =>
                    pin(index + 1, (isRare(index) ? 0 : USUAL) + BOTH + LEFT, {
                        OwnerPartId
                    })
                )
            ]

            for (const schematic of bothSpellings(records)) {
                assert.deepEqual(
                    numbersOf(schematic),
                    numbers,
                    'part ' + CurrentPartId
                )
            }
        }
    }
})

/**
 * Verifies only the pins of the display mode that a placed part shows are
 * read. A value that names none of the modes stands for the first one.
 */
test('only the shown display mode of a symbol gives pins a row', () => {
    const pins = [undefined, 0, 1, 2].map((OwnerPartDisplayMode, index) =>
        pin(index + 1, BOTH + LEFT, { OwnerPartDisplayMode })
    )
    const cases = [
        [undefined, [1, 2]],
        [1, [3]],
        [2, [4]],
        [3, [1, 2]],
        ['Normal', [1, 2]]
    ]

    for (const [DisplayMode, numbers] of cases) {
        const records = [part({ DisplayModeCount: 3, DisplayMode }), ...pins]

        for (const schematic of bothSpellings(records)) {
            assert.deepEqual(
                numbersOf(schematic),
                numbers,
                'display mode ' + DisplayMode
            )
        }
    }
})

/**
 * Verifies a pin whose owner is no part stays on the sheet, as it does with
 * the usual flags.
 */
test('pins without a known part have a row', () => {
    const [usual, rare] = [USUAL, 0].map((bit) =>
        Records.schematic(
            Records.document([
                part(),
                pin(1, bit + BOTH + LEFT),
                pin(2, bit + BOTH + LEFT, { OwnerIndex: 70 })
            ])
        )
    )

    assert.deepEqual(numbersOf(rare), [1, 2])
    assert.deepEqual(rare.pins, usual.pins)
})

/**
 * Verifies a symbol whose body the historical parser draws in another display
 * mode than the part shows: the part shows the body and the pins of its own
 * mode, and other parts get the pins they miss.
 */
test('pins of two display modes are never mixed', () => {
    const body = (fields) =>
        record(14, {
            OwnerIndex: 1,
            OwnerPartId: 1,
            'Location.X': 100,
            'Location.Y': 0,
            'Corner.X': 160,
            'Corner.Y': 60,
            ...fields
        })
    const sheet = (otherPins) => [
        part({ DisplayModeCount: 2, DisplayMode: 1 }),
        body({}),
        body({ OwnerPartDisplayMode: 1 }),
        pin(1, USUAL + BOTH + LEFT),
        pin(2, BOTH + LEFT),
        ...otherPins.map((fields, index) =>
            pin(index + 3, BOTH + LEFT, { OwnerPartDisplayMode: 1, ...fields })
        ),
        part({ 'Location.X': 200, UniqueID: 'BOX2' }),
        pin(5, BOTH + LEFT, { OwnerIndex: 8, 'Location.X': 200 })
    ]
    const cases = [
        [{}, {}],
        // Pins of both display modes with the same places and names differ in
        // their numbers alone.
        [
            { 'Location.Y': 10, Name: 'SIG_1' },
            { 'Location.Y': 20, Name: 'SIG_2' }
        ]
    ]

    for (const otherPins of cases) {
        const records = sheet(otherPins)

        assert.deepEqual(
            numbersOf(
                Records.historicalDocument(Records.document(records)).schematic
            ),
            [1]
        )
        for (const schematic of bothSpellings(records)) {
            assert.deepEqual(numbersOf(schematic), [3, 4, 5])
        }
    }
})

/**
 * Verifies symbols of which the historical parser drops all pins: those with
 * more than four pins on more than two sides whose names are mere numbers or
 * the letters of a diode.
 */
test('symbols with many unnamed pins on all sides keep them', () => {
    const records = [
        part(),
        ...['A', 'K', '3', '4', '5'].map((name, index) =>
            pin(index + 1, USUAL + NUMBER + (index % 4), {
                Name: name,
                'Location.X': 100 + 20 * index
            })
        )
    ]

    assert.deepEqual(
        Records.historicalDocument(Records.document(records)).schematic.pins,
        []
    )
    for (const { pins } of bothSpellings(records)) {
        assert.deepEqual(
            pins.map((row) => [row.name, row.orientation, row.labelMode]),
            [
                ['A', 'right', 'number-only'],
                ['K', 'top', 'number-only'],
                ['3', 'left', 'number-only'],
                ['4', 'bottom', 'number-only'],
                ['5', 'right', 'number-only']
            ]
        )
    }
})

/**
 * Verifies pins that lie on each other: records that differ in nothing but
 * their labels or the flag without a meaning are one pin, and those with
 * different numbers or names are several.
 */
test('records of one pin give it one row', () => {
    const place = { 'Location.Y': 10, Name: 'IN', Designator: 1 }
    const rows = (pins) =>
        Records.schematic(Records.document([part(), ...pins])).pins.map(
            (row) => [row.name, row.designator, row.labelMode]
        )

    assert.deepEqual(
        rows([pin(1, NAME + LEFT, place), pin(1, NUMBER + LEFT, place)]),
        [['IN', '1', 'name-and-number']]
    )
    assert.deepEqual(
        rows([pin(1, BOTH + LEFT, place), pin(1, USUAL + BOTH + LEFT, place)]),
        [['IN', '1', 'name-and-number']]
    )
    assert.deepEqual(
        rows([
            pin(1, BOTH + LEFT, place),
            pin(1, NUMBER + LEFT, { ...place, Designator: 2 }),
            pin(1, NAME + LEFT, { ...place, Name: 'OUT' })
        ]),
        [
            ['IN', '1', 'name-and-number'],
            ['IN', '2', 'number-only'],
            ['OUT', '1', 'name-only']
        ]
    )
})

/**
 * Verifies a pin between the whole units keeps the decimals of its place and
 * its length.
 */
test('pins with rare flags keep the decimals of their place', () => {
    const { pins } = Records.schematic(
        Records.document([
            part(),
            pin(1, BOTH + LEFT, {
                'Location.X_Frac': 50000,
                'Location.Y_Frac': 25000,
                PinLength_Frac: 75000
            }),
            // A length below one unit stores no whole units.
            pin(2, USUAL + BOTH + LEFT, {
                PinLength: undefined,
                PinLength_Frac: 50000
            })
        ])
    )

    assert.deepEqual(
        pins
            .toSorted((a, b) => a.designator - b.designator)
            .map((row) => [row.x, row.y, row.length]),
        [
            [100.5, 10.25, 10.75],
            [100, 20, 0.5]
        ]
    )
})

/**
 * Verifies the connectivity report of a completed model is the one that the
 * report builder writes for its pins, also where the new pin shows the labels
 * that the historical parser guesses.
 */
test('the connectivity report covers the new pins', () => {
    const cases = [
        [pin(2, NUMBER + LEFT), ['hidden-name']],
        [
            pin(2, BOTH + LEFT, {
                Name: 'VCC',
                Electrical: 4,
                SymBol_Outer: 1
            }),
            ['power-like-name-non-power-electrical', 'endpoint-symbol']
        ]
    ]

    for (const [missingPin, codes] of cases) {
        const historical = Records.historicalDocument(
            Records.document([
                part(),
                pin(1, USUAL + BOTH + LEFT),
                missingPin,
                // A label on no wire adds a finding that is not about a pin.
                Records.netLabel(4, 'LOOSE', 300, 40)
            ])
        )
        const { pins, connectivityQa } =
            AltiumSchematicPinNormalizer.normalize(historical).schematic

        assert.equal(pins.length, 2)
        assert.deepEqual(
            connectivityQa,
            SchematicConnectivityQaBuilder.build({
                ...historical.schematic,
                pins
            })
        )
        assert.deepEqual(
            connectivityQa.findings
                .filter(({ designator }) => designator === '2')
                .map(({ code }) => code),
            [
                'schematic.connectivity.unconnected-pin',
                ...codes.map((code) => 'schematic.pin.' + code)
            ]
        )
        assert.equal(connectivityQa.summary.danglingLabelCount, 1)
    }
})

/**
 * Verifies a model without a missing pin or without the records stays the
 * same object, and that a completed model leaves its source untouched.
 */
test('the pin stage changes nothing but missing rows', () => {
    const [complete, incomplete] = [USUAL, 0].map((usual) =>
        Records.historicalDocument(
            Records.document([part(), pin(1, usual + BOTH + LEFT)])
        )
    )
    const { ownership, ...withoutRecords } = incomplete.schematic
    const source = structuredClone(incomplete)
    const completed = AltiumSchematicPinNormalizer.normalize(incomplete)

    for (const unchanged of [
        complete,
        completed,
        { schematic: withoutRecords },
        { schematic: { ownership } },
        { kind: 'pcb' }
    ]) {
        assert.equal(
            AltiumSchematicPinNormalizer.normalize(unchanged),
            unchanged
        )
    }
    assert.equal(completed.schematic.pins.length, 1)
    assert.deepEqual(incomplete, source)
    assert.equal(completed.schematic.texts, incomplete.schematic.texts)
})

/**
 * Verifies the viewer draws the pins a model of the historical parser misses.
 */
test('the drawing of a historical model shows its missing pins', () => {
    const data = Records.document([
        part(),
        pin(1, USUAL + BOTH + LEFT),
        pin(2, BOTH + LEFT)
    ])
    const [historical, canonical] = [
        Records.historicalDocument(data).schematic,
        Records.schematic(data)
    ].map((schematic) => SchematicSvgRenderer.render({ schematic }))
    const layer = (markup) =>
        markup.slice(
            markup.indexOf('<g class="schematic-pins"'),
            markup.indexOf('<g class="schematic-ports"')
        )

    assert.equal(layer(historical).match(/class="schematic-pin"/gu).length, 2)
    assert.match(layer(historical), />SIG_2</u)
    assert.equal(layer(historical), layer(canonical))
})

/**
 * Verifies a pin without a length shows its labels alone: the rounded ends of
 * its line would be a dot.
 */
test('a pin without a length draws no dot', () => {
    const markup = SchematicSvgRenderer.render({
        schematic: Records.schematic(
            Records.document([
                part(),
                pin(1, USUAL + BOTH + LEFT),
                pin(2, USUAL + BOTH + LEFT, { PinLength: undefined })
            ])
        )
    })
    const lines = [
        ...markup.matchAll(
            /<line(?<caps>[^>]*?) class="schematic-pin-line" x1="(?<x1>[^"]*)" y1="(?<y1>[^"]*)" x2="(?<x2>[^"]*)" y2="(?<y2>[^"]*)"/gu
        )
    ].map(({ groups: { caps, x1, x2, y1, y2 } }) => ({
        length: Math.abs(x2 - x1) + Math.abs(y2 - y1),
        caps: caps.trim()
    }))

    assert.deepEqual(lines, [
        { length: 10, caps: '' },
        { length: 0, caps: 'stroke-linecap="butt"' }
    ])
    assert.match(markup, />SIG_2</u)
})
