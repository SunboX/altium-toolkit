// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory
// Fake sheet of 400 by 300 units whose second font differs from the first.
const SHEET =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|UseCustomSheet=T' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=10|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=2|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0|Size2=8|FontName2=Arial|Bold2=T|Rotation2=0'
// The same sheet with a border, and a bordered sheet that names no known
// format. The historical renderer draws the content of the latter one margin
// of 10 units lower.
const BORDERED_SHEET = SHEET.replace('|BorderOn=F', '|BorderOn=T')
const UNKNOWN_SHEET = BORDERED_SHEET.replace(
    '|UseCustomSheet=T',
    '|SheetStyle=18'
)
// Side codes of a sheet entry record.
const RIGHT = 1
const TOP = 2
const BOTTOM = 3

/**
 * Builds one fake sheet symbol record.
 * @param {number} x Left edge.
 * @param {number} y Top edge.
 * @param {number} width Symbol width.
 * @param {number} height Symbol height.
 * @returns {string}
 */
function sheetSymbol(x, y, width, height) {
    return (
        '|RECORD=15|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|XSize=' +
        width +
        '|YSize=' +
        height +
        '|Color=128|AreaColor=8454016|IsSolid=T|SymbolType=Normal'
    )
}

/**
 * Builds one fake sheet entry record. The left side is the default and is
 * left out, as native files do.
 * @param {number} owner Native object number of the owning sheet symbol.
 * @param {string} name Entry name.
 * @param {number} side Side code: 0 left, 1 right, 2 top, 3 bottom.
 * @param {number} distance Distance from the top or left corner in tens.
 * @param {string} [fields] Further fields such as the signal direction.
 * @returns {string}
 */
function sheetEntry(owner, name, side, distance, fields = '') {
    return (
        '|RECORD=16|OwnerIndex=' +
        owner +
        '|OwnerPartId=-1' +
        (side ? '|Side=' + side : '') +
        '|DistanceFromTop=' +
        distance +
        '|Color=128|AreaColor=8454143|TextColor=128|TextStyle=Full|Name=' +
        name +
        '|ArrowKind=Block & Triangle' +
        fields
    )
}

/**
 * Builds one fake wire record.
 * @param {number} x1 Start x.
 * @param {number} y1 Start y.
 * @param {number} x2 End x.
 * @param {number} y2 End y.
 * @returns {string}
 */
function wire(x1, y1, x2, y2) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608' +
        '|LocationCount=2|X1=' +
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
 * Builds one fake net label record.
 * @param {number} x Label x.
 * @param {number} y Label y.
 * @param {string} text Net name.
 * @returns {string}
 */
function netLabel(x, y, text) {
    return (
        '|RECORD=25|OwnerPartId=-1|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Color=128|FontID=1|Text=' +
        text
    )
}

/**
 * Draws one fake schematic whose records follow the sheet in one stream.
 * The sheet is native object zero, so the first record is object one.
 * @param {string[]} records Records after the sheet.
 * @param {string} [sheet] Sheet record.
 * @returns {string} Schematic markup.
 */
