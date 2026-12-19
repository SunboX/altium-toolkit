// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Streams = SchematicNativeStreamTestFactory
const SIDES = ['right', 'top', 'left', 'bottom']
// Bits of a stored `PinConglomerate` above those for the side of the pin.
const NAME = 8
const NUMBER = 16
const USUAL = 32
// Where the labels of a pin stand on each side of a symbol, as steps from
// the end of the pin on the symbol to the right and downwards. The number
// leads away from the symbol and the name into it. The baseline of the
// number is 1.94 above the pin, which is the descent of the font, and the
// axis of the pin runs through the middle of the text cell of the name.
const PLACES = {
    right: { number: [8, -1.94, 'start', 0], name: [-7, 3.04, 'end', 0] },
    top: { number: [-1.94, -8, 'start', -90], name: [3.04, 7, 'end', -90] },
    left: { number: [-8, -1.94, 'end', 0], name: [7, 3.04, 'start', 0] },
    bottom: { number: [-1.94, 8, 'end', -90], name: [3.04, -7, 'start', -90] }
}

/**
 * Builds the records of one fake part with a body of 60 by 60 units, whose
 * lower left corner lies at 100, 100, and its pins.
 * @param {{ side: string, labels: number, fields: string, length?: number, offset?: number }[]} pins Side, label bits, further fields, and length of every pin, and its distance from the middle of the side.
 * @returns {string[]}
 */
function part(pins) {
    const ends = {
        right: [160, 130],
        top: [130, 160],
        left: [100, 130],
        bottom: [130, 100]
    }

    return [
        '|RECORD=1|LibReference=BOX|PartCount=2|DisplayModeCount=1' +
            '|OwnerPartId=-1|CurrentPartId=1|Location.X=100|Location.Y=100' +
            '|UniqueID=BOX1',
        '|RECORD=14|OwnerIndex=1|OwnerPartId=1|Location.X=100|Location.Y=100' +
            '|Corner.X=160|Corner.Y=160|Color=128|AreaColor=11599871' +
            '|IsSolid=T',
        ...pins.map(({ side, labels, fields, length = 20, offset = 0 }) => {
            const [x, y] = ends[side]
            const isUpright = side === 'top' || side === 'bottom'

            return (
                '|RECORD=2|OwnerIndex=1|OwnerPartId=1|PinLength=' +
                length +
                '|PinConglomerate=' +
                (USUAL + SIDES.indexOf(side) + labels) +
                '|Location.X=' +
                (x + (isUpright ? offset : 0)) +
                '|Location.Y=' +
                (y + (isUpright ? 0 : offset)) +
                fields
            )
        })
    ]
}

/**
 * Reads every drawn pin: the attributes of its group, its line, and its
 * labels with their distance from the end of the pin on the symbol.
 * @param {string} markup SVG markup.
 * @returns {{ attributes: string, hasMarker: boolean, labels: { kind: string, text: string, place: [number, number, string, number] }[] }[]}
 */
