// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicPinLabelNormalizer } from '../src/convergence/AltiumSchematicPinLabelNormalizer.mjs'
import { SchematicConnectivityQaBuilder } from '../src/core/altium/SchematicConnectivityQaBuilder.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
// The side of a pin by the lowest two bits of its stored `PinConglomerate`.
const SIDES = ['right', 'top', 'left', 'bottom']
const RIGHT = 0
const LEFT = 2
// Higher bits: a hidden pin, a shown name, and a shown number. The last one
// is set in the records of most files, and says nothing about the labels.
const HIDDEN = 4
const NAME = 8
const NUMBER = 16
const USUAL = 32
const LABEL_MODES = [
    [0, 'hidden'],
    [NAME, 'name-only'],
    [NUMBER, 'number-only'],
    [NAME + NUMBER, 'name-and-number']
]

/**
 * Builds the record of one fake pin of 10 units.
 * @param {number} owner Native object number of the part.
 * @param {number} conglomerate Stored side and label bits.
 * @param {number} x X of the pin end on the body.
 * @param {number} y Y of the pin end on the body.
 * @param {string} fields Further fields, such as the name and the number.
 * @returns {string}
 */
function pin(owner, conglomerate, x, y, fields) {
    return (
        '|RECORD=2|OwnerIndex=' +
        owner +
        '|OwnerPartId=1|PinConglomerate=' +
        conglomerate +
        '|PinLength=10|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        fields
    )
}

/**
 * Builds the record of one fake part.
 * @param {number} objectNumber Native object number of the record.
 * @param {string} [fields] Further fields.
 * @returns {string}
 */
function part(objectNumber, fields = '') {
    return (
        '|RECORD=1|LibReference=BOX|PartCount=2|DisplayModeCount=2' +
        '|OwnerPartId=-1|CurrentPartId=1|Location.X=100|Location.Y=100' +
        '|UniqueID=BOX' +
        objectNumber +
        fields
    )
}

/**
 * Reads the label mode of every pin of one native schematic model.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, string>} Label mode by pin number.
 */
function labelModes(schematic) {
    return Object.fromEntries(
        schematic.pins.map((row) => [row.designator, row.labelMode])
    )
}

/**
 * Builds the records of two parts whose pins make the historical parser guess
 * wrong. It takes two pins that are named by mere numbers for those of a
 * passive part, which show nothing, and it shows the names alone where a part
 * has three or four telling ones.
 * @returns {string[]}
 */
function wronglyGuessedParts() {
    return [
        part(1),
        pin(1, USUAL + LEFT + NUMBER, 60, 200, '|Name=1|Designator=1'),
        pin(1, USUAL + RIGHT + NUMBER, 90, 200, '|Name=2|Designator=2'),
        part(4),
        pin(4, USUAL + LEFT + NAME + NUMBER, 60, 120, '|Name=IN|Designator=3'),
        pin(4, USUAL + LEFT + NUMBER, 60, 100, '|Name=REF|Designator=4'),
        pin(4, USUAL + RIGHT, 120, 120, '|Name=OUT|Designator=5')
    ]
}
const STORED_LABEL_MODES = {
    1: 'number-only',
    2: 'number-only',
    3: 'name-and-number',
    4: 'number-only',
    5: 'hidden'
}

/**
 * Verifies every combination of the label bits, on all sides that the
 * historical parser reads it for. Every pin is the only one of its part, so
 * the historical parser guesses by its name and its length alone.
 */
test('canonical parser gives pins the labels their record shows', () => {
    const cases = SIDES.flatMap((side, sideBits) =>
        LABEL_MODES.map(([labelBits, labelMode]) => ({
            side,
            conglomerate: USUAL + sideBits + labelBits,
            labelMode
        }))
    ).filter(
        // The historical parser knows no upright pin that shows its name
        // alone, so such a pin is missing from the model.
        ({ side, labelMode }) =>
            labelMode !== 'name-only' || side === 'right' || side === 'left'
    )

    for (const name of ['', '7', 'SIGNAL']) {
        const { pins } = Records.schematic(
            Records.document(
                cases.flatMap(({ conglomerate }, index) => [
                    part(2 * index + 1),
                    pin(
                        2 * index + 1,
                        conglomerate,
                        20 * index + 40,
                        100,
                        '|Name=' + name + '|Designator=' + (index + 1)
                    )
                ])
            )
        )

        assert.deepEqual(
            pins.map((row) => [row.orientation, row.labelMode]),
            cases.map(({ side, labelMode }) => [side, labelMode]),
            'name "' + name + '"'
        )
    }
})

/**
 * Verifies the labels follow the bits alone, whatever the other bits of the
 * stored value are: for each of its 64 values, with a row made by hand for
 * the values that the historical parser does not read.
 */
