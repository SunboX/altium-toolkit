// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicPowerPortShapeRenderer } from '../src/convergence/SchematicPowerPortShapeRenderer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicSvgRenderer as LegacySchematicSvgRenderer } from '../src/ui/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Streams = SchematicNativeStreamTestFactory
const POWER_PORT = '17'
// The symbol of every stored style as the native editor draws it when it
// points to the right: lines as steps from the connection point to the right
// and downwards, the circle with its middle and radius, and where it ends.
const SHAPES = {
    circle: { lines: [[0, 0, 4, 0]], circle: [7, 0, 3], end: 10 },
    arrow: {
        lines: [
            [0, 0, 4, 0],
            [4, -3, 4, 3],
            [4, -3, 10, 0],
            [4, 3, 10, 0]
        ],
        end: 10
    },
    rail: {
        lines: [
            [0, 0, 10, 0],
            [10, -5, 10, 5]
        ],
        end: 10
    },
    ground: {
        lines: [
            [0, 0, 10, 0],
            [10, -10, 10, 10],
            [13, -7, 13, 7],
            [16, -4, 16, 4],
            [19, -1, 19, 1]
        ],
        end: 20
    },
    'signal-ground': {
        lines: [
            [0, 0, 10, 0],
            [10, -10, 10, 10],
            [10, -10, 20, 0],
            [10, 10, 20, 0]
        ],
        end: 20
    },
    earth: {
        lines: [
            [0, 0, 10, 0],
            [10, -10, 10, 10],
            [10, -10, 20, -5],
            [10, 0, 20, 5],
            [10, 10, 20, 15]
        ],
        end: 20
    }
}
// Fields that store each shape. A record leaves out a zero.
const STYLES = [
    { field: '', shape: 'circle' },
    { field: '|Style=0', shape: 'circle' },
    { field: '|Style=1', shape: 'arrow' },
    { field: '|Style=2', shape: 'rail' },
    { field: '|Style=4', shape: 'ground' },
    { field: '|Style=5', shape: 'signal-ground' },
    { field: '|Style=6', shape: 'earth' }
]
// How a step of a symbol that points to the right turns with the symbol, and
// where the baseline of a name in Times New Roman lies that is drawn 9 units
// high: the middle of its text cell on the axis beside a level symbol, and
// the near edge of the cell on the end of an upright one.
const TURNS = [
    {
        field: '',
        turn: ([x, y]) => [x, y],
        name: (end) => [end + 2, 3.04, 'start']
    },
    {
        field: '|Orientation=1',
        turn: ([x, y]) => [y, -x],
        name: (end) => [0, -end - 1.94, 'middle']
    },
    {
        field: '|Orientation=2',
        turn: ([x, y]) => [-x, -y],
        name: (end) => [-end - 2, 3.04, 'end']
    },
    {
        field: '|Orientation=3',
        turn: ([x, y]) => [-y, x],
        name: (end) => [0, end + 8.02, 'middle']
    }
]
// Styles whose symbol in the native editor is not known.
const UNKNOWN_STYLES = [3, 7, 8, 9, 10, 11]

/**
 * Builds one fake power port record that does not say whether it shows its
 * name.
 * @param {string} text Net name.
 * @param {number} x Connection point x.
 * @param {number} y Connection point y.
 * @param {string} [fields] Further fields, such as the style and the orientation.
 * @returns {string}
 */