function drawnPins(markup) {
    const layer = markup.slice(
        markup.indexOf('<g class="schematic-pins"'),
        markup.indexOf('<g class="schematic-ports"')
    )

    return layer
        .split(/<g class="schematic-pin"(?=[ >])/u)
        .slice(1)
        .map((group) => {
            const read = (tag, name) =>
                tag.match(new RegExp(' ' + name + '="([^"]*)"', 'u'))?.[1]
            const [line] = group.match(/<line [^>]*>/u)

            return {
                attributes: group.slice(0, group.indexOf('>')),
                hasMarker: group.includes('<g class="schematic-pin-marker">'),
                labels: [
                    ...group.matchAll(
                        /<text class="schematic-pin-(name|number)"[^>]*>(.*?)<\/text>/gu
                    )
                ].map(([tag, kind, text]) => ({
                    kind,
                    text,
                    place: [
                        Number(
                            (
                                Number(read(tag, 'x')) -
                                Number(read(line, 'x1'))
                            ).toFixed(2)
                        ),
                        Number(
                            (
                                Number(read(tag, 'y')) -
                                Number(read(line, 'y1'))
                            ).toFixed(2)
                        ),
                        read(tag, 'text-anchor'),
                        Number(tag.match(/rotate\((-?\d+) /u)?.[1] ?? 0)
                    ]
                }))
            }
        })
}

/**
 * Reads the texts of every drawn pin.
 * @param {string} markup SVG markup.
 * @returns {string[][]} Texts by pin in drawing order.
 */
function drawnTexts(markup) {
    return drawnPins(markup).map((pin) => pin.labels.map(({ text }) => text))
}

/**
 * Renders the canonical model of one fake schematic.
 * @param {string[]} records Records after the sheet.
 * @returns {string} SVG markup.
 */
function render(records) {
    return SchematicSvgRenderer.render({
        schematic: Records.schematic(Records.document(records))
    })
}

/**
 * Verifies the place of the labels on every side of a symbol, for every kind
 * of sheet: one without a border, one with a border, and one that names no
 * known format, whose content is drawn one margin lower.
 */
test('convergence renderer writes pin labels beside and behind the pin', () => {
    const records = part(
        SIDES.map((side, index) => ({
            side,
            labels: NAME + NUMBER,
            fields: '|Name=SIG_' + side + '|Designator=' + (index + 1)
        }))
    )
    const { sheetRecord, streamHeader } = Streams
    const borderedSheet = sheetRecord.replace('|BorderOn=F', '|BorderOn=T')

    for (const sheet of [
        sheetRecord,
        borderedSheet,
        borderedSheet.replace('|UseCustomSheet=T', '|SheetStyle=18')
    ]) {
        const pins = drawnPins(
            SchematicSvgRenderer.render(
                Records.parse(
                    Streams.document({
                        FileHeader: [streamHeader, sheet, ...records]
                    })
                ).extensions.altium.native
            )
        )

        assert.deepEqual(
            pins.map((pin) => pin.labels),
            SIDES.map((side, index) => [
                {
                    kind: 'number',
                    text: String(index + 1),
                    place: PLACES[side].number
                },
                { kind: 'name', text: 'SIG_' + side, place: PLACES[side].name }
            ]),
            sheet
        )
    }
})

/**
 * Verifies neither the length of a pin nor the marker for the direction of
 * its signal moves its labels, and that they stand behind the marker in the
 * group of the pin.
 */
test('convergence renderer keeps the gap between a pin and its labels', () => {
    for (const [length, kind, hasMarker] of [
        [5, '|Electrical=4', false],
        [60, '|Electrical=4', false],
        [20, '|Electrical=0', true],
        [20, '|Electrical=1', true],
        [20, '|Electrical=4|SymBol_Outer=33', true]
    ]) {
        for (const side of ['left', 'right']) {
            const [pin] = drawnPins(
                render(
                    part([
                        {
                            side,
                            labels: NAME + NUMBER,
                            length,
                            fields: kind + '|Name=IN|Designator=1'
                        }
                    ])
                )
            )

            assert.deepEqual(
                pin.labels.map(({ place }) => place),
                [PLACES[side].number, PLACES[side].name],
                side + ' ' + length + kind
            )
            assert.equal(pin.hasMarker, hasMarker, side + kind)
        }
    }
})

/**
 * Verifies a pin shows the labels of its record and no other ones, whatever
 * stands around it: a free text of the same part that repeats the name, a
 * net label on the wire of the pin, and a name that repeats the number.
 */
test('convergence renderer writes every pin label a record shows', () => {
    const cases = [
        [NAME + NUMBER, 'DATA', ['11', 'DATA']],
        [NAME, 'DATA', ['DATA']],
        [NUMBER, 'DATA', ['11']],
        [0, 'DATA', []],
        [NAME + NUMBER, '11', ['11', '11']],
        [NAME, '11', ['11']],
        [NUMBER, '11', ['11']],
        [NAME + NUMBER, '', ['11']]
    ]

    for (const [labels, name, expected] of cases) {
        for (const side of SIDES) {
            // The historical parser knows no upright pin with a name alone.
            if (labels === NAME && ['top', 'bottom'].includes(side)) continue

            const markup = render([
                ...part([
                    { side, labels, fields: '|Name=' + name + '|Designator=11' }
                ]),
                ...[
                    [105, 127],
                    [125, 150],
                    [125, 105]
                ].map(
                    ([x, y]) =>
                        '|RECORD=4|OwnerIndex=1|OwnerPartId=1|FontID=1' +
                        '|Location.X=' +
                        x +
                        '|Location.Y=' +
                        y +
                        '|Text=' +
                        name
                ),
                Records.path('27', [
                    [80, 130],
                    [40, 130]
                ]),
                Records.netLabel(1, 'DATA', 80, 130)
            ])

            assert.deepEqual(
                drawnTexts(markup),
                [expected],
                side + ' ' + labels + ' ' + name
            )
        }
    }
})

/**
 * Verifies a name keeps its overlined letters, and that a name is written as
 * it is even when it holds the signs of a replacement pattern or of markup.
 */
test('convergence renderer writes pin names as they are stored', () => {
    const markup = render(
        part(
            ['EN/W\\R\\', '$1$&', 'A<B>&C'].map((name, index) => ({
                side: 'left',
                labels: NAME,
                offset: 10 * index,
                fields: '|Name=' + name + '|Designator=' + (index + 1)
            }))
        )
    )

    assert.deepEqual(drawnTexts(markup), [
        [
            '<tspan text-decoration="none">EN/</tspan>' +
                '<tspan text-decoration="overline">WR</tspan>'
        ],
        ['$1$&amp;'],
        ['A&lt;B&gt;&amp;C']
    ])
})

/**
 * Verifies the drawing is the same for a model of the canonical and of the
 * historical parser, which still guesses the labels, and that rendering
 * changes neither of them.
 */
test('convergence renderer labels the pins of historical models as stored', () => {
    const data = Records.document(
        part([
            { side: 'left', labels: NUMBER, fields: '|Name=1|Designator=1' },
            { side: 'right', labels: NUMBER, fields: '|Name=2|Designator=2' }
        ])
    )
    const historical = Records.historicalDocument(data)
    const canonical = { schematic: Records.schematic(data) }
    const snapshots = structuredClone([historical, canonical])
    const drawn = [historical, canonical].map((documentModel) =>
        drawnPins(SchematicSvgRenderer.render(documentModel))
    )

    assert.deepEqual(
        historical.schematic.pins.map((pin) => pin.labelMode),
        ['hidden', 'hidden']
    )
    assert.deepEqual(
        drawn[0].map((pin) => pin.labels.map(({ text }) => text)),
        [['1'], ['2']]
    )
    assert.deepEqual(drawn[0], drawn[1])
    assert.deepEqual([historical, canonical], snapshots)
})

/**
 * Verifies models without records: the labels follow the label mode of the
 * row, a row without one shows both labels, and a row whose side is unknown
 * is not drawn and takes no label from the others.
 */
test('convergence renderer follows the label mode of a model without records', () => {
    const pin = (number, fields) => ({
        ownerIndex: '1',
        x: 100,
        y: 100 + 10 * number,
        length: 20,
        orientation: 'left',
        name: 'N' + number,
        designator: String(number),
        ...fields
    })
    const markup = SchematicSvgRenderer.render({
        schematic: {
            sheet: { width: 400, height: 300 },
            pins: [
                pin(1, { labelMode: 'name-and-number' }),
                pin(2, { orientation: undefined }),
                pin(3, { labelMode: 'name-only' }),
                pin(4, { labelMode: 'number-only' }),
                pin(5, { labelMode: 'hidden' }),
                pin(6, {})
            ]
        }
    })

    assert.deepEqual(drawnTexts(markup), [
        ['1', 'N1'],
        ['N3'],
        ['4'],
        [],
        ['6', 'N6']
    ])
})

/**
 * Verifies the group of a pin keeps the attributes that tie it to its net
 * and its part, with the labels inside, and that the net still lists it.
 */
test('convergence renderer keeps pins with labels tied to their net', () => {
    const pin = {
        recordId: 'pin-1',
        ownerIndex: '10',
        x: 140,
        y: 80,
        length: 20,
        name: 'IN',
        designator: '1',
        orientation: 'left',
        labelMode: 'name-and-number'
    }
    const markup = SchematicSvgRenderer.render({
        schematic: {
            sheet: { width: 220, height: 140 },
            components: [
                { recordId: 'part-1', ownerIndex: '10', designator: 'BOX1' }
            ],
            pins: [pin],
            nets: [{ name: 'LINE', segments: [], labels: [], pins: [pin] }]
        }
    })
    const [drawn] = drawnPins(markup)

    assert.match(drawn.attributes, / data-record-id="pin-1"/u)
    assert.match(drawn.attributes, / data-net="LINE"/u)
    assert.deepEqual(
        drawn.labels.map(({ text }) => text),
        ['1', 'IN']
    )
    assert.match(
        markup,
        /&quot;name&quot;:&quot;LINE&quot;,&quot;elementKeys&quot;:\[&quot;schematic-pin-0&quot;\]/u
    )
})
