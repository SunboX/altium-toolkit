// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicPowerPortDirectionNormalizer } from '../src/convergence/AltiumSchematicPowerPortDirectionNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const POWER_PORT = '17'
// The stored orientation, as the field of a record that leaves out a zero
// the way the native editor does, and as the field of one that states it.
const ORIENTATIONS = [
    { field: '', direction: 'right' },
    { field: '|Orientation=0', direction: 'right' },
    { field: '|Orientation=1', direction: 'up' },
    { field: '|Orientation=2', direction: 'left' },
    { field: '|Orientation=3', direction: 'down' }
]
// Symbol styles: none stored, and every code up to the last known one.
const STYLES = ['', ...Array.from({ length: 11 }, (_, code) => code)].map(
    (code) => (code === '' ? '' : '|Style=' + code)
)

/**
 * Builds one fake power port record.
 * @param {string} text Net name.
 * @param {number} x Connection point x.
 * @param {number} y Connection point y.
 * @param {string} [fields] Further fields, such as the style and the orientation.
 * @returns {string}
 */
function powerPort(text, x, y, fields = '') {
    return (
        '|RECORD=17|OwnerPartId=-1|Color=128|FontID=1|ShowNetName=T' +
        '|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Text=' +
        text +
        fields
    )
}

/**
 * Reads the direction of every power port of one native schematic model.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, string | undefined>} Direction by net name.
 */
function directions(schematic) {
    return Object.fromEntries(
        schematic.texts
            .filter((text) => text.recordType === POWER_PORT)
            .map((text) => [text.text, text.powerPortDirection])
    )
}

/**
 * Reads the drawn power ports of one rendered schematic.
 * @param {string} markup SVG markup.
 * @returns {Record<string, { symbol: string, name: string }>} Where the symbol and where its name lie from the connection point, by net name.
 */
