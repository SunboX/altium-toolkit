// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicSheetSizeNormalizer } from '../src/convergence/AltiumSchematicSheetSizeNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Sheets = SchematicStandardSheetTestFactory
const Streams = SchematicNativeStreamTestFactory
const A3 = '|SheetStyle=1'
const PORTRAIT = '|WorkspaceOrientation=1'
const CUSTOM = '|UseCustomSheet=T'
const BORDERED = '|BorderOn=T'
const TITLED = '|TitleBlockOn=T'
// A template that the historical parser takes for the paper it is named after.
const TEMPLATE = '|TemplateFileName=FRAME_A3.SchDot'
// Content that the drawing scales or moves to fit the sheet.
const FITTED = /<g class="schematic-content"[^>]* transform=/u

/**
 * Builds one fake schematic container around the given records.
 * @param {...string} records Record texts from the sheet on.
 * @returns {ArrayBuffer}
 */
function container(...records) {
    return Streams.document({ FileHeader: [Streams.streamHeader, ...records] })
}

/**
 * Parses one fake schematic with the preserved historical parser.
 * @param {ArrayBuffer} buffer Document bytes.
 * @returns {Record<string, any>} Native document.
 */
function historical(buffer) {
    return AltiumParser.parseArrayBufferToRendererModel(
        'sheet-size.SchDoc',
        buffer
    )
}

/**
 * Builds one fake record with two points.
 * @param {number} type Record type: 6 for a free line, 27 for a wire.
 * @param {number[]} points Start and end point.
 * @returns {string}
 */
function line(type, [x1, y1, x2, y2]) {
    return (
        '|RECORD=' +
        type +
        '|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2|X1=' +
        x1 +
        '|Y1=' +
        y1 +
        '|X2=' +
        x2 +
        '|Y2=' +
        y2
    )
}

/**
 * Builds one fake text record.
 * @param {string} text Visible text.
 * @param {number} x Horizontal place.
 * @param {number} y Height above the lower edge.
 * @returns {string}
 */
function label(text, x, y) {
    return (
        '|RECORD=4|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Color=8388608|FontID=1|Text=' +
        text
    )
}

/**
 * Lists the end points of the lines of one schematic.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {number[][]}
 */
function segments(schematic) {
    return schematic.lines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])
}

/**
 * Lists the lines of schematic markup that carry no class.
 * @param {string} markup Schematic markup.
 * @returns {number[][]} Start and end point per line.
 */
function drawnLines(markup) {
    return [
        ...markup.matchAll(
            /<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/gu
        )
    ].map((match) => match.slice(1, 5).map(Number))
}

/**
 * Verifies the native model, the canonical model and the drawing have the
 * size of every standard format, lying and standing, in a container and in
 * plain text.
 */
test('canonical parser gives a standard sheet the size of its format', () => {
    for (const { style, paperSize, ...lying } of Sheets.formats) {
        const standing = { width: lying.height, height: lying.width }

        for (const [orientation, { width, height }] of [
            ['', lying],
            [PORTRAIT, standing]
        ]) {
            const records = [
                Sheets.record('|SheetStyle=' + style + orientation + BORDERED),
                line(27, [100, 200, 300, 200])
            ]

            for (const data of [
                container(...records),
                Sheets.textDocument(records)
            ]) {
                const document = Records.parse(data)
                const native = document.extensions.altium.native
                const { sheet } = native.schematic
                const canonical = document.model.find(
                    (element) => element.type === 'schematic_sheet'
                )

                assert.deepEqual(
                    [
                        sheet.paperSize,
                        sheet.width,
                        sheet.height,
                        sheet.sourceWidth,
                        sheet.sourceHeight
                    ],
                    [paperSize, width, height, width, height]
                )
                assert.deepEqual(
                    [canonical.width, canonical.height],
                    [width, height]
                )
                assert.ok(
                    SchematicSvgRenderer.render(native).includes(
                        'viewBox="0 0 ' + width + ' ' + height + '"'
                    )
                )
            }
        }
    }
})

/**
 * Verifies field names count under any spelling, and that the first format
 * is the one a record leaves out.
 */
test('canonical parser reads the sheet format under any field spelling', () => {
    for (const [fields, expected] of [
        ['', [1150, 760]],
        ['|UseCustomSheet=F', [1150, 760]],
        [A3 + PORTRAIT, [1110, 1550]]
    ]) {
        const record = Sheets.record(fields)

        for (const sheet of [
            record,
            Records.upperCased(record),
            record.replaceAll(/\|[^=]+=/gu, (name) => name.toLowerCase())
        ]) {
            const { width, height } = Records.schematic(container(sheet)).sheet

            assert.deepEqual([width, height], expected)
        }
    }
})