function powerPort(text, x, y, fields = '') {
    return (
        '|RECORD=17|OwnerPartId=-1|Color=128|FontID=1' +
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
 * Cuts the power ports out of a drawing.
 * @param {string} markup SVG markup.
 * @returns {string[]} Markup of every power port in drawing order.
 */
function groups(markup) {
    return markup.match(/<g class="schematic-power-port .*?<\/g>/gsu) || []
}

/**
 * Reads what a drawn power port consists of.
 * @param {string} group Markup of one power port.
 * @returns {{ shape: string, point: number[], lines: string[], circle: number[] | undefined, name: { text: string, place: (number | string)[] } | undefined }} Symbol with the steps from its connection point, and its name.
 */
function described(group) {
    const read = (tag, ...names) =>
        names.map((name) =>
            Number(tag.match(new RegExp(' ' + name + '="([^"]*)"', 'u'))[1])
        )
    const lines = (group.match(/<line [^>]*>/gu) || []).map((tag) =>
        read(tag, 'x1', 'y1', 'x2', 'y2')
    )
    const point = lines[0].slice(0, 2)
    const steps = (values) =>
        values.map((value, index) => rounded(value - point[index % 2]))
    const circle = group.match(/<circle [^>]*>/u)?.[0]
    const [label, text] =
        group.match(/<text [^>]*>([^<]*)<\/text><\/g>$/u) || []

    return {
        shape: group.match(/schematic-power-port--([\w-]+)/u)[1],
        point,
        lines: lines.map((line) => lineKey(steps(line))).sort(),
        circle: circle && [
            ...steps(read(circle, 'cx', 'cy')),
            ...read(circle, 'r')
        ],
        name: label && {
            text,
            place: [
                ...steps(read(label, 'x', 'y')),
                label.match(/ text-anchor="(\w+)"/u)[1]
            ]
        }
    }
}

/**
 * Describes one shape the way it is drawn for an orientation.
 * @param {{ lines: number[][], circle?: number[], end: number }} shape Shape that points to the right.
 * @param {{ turn: (step: number[]) => number[] }} turn Orientation.
 * @returns {{ lines: string[], circle: number[] | undefined }}
 */
function turned(shape, { turn }) {
    return {
        lines: shape.lines
            .map(([x1, y1, x2, y2]) =>
                lineKey([...turn([x1, y1]), ...turn([x2, y2])])
            )
            .sort(),
        circle: shape.circle && [
            ...turn(shape.circle.slice(0, 2)).map(rounded),
            shape.circle[2]
        ]
    }
}

/**
 * Describes a line whichever end it is drawn from.
 * @param {number[]} line Both ends as steps.
 * @returns {string}
 */
function lineKey([x1, y1, x2, y2]) {
    return [
        [x1, y1],
        [x2, y2]
    ]
        .map((step) => step.map(rounded).join(','))
        .sort()
        .join(' to ')
}

/**
 * Rounds a step to the precision of the drawing.
 * @param {number} value Step.
 * @returns {number}
 */
function rounded(value) {
    return Math.round(value * 100) / 100 + 0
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
 * Verifies every known style is drawn in its own shape and in all four
 * orientations, with the name behind the symbol: for both field spellings,
 * in compound documents as well as in plain record text.
 */
test('convergence renderer draws power ports in the shape their records store', () => {
    const records = STYLES.flatMap(({ field: style }, row) =>
        TURNS.map(({ field: orientation }, column) =>
            powerPort(
                'NET_' + row + '_' + column,
                50 + column * 90,
                30 + row * 40,
                style + orientation
            )
        )
    )
    const expected = STYLES.flatMap(({ shape }, row) =>
        TURNS.map((turn, column) => ({
            shape,
            point: [50 + column * 90, 270 - row * 40],
            ...turned(SHAPES[shape], turn),
            name: {
                text: 'NET_' + row + '_' + column,
                place: turn.name(SHAPES[shape].end)
            }
        }))
    )

    for (const spelled of [(record) => record, Records.upperCased]) {
        const stored = records.map(spelled)

        for (const data of [
            Records.document(stored),
            Records.recordText(stored)
        ]) {
            assert.deepEqual(
                groups(
                    SchematicSvgRenderer.render({
                        schematic: Records.schematic(data)
                    })
                ).map(described),
                expected
            )
        }
    }
})

/**
 * Verifies the shapes reach every kind of sheet: one without a border, one
 * with a border, and one that names no known format, whose content is drawn
 * one margin lower. The symbol stays on the end of its wire.
 */
test('power ports take their shape on every kind of sheet', () => {
    const { sheetRecord, streamHeader } = Streams
    const borderedSheet = sheetRecord.replace('|BorderOn=F', '|BorderOn=T')

    for (const sheet of [
        sheetRecord,
        borderedSheet,
        borderedSheet.replace('|UseCustomSheet=T', '|SheetStyle=18')
    ]) {
        const markup = SchematicSvgRenderer.render(
            Records.parse(
                Streams.document({
                    FileHeader: [
                        streamHeader,
                        sheet,
                        Records.path('27', [
                            [100, 200],
                            [140, 200]
                        ]),
                        powerPort('RAIL', 140, 200, '|Style=1')
                    ]
                })
            ).extensions.altium.native
        )
        const [symbol] = groups(markup).map(described)
        const wireEnd = markup.match(
            /<line x1="100" y1="([^"]*)" x2="140" y2="\1"/u
        )[1]

        assert.equal(symbol.shape, 'arrow', sheet)
        assert.deepEqual(symbol.point, [140, Number(wireEnd)], sheet)
    }
})

/**
 * Verifies the strokes and the name have the color the historical renderer
 * gives a power port, which is that of its record for a known color and the
 * one of power ports for black and for every other color. The circle is an
 * outline as thin as the markers of the pins, like in the native editor.
 */
test('power port shapes keep their color and leave the circle open', () => {
    const colors = (group) => [
        ...new Set(
            [...group.matchAll(/ (?:stroke|fill)="(var[^"]*)"/gu)].map(
                ([, color]) => color
            )
        )
    ]
    const stored = [0, 128, 255, 8388608, 16711680, 5263440]
    const schematic = Records.schematic(
        Records.document(
            STYLES.flatMap(({ field }, row) =>
                stored.map((color, column) =>
                    powerPort(
                        'NET_' + row + '_' + column,
                        40 + column * 60,
                        30 + row * 40,
                        field + '|Color=' + color
                    )
                )
            )
        )
    )
    const drawn = groups(SchematicSvgRenderer.render({ schematic }))
    const historical = groups(LegacySchematicSvgRenderer.render({ schematic }))

    assert.deepEqual(drawn.map(colors), historical.map(colors))
    assert.deepEqual(colors(drawn[0]), ['var(--schematic-power-color)'])
    assert.deepEqual(colors(drawn[4]), ['var(--schematic-accent-ink-color)'])
    for (const group of drawn) {
        assert.match(group, /^<g class="[^"]*" stroke-linecap="round">/u)
    }
    assert.match(
        drawn[0],
        /<circle cx="47" cy="270" r="3" fill="none" stroke="var\(--schematic-power-color\)" stroke-width="0\.75" vector-effect="non-scaling-stroke" \/>/u
    )
})

/**
 * Verifies the name keeps the font of its record and stands by the measures
 * of that font.
 */
test('power port names stand by the measures of their font', () => {
    const sheet =
        '|RECORD=31|CustomX=400|CustomY=300|UseCustomSheet=T|BorderOn=F' +
        '|TitleBlockOn=F|FontIdCount=2|Size1=10|FontName1=Times New Roman' +
        '|Size2=13|FontName2=Verdana|Bold2=T|Italic2=T'
    const { schematic } = Records.parse(
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                sheet,
                ...TURNS.map(({ field }, index) =>
                    powerPort(
                        'NET_' + index,
                        50 + index * 90,
                        150,
                        '|Style=2' + field
                    ).replace('|FontID=1', '|FontID=2')
                )
            ]
        })
    ).extensions.altium.native
    const drawn = groups(SchematicSvgRenderer.render({ schematic }))

    // The name is drawn 12 units high. Its cell reaches 12.06 units above
    // the baseline and 2.52 units below it.
    assert.deepEqual(
        drawn.map((group) => described(group).name.place),
        [
            [12, 4.77, 'start'],
            [0, -12.52, 'middle'],
            [-12, 4.77, 'end'],
            [0, 22.06, 'middle']
        ]
    )
    for (const group of drawn) {
        assert.match(
            group,
            / font-size="12" font-family="Verdana" font-weight="700" font-style="italic">/u
        )
    }
})