function drawnPowerPorts(markup) {
    return Object.fromEntries(
        (markup.match(/<g class="schematic-power-port .*?<\/g>/gu) || []).map(
            (group) => {
                const [x1, y1, x2, y2] = group
                    .match(/<line x1="(.+?)" y1="(.+?)" x2="(.+?)" y2="(.+?)"/u)
                    .slice(1)
                    .map(Number)
                const [, x, y, anchor, text] = group.match(
                    /<text [^>]*? x="(.+?)" y="(.+?)"[^>]*? text-anchor="(.+?)"[^>]*>(.+?)<\/text>/u
                )

                return [
                    text,
                    {
                        symbol: side(x2 - x1, y2 - y1),
                        name:
                            anchor === 'middle'
                                ? side(Number(x) - x1, Number(y) - y1)
                                : { start: 'right', end: 'left' }[anchor]
                    }
                ]
            }
        )
    )
}

/**
 * Names the side a way on the drawing leads to.
 * @param {number} dx Way to the right.
 * @param {number} dy Way downwards.
 * @returns {'right' | 'up' | 'left' | 'down'}
 */
function side(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left'

    return dy > 0 ? 'down' : 'up'
}

/**
 * Verifies a power port points the way its record stores for every symbol
 * style, whether the record states a zero or leaves it out, in both field
 * spellings, and in compound documents as well as in plain record text.
 */
test('canonical parser points power ports the way their record stores', () => {
    const expected = {}
    const records = STYLES.flatMap((style, row) =>
        ORIENTATIONS.map(({ field, direction }, column) => {
            const name = 'NET_' + row + '_' + column

            expected[name] = direction

            return powerPort(
                name,
                40 + column * 60,
                20 + row * 20,
                style + field
            )
        })
    )

    for (const spelled of [(record) => record, Records.upperCased]) {
        const stored = records.map(spelled)

        for (const data of [
            Records.document(stored),
            Records.recordText(stored)
        ]) {
            assert.deepEqual(directions(Records.schematic(data)), expected)
        }
    }
})

/**
 * Verifies the symbol is drawn in its stored direction and its name stands
 * behind the symbol on the same side, for a ground symbol and for a bar.
 */
test('convergence renderer draws power ports and their names as stored', () => {
    for (const style of ['|Style=4', '|Style=2']) {
        const markup = SchematicSvgRenderer.render({
            schematic: Records.schematic(
                Records.document(
                    ORIENTATIONS.map(({ field }, index) =>
                        powerPort(
                            'NET_' + index,
                            60 + index * 60,
                            150,
                            style + field
                        )
                    )
                )
            )
        })

        assert.deepEqual(
            drawnPowerPorts(markup),
            Object.fromEntries(
                ORIENTATIONS.map(({ direction }, index) => [
                    'NET_' + index,
                    { symbol: direction, name: direction }
                ])
            ),
            style
        )
    }
})

/**
 * Verifies a record without an orientation is not turned by the wires and
 * pins around it: a wire or a pin may end at the port from any side.
 */
test('canonical parser never guesses the direction of a power port', () => {
    const sides = [
        [100, 250, 80, 250],
        [200, 250, 220, 250],
        [300, 250, 300, 270],
        [100, 150, 100, 130]
    ]

    for (const { field, direction } of ORIENTATIONS) {
        for (const style of ['|Style=4', '|Style=2']) {
            const schematic = Records.schematic(
                Records.document([
                    ...sides.flatMap(([x, y, x2, y2], index) => [
                        Records.path('27', [
                            [x, y],
                            [x2, y2]
                        ]),
                        powerPort('WIRE_' + index, x, y, style + field)
                    ]),
                    ...Records.designatedPart(9, 'BOX1', 180),
                    Records.pin(9, '1', 200, 100),
                    powerPort('PIN', 220, 100, style + field)
                ])
            )
            const expected = Object.fromEntries(
                ['WIRE_0', 'WIRE_1', 'WIRE_2', 'WIRE_3', 'PIN'].map((name) => [
                    name,
                    direction
                ])
            )

            assert.deepEqual(directions(schematic), expected)
            assert.deepEqual(
                Object.fromEntries(
                    Object.entries(
                        drawnPowerPorts(
                            SchematicSvgRenderer.render({ schematic })
                        )
                    ).map(([name, { symbol }]) => [name, symbol])
                ),
                expected
            )
        }
    }
})

/**
 * Verifies power ports that share a place and a name keep the direction of
 * their own record, and that an off-sheet connector, which is stored as a
 * power port too, follows the same rule.
 */
test('canonical parser pairs every power port with its own record', () => {
    const fields = [
        '|IndexInSheet=4|Style=2|Orientation=3',
        '|IndexInSheet=4|Style=2',
        '|IndexInSheet=5|Style=4|Orientation=2',
        '|IndexInSheet=6|Style=1|Orientation=3|IsCrossSheetConnector=T'
    ]
    const schematic = Records.schematic(
        Records.document(
            fields.map((field) => powerPort('TWIN', 100, 100, field))
        )
    )

    assert.deepEqual(
        schematic.texts.map((text) => [
            text.renderOrder,
            text.powerPortDirection
        ]),
        [
            [4, 'down'],
            [4, 'right'],
            [5, 'left'],
            [6, 'down']
        ]
    )
})

/**
 * Verifies the nets keep their names, pins, and net labels, and list the
 * turned rows of the model themselves: on a wire, and on a pin end that no
 * wire meets. The junction dots of the drawing stay as well.
 */
test('turned power ports keep their nets', () => {
    const document = (field) =>
        Records.document([
            Records.path('27', [
                [100, 200],
                [140, 200],
                [180, 200]
            ]),
            powerPort('RAIL', 140, 200, '|Style=2' + field),
            Records.netLabel(1, 'SENSE', 110, 200),
            Records.path('27', [
                [140, 200],
                [140, 160]
            ]),
            ...Records.designatedPart(5, 'BOX1', 200),
            Records.pin(5, '1', 200, 100),
            powerPort('RETURN', 220, 100, '|Style=1' + field)
        ])
    const described = (schematic) =>
        schematic.nets.map((net) => ({
            name: net.name,
            pins: net.pins.map((pin) => pin.designator),
            labels: net.labels.map((label) => [label.text, label.x, label.y]),
            powerPorts: net.powerPorts.map((port) => port.text)
        }))
    const dots = (schematic) =>
        SchematicSvgRenderer.render({ schematic }).match(
            /<circle class="schematic-junction"[^>]*>/gu
        )
    const upwards = Records.schematic(document('|Orientation=1'))

    assert.deepEqual(described(upwards), [
        {
            name: 'RAIL',
            pins: [],
            labels: [['SENSE', 110, 200]],
            powerPorts: ['RAIL']
        },
        { name: 'RETURN', pins: ['1'], labels: [], powerPorts: ['RETURN'] }
    ])
    assert.equal(dots(upwards).length, 1)

    for (const { field, direction } of ORIENTATIONS) {
        const schematic = Records.schematic(document(field))
        const listed = schematic.nets.flatMap((net) => net.powerPorts)

        assert.deepEqual(described(schematic), described(upwards))
        assert.deepEqual(dots(schematic), dots(upwards))
        assert.deepEqual(
            listed.map((port) => port.powerPortDirection),
            [direction, direction]
        )
        for (const port of listed) assert.ok(schematic.texts.includes(port))
    }
})

/**
 * Verifies the drawing points the power ports of a historical model as
 * stored too. The historical parser reads coordinates without their
 * decimals, so a row finds its record by the whole units. The model itself
 * stays as it is.
 */
test('convergence renderer draws the power ports of historical models as stored', () => {
    const records = ORIENTATIONS.map(({ field }, index) =>
        powerPort(
            'NET_' + index,
            60 + index * 60,
            150,
            '|Location.X_Frac=50000|Location.Y_Frac=99999|Style=2' + field
        )
    )

    for (const spelled of [(record) => record, Records.upperCased]) {
        const historical = Records.historicalDocument(
            Records.document([
                Records.path('27', [
                    [60, 150],
                    [60, 180]
                ]),
                ...records.map(spelled)
            ])
        )
        const before = structuredClone(historical)
        const drawn = drawnPowerPorts(SchematicSvgRenderer.render(historical))

        assert.deepEqual(directions(historical.schematic), {
            NET_0: undefined,
            NET_1: 'down',
            NET_2: 'up',
            NET_3: 'left',
            NET_4: 'right'
        })
        assert.deepEqual(
            Object.values(drawn).map(({ symbol }) => symbol),
            ORIENTATIONS.map(({ direction }) => direction)
        )
        assert.deepEqual(historical, before)
    }
})

/**
 * Verifies an orientation that names no quarter turn changes nothing.
 */
test('power ports with an unknown orientation keep their direction', () => {
    for (const field of ['|Orientation=7', '|Orientation=Q']) {
        const data = Records.document([
            powerPort('ODD', 100, 100, '|Style=2' + field)
        ])

        assert.deepEqual(
            directions(Records.schematic(data)),
            directions(Records.historicalDocument(data).schematic)
        )
    }
})

/**
 * Verifies a model is returned as it is when there is nothing to turn: no
 * schematic, no texts, no records, a power port without a record of its own,
 * or power ports that already point as stored.
 */
test('power port directions return a model with nothing to turn unchanged', () => {
    const handBuilt = {
        recordType: POWER_PORT,
        text: 'A',
        x: 4,
        y: 2,
        powerPortDirection: 'up'
    }
    const other = {
        fields: {
            RECORD: POWER_PORT,
            'Location.X': '90',
            'Location.Y': '2',
            Text: 'A'
        }
    }
    const turned = {
        schematic: Records.schematic(
            Records.document([powerPort('PLAIN', 100, 100)])
        )
    }

    for (const model of [
        undefined,
        {},
        { schematic: {} },
        { schematic: { texts: [handBuilt] } },
        { schematic: { texts: [handBuilt], ownership: { records: [] } } },
        { schematic: { texts: [handBuilt], ownership: { records: [other] } } },
        { schematic: { texts: [], ownership: { records: [other] } } },
        { schematic: { ownership: { records: [other] } } },
        turned
    ]) {
        assert.equal(
            AltiumSchematicPowerPortDirectionNormalizer.normalize(model),
            model
        )
    }
})