/**
 * Verifies the native model, the canonical model and the drawing of a custom
 * sheet have exactly the size its record states, with the decimals and in
 * the stored orientation. Neither the little room its content takes, nor a
 * format or a template that the record names as well, changes that size.
 */
test('canonical parser gives a custom sheet its stored size', () => {
    const wire = line(27, [100, 200, 300, 200])
    const small = '|CustomX=600|CustomY=400'
    const fractional =
        '|CustomX=1600|CustomX_Frac=39370|CustomY=1118|CustomY_Frac=11024'

    for (const [fields, customSize, width, height] of [
        ['', undefined, 1500, 950],
        [BORDERED, undefined, 1500, 950],
        [BORDERED + TITLED, undefined, 1500, 950],
        [A3 + BORDERED + TITLED, undefined, 1500, 950],
        [A3 + TEMPLATE, undefined, 1500, 950],
        [PORTRAIT + BORDERED, undefined, 950, 1500],
        ['', small, 600, 400],
        [BORDERED, small, 600, 400],
        ['', fractional, 1600.3937, 1118.11024],
        [A3 + TEMPLATE, fractional, 1600.3937, 1118.11024]
    ]) {
        const records = [Sheets.record(CUSTOM + fields, customSize), wire]

        for (const data of [
            container(...records),
            Sheets.textDocument(records)
        ]) {
            const document = Records.parse(data)
            const native = document.extensions.altium.native
            const { sheet } = native.schematic
            const canonical = document.model.find(
                (element) => element.type === 'schematic_sheet'
            )

            assert.deepEqual(
                [
                    sheet.paperSize,
                    sheet.width,
                    sheet.height,
                    sheet.sourceWidth,
                    sheet.sourceHeight
                ],
                ['Custom', width, height, width, height]
            )
            assert.deepEqual(
                [canonical.width, canonical.height],
                [width, height]
            )
            assert.ok(
                SchematicSvgRenderer.render(native).includes(
                    'viewBox="0 0 ' +
                        [width, height]
                            .map((length) => Number(length.toFixed(2)))
                            .join(' ') +
                        '"'
                )
            )
        }
    }
})

/**
 * Verifies the coverage report lists the field that asks for the custom size
 * only where the import cannot follow it.
 */
test('canonical parser covers the request for a custom size', () => {
    for (const [customSize, names] of [
        [undefined, []],
        ['', ['UseCustomSheet']]
    ]) {
        const { recordTypes } = Records.schematic(
            container(Sheets.record(CUSTOM, customSize))
        ).qa.fieldCoverage

        assert.deepEqual(
            recordTypes.flatMap((row) =>
                row.unrecognizedFields.map((field) => field.name)
            ),
            names
        )
    }
})

/**
 * Verifies a custom sheet without a size, a sheet of an unknown format and a
 * schematic without a sheet record keep the sheet of the historical reading.
 */
test('canonical parser leaves a sheet of unknown size to the historical reading', () => {
    const wire = line(27, [100, 200, 300, 200])

    for (const records of [
        [Sheets.record(CUSTOM, ''), wire],
        [
            Sheets.record(
                CUSTOM + BORDERED + A3 + PORTRAIT,
                '|CustomX=1500|CustomXZones=6'
            ),
            wire
        ],
        [Sheets.record('|SheetStyle=18' + BORDERED), wire],
        [wire]
    ]) {
        const data = container(...records)

        assert.deepEqual(
            Records.schematic(data).sheet,
            historical(data).schematic.sheet
        )
    }
})

/**
 * Verifies the edges of the sheet decide which free lines lie off it: the
 * edges of the format, not those of the custom size that the record stores
 * beside it, and the edges of the custom size, not those of the paper that
 * the template is named after.
 */
test('canonical parser keeps free lines up to the edges of the sheet', () => {
    for (const { fields, inside, outside, read } of [
        {
            fields: A3,
            inside: [
                [100, 100, 200, 100],
                [1505, 100, 1545, 100],
                [100, 960, 100, 1105]
            ],
            outside: [
                [1560, 100, 1600, 100],
                [100, 1120, 200, 1120]
            ],
            read: 1
        },
        {
            fields: CUSTOM + A3 + TEMPLATE,
            inside: [
                [100, 100, 200, 100],
                [1400, 100, 1495, 100],
                [100, 900, 100, 945]
            ],
            outside: [
                [1510, 100, 1600, 100],
                [100, 960, 200, 960]
            ],
            read: 5
        }
    ]) {
        const lines = [...inside, ...outside]
        const data = container(
            Sheets.record(fields),
            ...lines.map((points) => line(6, points))
        )

        assert.deepEqual(segments(Records.schematic(data)), inside)
        // The historical parser reads fewer or more of these lines.
        assert.deepEqual(
            segments(historical(data).schematic),
            lines.slice(0, read)
        )
    }
})