test('pin labels follow the label bits of every stored value', () => {
    const values = Array.from({ length: 64 }, (_, value) => value)
    const { ownership } = Records.schematic(
        Records.document([
            part(1),
            ...values.map((value) =>
                pin(1, value, 100, value, '|Name=A|Designator=' + value)
            )
        ])
    )
    const pins = values.map((value) => ({
        ownerIndex: '1',
        x: 100,
        y: value,
        length: 10,
        orientation: SIDES[value & 3],
        name: 'A',
        designator: String(value),
        labelMode: 'guessed'
    }))
    const { schematic } = AltiumSchematicPinLabelNormalizer.normalize({
        schematic: { pins, ownership }
    })

    assert.deepEqual(
        schematic.pins,
        pins.map((row, value) => ({
            ...row,
            labelMode:
                value & HIDDEN
                    ? 'hidden'
                    : LABEL_MODES.find(
                          ([bits]) => bits === (value & (NAME + NUMBER))
                      )[1]
        }))
    )
})

/**
 * Verifies the pins of parts for which the historical parser guesses wrong,
 * for both spellings of the field names.
 */
test('canonical parser reads pin labels from both spellings of the fields', () => {
    const records = wronglyGuessedParts()
    const guessed = labelModes(
        Records.historicalDocument(Records.document(records)).schematic
    )

    for (const [number, labelMode] of Object.entries(STORED_LABEL_MODES)) {
        assert.notEqual(guessed[number], labelMode, 'pin ' + number)
    }
    for (const spelled of [records, records.map(Records.upperCased)]) {
        assert.deepEqual(
            labelModes(Records.schematic(Records.document(spelled))),
            STORED_LABEL_MODES
        )
    }
})

/**
 * Verifies an overlined name leads to the record, which stores it with a
 * mark behind every overlined letter, and keeps its overline.
 */
test('canonical parser reads the labels of pins with overlined names', () => {
    const { pins } = Records.schematic(
        Records.document([
            part(1),
            pin(
                1,
                USUAL + LEFT + NAME,
                60,
                100,
                '|Name=R\\S\\T\\|Designator=1'
            ),
            pin(
                1,
                USUAL + RIGHT + NUMBER,
                90,
                100,
                '|Name=EN/W\\R\\|Designator=2'
            )
        ])
    )

    assert.deepEqual(
        pins.map((row) => [row.name, row.labelMode]),
        [
            ['RST', 'name-only'],
            ['EN/WR', 'number-only']
        ]
    )
    assert.deepEqual(
        pins[1].nameSegments.map(({ text, overline }) => [text, overline]),
        [
            ['EN/', false],
            ['WR', true]
        ]
    )
})

/**
 * Verifies a hidden pin stays out of the model and takes no label from a
 * shown pin that lies on it.
 */
test('canonical parser keeps hidden pins apart from shown ones', () => {
    const { pins } = Records.schematic(
        Records.document([
            part(1),
            pin(
                1,
                USUAL + LEFT + NAME + NUMBER + HIDDEN,
                60,
                100,
                '|Name=IN|Designator=1'
            ),
            pin(
                1,
                USUAL + LEFT + NAME + NUMBER,
                60,
                100,
                '|Name=IN|Designator=1'
            ),
            pin(
                1,
                USUAL + RIGHT + NAME + NUMBER + HIDDEN,
                90,
                100,
                '|Name=OUT|Designator=2'
            )
        ])
    )

    assert.deepEqual(
        pins.map((row) => [row.name, row.labelMode]),
        [['IN', 'name-and-number']]
    )
})

/**
 * Verifies pins that differ in nothing but their labels: in one display mode
 * of a part they are drawn on each other, so the labels of all of them are
 * seen, and a pin of a display mode that is not shown adds none.
 */
test('canonical parser joins the labels of pins that lie on each other', () => {
    const fields = '|Name=IN|Designator=1'
    const otherMode = fields + '|OwnerPartDisplayMode=1'
    const name = USUAL + LEFT + NAME
    const number = USUAL + LEFT + NUMBER
    const cases = [
        ['', [name, fields], [number, fields], 'name-and-number'],
        ['', [name, fields], [number, otherMode], 'name-only'],
        ['|DisplayMode=1', [name, fields], [number, otherMode], 'number-only'],
        [
            '|DisplayMode=2',
            [name, fields],
            [number, otherMode],
            'name-and-number'
        ]
    ]

    for (const [partFields, first, second, labelMode] of cases) {
        const { pins } = Records.schematic(
            Records.document([
                part(1, partFields),
                ...[first, second].map(([conglomerate, pinFields]) =>
                    pin(1, conglomerate, 60, 100, pinFields)
                )
            ])
        )

        assert.deepEqual(
            pins.map((row) => row.labelMode),
            [labelMode],
            partFields
        )
    }
})