/**
 * Verifies only the drawing leaves out a hidden name: the symbol keeps its
 * shape, and the texts and the nets of the model keep the name. A name is
 * shown unless the record hides it.
 */
test('convergence renderer leaves out the names that power ports hide', () => {
    const sheet = (field) =>
        Records.document([
            Records.path('27', [
                [100, 200],
                [140, 200]
            ]),
            powerPort('RAIL', 140, 200, '|Style=2|Orientation=1' + field),
            ...Records.designatedPart(3, 'BOX1', 200),
            Records.pin(3, '1', 200, 100),
            powerPort('RETURN', 220, 100, '|Style=4|Orientation=3' + field)
        ])
    const read = (data) => {
        const { schematic } = Records.parse(data).extensions.altium.native
        const copy = structuredClone(schematic)
        const markup = SchematicSvgRenderer.render({ schematic })

        assert.deepEqual(schematic, copy)

        return { schematic, markup }
    }
    const shown = read(sheet(''))
    const symbols = groups(shown.markup).map(described)

    assert.deepEqual(
        symbols.map(({ shape, name }) => [shape, name.text]),
        [
            ['rail', 'RAIL'],
            ['ground', 'RETURN']
        ]
    )
    for (const field of ['|ShowNetName=T', '|ShowNetName=TRUE']) {
        assert.equal(read(sheet(field)).markup, shown.markup)
    }
    for (const field of ['|ShowNetName=F', '|SHOWNETNAME=FALSE']) {
        const hidden = read(sheet(field))

        assert.deepEqual(
            groups(hidden.markup).map(described),
            symbols.map((symbol) => ({ ...symbol, name: undefined }))
        )
        assert.doesNotMatch(hidden.markup, />(?:RAIL|RETURN)</u)
        assert.deepEqual(hidden.schematic.texts, shown.schematic.texts)
        assert.deepEqual(hidden.schematic.nets, shown.schematic.nets)
        assert.deepEqual(
            hidden.schematic.nets.map((net) => [
                net.name,
                net.powerPorts.map((port) => port.text)
            ]),
            [
                ['RAIL', ['RAIL']],
                ['RETURN', ['RETURN']]
            ]
        )
    }
})