/**
 * Verifies the title block takes its texts from the lower right corner of
 * the sheet: on a smaller format that corner starts further left than on
 * the stored custom size, on a larger one further right, and the paper that
 * a template is named after does not count.
 */
test('canonical parser looks for title block texts in the corner of the sheet', () => {
    const title = '|RECORD=41|OwnerPartId=-1|IsHidden=T|Name=Title|Text=PLAN_A'

    for (const [fields, x, taken] of [
        ['', 640, true],
        ['', 620, false],
        [A3, 860, true],
        [A3, 840, false],
        [CUSTOM, 840, true],
        [CUSTOM, 640, false],
        [CUSTOM + A3 + TEMPLATE, 840, true],
        [CUSTOM + A3 + TEMPLATE, 640, false]
    ]) {
        const { sheet, texts } = Records.schematic(
            container(
                Sheets.record(fields + BORDERED + TITLED),
                label('=Title', x, 80),
                title
            )
        )

        assert.equal(sheet.titleBlock.footerHints.title?.x === x, taken)
        assert.equal(
            texts.some((text) => text.x === x),
            !taken
        )
    }
})

/**
 * Verifies a sheet is drawn in its own units: content is neither scaled nor
 * moved, whatever room it takes, and the canonical model counts y down from
 * the same edge.
 */
test('schematic renderer draws a sheet in its own units', () => {
    const wires = [
        [30, 30, 400, 30],
        [30, 700, 1090, 700],
        [1090, 40, 1090, 700]
    ]

    for (const [fields, height] of [
        [BORDERED, 760],
        [A3 + BORDERED, 1110],
        [A3 + PORTRAIT + BORDERED + TITLED, 1550],
        [CUSTOM, 950],
        [CUSTOM + BORDERED + TITLED, 950],
        [CUSTOM + A3 + TEMPLATE, 950]
    ]) {
        const document = Records.parse(
            container(
                Sheets.record(fields),
                ...wires.map((points) => line(27, points))
            )
        )
        const markup = SchematicSvgRenderer.render(
            document.extensions.altium.native
        )
        const expected = wires.map(([x1, y1, x2, y2]) => [
            x1,
            height - y1,
            x2,
            height - y2
        ])
        const drawn = drawnLines(markup).map((points) => points.join())

        for (const points of expected) assert.ok(drawn.includes(points.join()))
        assert.doesNotMatch(markup, FITTED)
        assert.deepEqual(
            document.model
                .filter((element) => element.type === 'schematic_trace')
                .map(({ edges: [{ from, to }] }) => [
                    from.x,
                    from.y,
                    to.x,
                    to.y
                ]),
            expected
        )
    }
})

/**
 * Verifies sheet entries and harnesses, which are drawn apart from the rest
 * of the sheet, meet the wires that start on them.
 */
