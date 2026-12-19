// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicHarnessRenderer } from '../src/convergence/SchematicHarnessRenderer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicHarnessRenderer as LegacySchematicHarnessRenderer } from '../src/ui/SchematicHarnessRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory
// Fake sheet of 400 by 300 units without a border, so a point at the height
// y is drawn at 300 - y. Its second and third font differ from the first.
const SHEET =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|UseCustomSheet=T' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=20|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=3|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0|Size2=14|FontName2=Arial|Bold2=T|Rotation2=0' +
    '|Size3=8|FontName3=Courier New|Italic3=T|Bold3=F|Rotation3=0'
// The same sheet with a border, and a bordered sheet that names no known
// format. The historical renderer draws the content of the latter one margin
// of 20 units lower.
const BORDERED_SHEET = SHEET.replace('|BorderOn=F', '|BorderOn=T')
const UNKNOWN_SHEET = BORDERED_SHEET.replace(
    '|UseCustomSheet=T',
    '|SheetStyle=18'
)
// One fake harness connector of 100 by 80 units at 200/220 per side its
// entries lie on. It spans 200 to 300 across and is drawn from 80 down to
// 160. Its three entries follow each other 10 units apart, from 20 units
// along their edge on. A case names the fields that store the two sides,
// where the entries are drawn, and where their names are anchored: 5 units
// inside the edge, with the baseline a third of the 9 unit font off the axis
// of the entry.
const EDGE_CASES = [
    {
        connectorSide: '|HarnessConnectorSide=1',
        entrySide: '',
        isUpright: false,
        dots: [
            { x: 200, y: 100 },
            { x: 200, y: 110 },
            { x: 200, y: 120 }
        ],
        names: [
            { x: 205, y: 103, anchor: 'start' },
            { x: 205, y: 113, anchor: 'start' },
            { x: 205, y: 123, anchor: 'start' }
        ]
    },
    {
        connectorSide: '',
        entrySide: '|Side=1',
        isUpright: false,
        dots: [
            { x: 300, y: 100 },
            { x: 300, y: 110 },
            { x: 300, y: 120 }
        ],
        names: [
            { x: 295, y: 103, anchor: 'end' },
            { x: 295, y: 113, anchor: 'end' },
            { x: 295, y: 123, anchor: 'end' }
        ]
    },
    {
        connectorSide: '|HarnessConnectorSide=2',
        entrySide: '|Side=3',
        isUpright: true,
        dots: [
            { x: 220, y: 160 },
            { x: 230, y: 160 },
            { x: 240, y: 160 }
        ],
        names: [
            { x: 223, y: 155, anchor: 'start' },
            { x: 233, y: 155, anchor: 'start' },
            { x: 243, y: 155, anchor: 'start' }
        ]
    },
    {
        connectorSide: '|HarnessConnectorSide=3',
        entrySide: '|Side=2',
        isUpright: true,
        dots: [
            { x: 220, y: 80 },
            { x: 230, y: 80 },
            { x: 240, y: 80 }
        ],
        names: [
            { x: 223, y: 85, anchor: 'end' },
            { x: 233, y: 85, anchor: 'end' },
            { x: 243, y: 85, anchor: 'end' }
        ]
    }
]
const NAMES = ['LANE_A', 'LANE_B', 'LANE_C', 'LANE_D']

/**
 * Builds the records of a fake harness connector, its entries, and its type
 * label. They carry no owner number, as the records of the first connector
 * of an auxiliary stream do.
 * @param {string} connectorFields Further fields of the connector.
 * @param {string[]} entryFields Further fields of each entry; the entries take their names in order.
 * @param {string} [typeFields] Fields of the type label; none draws no label.
 * @returns {string[]}
 */
function connectorRecords(connectorFields, entryFields, typeFields) {
    return [
        '|RECORD=215|OwnerPartId=-1|Location.X=200|Location.Y=220|XSize=100' +
            '|YSize=80|LineWidth=1|Color=15254943|AreaColor=15911604' +
            '|PrimaryConnectionPosition=50' +
            connectorFields,
        ...entryFields.map(
            (fields, index) =>
                '|RECORD=216|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
                '|DistanceFromTop=' +
                (2 + index) +
                '|Color=8388608|AreaColor=15911604|TextColor=8388608' +
                '|TextStyle=Full' +
                fields +
                '|Name=' +
                NAMES[index]
        ),
        ...(typeFields === undefined
            ? []
            : [
                  '|RECORD=217|OwnerIndexAdditionalList=T|IndexInSheet=-1' +
                      '|OwnerPartId=-1|Location.X=200|Location.Y=225' +
                      '|Color=8388608' +
                      typeFields +
                      '|Text=BUS_A'
              ])
    ]
}