/**
 * Verifies a style whose symbol is not known keeps the drawing of the
 * historical renderer, without the name when the record hides it.
 */
test('power ports of an unknown style keep their symbol', () => {
    for (const [field, expected] of [
        ['|ShowNetName=T', (group) => group],
        ['|ShowNetName=F', (group) => group.replace(/<text .*<\/text>/u, '')]
    ]) {
        const schematic = Records.schematic(
            Records.document(
                UNKNOWN_STYLES.flatMap((style, row) =>
                    TURNS.map(({ field: orientation }, column) =>
                        powerPort(
                            'NET_' + row + '_' + column,
                            50 + column * 90,
                            30 + row * 40,
                            '|Style=' + style + orientation + field
                        )
                    )
                )
            )
        )
        const historical = groups(
            LegacySchematicSvgRenderer.render({ schematic })
        )

        assert.equal(historical.length, UNKNOWN_STYLES.length * TURNS.length)
        assert.deepEqual(
            groups(SchematicSvgRenderer.render({ schematic })),
            historical.map(expected)
        )
    }
})

/**
 * Verifies an off-sheet connector, which is stored as a power port, keeps
 * the drawing of the historical renderer under every name of its mark. Its
 * shape in the native editor is not known.
 */
test('off-sheet connectors keep their symbol and their name', () => {
    const marks = [
        'IsCrossSheetConnector',
        'CrossSheetConnector',
        'IsOffSheetConnector'
    ]
    const ports = (value) =>
        marks.flatMap((mark, row) =>
            STYLES.map(({ field }, column) =>
                powerPort(
                    'LINK_' + row + '_' + column,
                    30 + column * 50,
                    80 + row * 60,
                    field + '|ShowNetName=F|' + mark + '=' + value
                )
            )
        )

    for (const spelled of [(record) => record, Records.upperCased]) {
        const schematic = Records.schematic(
            Records.document(ports('T').map(spelled))
        )

        assert.deepEqual(
            groups(SchematicSvgRenderer.render({ schematic })),
            groups(LegacySchematicSvgRenderer.render({ schematic }))
        )
    }
    // A record that denies the mark is a power port like any other.
    assert.deepEqual(
        groups(render(ports('F'))).map((group) => described(group).shape),
        marks.flatMap(() => STYLES.map(({ shape }) => shape))
    )
})

/**
 * Verifies a power port whose record the model does not carry keeps the
 * drawing of the historical renderer, so a model built by hand stays as it
 * is.
 */