/**
 * Verifies pins whose number the historical parser fills in: their record
 * names none.
 */
test('canonical parser reads the labels of pins without a stored number', () => {
    const { pins } = Records.schematic(
        Records.document([
            part(1),
            pin(1, USUAL + LEFT + NAME, 60, 120, '|Name=A1|Designator=1'),
            pin(1, USUAL + LEFT + NUMBER, 60, 110, '|Name=A2|Designator=2'),
            pin(1, USUAL + RIGHT + NAME, 90, 120, '|Name=B1'),
            pin(1, USUAL + RIGHT, 90, 110, '|Name=B2')
        ])
    )

    assert.deepEqual(
        pins.map((row) => [row.designator, row.labelMode]),
        [
            ['1', 'name-only'],
            ['2', 'number-only'],
            ['3', 'name-only'],
            ['4', 'hidden']
        ]
    )
})

/**
 * Verifies a pin with decimals in its place and its length: the canonical
 * parser reads them, and the historical parser reads the whole units alone.
 */
test('pin labels are read for pins between the whole units', () => {
    const decimals =
        '|Location.X_Frac=50000|Location.Y_Frac=25000|PinLength_Frac=75000'
    const data = Records.document(
        wronglyGuessedParts().map((record) =>
            record.startsWith('|RECORD=2|') ? record + decimals : record
        )
    )
    const canonical = Records.schematic(data)
    const historical = Records.historicalDocument(data)
    const labelled = AltiumSchematicPinLabelNormalizer.normalize(historical)

    assert.deepEqual(
        [canonical, historical.schematic].map(({ pins: [row] }) => [
            row.x,
            row.y,
            row.length
        ]),
        [
            [60.5, 200.25, 10.75],
            [60, 200, 10]
        ]
    )
    assert.deepEqual(labelModes(canonical), STORED_LABEL_MODES)
    assert.deepEqual(labelModes(labelled.schematic), STORED_LABEL_MODES)
})

/**
 * Verifies the pins that a net lists show the same labels as those of the
 * pin list, and that nothing else of the nets changes.
 */
test('canonical parser gives the pins of a net their stored labels', () => {
    const data = Records.document([
        ...wronglyGuessedParts(),
        // One wire joins the pins 2 and 5, another one leaves pin 3.
        Records.path('27', [
            [100, 200],
            [140, 200],
            [140, 120],
            [130, 120]
        ]),
        Records.path('27', [
            [50, 120],
            [20, 120]
        ])
    ])
    const { nets } = Records.schematic(data)
    const guessed = Records.historicalDocument(data)
    const labelled = AltiumSchematicPinLabelNormalizer.normalize(guessed)
    const netPins = (netRows) =>
        netRows
            .map((net) => labelModes({ pins: net.pins }))
            .filter((modes) => Object.keys(modes).length)
    const expected = [
        { 2: 'number-only', 5: 'hidden' },
        { 3: 'name-and-number' }
    ]

    assert.deepEqual(
        netPins(nets).sort((a, b) => Number('3' in a) - Number('3' in b)),
        expected
    )
    assert.deepEqual(
        netPins(labelled.schematic.nets).sort(
            (a, b) => Number('3' in a) - Number('3' in b)
        ),
        expected
    )

    const withoutLabels = (net) => ({
        ...net,
        pins: net.pins.map(({ labelMode, ...row }) => row)
    })

    assert.deepEqual(
        labelled.schematic.nets.map(withoutLabels),
        guessed.schematic.nets.map(withoutLabels)
    )
})

/**
 * Verifies the connectivity report names the labels that the records hide,
 * and that its other findings stay as they are.
 */
test('canonical parser reports the pin labels that a record hides', () => {
    const data = Records.document([
        ...wronglyGuessedParts(),
        // A label on no wire adds a finding that is not about a pin, and an
        // inverting pin with a power-like name adds the other pin findings.
        '|RECORD=25|OwnerPartId=-1|Location.X=300|Location.Y=40|Text=LOOSE',
        part(9),
        pin(
            9,
            USUAL + LEFT + NAME + NUMBER,
            300,
            100,
            '|Name=VCC|Designator=6|SymBol_Outer=1|Electrical=4'
        )
    ])
    const historical = Records.historicalDocument(data)
    const { schematic } = AltiumSchematicPinLabelNormalizer.normalize(
        structuredClone(historical)
    )
    const report = schematic.connectivityQa
    const isAboutPin = ({ code }) => code.startsWith('schematic.pin.')

    assert.deepEqual(
        report.findings
            .filter(isAboutPin)
            .map(({ code, designator, labelMode }) => [
                designator,
                code.replace('schematic.pin.', ''),
                labelMode
            ]),
        [
            ['1', 'hidden-name', 'number-only'],
            ['2', 'hidden-name', 'number-only'],
            ['4', 'hidden-name', 'number-only'],
            ['5', 'hidden-labels', 'hidden'],
            ['6', 'power-like-name-non-power-electrical', 'name-and-number'],
            ['6', 'endpoint-symbol', 'name-and-number']
        ]
    )
    assert.deepEqual(
        report.findings.filter((finding) => !isAboutPin(finding)),
        historical.schematic.connectivityQa.findings.filter(
            (finding) => !isAboutPin(finding)
        )
    )
    assert.ok(report.findings.some((finding) => !isAboutPin(finding)))
    // The report is the one that the report builder writes for the model.
    assert.deepEqual(report, SchematicConnectivityQaBuilder.build(schematic))
    assert.equal(report.summary.hiddenPinLabelCount, 4)
    assert.deepEqual(
        Records.schematic(data).connectivityQa.findings.filter(isAboutPin),
        report.findings.filter(isAboutPin)
    )
})

