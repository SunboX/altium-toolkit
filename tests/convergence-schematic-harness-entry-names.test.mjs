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
// y is drawn at 300 - y.
const SHEET =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=20|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0'
// The same sheet with a border around a custom-size drawing frame. The
// historical renderer draws its content one margin of 20 units lower.
const BORDERED_SHEET = SHEET.replace(
    '|BorderOn=F',
    '|UseCustomSheet=T|BorderOn=T'
)
// One fake harness connector of 100 by 80 units at 200/220 per side its
// entries lie on. It spans 200 to 300 across and is drawn from 80 down to
// 160. Its three entries follow each other 10 units apart, from 20 units
// along their edge on. A case names the fields that store the two sides,
// where the entries are drawn, and where their names are anchored: 8 units
// inside the edge, with the baseline 3 units off the axis of the entry.
const LEVEL_EDGE_CASES = [
    {
        connectorSide: '|HarnessConnectorSide=2',
        entrySide: '|Side=3',
        dots: [
            { x: 220, y: 160 },
            { x: 230, y: 160 },
            { x: 240, y: 160 }
        ],
        names: [
            { x: 223, y: 152, anchor: 'start' },
            { x: 233, y: 152, anchor: 'start' },
            { x: 243, y: 152, anchor: 'start' }
        ]
    },
    {
        connectorSide: '|HarnessConnectorSide=3',
        entrySide: '|Side=2',
        dots: [
            { x: 220, y: 80 },
            { x: 230, y: 80 },
            { x: 240, y: 80 }
        ],
        names: [
            { x: 223, y: 88, anchor: 'end' },
            { x: 233, y: 88, anchor: 'end' },
            { x: 243, y: 88, anchor: 'end' }
        ]
    }
]
const NAMES = ['LANE_A', 'LANE_B', 'LANE_C']

/**
 * Builds the fake compound document of one case with the connector and its
 * entries in the auxiliary stream, whose first connector owns the records
 * without an owner number.
 * @param {{ connectorSide: string, entrySide: string }} edgeCase Edge case.
 * @param {string} sheet Sheet record.
 * @returns {ArrayBuffer}
 */
