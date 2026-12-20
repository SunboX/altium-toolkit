// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicTextBaselineNormalizer } from '../src/convergence/AltiumSchematicTextBaselineNormalizer.mjs'
import { SchematicFontMetrics } from '../src/convergence/SchematicFontMetrics.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicSvgRenderer as LegacySchematicSvgRenderer } from '../src/ui/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Streams = SchematicNativeStreamTestFactory
const FREE_TEXT = '4'
const NET_LABEL = '25'
const DESIGNATOR = '34'
const PARAMETER = '41'
// Fonts of the fake sheet with the reach of their text cell above and below
// the baseline in sheet units. A text is drawn one unit smaller than stored.
const FONTS = [
    { name: 'Times New Roman', size: 10, ascent: 8.019, descent: 1.944 },
    { name: 'Arial', size: 8, ascent: 6.335, descent: 1.484 },
    { name: 'arial', size: 12, ascent: 9.955, descent: 2.332 },
    { name: 'Courier New', size: 11, ascent: 8.33, descent: 3 },
    { name: 'Tahoma', size: 9, ascent: 8, descent: 1.656 },
    { name: 'Verdana', size: 11, ascent: 10.05, descent: 2.1 },
    // A font without known measures has those of the default font.
    { name: 'Unlisted Sans', size: 10, ascent: 8.019, descent: 1.944 }
]
// The native editor stores a turned font for a free text that is turned.
const TURNED_FONT_ID = FONTS.length + 1

/**
 * Builds the sheet record of the fake sheet with every font of the list and
 * the first one turned.
 * @returns {string}
 */
function sheetRecord() {
    return (
        '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10' +
        '|SnapGridSize=5|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=10' +
        '|FontIdCount=' +
        TURNED_FONT_ID +
        [...FONTS, { ...FONTS[0], rotation: 90 }]
            .map(
                ({ name, size, rotation = 0 }, index) =>
                    `|Size${index + 1}=${size}|FontName${index + 1}=${name}` +
                    `|Rotation${index + 1}=${rotation}`
            )
            .join('')
    )
}

/**
 * Builds one fake text record.
 * @param {string} recordType Native record type.
 * @param {string} text Shown text.
 * @param {number} x Stored x.
 * @param {number} y Stored y.
 * @param {string} [fields] Further fields.
 * @returns {string}
 */
function textRecord(recordType, text, x, y, fields = '') {
    return (
        '|RECORD=' +
        recordType +
        '|OwnerPartId=-1|Color=8388608|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Text=' +
        text +
        (fields.includes('|FontID=') ? '' : '|FontID=1') +
        fields
    )
}

/**
 * Parses the fake sheet with the given records.
 * @param {string[]} records Records after the sheet.
 * @returns {Record<string, any>} Native renderer document.
 */
function parse(records) {
    return Records.parse(
        Streams.document({
            FileHeader: [Streams.streamHeader, sheetRecord(), ...records]
        })
    ).extensions.altium.native
}

/**
 * Reads where the texts of one rendered schematic are drawn.
 * @param {string} markup SVG markup.
 * @returns {Record<string, { x: number, y: number, anchor: string, turn: number }>} Start of the baseline by text.
 */
function drawnTexts(markup) {
    return Object.fromEntries(
        [...markup.matchAll(/<text ([^>]*)>([^<]*)<\/text>/gu)].map(
            ([, head, text]) => {
                const read = (pattern) => head.match(pattern)?.[1]

                return [
                    text,
                    {
                        x: Number(read(/(?:^| )x="([^"]*)"/u)),
                        y: Number(read(/ y="([^"]*)"/u)),
                        anchor: read(/text-anchor="([^"]*)"/u),
                        turn: Number(read(/rotate\((-?\d+)/u) || 0)
                    }
                ]
            }
        )
    )
}

/**
 * Rounds a coordinate like the markup does.
 * @param {number} value Coordinate.
 * @returns {number}
 */
function rounded(value) {
    return Number(value.toFixed(2))
}

/**
 * Verifies the text cell stands on the stored point in every font: the
 * baseline runs the descent of the font above it, for every kind of text
 * the native editor stores as a single line.
 */