/**
 * Verifies a counter of the connectivity report disappears with the last
 * finding it counts, as in a report without such findings.
 */
test('pin labels drop the counter of findings that are gone', () => {
    const historical = Records.historicalDocument(
        Records.document([
            part(1),
            pin(
                1,
                USUAL + LEFT + NAME + NUMBER,
                60,
                100,
                '|Name=A|Designator=1'
            )
        ])
    )
    const { summary } = historical.schematic.connectivityQa
    const labelled = AltiumSchematicPinLabelNormalizer.normalize(historical)

    assert.equal(summary.hiddenPinLabelCount, 1)
    assert.deepEqual(
        labelled.schematic.connectivityQa,
        SchematicConnectivityQaBuilder.build(labelled.schematic)
    )
    assert.equal(
        'hiddenPinLabelCount' in labelled.schematic.connectivityQa.summary,
        false
    )
})

/**
 * Verifies a row that a net shares with the pin list is still shared with
 * it, a copy stays a copy, and untouched nets and rows stay as they are.
 */
test('pin labels keep shared pin rows shared', () => {
    const [shared, copied, kept] = ['1', '2', '3'].map((designator) => ({
        designator
    }))
    const nets = [
        { name: 'A', pins: [shared, { ...copied }] },
        { name: 'B', pins: [kept] },
        { name: 'C' }
    ]
    const schematic = { pins: [shared, copied, kept], nets }
    const changed = AltiumSchematicPinLabelNormalizer.withPins(
        schematic,
        (row) => (row === kept ? row : { ...row, labelMode: 'hidden' })
    )

    assert.deepEqual(changed.pins, [
        { designator: '1', labelMode: 'hidden' },
        { designator: '2', labelMode: 'hidden' },
        { designator: '3' }
    ])
    assert.equal(changed.nets[0].pins[0], changed.pins[0])
    assert.notEqual(changed.nets[0].pins[1], changed.pins[1])
    assert.deepEqual(changed.nets[0].pins[1], changed.pins[1])
    assert.equal(changed.nets[1], nets[1])
    assert.equal(changed.nets[2], nets[2])
    assert.deepEqual(schematic.pins, [shared, copied, kept])
    assert.deepEqual(shared, { designator: '1' })
})

/**
 * Verifies a pin without a record of its own keeps its labels: one whose
 * record the model does not carry, and one that differs from each record.
 */
test('pin labels leave pins without a record alone', () => {
    const { pins, ownership } = Records.schematic(
        Records.document(wronglyGuessedParts())
    )
    const strangers = [
        { ...pins[0], ownerIndex: '9' },
        { ...pins[0], x: 61 },
        { ...pins[0], length: 20 },
        { ...pins[0], orientation: 'top' },
        { ...pins[0], name: '2' },
        { ...pins[0], designator: '2' }
    ].map((row) => ({ ...row, labelMode: 'name-only' }))
    const documentModel = { schematic: { pins: strangers, ownership } }

    assert.equal(
        AltiumSchematicPinLabelNormalizer.normalize(documentModel),
        documentModel
    )
})

/**
 * Verifies a model is returned as it is when there is nothing to change: no
 * schematic, no pins, no records, or pins that show their labels already.
 */
test('pin labels return a model with nothing to change unchanged', () => {
    const row = { ownerIndex: '1', x: 4, y: 2, labelMode: 'hidden' }

    for (const model of [
        undefined,
        {},
        { schematic: {} },
        { schematic: { pins: [row] } },
        { schematic: { pins: [row], ownership: {} } },
        { schematic: { pins: [row], ownership: { records: [] } } },
        { schematic: { ownership: { records: [] } } },
        {
            schematic: Records.schematic(
                Records.document(wronglyGuessedParts())
            )
        }
    ]) {
        assert.equal(AltiumSchematicPinLabelNormalizer.normalize(model), model)
    }
})