test('power ports without a record keep their symbol', () => {
    const schematic = Records.schematic(
        Records.document([powerPort('RAIL', 100, 100, '|Style=1')])
    )
    const [row] = schematic.texts

    for (const model of [
        { ...schematic, ownership: undefined },
        { ...schematic, ownership: { records: [] } },
        { ...schematic, texts: [{ ...row, x: 120 }] },
        { ...schematic, texts: [{ ...row, style: 2 }] },
        { ...schematic, texts: [{ ...row, renderOrder: 7 }] }
    ]) {
        assert.deepEqual(
            groups(SchematicSvgRenderer.render({ schematic: model })),
            groups(LegacySchematicSvgRenderer.render({ schematic: model }))
        )
    }
})

/**
 * Verifies the drawing of a historical model shows the stored shapes too.
 * That parser drops the decimals of a coordinate, and the model itself stays
 * as it is.
 */
test('convergence renderer draws the shapes of historical models', () => {
    const records = STYLES.map(({ field }, index) =>
        powerPort(
            'NET_' + index,
            30 + index * 50,
            150,
            '|Location.X_Frac=50000|Location.Y_Frac=99999|Orientation=1' +
                (index % 2 ? '|ShowNetName=F' : '') +
                field
        )
    )

    for (const spelled of [(record) => record, Records.upperCased]) {
        const historical = Records.historicalDocument(
            Records.document(records.map(spelled))
        )
        const before = structuredClone(historical)

        assert.deepEqual(
            groups(SchematicSvgRenderer.render(historical))
                .map(described)
                .map(({ shape, point, name }) => [shape, point, name?.text]),
            STYLES.map(({ shape }, index) => [
                shape,
                [30 + index * 50, 150],
                index % 2 ? undefined : 'NET_' + index
            ])
        )
        assert.deepEqual(historical, before)
    }
})

/**
 * Verifies every symbol in the drawing finds its own row: among symbols that
 * share a place and a name, beside a row that the historical renderer leaves
 * out, and when the symbol of a title block is drawn after all others.
 */
test('every drawn power port takes the shape of its own record', () => {
    const schematic = Records.schematic(
        Records.document([
            powerPort('=Unresolved', 300, 60, '|IndexInSheet=1|Style=6'),
            powerPort('FOOTER', 320, 40, '|IndexInSheet=2|Style=5'),
            powerPort('TWIN', 100, 100, '|IndexInSheet=3|Style=1'),
            powerPort(
                'TWIN',
                100,
                100,
                '|IndexInSheet=3|Style=4|ShowNetName=F'
            ),
            powerPort('TWIN', 100, 100, '|IndexInSheet=4'),
            powerPort('LAST', 100, 200, '|IndexInSheet=5|Style=6')
        ])
    )
    const drawn = (changes) =>
        groups(
            SchematicSvgRenderer.render({
                schematic: { ...schematic, ...changes }
            })
        )
            .map(described)
            .map(({ shape, name }) => [shape, name?.text])
    const others = [
        ['arrow', 'TWIN'],
        ['ground', undefined],
        ['circle', 'TWIN'],
        ['earth', 'LAST']
    ]

    assert.equal(schematic.texts.length, 6)
    assert.deepEqual(drawn({}), [['signal-ground', 'FOOTER'], ...others])
    // A text with an owner belongs to the title block when it lies low on the
    // right of a sheet that is drawn larger than it is stored. The record of
    // the sheet settles the size, so this model does not carry it.
    assert.deepEqual(
        drawn({
            ownership: {
                records: schematic.ownership.records.filter(
                    (record) => record.fields.RECORD === POWER_PORT
                )
            },
            sheet: {
                ...schematic.sheet,
                borderOn: true,
                paperSize: 'A4',
                sourceWidth: 200,
                sourceHeight: 150
            },
            texts: schematic.texts.map((text) =>
                text.text === 'FOOTER' ? { ...text, ownerIndex: '9' } : text
            )
        }),
        [...others, ['signal-ground', 'FOOTER']]
    )
})

/**
 * Verifies records that agree in all a row keeps of them, and differ in
 * whether they show their name, keep both names in the drawing.
 */