/**
 * Builds the fake compound document of a sheet whose auxiliary stream holds
 * the given records.
 * @param {string} sheet Sheet record.
 * @param {string[]} records Records of the auxiliary stream.
 * @returns {ArrayBuffer}
 */
function compoundDocument(sheet, records) {
    return Streams.document({
        FileHeader: [Streams.streamHeader, sheet],
        Additional: [Streams.streamHeader, ...records]
    })
}

/**
 * Reads one fake document as the facade hands it to the renderer and as the
 * historical parser leaves it.
 * @param {ArrayBuffer | string} data Document bytes or record text.
 * @returns {Record<string, any>[]} Both renderer documents.
 */
function renderDocuments(data) {
    return [
        Records.parse(data).extensions.altium.native,
        Records.historicalDocument(data)
    ]
}

/**
 * Builds a fake harness connector of the render model with a type label.
 * @param {{ side?: string, name?: string, distanceFromTop?: number }[]} entries Entries of the connector.
 * @param {Record<string, any>} [fields] Further connector fields.
 * @returns {Record<string, any>}
 */
function modelConnector(entries, fields = {}) {
    return {
        x: 40,
        y: 160,
        width: 100,
        height: 80,
        side: 'left',
        primaryConnectionPosition: 40,
        entries,
        typeLabel: { text: 'BUS_A', x: 60, y: 120 },
        ...fields
    }
}

/**
 * Reads the named attributes of one drawn element.
 * @param {string} element Opening tag of the element.
 * @returns {Record<string, string>}
 */
function attributes(element) {
    return Object.fromEntries(
        [...element.matchAll(/ ([\w-]+)="([^"]*)"/g)].map((match) => [
            match[1],
            match[2]
        ])
    )
}

/**
 * Reads the texts of one class in drawing order.
 * @param {string} markup Schematic or harness markup.
 * @param {string} className Class of the texts.
 * @returns {{ text: string, attributes: Record<string, string> }[]}
 */
function drawnTexts(markup, className) {
    return [
        ...markup.matchAll(
            new RegExp('(<text class="' + className + '"[^>]*>)([^<]*)<', 'g')
        )
    ].map((match) => ({ text: match[2], attributes: attributes(match[1]) }))
}

/**
 * Reads the color, family, weight, and style of one drawn text.
 * @param {{ attributes: Record<string, string> }} text Drawn text.
 * @returns {Record<string, string>}
 */
function look(text) {
    return Object.fromEntries(
        Object.entries(text.attributes).filter(
            ([name]) =>
                name === 'fill' ||
                (name.startsWith('font-') && name !== 'font-size')
        )
    )
}

/**
 * Lists the font of every harness text in drawing order, the names of the
 * entries before the type labels.
 * @param {string} markup Schematic markup.
 * @returns {[string, number, string, string, string | undefined][]} Text, font size, family, weight and style.
 */
function drawnFonts(markup) {
    return [
        ...drawnTexts(markup, 'schematic-harness-entry-label'),
        ...drawnTexts(markup, 'schematic-harness-type')
    ].map(({ text, attributes: drawn }) => [
        text,
        Number(drawn['font-size']),
        drawn['font-family'],
        drawn['font-weight'],
        drawn['font-style']
    ])
}

/**
 * Reads where the entries of the harness connectors are drawn.
 * @param {string} markup Schematic or harness markup.
 * @returns {{ x: number, y: number }[]}
 */
function drawnDots(markup) {
    return [
        ...markup.matchAll(/<circle class="schematic-harness-entry-dot"[^>]*>/g)
    ].map((match) => {
        const dot = attributes(match[0])

        return { x: Number(dot.cx), y: Number(dot.cy) }
    })
}

/**
 * Removes the names of the harness entries and the type labels from markup.
 * @param {string} markup Harness markup.
 * @returns {string}
 */
function withoutTexts(markup) {
    return markup.replaceAll(
        /<text class="schematic-harness-(?:entry-label|type)"[^>]*>[^<]*<\/text>/g,
        ''
    )
}

/**
 * Verifies the names of harness entries begin 5 units inside the edge their
 * entry lies on, centred on the axis of the entry, and extend into the
 * connector: level on the left and right side and from bottom to top on the
 * top and bottom side, where the entries lie side by side. This holds on a
 * plain sheet, on a bordered one and on a sheet of unknown size, whether the
 * document was normalized on import or comes from the historical parser. The
 * entries stay on their edge.
 */
