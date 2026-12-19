// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory
// Fake sheet of 400 by 300 units without a border.
const SHEET =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|UseCustomSheet=T' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=20|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0'
// The same sheet with a border, and a bordered sheet that names no known
// format. The historical renderer draws the content of the latter one margin
// of 20 units lower.
const BORDERED_SHEET = SHEET.replace('|BorderOn=F', '|BorderOn=T')
const UNKNOWN_SHEET = BORDERED_SHEET.replace(
    '|UseCustomSheet=T',
    '|SheetStyle=18'
)
// A sheet symbol whose right edge carries one entry of a harness type, two
// wires that start on the entries of the harness connector, and the signal
// harness from the connector to the sheet entry. The sheet is native object
// zero, so the sheet symbol is object one.
const PRIMARY_RECORDS = [
    '|RECORD=15|OwnerPartId=-1|Location.X=40|Location.Y=250|XSize=100' +
        '|YSize=150|Color=128|AreaColor=8454016|IsSolid=T|SymbolType=Normal',
    '|RECORD=16|OwnerIndex=1|OwnerPartId=-1|Side=1|DistanceFromTop=7' +
        '|Color=128|AreaColor=8454143|TextColor=128|TextStyle=Full' +
        '|Name=PACK_A|ArrowKind=Block & Triangle|HarnessType=BUS_A',
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
        '|X1=280|Y1=200|X2=360|Y2=200',
    '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
        '|X1=280|Y1=160|X2=360|Y2=160',
    '|RECORD=218|OwnerPartId=-1|LineWidth=1|Color=15254943|LocationCount=2' +
        '|X1=220|Y1=180|X2=140|Y2=180'
]

/**
 * Builds the fake harness connector of 60 by 80 units with its entries and
 * its type label, as an auxiliary stream stores them: the records of the
 * first connector store no owner number. The entries sit on the right side,
 * 20 and 60 units below the top; the signal harness leaves on the left
 * side, 40 units below the top.
 * @param {string[]} [names] Names of the two entries.
 * @param {string} [type] Harness type.
 * @returns {string[]}
 */
function harnessRecords(names = ['LANE_A', 'LANE_B'], type = 'BUS_A') {
    return [
        '|RECORD=215|OwnerPartId=-1|Location.X=220|Location.Y=220|XSize=60' +
            '|YSize=80|LineWidth=1|Color=15254943|AreaColor=15911604' +
            '|PrimaryConnectionPosition=40',
        ...names.map(
            (name, index) =>
                '|RECORD=216|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
                '|Side=1|DistanceFromTop=' +
                (2 + index * 4) +
                '|Color=8388608|AreaColor=15911604|TextColor=8388608' +
                '|TextFontID=1|TextStyle=Full|Name=' +
                name
        ),
        '|RECORD=217|OwnerIndexAdditionalList=T|OwnerPartId=-1' +
            '|Location.X=225|Location.Y=225|Color=8388608|FontID=1|Text=' +
            type
    ]
}

/**
 * Draws the fake schematic with its harness connector on one sheet.
 * @param {string} sheet Sheet record.
 * @param {string[]} [harness] Records of the auxiliary stream after its header.
 * @returns {string} Schematic markup.
 */
function draw(sheet, harness = harnessRecords()) {
    return SchematicSvgRenderer.render(
        Records.parse(
            Streams.document({
                FileHeader: [Streams.streamHeader, sheet, ...PRIMARY_RECORDS],
                Additional: [Streams.streamHeader, ...harness]
            })
        ).extensions.altium.native
    )
}

/**
 * Reads the named attributes of one drawn element.
 * @param {string | undefined} element Opening tag of the element.
 * @returns {Record<string, string>}
 */
function attributes(element) {
    return Object.fromEntries(
        [...(element || '').matchAll(/ ([\w-]+)="([^"]*)"/g)].map((match) => [
            match[1],
            match[2]
        ])
    )
}

/**
 * Reads a drawn list of points.
 * @param {string | undefined} points Points of a polygon or a polyline.
 * @returns {{ x: number, y: number }[]}
 */
function pointList(points) {
    return (points || '')
        .split(' ')
        .filter(Boolean)
        .map((point) => {
            const [x, y] = point.split(',').map(Number)

            return { x, y }
        })
}

/**
 * Cuts the harness group out of schematic markup.
 * @param {string} markup Schematic markup.
 * @returns {string} Harness group up to the group that follows it.
 */
function harnessGroup(markup) {
    return markup.slice(
        markup.indexOf('<g class="schematic-harnesses">'),
        markup.indexOf('<g class="schematic-images">')
    )
}

/**
 * Reads where the renderer draws the harness parts and the content the
 * historical renderer draws for them to attach to.
 * @param {string} markup Schematic markup.
 * @returns {{ wireStarts: { x: number, y: number }[], dots: { x: number, y: number }[], rail: { x: number, y: number }[], entryPoint: { x: number, y: number } | undefined, connectorTop: number, typeLabelY: number }}
 */