test('power ports that share their record facts hide no name in doubt', () => {
    const drawn = groups(
        render([
            powerPort('SHOWN', 100, 100, '|Style=1|ShowNetName=T'),
            powerPort('HIDDEN', 100, 100, '|Style=1|ShowNetName=F')
        ])
    ).map(described)

    assert.deepEqual(
        drawn.map(({ shape, name }) => [shape, name.text]),
        [
            ['arrow', 'SHOWN'],
            ['arrow', 'HIDDEN']
        ]
    )
})

/**
 * Verifies a net label of the same name on the same point does not stand in
 * for the power port, whether its record stores the same facts or others.
 */
test('a net label on a power port does not change its shape', () => {
    for (const indexInSheet of [3, 4]) {
        const schematic = Records.schematic(
            Records.document([
                Records.netLabel(indexInSheet, 'TWIN', 100, 100),
                powerPort('TWIN', 100, 100, '|IndexInSheet=3|ShowNetName=F')
            ])
        )
        const drawn = groups(SchematicSvgRenderer.render({ schematic }))

        assert.deepEqual(
            schematic.texts.map(({ recordType, text }) => [recordType, text]),
            [
                ['25', 'TWIN'],
                [POWER_PORT, 'TWIN']
            ]
        )
        assert.deepEqual(
            drawn.map(described).map(({ shape, name }) => [shape, name]),
            [['circle', undefined]]
        )
    }
})

/**
 * Verifies names reach the drawing as they are: with markup characters, with
 * the replacement patterns of a text search, and with the value of a project
 * parameter, which the record does not know.
 */
test('power port shapes keep unusual names', () => {
    const names = ['A<B>&"C"', '$&', "$1$<name>$'", '</text></g>', 'Ä µ']
    const escaped = names.map((name) =>
        name
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
    )
    const schematic = Records.schematic(
        Records.document(
            names.map((_, index) =>
                powerPort('NET_' + index, 60 + index * 60, 150, '|Style=5')
            )
        )
    )
    const drawn = (model, options) =>
        groups(SchematicSvgRenderer.render({ schematic: model }, options))
            .map(described)
            .map(({ shape, name }) => [shape, name.text])

    assert.deepEqual(
        drawn({
            ...schematic,
            texts: schematic.texts.map((text, index) => ({
                ...text,
                text: names[index]
            }))
        }),
        escaped.map((name) => ['signal-ground', name])
    )
    assert.deepEqual(
        drawn(
            Records.schematic(
                Records.document([
                    powerPort('=Supply', 100, 100, '|Style=1'),
                    powerPort('=Supply', 200, 100, '|Style=6')
                ])
            ),
            { projectParameters: { Supply: 'V_MAIN' } }
        ),
        [
            ['arrow', 'V_MAIN'],
            ['earth', 'V_MAIN']
        ]
    )
})

/**
 * Verifies the group of a symbol keeps the data of its row for a row that
 * names its record.
 */
test('power port shapes keep the data of their row', () => {
    const schematic = Records.schematic(
        Records.document([powerPort('RAIL', 100, 100, '|Style=1')])
    )
    const model = {
        schematic: {
            ...schematic,
            texts: schematic.texts.map((text) => ({
                ...text,
                recordId: 'record-5'
            }))
        }
    }
    const opening = (renderer) =>
        groups(renderer.render(model))[0].match(/^<g [^>]*>/u)[0]
    const historical = opening(LegacySchematicSvgRenderer)

    assert.match(historical, / data-record-id="record-5"/u)
    assert.equal(
        opening(SchematicSvgRenderer),
        historical.replace('--rail', '--arrow')
    )
})

/**
 * Verifies markup without power ports is returned as it is.
 */
test('power port shapes return other markup unchanged', () => {
    const markup = '<svg><g class="schematic-texts"></g></svg>'

    for (const schematic of [
        undefined,
        {},
        { texts: [] },
        { texts: [{ recordType: '25', text: 'A', x: 1, y: 2 }] },
        { texts: [{ recordType: POWER_PORT, text: 'A', x: 1, y: 2 }] }
    ]) {
        assert.equal(
            SchematicPowerPortShapeRenderer.apply(markup, schematic, 300),
            markup
        )
    }
})