test('convergence renderer stands every text on its stored point', () => {
    for (const [index, font] of FONTS.entries()) {
        const fontId = '|FontID=' + (index + 1)
        const documentModel = parse([
            '|RECORD=1|LibReference=BOX|PartCount=2|OwnerPartId=-1' +
                '|CurrentPartId=1|Location.X=40|Location.Y=40',
            textRecord(FREE_TEXT, 'NOTE', 200, 200, fontId),
            textRecord(NET_LABEL, 'LINE', 200, 180, fontId),
            textRecord(
                DESIGNATOR,
                'BOX1',
                200,
                160,
                '|OwnerIndex=1|Name=Designator' + fontId
            ),
            textRecord(
                PARAMETER,
                'VALUE',
                200,
                140,
                '|OwnerIndex=1|Name=Size' + fontId
            ),
            '|RECORD=15|OwnerPartId=-1|Location.X=200|Location.Y=120' +
                '|XSize=80|YSize=60|Color=128|AreaColor=8454016',
            textRecord('32', 'PAGE', 200, 122, '|OwnerIndex=6' + fontId),
            textRecord('33', 'FILE', 200, 50, '|OwnerIndex=6' + fontId)
        ])
        const { height } = documentModel.schematic.sheet
        const drawn = drawnTexts(SchematicSvgRenderer.render(documentModel))

        for (const [text, y] of [
            ['NOTE', 200],
            ['LINE', 180],
            ['BOX1', 160],
            ['VALUE', 140],
            ['PAGE', 122],
            ['FILE', 50]
        ]) {
            assert.deepEqual(
                [drawn[text].x, drawn[text].y],
                [200, rounded(height - y - font.descent)],
                font.name + ' ' + font.size + ', ' + text
            )
        }
    }
})

/**
 * Verifies a text hangs from its stored point or is centred on it when its
 * justification says so, and that a turned text stands beside the point in
 * the same way: to its left when it reads upwards, to its right when it
 * reads downwards.
 */
test('convergence renderer lays the stored part of a text on its point', () => {
    const [font] = FONTS
    const middle = (font.ascent - font.descent) / 2

    for (const recordType of [FREE_TEXT, NET_LABEL, DESIGNATOR, PARAMETER]) {
        for (const [justification, share] of [
            [0, -font.descent],
            [3, middle],
            [6, font.ascent]
        ]) {
            const documentModel = parse(
                [
                    ['LEVEL', 100],
                    ['UPWARDS', 150],
                    ['HALF_TURNED', 200],
                    ['DOWNWARDS', 250]
                ].map(([text, x], orientation) =>
                    textRecord(
                        recordType,
                        text,
                        x,
                        150,
                        '|Justification=' +
                            justification +
                            '|Orientation=' +
                            orientation +
                            '|FontID=' +
                            (recordType === FREE_TEXT && orientation % 2
                                ? TURNED_FONT_ID
                                : 1)
                    )
                )
            )
            const pointY = documentModel.schematic.sheet.height - 150
            // A text turned by 180 degrees is drawn upright on the opposite
            // side of the point.
            const oppositeShare = {
                0: font.ascent,
                3: middle,
                6: -font.descent
            }

            assert.deepEqual(
                drawnTexts(SchematicSvgRenderer.render(documentModel)),
                {
                    LEVEL: {
                        x: 100,
                        y: rounded(pointY + share),
                        anchor: 'start',
                        turn: 0
                    },
                    UPWARDS: {
                        x: rounded(150 + share),
                        y: pointY,
                        anchor: 'start',
                        turn: -90
                    },
                    HALF_TURNED: {
                        x: 200,
                        y: rounded(pointY + oppositeShare[justification]),
                        anchor: 'end',
                        turn: 0
                    },
                    DOWNWARDS: {
                        x: rounded(250 - share),
                        y: pointY,
                        anchor: 'start',
                        turn: 90
                    }
                },
                'record ' + recordType + ', justification ' + justification
            )
        }
    }
})

/**
 * Cuts the texts with the power ports and notes among them out of a drawing,
 * so neither the frame of the sheet nor the pins matter.
 * @param {string} markup Drawing.
 * @returns {string}
 */
function textLayer(markup) {
    const start = markup.indexOf('<g class="schematic-texts"')
    const end = markup.indexOf('<g class="schematic-junctions"')

    assert.ok(start >= 0 && end > start)

    return markup.slice(start, end)
}