test('schematic renderer draws harness entry names inside the edge of their entry', () => {
    for (const edgeCase of EDGE_CASES) {
        for (const [sheet, shift] of [
            [SHEET, 0],
            [BORDERED_SHEET, 0],
            [UNKNOWN_SHEET, 20]
        ]) {
            const data = compoundDocument(
                sheet,
                connectorRecords(
                    edgeCase.connectorSide,
                    edgeCase.dots.map(() => edgeCase.entrySide)
                )
            )

            for (const documentModel of renderDocuments(data)) {
                const markup = SchematicSvgRenderer.render(documentModel)
                const names = drawnTexts(
                    markup,
                    'schematic-harness-entry-label'
                )

                assert.deepEqual(
                    names.map((name) => name.text),
                    ['LANE_A', 'LANE_B', 'LANE_C']
                )
                assert.deepEqual(
                    names.map(({ attributes: name }) => ({
                        x: Number(name.x),
                        y: Number(name.y) - shift,
                        anchor: name['text-anchor']
                    })),
                    edgeCase.names
                )
                for (const { attributes: name } of names) {
                    assert.equal(
                        name.transform,
                        edgeCase.isUpright
                            ? 'rotate(-90 ' + name.x + ' ' + name.y + ')'
                            : undefined
                    )
                }
                assert.deepEqual(
                    drawnDots(markup).map((dot) => ({
                        x: dot.x,
                        y: dot.y - shift
                    })),
                    edgeCase.dots
                )
            }
        }
    }
})

/**
 * Verifies the name of an entry and the type label are drawn in the font
 * their records name, one unit smaller as every viewer text, and in the
 * first font of the sheet when the record names none or one the sheet does
 * not have. A name stays centred on the axis of its entry, so its baseline
 * follows the size of its font. The records are read in compound documents
 * under both field spellings and in plain record text.
 */
test('schematic renderer draws harness texts in the font of their record', () => {
    const records = connectorRecords(
        '',
        ['|TextFontID=2', '|TextFontID=1', '', '|TextFontID=7'],
        '|FontID=3'
    )
    const expected = [
        ['LANE_A', 13, 'Arial', '700', undefined],
        ['LANE_B', 9, 'Times New Roman', '400', undefined],
        ['LANE_C', 9, 'Times New Roman', '400', undefined],
        ['LANE_D', 9, 'Times New Roman', '400', undefined],
        ['BUS_A', 7, 'Courier New', '400', 'italic']
    ]

    for (const data of [
        compoundDocument(SHEET, records),
        compoundDocument(SHEET, records.map(Records.upperCased)),
        '|HEADER=Schematic Document' + SHEET + records.join('')
    ]) {
        for (const documentModel of renderDocuments(data)) {
            const markup = SchematicSvgRenderer.render(documentModel)
            const dots = drawnDots(markup)

            assert.deepEqual(drawnFonts(markup), expected)
            // A third of 13 and of 9 units.
            assert.deepEqual(
                drawnTexts(markup, 'schematic-harness-entry-label').map(
                    ({ attributes: name }, index) =>
                        Number((Number(name.y) - dots[index].y).toFixed(2))
                ),
                [4.33, 3, 3, 3]
            )
        }
    }
})

/**
 * Verifies the harness renderer leaves every shape to the preserved
 * renderer: the signal harnesses, the connectors, and the dots of their
 * entries. Every text keeps its content, its color, and the first font of
 * the sheet and is drawn one unit smaller; the type labels stand on their
 * stored point, so their baseline runs the descent of the font above it.
 */