function drawnParts(markup) {
    const harness = harnessGroup(markup)
    const lines = markup.match(/<g class="schematic-lines"[^>]*>(.*?)<\/g>/s)
    const body = attributes(
        harness.match(
            /<path class="schematic-harness-connector__body"[^>]*>/
        )?.[0]
    )

    return {
        wireStarts: [...(lines?.[1] || '').matchAll(/<line [^>]*>/g)].map(
            (match) => {
                const line = attributes(match[0])

                return { x: Number(line.x1), y: Number(line.y1) }
            }
        ),
        dots: [
            ...harness.matchAll(
                /<circle class="schematic-harness-entry-dot"[^>]*>/g
            )
        ].map((match) => {
            const dot = attributes(match[0])

            return { x: Number(dot.cx), y: Number(dot.cy) }
        }),
        rail: pointList(
            attributes(
                harness.match(
                    /<polyline class="schematic-signal-harness__rail"[^>]*>/
                )?.[0]
            ).points
        ),
        entryPoint: pointList(
            attributes(
                markup.match(
                    /<polygon class="schematic-sheet-entry-shape"[^>]*>/
                )?.[0]
            ).points
        )[0],
        // The body path opens on the top edge of the connector.
        connectorTop: Number((body.d || '').split(' ')[2]),
        typeLabelY: Number(
            attributes(
                harness.match(/<text class="schematic-harness-type"[^>]*>/)?.[0]
            ).y
        )
    }
}

/**
 * Verifies the harness parts stay attached to the wires and to the sheet
 * entry they connect on a plain sheet, on a bordered one, and on a bordered
 * sheet of unknown size, whose content the historical renderer draws one
 * margin lower.
 */
test('schematic renderer projects harnesses like the rest of a bordered sheet', () => {
    for (const [sheet, shift, typeLabelY] of [
        [SHEET, 0, 73.06],
        [BORDERED_SHEET, 0, 73.06],
        [UNKNOWN_SHEET, 20, 93.06]
    ]) {
        const drawn = drawnParts(draw(sheet))

        assert.deepEqual(drawn.wireStarts, [
            { x: 280, y: 100 + shift },
            { x: 280, y: 140 + shift }
        ])
        // Every entry of the connector sits on the start of its wire.
        assert.deepEqual(drawn.dots, drawn.wireStarts)
        // The signal harness runs from the connector to the sheet entry.
        assert.deepEqual(drawn.rail, [
            { x: 220, y: 120 + shift },
            { x: 140, y: 120 + shift }
        ])
        assert.deepEqual(drawn.entryPoint, drawn.rail[1])
        assert.equal(drawn.connectorTop, 80 + shift)
        // The type label stands on the point 5 units above the connector.
        assert.equal(drawn.typeLabelY, typeLabelY)
    }
})

/**
 * Verifies the harness parts of a model that was not parsed from records
 * follow its wire for every sheet height the historical renderer tells
 * apart: no stored height, a height below the smallest drawn sheet, a plain
 * sheet, and a bordered sheet without a paper name.
 */
test('schematic renderer projects harnesses of a hand-built model like its wire', () => {
    const sheets = [
        [undefined, 670],
        [{ width: 400, height: 60 }, 70],
        [{ width: 400, height: 300 }, 270],
        [
            {
                width: 400,
                height: 300,
                sourceWidth: 400,
                sourceHeight: 300,
                borderOn: true,
                marginWidth: 20
            },
            290
        ]
    ]

    for (const [sheet, wireY] of sheets) {
        const drawn = drawnParts(
            SchematicSvgRenderer.render({
                fileName: 'hand-built.SchDoc',
                schematic: {
                    sheet,
                    lines: [
                        {
                            x1: 260,
                            y1: 30,
                            x2: 340,
                            y2: 30,
                            color: '#000080',
                            width: 1
                        }
                    ],
                    harnesses: {
                        signalHarnesses: [
                            {
                                points: [
                                    { x: 200, y: 30 },
                                    { x: 120, y: 30 }
                                ],
                                lineWidth: 1
                            }
                        ],
                        connectors: [
                            {
                                x: 200,
                                y: 50,
                                width: 60,
                                height: 40,
                                side: 'left',
                                primaryConnectionPosition: 20,
                                entries: [
                                    {
                                        name: 'LANE_A',
                                        side: 'right',
                                        distanceFromTop: 20
                                    }
                                ]
                            }
                        ]
                    }
                }
            })
        )

        assert.deepEqual(drawn.wireStarts, [{ x: 260, y: wireY }])
        assert.deepEqual(drawn.dots, drawn.wireStarts)
        assert.deepEqual(drawn.rail, [
            { x: 200, y: wireY },
            { x: 120, y: wireY }
        ])
        assert.equal(drawn.connectorTop, wireY - 20)
    }
})

/**
 * Verifies harness names that hold the replacement patterns of a string
 * replacement are drawn as they are stored, and the harness group is
 * inserted once.
 */
test('schematic renderer keeps special characters of harness names', () => {
    const markup = draw(
        SHEET,
        harnessRecords(['LANE$$A', 'LANE$`B'], "BUS$&A$'B")
    )

    assert.deepEqual(
        [...harnessGroup(markup).matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(
            (match) => match[1]
        ),
        ['LANE$$A', 'LANE$`B', "BUS$&amp;A$'B"]
    )
    assert.equal(markup.split('<g class="schematic-harnesses">').length, 2)
    assert.equal(markup.split('<g class="schematic-images">').length, 2)
})