function connectorDocument(edgeCase, sheet) {
    return Streams.document({
        FileHeader: [Streams.streamHeader, sheet],
        Additional: [
            Streams.streamHeader,
            '|RECORD=215|OwnerPartId=-1|Location.X=200|Location.Y=220' +
                '|XSize=100|YSize=80|LineWidth=1|Color=15254943' +
                '|AreaColor=15911604|PrimaryConnectionPosition=50' +
                edgeCase.connectorSide,
            ...NAMES.map(
                (name, index) =>
                    '|RECORD=216|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
                    edgeCase.entrySide +
                    '|DistanceFromTop=' +
                    (2 + index) +
                    '|Color=8388608|AreaColor=15911604|TextColor=8388608' +
                    '|TextFontID=1|TextStyle=Full|Name=' +
                    name
            )
        ]
    })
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
 * Reads the font and color of one drawn text.
 * @param {{ attributes: Record<string, string> }} text Drawn text.
 * @returns {Record<string, string>}
 */
function look(text) {
    return Object.fromEntries(
        Object.entries(text.attributes).filter(
            ([name]) => name === 'fill' || name.startsWith('font-')
        )
    )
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
 * Removes the names of the harness entries from markup.
 * @param {string} markup Schematic or harness markup.
 * @returns {string}
 */
function withoutEntryNames(markup) {
    return markup.replaceAll(
        /<text class="schematic-harness-entry-label"[^>]*>[^<]*<\/text>/g,
        ''
    )
}

/**
 * Verifies the names of entries that lie side by side on the top or bottom
 * edge of a harness connector read from bottom to top, centred on the axis
 * of their entry, and extend from their edge into the connector, on a plain
 * sheet and on a bordered one, whether the document was normalized on import
 * or comes from the historical parser. The entries stay on their edge.
 */
test('schematic renderer turns harness entry names on the top and bottom side', () => {
    for (const edgeCase of LEVEL_EDGE_CASES) {
        for (const [sheet, shift] of [
            [SHEET, 0],
            [BORDERED_SHEET, 20]
        ]) {
            const data = connectorDocument(edgeCase, sheet)

            for (const documentModel of [
                Records.parse(data).extensions.altium.native,
                Records.historicalDocument(data)
            ]) {
                const markup = SchematicSvgRenderer.render(documentModel)
                const names = drawnTexts(
                    markup,
                    'schematic-harness-entry-label'
                )

                assert.deepEqual(
                    names.map((name) => name.text),
                    NAMES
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
                        'rotate(-90 ' + name.x + ' ' + name.y + ')'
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
 * Verifies only the names on the top and bottom side leave the drawing of
 * the preserved renderer, which keeps drawing everything else: the signal
 * harnesses, the connectors, their entries, the names on the left and right
 * side, and the type labels. A turned name changes its place and direction
 * and keeps its font and color.
 */
test('harness renderer keeps the preserved drawing apart from the turned names', () => {
    const signalHarnesses = [
        {
            points: [
                { x: 40, y: 120 },
                { x: 10, y: 120 }
            ],
            lineWidth: 1
        }
    ]
    const sheet = {
        fonts: { 1: { size: 12, family: 'Arial', bold: true, italic: true } }
    }
    const sideEntries = [
        { name: 'LANE_A', side: 'right', distanceFromTop: 20 },
        { name: 'LANE_B', side: 'left', distanceFromTop: 30 },
        // An entry without a side is drawn on the right side.
        { name: 'LANE_C', distanceFromTop: 40 }
    ]
    const levelEntries = [
        { name: 'LANE_D', side: 'top', distanceFromTop: 20 },
        { name: 'LANE_E', side: 'bottom', distanceFromTop: 30 }
    ]

    for (const harnesses of [
        undefined,
        null,
        {},
        { signalHarnesses },
        { connectors: [modelConnector(undefined)] },
        { connectors: [modelConnector([])] },
        { signalHarnesses, connectors: [modelConnector(sideEntries)] },
        // An entry without a name is drawn as a dot on every side.
        { connectors: [modelConnector([{ side: 'top' }, { side: 'bottom' }])] }
    ]) {
        assert.equal(
            SchematicHarnessRenderer.buildMarkup(harnesses, 200, sheet),
            LegacySchematicHarnessRenderer.buildMarkup(harnesses, 200, sheet)
        )
    }

    const mixed = {
        signalHarnesses,
        connectors: [
            modelConnector(sideEntries),
            modelConnector([levelEntries[0], ...sideEntries, levelEntries[1]]),
            modelConnector(levelEntries, { typeLabel: undefined })
        ]
    }
    const snapshot = structuredClone(mixed)
    const markup = SchematicHarnessRenderer.buildMarkup(mixed, 200, sheet)
    const preserved = LegacySchematicHarnessRenderer.buildMarkup(
        mixed,
        200,
        sheet
    )
    const names = drawnTexts(markup, 'schematic-harness-entry-label')
    const preservedNames = drawnTexts(
        preserved,
        'schematic-harness-entry-label'
    )

    assert.deepEqual(mixed, snapshot)
    assert.equal(withoutEntryNames(markup), withoutEntryNames(preserved))
    assert.deepEqual(
        names.map((name) => name.text),
        preservedNames.map((name) => name.text)
    )
    for (const [index, name] of names.entries()) {
        const level = preservedNames[index]

        if (['LANE_D', 'LANE_E'].includes(name.text)) {
            assert.match(name.attributes.transform, /^rotate\(-90 /)
            assert.deepEqual(look(name), look(level))
        } else {
            assert.deepEqual(name, level)
        }
    }
})

/**
 * Verifies every turned name lies in the group of its own entry next to the
 * dot of that entry, and is drawn as it is stored, even when it holds
 * markup or the replacement patterns of a string replacement.
 */
test('harness renderer draws every turned name with its own entry', () => {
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

    for (const side of ['top', 'bottom']) {
        const markup = SchematicHarnessRenderer.buildMarkup(
            {
                connectors: [
                    modelConnector(
                        stored.map((name, index) => ({
                            name,
                            side,
                            distanceFromTop: 10 * (index + 1)
                        }))
                    )
                ]
            },
            200,
            {}
        )
        const groups = [
            ...markup.matchAll(
                /<g class="schematic-harness-entry">(<circle [^>]*>)(?:(<text [^>]*>)([^<]*)<\/text>)?<\/g>/g
            )
        ]

        assert.deepEqual(
            groups.map((group) => group[3]),
            escaped
        )
        assert.deepEqual(
            groups.map((group) => Number(attributes(group[1]).cx)),
            stored.map((name, index) => 50 + 10 * index)
        )
        for (const group of groups.filter((entry) => entry[2])) {
            assert.equal(
                Number(attributes(group[2]).x),
                Number(attributes(group[1]).cx) + 3
            )
        }
    }
})