test('harness renderer takes every shape from the preserved renderer', () => {
    const signalHarnesses = [
        {
            points: [
                { x: 40, y: 120 },
                { x: 10, y: 120 }
            ],
            lineWidth: 1
        }
    ]
    const entries = [
        { name: 'LANE_A', side: 'right', distanceFromTop: 20 },
        { name: 'LANE_B', side: 'left', distanceFromTop: 30 },
        // An entry without a side is drawn on the right side.
        { name: 'LANE_C', distanceFromTop: 40 },
        { name: 'LANE_D', side: 'top', distanceFromTop: 20 },
        { name: 'LANE_E', side: 'bottom', distanceFromTop: 30 },
        // An entry without a name is drawn as a dot on every side.
        ...['left', 'right', 'top', 'bottom'].map((side) => ({
            side,
            distanceFromTop: 50
        }))
    ]
    // Each sheet with the height of the type labels in its font.
    const sheets = [
        [
            {
                fonts: {
                    1: { size: 12, family: 'Arial', bold: true, italic: true }
                }
            },
            '77.67'
        ],
        // A sheet without a font table has the default font.
        [{}, '78.06'],
        [undefined, '78.06']
    ]

    for (const harnesses of [
        undefined,
        null,
        {},
        { signalHarnesses },
        { connectors: [modelConnector(undefined)] },
        { connectors: [modelConnector([])] },
        {
            signalHarnesses,
            connectors: [
                ...['left', 'right', 'top', 'bottom'].map((side) =>
                    modelConnector(entries, { side })
                ),
                modelConnector(entries, { typeLabel: undefined }),
                modelConnector(entries, { typeLabel: null })
            ]
        }
    ]) {
        const snapshot = structuredClone(harnesses)

        for (const [sheet, typeLabelY] of sheets) {
            const markup = SchematicHarnessRenderer.buildMarkup(
                harnesses,
                200,
                { sheet }
            )
            const preserved = LegacySchematicHarnessRenderer.buildMarkup(
                harnesses,
                200,
                sheet
            )

            assert.equal(withoutTexts(markup), withoutTexts(preserved))
            for (const className of [
                'schematic-harness-entry-label',
                'schematic-harness-type'
            ]) {
                const texts = drawnTexts(markup, className)
                const preservedTexts = drawnTexts(preserved, className)

                assert.deepEqual(
                    texts.map((text) => [
                        text.text,
                        look(text),
                        Number(text.attributes['font-size'])
                    ]),
                    preservedTexts.map((text) => [
                        text.text,
                        look(text),
                        Number(text.attributes['font-size']) - 1
                    ])
                )
            }
            assert.deepEqual(
                drawnTexts(markup, 'schematic-harness-type').map(
                    ({ attributes: label }) => [
                        label.x,
                        label.y,
                        label['text-anchor']
                    ]
                ),
                (harnesses?.connectors || [])
                    .filter((connector) => connector.typeLabel)
                    .map(() => ['60', typeLabelY, 'start'])
            )
        }

        assert.deepEqual(harnesses, snapshot)
    }
})

/**
 * Verifies every name lies in the group of its own entry next to the dot of
 * that entry and every type label in the group of its own connector, and
 * both are drawn as they are stored, even when they hold markup or the
 * replacement patterns of a string replacement.
 */
test('harness renderer draws every text with its own entry or connector', () => {
    const stored = [
        'LANE$&A',
        "LANE$'B",
        '',
        '<g class="schematic-harness-entry">',
        '</g>',
        'LANE$$C'
    ]
    const escaped = [
        'LANE$&amp;A',
        "LANE$'B",
        undefined,
        '&lt;g class=&quot;schematic-harness-entry&quot;&gt;',
        '&lt;/g&gt;',
        'LANE$$C'
    ]

    // Where a name begins or ends, seen from the dot of its entry.
    for (const [side, dx, dy] of [
        ['left', 5, 3],
        ['right', -5, 3],
        ['top', 3, 5],
        ['bottom', 3, -5]
    ]) {
        const entries = stored.map((name, index) => ({
            name,
            side,
            distanceFromTop: 10 * (index + 1)
        }))
        const markup = SchematicHarnessRenderer.buildMarkup(
            {
                connectors: stored.map((text, index) =>
                    modelConnector(entries, {
                        typeLabel: { text, x: 60, y: 10 * index }
                    })
                )
            },
            200
        )
        const connectors = markup
            .split('<g class="schematic-harness-connector">')
            .slice(1)

        assert.equal(connectors.length, stored.length)
        for (const [index, connector] of connectors.entries()) {
            const groups = [
                ...connector.matchAll(
                    /<g class="schematic-harness-entry">(<circle [^>]*>)(?:(<text [^>]*>)([^<]*)<\/text>)?<\/g>/g
                )
            ]
            // The type label follows the last entry in its connector.
            const [, label, labelText] =
                connector
                    .slice(groups.at(-1).index + groups.at(-1)[0].length)
                    .match(/^(?:(<text [^>]*>)([^<]*)<\/text>)?<\/g>$/) || []

            assert.deepEqual(
                groups.map((group) => group[3]),
                escaped
            )
            for (const group of groups.filter((entry) => entry[2])) {
                const dot = attributes(group[1])
                const name = attributes(group[2])

                assert.equal(Number(name.x), Number(dot.cx) + dx)
                assert.equal(Number(name.y), Number(dot.cy) + dy)
            }
            assert.equal(labelText, escaped[index])
            if (labelText) {
                // The default font reaches 1.944 units below its baseline.
                assert.equal(
                    attributes(label).y,
                    (200 - 10 * index - 1.944).toFixed(2)
                )
            }
        }
    }
})