function draw(records, sheet = SHEET) {
    return SchematicSvgRenderer.render(
        Records.parse(
            Streams.document({
                FileHeader: [Streams.streamHeader, sheet, ...records]
            })
        ).extensions.altium.native
    )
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
 * Reads the drawn sheet entries of schematic markup in drawing order.
 * @param {string} markup Schematic markup.
 * @returns {{ name: string, points: string, corners: { x: number, y: number }[], label: { x: number, y: number, anchor: string, rotation: number, fontSize: number, fontFamily: string, fontWeight: string, overlined: string[] } | null }[]}
 */
function drawnEntries(markup) {
    const group = markup.match(
        /<g class="schematic-sheet-entries">(.*?)<\/g><g class="schematic-texts">/s
    )[1]
    const pattern =
        /<g class="schematic-sheet-entry">(<polygon class="schematic-sheet-entry-shape"[^>]*>)(?:(<text class="schematic-sheet-entry-label"[^>]*>)(.*?)<\/text>)?<\/g>/gs

    return [...group.matchAll(pattern)].map((match) => {
        const points = attributes(match[1]).points
        const text = match[2] ? attributes(match[2]) : null

        return {
            name: (match[3] || '').replace(/<[^>]+>/g, ''),
            points,
            corners: points.split(' ').map((point) => {
                const [x, y] = point.split(',').map(Number)

                return { x, y }
            }),
            label: text && {
                x: Number(text.x),
                y: Number(text.y),
                anchor: text['text-anchor'],
                rotation: Number(
                    (text.transform || '').match(/rotate\(([^ ]+)/)?.[1] || 0
                ),
                fontSize: Number(text['font-size']),
                fontFamily: text['font-family'],
                fontWeight: text['font-weight'],
                overlined: [
                    ...match[3].matchAll(
                        /<tspan text-decoration="overline">([^<]*)<\/tspan>/g
                    )
                ].map((run) => run[1])
            }
        }
    })
}

/**
 * Lists the drawn body of every sheet entry by its name.
 * @param {string} markup Schematic markup.
 * @returns {Record<string, string>} Polygon points by entry name.
 */
function drawnBodies(markup) {
    return Object.fromEntries(
        drawnEntries(markup).map((entry) => [entry.name, entry.points])
    )
}

/**
 * Reads the drawn sheet symbol boxes of schematic markup.
 * @param {string} markup Schematic markup.
 * @returns {{ left: number, top: number, right: number, bottom: number }[]}
 */
function drawnSymbols(markup) {
    return [
        ...markup.matchAll(/<rect class="schematic-sheet-symbol"[^>]*>/g)
    ].map((match) => {
        const box = attributes(match[0])

        return {
            left: Number(box.x),
            top: Number(box.y),
            right: Number(box.x) + Number(box.width),
            bottom: Number(box.y) + Number(box.height)
        }
    })
}

/**
 * Returns true when one drawn point lies inside a box or on its outline.
 * @param {{ left: number, top: number, right: number, bottom: number }} box Drawn box.
 * @param {{ x: number, y: number }} point Drawn point.
 * @returns {boolean}
 */
function holds(box, point) {
    return (
        point.x >= box.left &&
        point.x <= box.right &&
        point.y >= box.top &&
        point.y <= box.bottom
    )
}

/**
 * Lists the points a drawn name covers at the least: its anchor and a point
 * one unit further along its reading direction.
 * @param {{ x: number, y: number, anchor: string, rotation: number }} label Drawn name.
 * @returns {{ x: number, y: number }[]}
 */
function nameReach(label) {
    const step = label.anchor === 'start' ? 1 : -1

    return [
        { x: label.x, y: label.y },
        label.rotation === -90
            ? { x: label.x, y: label.y - step }
            : { x: label.x + step, y: label.y }
    ]
}

/**
 * Verifies the body of an entry lies inside its sheet symbol with the
 * pointed or blunt end on the outline, as the signal direction asks, on all
 * four sides, and that the first corner is the connection point.
 */
test('schematic renderer draws sheet entry bodies inside their sheet symbol', () => {
    const markup = draw([
        // The symbol spans 100 to 300 across and 50 to 200 down the drawing.
        sheetSymbol(100, 250, 200, 150),
        sheetEntry(1, 'IN_L', 0, 2, '|IOType=2'),
        sheetEntry(1, 'OUT_L', 0, 4, '|IOType=1'),
        sheetEntry(1, 'BOTH_L', 0, 6, '|IOType=3'),
        sheetEntry(1, 'IN_R', RIGHT, 2, '|IOType=2'),
        sheetEntry(1, 'OUT_R', RIGHT, 4, '|IOType=1'),
        sheetEntry(1, 'BOTH_R', RIGHT, 6, '|IOType=3'),
        sheetEntry(1, 'IN_T', TOP, 5, '|IOType=2'),
        sheetEntry(1, 'OUT_T', TOP, 8, '|IOType=1'),
        sheetEntry(1, 'BOTH_T', TOP, 11, '|IOType=3'),
        sheetEntry(1, 'IN_B', BOTTOM, 5, '|IOType=2'),
        sheetEntry(1, 'OUT_B', BOTTOM, 8, '|IOType=1'),
        sheetEntry(1, 'BOTH_B', BOTTOM, 11, '|IOType=3')
    ])

    assert.deepEqual(drawnBodies(markup), {
        // An input is blunt on the outline and points into the symbol.
        IN_L: '100,70 100,66 111,66 115,70 111,74 100,74',
        // An output points out of the symbol with its tip on the outline.
        OUT_L: '100,90 104,86 115,86 115,94 104,94',
        BOTH_L: '100,110 104,106 111,106 115,110 111,114 104,114',
        IN_R: '300,70 300,66 289,66 285,70 289,74 300,74',
        OUT_R: '300,90 296,86 285,86 285,94 296,94',
        BOTH_R: '300,110 296,106 289,106 285,110 289,114 296,114',
        IN_T: '150,50 154,50 154,61 150,65 146,61 146,50',
        OUT_T: '180,50 184,54 184,65 176,65 176,54',
        BOTH_T: '210,50 214,54 214,61 210,65 206,61 206,54',
        IN_B: '150,200 154,200 154,189 150,185 146,189 146,200',
        OUT_B: '180,200 184,196 184,185 176,185 176,196',
        BOTH_B: '210,200 214,196 214,189 210,185 206,189 206,196'
    })

    const [symbol] = drawnSymbols(markup)

    for (const entry of drawnEntries(markup)) {
        assert.ok(
            entry.corners.every((corner) => holds(symbol, corner)),
            entry.name + ' stays inside its sheet symbol'
        )
    }
})

/**
 * Verifies the name of an entry follows behind its body inside the sheet
 * symbol, reads from left to right or from bottom to top, and sits centred
 * on the axis of the entry.
 */
test('schematic renderer draws sheet entry names inside their sheet symbol', () => {
    const markup = draw([
        sheetSymbol(100, 250, 200, 150),
        sheetEntry(1, 'LANE_L', 0, 2, '|IOType=2|TextFontID=1'),
        sheetEntry(1, 'LANE_R', RIGHT, 2, '|IOType=2|TextFontID=1'),
        sheetEntry(1, 'LANE_T', TOP, 5, '|IOType=2|TextFontID=1'),
        sheetEntry(1, 'LANE_B', BOTTOM, 5, '|IOType=2|TextFontID=1')
    ])
    const [symbol] = drawnSymbols(markup)
    const labels = Object.fromEntries(
        drawnEntries(markup).map((entry) => [
            entry.name,
            {
                x: entry.label.x,
                y: entry.label.y,
                anchor: entry.label.anchor,
                rotation: entry.label.rotation
            }
        ])
    )

    // Every name begins 20 units inside the outline; the baseline of the
    // 9 unit font lies 3.24 units off the axis so the text cell is centred.
    assert.deepEqual(labels, {
        LANE_L: { x: 120, y: 73.24, anchor: 'start', rotation: 0 },
        LANE_R: { x: 280, y: 73.24, anchor: 'end', rotation: 0 },
        LANE_T: { x: 153.24, y: 70, anchor: 'end', rotation: -90 },
        LANE_B: { x: 153.24, y: 180, anchor: 'start', rotation: -90 }
    })

    for (const entry of drawnEntries(markup)) {
        assert.ok(
            nameReach(entry.label).every((point) => holds(symbol, point)),
            entry.name + ' extends into its sheet symbol'
        )
    }
})

/**
 * Verifies an entry leaves the wire that ends on it and the net label of
 * that wire uncovered: the wire reaches the outline from outside, and the
 * body and the name of the entry stay inside the symbol.
 */
test('schematic renderer keeps sheet entries clear of their wire and its net label', () => {
    const markup = draw([
        sheetSymbol(100, 250, 200, 150),
        sheetEntry(1, 'LANE_L', 0, 2, '|IOType=2'),
        sheetEntry(1, 'LANE_R', RIGHT, 2, '|IOType=1'),
        sheetEntry(1, 'LANE_T', TOP, 5, '|IOType=3'),
        sheetEntry(1, 'LANE_B', BOTTOM, 5, '|IOType=2'),
        wire(40, 230, 100, 230),
        netLabel(50, 230, 'LANE_L'),
        wire(300, 230, 360, 230),
        netLabel(310, 230, 'LANE_R'),
        wire(150, 250, 150, 290),
        netLabel(155, 270, 'LANE_T'),
        wire(150, 100, 150, 40),
        netLabel(155, 60, 'LANE_B')
    ])
    const [symbol] = drawnSymbols(markup)
    const wires = [...markup.matchAll(/<line [^>]*>/g)]
        .map((match) => attributes(match[0]))
        .map((line) => [
            { x: Number(line.x1), y: Number(line.y1) },
            { x: Number(line.x2), y: Number(line.y2) }
        ])
    const netLabels = [
        ...markup.matchAll(/<text class="schematic-label"[^>]*>/g)
    ].map((match) => attributes(match[0]))
    const entries = drawnEntries(markup)

    assert.equal(wires.length, 4)
    assert.equal(netLabels.length, 4)
    assert.equal(entries.length, 4)

    for (const [index, entry] of entries.entries()) {
        const [connection] = entry.corners
        const ends = wires[index]
        const outside = ends.find((end) => !holds(symbol, end))
        const onOutline = ends.find((end) => end !== outside)

        // The wire touches the entry at the connection point only: its
        // other end lies outside the symbol that holds the whole entry.
        assert.deepEqual(onOutline, connection, entry.name)
        assert.ok(outside, entry.name + ' has a wire from outside')
        assert.ok(
            [...entry.corners, ...nameReach(entry.label)].every((point) =>
                holds(symbol, point)
            ),
            entry.name + ' stays inside its sheet symbol'
        )
        assert.equal(
            holds(symbol, {
                x: Number(netLabels[index].x),
                y: Number(netLabels[index].y)
            }),
            false,
            entry.name + ' leaves its net label outside the symbol'
        )
    }
})

/**
 * Verifies an entry without a signal direction keeps the pointed ends its
 * arrow style names along its own axis, an entry of a signal harness points
 * both ways, and a signal direction overrides the stored style.
 */
test('schematic renderer shapes undirected sheet entries by their arrow style', () => {
    const markup = draw([
        sheetSymbol(100, 250, 200, 150),
        sheetEntry(1, 'NONE_L', 0, 2),
        sheetEntry(1, 'FIRST_L', 0, 4, '|Style=1'),
        sheetEntry(1, 'SECOND_L', 0, 6, '|Style=2'),
        sheetEntry(1, 'BOTH_L', 0, 8, '|Style=3'),
        sheetEntry(1, 'FIRST_R', RIGHT, 4, '|Style=1'),
        sheetEntry(1, 'SECOND_R', RIGHT, 6, '|Style=2'),
        sheetEntry(1, 'NONE_T', TOP, 3, '|Style=4'),
        sheetEntry(1, 'FIRST_T', TOP, 6, '|Style=5'),
        sheetEntry(1, 'SECOND_T', TOP, 9, '|Style=6'),
        sheetEntry(1, 'BOTH_T', TOP, 12, '|Style=7'),
        sheetEntry(1, 'FIRST_B', BOTTOM, 6, '|Style=5'),
        sheetEntry(1, 'SECOND_B', BOTTOM, 9, '|Style=6'),
        sheetEntry(1, 'PACK_R', RIGHT, 8, '|HarnessType=PACK'),
        sheetEntry(1, 'OUT_R', RIGHT, 10, '|IOType=1|Style=1')
    ])

    assert.deepEqual(drawnBodies(markup), {
        NONE_L: '100,70 100,66 115,66 115,74 100,74',
        // The first end is the left one, which lies on the left outline.
        FIRST_L: '100,90 104,86 115,86 115,94 104,94',
        SECOND_L: '100,110 100,106 111,106 115,110 111,114 100,114',
        BOTH_L: '100,130 104,126 111,126 115,130 111,134 104,134',
        // On the right side the left end lies inside the symbol.
        FIRST_R: '300,90 300,86 289,86 285,90 289,94 300,94',
        SECOND_R: '300,110 296,106 285,106 285,114 296,114',
        NONE_T: '130,50 134,50 134,65 126,65 126,50',
        // The first end is the top one, which lies on the top outline.
        FIRST_T: '160,50 164,54 164,65 156,65 156,54',
        SECOND_T: '190,50 194,50 194,61 190,65 186,61 186,50',
        BOTH_T: '220,50 224,54 224,61 220,65 216,61 216,54',
        FIRST_B: '160,200 164,200 164,189 160,185 156,189 156,200',
        SECOND_B: '190,200 194,196 194,185 186,185 186,196',
        PACK_R: '300,130 296,126 289,126 285,130 289,134 296,134',
        OUT_R: '300,150 296,146 285,146 285,154 296,154'
    })
})

/**
 * Lists the font of every drawn sheet entry name.
 * @param {string} markup Schematic markup.
 * @returns {[string, number, string, string, number][]} Name, font size, family, weight and baseline position per entry.
 */
function drawnFonts(markup) {
    return drawnEntries(markup).map((entry) => [
        entry.name,
        entry.label.fontSize,
        entry.label.fontFamily,
        entry.label.fontWeight,
        entry.label.y
    ])
}

/**
 * Verifies a name is drawn in the font its record names, one unit smaller
 * as every viewer text, and in the first font of the sheet when the record
 * names none or an unknown one. Entries with the same name on different
 * sheet symbols keep their own font.
 */
test('schematic renderer draws sheet entry names in the font of their record', () => {
    const records = [
        sheetSymbol(40, 250, 100, 150),
        sheetEntry(1, 'LANE_A', 0, 2, '|IOType=2|TextFontID=2'),
        sheetEntry(1, 'LANE_B', 0, 4, '|IOType=2|TextFontID=1'),
        sheetEntry(1, 'LANE_C', 0, 6, '|IOType=2'),
        sheetEntry(1, 'LANE_D', 0, 8, '|IOType=2|TextFontID=7'),
        sheetSymbol(200, 250, 100, 150),
        sheetEntry(6, 'LANE_A', 0, 2, '|IOType=2|TextFontID=1'),
        sheetEntry(6, 'LANE_B', 0, 4, '|IOType=2|TextFontID=2')
    ]
    const expected = [
        // The baseline follows the font size: 7 * 0.36 below the axis.
        ['LANE_A', 7, 'Arial', '700', 72.52],
        ['LANE_B', 9, 'Times New Roman', '400', 93.24],
        ['LANE_C', 9, 'Times New Roman', '400', 113.24],
        ['LANE_D', 9, 'Times New Roman', '400', 133.24],
        ['LANE_A', 9, 'Times New Roman', '400', 73.24],
        ['LANE_B', 7, 'Arial', '700', 92.52]
    ]

    assert.deepEqual(drawnFonts(draw(records)), expected)
    // Native field names are not case sensitive.
    assert.deepEqual(
        drawnFonts(draw(records.map(Records.upperCased))),
        expected
    )
})

/**
 * Verifies the font of a name is found in a schematic that is not stored
 * as a compound document, whose sheet entries the historical parser places.
 */
test('schematic renderer finds sheet entry fonts in record text', () => {
    const markup = SchematicSvgRenderer.render(
        Records.parse(
            '|HEADER=Schematic Document' +
                SHEET +
                [
                    // The historical parser finds the sheet symbol by its
                    // record index, which follows the sheet as record one.
                    sheetSymbol(40, 250, 100, 150),
                    sheetEntry(1, 'LANE_A', 0, 2, '|IOType=2|TextFontID=2'),
                    sheetEntry(1, 'LANE_B', 0, 4, '|IOType=2|TextFontID=1')
                ].join('')
        ).extensions.altium.native
    )

    assert.deepEqual(drawnFonts(markup), [
        ['LANE_A', 7, 'Arial', '700', 72.52],
        ['LANE_B', 9, 'Times New Roman', '400', 93.24]
    ])
})

/**
 * Verifies a backslash in front of a name negates the whole name, a
 * backslash behind a character negates that character, and neither is
 * drawn as text.
 */
test('schematic renderer overlines negated sheet entry names', () => {
    const entries = drawnEntries(
        draw([
            sheetSymbol(100, 250, 200, 150),
            sheetEntry(1, '\\HOLD', 0, 2, '|IOType=2'),
            sheetEntry(1, 'R\\D\\Y', 0, 4, '|IOType=2'),
            sheetEntry(1, 'PLAIN', 0, 6, '|IOType=2')
        ])
    )

    assert.deepEqual(
        entries.map((entry) => [entry.name, entry.label.overlined]),
        [
            ['HOLD', ['HOLD']],
            ['RDY', ['RD']],
            ['PLAIN', []]
        ]
    )
})

/**
 * Verifies a name that holds replacement patterns is drawn as it is stored.
 */
test('schematic renderer keeps special characters of sheet entry names', () => {
    const entries = drawnEntries(
        draw([
            sheetSymbol(100, 250, 200, 150),
            sheetEntry(1, 'A$&B$1', 0, 2, '|IOType=2'),
            sheetEntry(1, 'C<D', 0, 4, '|IOType=2')
        ])
    )

    assert.deepEqual(
        entries.map((entry) => entry.name),
        ['A$&amp;B$1', 'C&lt;D']
    )
})

/**
 * Verifies sheet entries follow their sheet symbol and their wire on a
 * bordered sheet, and on a bordered sheet of unknown size, whose content the
 * historical renderer draws one margin lower.
 */
test('schematic renderer projects sheet entries like the rest of a bordered sheet', () => {
    const records = [
        sheetSymbol(100, 250, 200, 150),
        sheetEntry(1, 'LANE_L', 0, 2, '|IOType=2'),
        sheetEntry(1, 'LANE_B', BOTTOM, 5, '|IOType=1'),
        wire(40, 230, 100, 230)
    ]
    const [plainSymbol] = drawnSymbols(draw(records))

    for (const [sheet, shift] of [
        [BORDERED_SHEET, 0],
        [UNKNOWN_SHEET, 10]
    ]) {
        const bordered = draw(records, sheet)
        const [symbol] = drawnSymbols(bordered)
        const [left, bottom] = drawnEntries(bordered)
        const line = attributes(bordered.match(/<line [^>]*>/)[0])

        assert.equal(symbol.top, plainSymbol.top + shift)
        assert.deepEqual(left.corners[0], {
            x: symbol.left,
            y: symbol.top + 20
        })
        assert.deepEqual(left.corners[0], {
            x: Number(line.x2),
            y: Number(line.y2)
        })
        assert.deepEqual(bottom.corners[0], {
            x: symbol.left + 50,
            y: symbol.bottom
        })
        assert.ok(
            [...left.corners, ...bottom.corners].every((corner) =>
                holds(symbol, corner)
            )
        )
    }
})

/**
 * Verifies a model that was not parsed from records draws its sheet entries
 * in the first font of the sheet, skips entries without a position, and
 * draws every entry of a sheet with very many entries.
 */
test('schematic renderer draws sheet entries of a hand-built model', () => {
    const sheetEntries = Array.from({ length: 600 }, (unused, index) => ({
        name: 'LANE_' + index,
        side: 'left',
        direction: 'input',
        style: 0,
        x: 100,
        y: 9000 - index * 10
    }))
    const markup = SchematicSvgRenderer.render({
        fileName: 'hand-built.SchDoc',
        schematic: {
            sheet: { width: 400, height: 10000 },
            sheetSymbols: [
                {
                    x: 100,
                    y: 9100,
                    width: 200,
                    height: 8000,
                    isSolid: true
                }
            ],
            sheetEntries: [
                ...sheetEntries,
                { name: 'LOST', side: 'left', direction: 'input' },
                // A missing number reads as null after a JSON round trip.
                {
                    name: 'VOID',
                    side: 'left',
                    direction: 'input',
                    x: null,
                    y: null
                },
                {
                    name: 'HALF',
                    side: 'left',
                    direction: 'input',
                    x: 100,
                    y: null
                }
            ]
        }
    })
    const entries = drawnEntries(markup)

    assert.equal(entries.length, 600)
    assert.equal(entries.at(-1).name, 'LANE_599')
    assert.equal(
        entries[0].points,
        '100,1000 100,996 111,996 115,1000 111,1004 100,1004'
    )
    assert.deepEqual(
        [entries[0].label.fontSize, entries[0].label.fontFamily],
        [9, 'Times New Roman']
    )
})