/**
 * Verifies notes keep the place the historical renderer gives them, and so do
 * a power port of a style without a known shape and a mirrored text that
 * names a pin and is laid on the axis of that pin.
 */
test('convergence renderer leaves texts with a place of their own', () => {
    const { schematic } = parse([
        '|RECORD=1|LibReference=BOX|PartCount=2|OwnerPartId=-1' +
            '|CurrentPartId=1|Location.X=60|Location.Y=60',
        '|RECORD=2|OwnerIndex=1|OwnerPartId=1|PinConglomerate=58' +
            '|PinLength=10|Location.X=60|Location.Y=80|Name=IN|Designator=1',
        textRecord('17', 'RAIL', 200, 200, '|Style=3|ShowNetName=T'),
        '|RECORD=28|OwnerPartId=-1|Location.X=250|Location.Y=200' +
            '|Corner.X=350|Corner.Y=240|FontID=1|Text=REMARK'
    ])
    const documentModel = {
        schematic: {
            ...schematic,
            texts: [
                ...schematic.texts,
                {
                    recordType: FREE_TEXT,
                    text: 'IN',
                    x: 55,
                    y: 90,
                    ownerIndex: schematic.pins[0].ownerIndex,
                    fontSize: 10,
                    fontFamily: 'Times New Roman',
                    rotation: 90,
                    isMirrored: true
                }
            ]
        }
    }

    assert.deepEqual(
        schematic.texts.map((text) => text.recordType),
        ['17', '28']
    )
    assert.equal(
        textLayer(SchematicSvgRenderer.render(documentModel)),
        textLayer(LegacySchematicSvgRenderer.render(documentModel))
    )
})

/**
 * Verifies only the drawing changes: the rows of the model keep their stored
 * point, and a moved net label still belongs to its net.
 */
test('text baselines stay out of the model', () => {
    const documentModel = parse([
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608' +
            '|LocationCount=2|X1=100|Y1=180|X2=160|Y2=180',
        textRecord(NET_LABEL, 'LINE', 110, 180)
    ])
    const snapshot = structuredClone(documentModel)
    const markup = SchematicSvgRenderer.render(documentModel)
    const view = AltiumSchematicTextBaselineNormalizer.normalize(documentModel)
    const [label] = view.schematic.texts

    assert.deepEqual(documentModel, snapshot)
    assert.deepEqual([label.x, label.y], [110, 181.944])
    assert.equal(view.schematic.nets[0].labels[0], label)
    assert.equal(view.schematic.lines, documentModel.schematic.lines)
    // The wire and the label are the two drawn elements of the net.
    assert.match(
        markup,
        /&quot;name&quot;:&quot;LINE&quot;,&quot;elementKeys&quot;:\[&quot;schematic-line-0&quot;,&quot;schematic-text-0&quot;\]/u
    )
})

/**
 * Verifies a model is returned as it is when it has no text to move: no
 * schematic, no texts, texts of other records, and texts without a point or
 * a size.
 */
test('text baselines return a model with nothing to move unchanged', () => {
    const text = { recordType: NET_LABEL, text: 'A', x: 4, y: 2, fontSize: 10 }

    for (const documentModel of [
        undefined,
        {},
        { schematic: {} },
        { schematic: { texts: [] } },
        { schematic: { texts: [{ ...text, recordType: '17' }] } },
        { schematic: { texts: [{ ...text, recordType: 'annotation' }] } },
        { schematic: { texts: [{ ...text, recordType: undefined }] } },
        { schematic: { texts: [{ ...text, y: undefined }] } },
        { schematic: { texts: [{ ...text, fontSize: undefined }] } },
        { schematic: { texts: [undefined] } }
    ]) {
        assert.equal(
            AltiumSchematicTextBaselineNormalizer.normalize(documentModel),
            documentModel
        )
    }
})

/**
 * Verifies the measures of a font are found by its name alone, however it is
 * spelled, and that every other name has those of the default font.
 */
test('font metrics name the text cell of every font', () => {
    const { cell } = SchematicFontMetrics

    assert.deepEqual(cell('Arial'), { ascent: 0.905, descent: 0.212 })
    assert.equal(cell(' ARIAL '), cell('Arial'))
    for (const name of [undefined, null, '', 'constructor', 'Unlisted Sans']) {
        assert.equal(cell(name), cell('Times New Roman'))
    }
})