test('schematic renderer places sheet entries and harnesses on a standard sheet', () => {
    const markup = SchematicSvgRenderer.render(
        Records.parse(
            Streams.document({
                FileHeader: [
                    Streams.streamHeader,
                    Sheets.record(A3 + BORDERED),
                    '|RECORD=15|OwnerPartId=-1|Location.X=40|Location.Y=250' +
                        '|XSize=100|YSize=150|Color=128|AreaColor=8454016' +
                        '|IsSolid=T|SymbolType=Normal',
                    '|RECORD=16|OwnerIndex=1|OwnerPartId=-1|Side=1' +
                        '|DistanceFromTop=7|Color=128|AreaColor=8454143' +
                        '|TextColor=128|TextStyle=Full|Name=LANE_A' +
                        '|ArrowKind=Block & Triangle',
                    line(27, [140, 180, 200, 180]),
                    line(27, [280, 200, 360, 200])
                ],
                Additional: [
                    Streams.streamHeader,
                    '|RECORD=215|OwnerPartId=-1|Location.X=220|Location.Y=220' +
                        '|XSize=60|YSize=80|LineWidth=1|Color=15254943' +
                        '|AreaColor=15911604|PrimaryConnectionPosition=40',
                    '|RECORD=216|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
                        '|Side=1|DistanceFromTop=2|Color=8388608' +
                        '|AreaColor=15911604|TextColor=8388608|TextFontID=1' +
                        '|TextStyle=Full|Name=LANE_B'
                ]
            })
        ).extensions.altium.native
    )
    const entry = /<g class="schematic-sheet-entr.*?points="([^"]+)"/u.exec(
        markup
    )[1]

    assert.deepEqual(
        drawnLines(markup)
            .filter(([x]) => x === 140 || x === 280)
            .map(([x, y]) => [x, y]),
        [
            [140, 1110 - 180],
            [280, 1110 - 200]
        ]
    )
    assert.ok(entry.split(' ').includes('140,' + (1110 - 180)))
    assert.match(
        markup,
        new RegExp(
            'class="schematic-harness-entry-dot" cx="280" cy="' +
                (1110 - 200) +
                '"',
            'u'
        )
    )
})

/**
 * Verifies the drawing settles the sheet of a model that was not read by
 * the canonical parser, and leaves that model alone.
 */
test('schematic renderer gives a model of the historical parser the size of its sheet', () => {
    for (const [fields, width, height] of [
        [A3 + PORTRAIT + BORDERED, 1110, 1550],
        [CUSTOM, 1500, 950],
        [CUSTOM + A3 + TEMPLATE, 1500, 950]
    ]) {
        const data = container(
            Sheets.record(fields),
            line(27, [100, 200, 300, 200])
        )
        const before = historical(data)
        const { sheet } = before.schematic
        const copy = structuredClone(sheet)
        const markup = SchematicSvgRenderer.render(before)

        assert.notEqual(sheet.width, width)
        assert.ok(markup.includes(`viewBox="0 0 ${width} ${height}"`))
        assert.ok(drawnLines(markup).some(([, y]) => y === height - 200))
        assert.doesNotMatch(markup, FITTED)
        assert.equal(before.schematic.sheet, sheet)
        assert.deepEqual(sheet, copy)
    }
})

/**
 * Verifies the normalizer settles every length and the whole frame of a
 * sheet and keeps the rest of its metadata.
 */
test('sheet size normalizer settles the sheet that the record describes', () => {
    const kept = { borderOn: true, titleBlockOn: false, visibleGrid: 10 }

    for (const [fields, expected] of [
        [
            { SheetStyle: '2' },
            {
                paperSize: 'A2',
                width: 2230,
                height: 1570,
                sourceWidth: 2230,
                sourceHeight: 1570,
                marginWidth: 30,
                xZones: 8,
                yZones: 4
            }
        ],
        [
            {
                UseCustomSheet: 'T',
                CustomX: '1200',
                CustomX_Frac: '50000',
                CustomY: '900',
                CustomXZones: '6',
                CustomYZones: '5',
                CustomMarginWidth: '25'
            },
            {
                paperSize: 'Custom',
                width: 1200.5,
                height: 900,
                sourceWidth: 1200.5,
                sourceHeight: 900,
                marginWidth: 25,
                xZones: 6,
                yZones: 5
            }
        ]
    ]) {
        const document = {
            kind: 'schematic',
            schematic: {
                sheet: {
                    ...kept,
                    width: 1500,
                    height: 1040,
                    sourceWidth: 1500,
                    sourceHeight: 950,
                    marginWidth: 20,
                    xZones: 4,
                    yZones: 4
                },
                lines: [],
                ownership: { records: [{ recordType: '31', fields }] }
            }
        }
        const before = structuredClone(document)
        const normalized =
            AltiumSchematicSheetSizeNormalizer.normalize(document)

        assert.deepEqual(normalized.schematic.sheet, { ...kept, ...expected })
        assert.equal(normalized.kind, 'schematic')
        assert.equal(normalized.schematic.lines, document.schematic.lines)
        assert.deepEqual(document, before)
        assert.equal(
            AltiumSchematicSheetSizeNormalizer.normalize(normalized),
            normalized
        )
    }
})

/**
 * Verifies documents that need no other sheet are shared, not copied.
 */
test('sheet size normalizer shares documents it does not change', () => {
    for (const document of [
        historical(container(Sheets.record('|SheetStyle=18'))),
        Records.parse(container(Sheets.record(A3))).extensions.altium.native,
        Records.parse(container(Sheets.record(CUSTOM))).extensions.altium
            .native,
        undefined,
        { kind: 'pcb', pcb: {} },
        { schematic: {} },
        {
            schematic: {
                ownership: { records: [{ recordType: '31', fields: {} }] }
            }
        }
    ]) {
        assert.equal(
            AltiumSchematicSheetSizeNormalizer.normalize(document),
            document
        )
    }
})
