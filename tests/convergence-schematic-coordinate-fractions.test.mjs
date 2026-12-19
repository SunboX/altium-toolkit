// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../src/convergence/Parser.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { AsciiRecordParser } from '../src/core/altium/AsciiRecordParser.mjs'
import { OleCompoundDocument } from '../src/core/ole/OleCompoundDocument.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { ScatteredOleTestFactory } from './core/ScatteredOleTestFactory.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory

/**
 * Writes one number the way a native record splits it: the whole units in
 * the named field and the hundred-thousandths in its companion, both with
 * the sign of the number, and neither when it is zero.
 * @param {string} name Field name.
 * @param {number} value Number with at most five decimals.
 * @returns {string} Record text of the fields.
 */
function split(name, value) {
    const count = Math.round(value * 100000)
    const whole = Math.trunc(count / 100000)
    const fraction = count % 100000

    return (
        (whole ? `|${name}=${whole}` : '') +
        (fraction ? `|${name}_Frac=${fraction}` : '')
    )
}

/**
 * Writes every field name of one record in capital letters.
 * @param {string} record Record text.
 * @returns {string}
 */
function capitalNames(record) {
    return record.replace(
        /\|([^=|]+)=/gu,
        (_, name) => `|${name.toUpperCase()}=`
    )
}

/**
 * Builds one fake sheet symbol record of 60 units height.
 * @param {number} x Left edge.
 * @param {number} y Top edge.
 * @param {number} width Symbol width.
 * @returns {string}
 */
function sheetSymbol(x, y, width) {
    return (
        '|RECORD=15|IndexInSheet=1|OwnerPartId=-1' +
        split('Location.X', x) +
        split('Location.Y', y) +
        split('XSize', width) +
        '|YSize=60|Color=128|AreaColor=8454016|IsSolid=T|UniqueID=BOXA' +
        '|SymbolType=Normal'
    )
}

/**
 * Builds one fake sheet entry record on the right side of its symbol. Its
 * distance from the top edge counts tens of units and, in a companion with
 * a suffix of its own, hundred-thousandths of a unit.
 * @param {number} owner Owner index of the entry.
 * @param {string} name Entry name.
 * @param {number} tens Whole tens of units below the top edge.
 * @param {number} rest Hundred-thousandths of a unit on top of the tens.
 * @returns {string}
 */
function sheetEntry(owner, name, tens, rest) {
    return (
        `|RECORD=16|OwnerIndex=${owner}|OwnerPartId=-1|Side=1` +
        `|DistanceFromTop=${tens}|DistanceFromTop_Frac1=${rest}` +
        '|Color=128|AreaColor=8454143|TextColor=128|TextFontID=1' +
        `|TextStyle=Full|Name=${name}|IOType=1|ArrowKind=Block & Triangle`
    )
}

/**
 * Builds one fake wire record through the given points.
 * @param {...[number, number]} points Wire vertices.
 * @returns {string}
 */
function wire(...points) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608' +
        `|LocationCount=${points.length}` +
        points
            .map(
                ([x, y], index) =>
                    split(`X${index + 1}`, x) + split(`Y${index + 1}`, y)
            )
            .join('')
    )
}

/**
 * Builds one fake pin record of the part with the given object number.
 * @param {number} owner Object number of the part.
 * @param {string} designator Pin designator.
 * @param {number} direction Quarter turns of the pin, counted from pointing right.
 * @param {number} x Pin x position.
 * @param {number} y Pin y position.
 * @param {number} length Pin length.
 * @returns {string}
 */
function pin(owner, designator, direction, x, y, length) {
    return (
        `|RECORD=2|OwnerIndex=${owner}|OwnerPartId=1` +
        `|PinConglomerate=${56 + direction}` +
        split('PinLength', length) +
        split('Location.X', x) +
        split('Location.Y', y) +
        `|Name=SIG_${designator}|Designator=${designator}`
    )
}

/**
 * Builds one fake part record.
 * @param {string} label Fake library reference suffix.
 * @param {number} x Part x position.
 * @param {number} y Part y position.
 * @returns {string}
 */
function part(label, x, y) {
    return (
        `|RECORD=1|LibReference=BOX_${label}|PartCount=2|DisplayModeCount=1` +
        '|OwnerPartId=-1' +
        split('Location.X', x) +
        split('Location.Y', y) +
        `|CurrentPartId=1|UniqueID=UID${label}`
    )
}

/**
 * Builds one fake power port record.
 * @param {string} name Net name.
 * @param {number} x Port x position.
 * @param {number} y Port y position.
 * @returns {string}
 */
function powerPort(name, x, y) {
    return (
        '|RECORD=17|OwnerPartId=-1|Style=2|ShowNetName=T' +
        split('Location.X', x) +
        split('Location.Y', y) +
        `|Orientation=1|Color=128|FontID=1|Text=${name}`
    )
}

/**
 * Parses one fake schematic through the canonical parser.
 * @param {string} fileName Fake file name.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>} Canonical document with its native model.
 */
function parseDocument(fileName, data) {
    return Parser.parse(
        { fileName, data },
        { extensions: ['altium.native-model'] }
    )
}

/**
 * Parses one fake schematic and returns its native schematic model.
 * @param {string} fileName Fake file name.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>} Native schematic model.
 */
function parseSchematic(fileName, data) {
    return parseDocument(fileName, data).extensions.altium.native.schematic
}

/**
 * Frames records into the bytes of one native stream.
 * @param {string[]} records Record texts.
 * @returns {Uint8Array}
 */
function framed(records) {
    return OleCompoundDocument.fromArrayBuffer(
        Streams.document({ FileHeader: records })
    ).getStream('FileHeader')
}

/**
 * Lists the segments of every line of one schematic.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {number[][]} Start and end point per line.
 */
function segments(schematic) {
    return schematic.lines.map((line) => [line.x1, line.y1, line.x2, line.y2])
}

/**
 * Lists the elements of a canonical model by their type.
 * @param {Record<string, any>[]} model Canonical model.
 * @returns {Record<string, Record<string, any>[]>}
 */
function elementsByType(model) {
    const byType = {}
    for (const element of model) {
        byType[element.type] ||= []
        byType[element.type].push(element)
    }

    return byType
}

/**
 * Asserts two numbers are the same point of a sheet. A coordinate that the
 * model derives by a sum may miss its decimal number by the rounding of
 * that sum, which is far below the resolution of a document.
 * @param {number} actual Model number.
 * @param {number} expected Number the document states.
 * @returns {void}
 */
function assertNear(actual, expected) {
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `${actual} is not ${expected}`
    )
}

/**
 * Fake sheet whose symbol, entry and wire lie off the grid of whole units.
 * The entry ends at the right edge of its symbol, 39.37008 units below its
 * top edge, and the wire starts at that point.
 */
const ENTRY_RECORDS = [
    Streams.streamHeader,
    Streams.sheetRecord,
    sheetSymbol(250.35, 285.43307, 19.685),
    sheetEntry(1, 'LANE_A', 3, 937008),
    wire([270.035, 246.06299], [330, 246.06299])
]

/**
 * Fake sheet with one object of every kind that carries numbers, each off
 * the grid of whole units.
 */
const GEOMETRY_RECORDS = [
    Streams.streamHeader,
    '|RECORD=31' +
        split('CustomX', 400.5) +
        split('CustomY', 300.25) +
        split('VisibleGridSize', 3.93701) +
        split('SnapGridSize', 1.9685) +
        '|UseCustomSheet=T|BorderOn=F|TitleBlockOn=F' +
        split('CustomMarginWidth', 7.874) +
        '|CustomXZones=6|CustomYZones=4|FontIdCount=1|Size1=10' +
        '|FontName1=Times New Roman|Bold1=F|Rotation1=0',
    part('A', 180.25, 120.5),
    pin(2, '1', 2, 150.3, 120.5, 30.6),
    wire([119.7, 120.5], [80.75, 120.5], [80.75, 90.125]),
    '|RECORD=29|OwnerPartId=-1' +
        split('Location.X', 80.75) +
        split('Location.Y', 120.5) +
        '|Color=128',
    '|RECORD=25|OwnerPartId=-1' +
        split('Location.X', 100.5) +
        split('Location.Y', 120.5) +
        '|Color=128|FontID=1|Text=RAIL_A',
    powerPort('RAIL_A', 80.75, 90.125),
    '|RECORD=14|OwnerPartId=-1' +
        split('Location.X', 200.5) +
        split('Location.Y', 50.25) +
        split('Corner.X', 240.75) +
        split('Corner.Y', 80.5) +
        '|LineWidth=1|Color=128|AreaColor=11599871|IsSolid=T',
    '|RECORD=12|OwnerPartId=-1' +
        split('Location.X', 260.5) +
        split('Location.Y', 60.25) +
        split('Radius', 0.5) +
        '|LineWidth=1|StartAngle=0|EndAngle=90|Color=128',
    '|RECORD=8|OwnerPartId=-1' +
        split('Location.X', 280.5) +
        split('Location.Y', 60.25) +
        split('Radius', 5.5) +
        split('SecondaryRadius', 0.00005) +
        '|LineWidth=1|Color=128|AreaColor=11599871|IsSolid=T',
    '|RECORD=13|OwnerPartId=-1' +
        split('Location.X', 300.5) +
        split('Location.Y', 60.25) +
        split('Corner.X', 320.75) +
        split('Corner.Y', 70.5) +
        '|LineWidth=1|Color=128',
    '|RECORD=7|OwnerPartId=-1|LineWidth=1|Color=128|AreaColor=11599871' +
        '|IsSolid=T|LocationCount=3' +
        split('X1', 330.5) +
        split('Y1', 60.25) +
        split('X2', 340.5) +
        split('Y2', 60.25) +
        split('X3', 335.5) +
        split('Y3', 70.75),
    '|RECORD=28|OwnerPartId=-1' +
        split('Location.X', 200.5) +
        split('Location.Y', 150.25) +
        split('Corner.X', 260.75) +
        split('Corner.Y', 180.5) +
        split('TextMargin', 0.5) +
        '|Color=128|AreaColor=16777215|FontID=1|IsSolid=T|Alignment=1' +
        '|WordWrap=T|Text=NOTE_A',
    '|RECORD=18|OwnerPartId=-1|Style=3|IOType=2|Alignment=1' +
        split('Width', 40.75) +
        split('Location.X', 20.25) +
        split('Location.Y', 200.5) +
        '|Color=128|AreaColor=8454143|TextColor=128|Name=GATE_A|Height=10',
    wire([61, 200.5], [90.5, 200.5]),
    '|RECORD=4|OwnerPartId=-1' +
        split('Location.X', 10.5) +
        split('Location.Y', -0.2) +
        '|Color=1|FontID=1|Text=NOTE_B'
]

/**
 * Verifies the decimals of a sheet symbol and of a wire reach the model, so
 * the entry ends where its wire starts and belongs to the net of that wire.
 */
test('canonical parser places an off-grid sheet entry on the end of its wire', () => {
    const document = parseDocument(
        'off-grid-entry.SchDoc',
        Streams.document({ FileHeader: ENTRY_RECORDS })
    )
    const schematic = document.extensions.altium.native.schematic
    const [symbol] = schematic.sheetSymbols
    const [entry] = schematic.sheetEntries
    const drawn = elementsByType(document.model)

    assert.deepEqual(
        [symbol.x, symbol.y, symbol.width, symbol.height],
        [250.35, 285.43307, 19.685, 60]
    )
    assert.deepEqual(segments(schematic), [
        [270.035, 246.06299, 330, 246.06299]
    ])
    assert.equal(entry.side, 'right')
    assertNear(entry.x, 270.035)
    assertNear(entry.y, 246.06299)
    assert.deepEqual(
        schematic.nets.map((net) =>
            net.sheetEntries.map((netEntry) => netEntry.name)
        ),
        [['LANE_A']]
    )

    // The canonical model draws the same points; its y axis runs down
    // from the top edge of the sheet.
    assertNear(drawn.schematic_sheet_symbol[0].center.x, 250.35 + 19.685 / 2)
    assert.equal(drawn.schematic_sheet_symbol[0].width, 19.685)
    assertNear(drawn.schematic_port[0].center.x, 270.035)
    assertNear(
        drawn.schematic_port[0].center.y,
        drawn.schematic_trace[0].edges[0].from.y
    )
    assert.equal(drawn.schematic_trace[0].edges[0].from.x, 270.035)
})

/**
 * Verifies fraction companions are read whatever the spelling of the field
 * names, which a document may write in capital letters throughout.
 */
test('canonical parser reads fraction companions whose names are written in capital letters', () => {
    /**
     * Collects the geometry and connectivity of one schematic.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {string} Comparable text.
     */
    const geometry = (schematic) =>
        JSON.stringify(
            [
                'sheet',
                'sheetSymbols',
                'sheetEntries',
                'lines',
                'pins',
                'junctions',
                'rectangles',
                'arcs',
                'ellipses',
                'polygons',
                'textFrames',
                'ports',
                'nets'
            ].map((key) => schematic[key])
        )

    for (const [name, records] of [
        ['capital-entry.SchDoc', ENTRY_RECORDS],
        ['capital-geometry.SchDoc', GEOMETRY_RECORDS]
    ]) {
        const capital = records.map(capitalNames)

        assert.match(capital.join(''), /\|[A-Z0-9.]+_FRAC=/u)
        assert.doesNotMatch(capital.join(''), /_Frac/u)
        assert.equal(
            geometry(
                parseSchematic(name, Streams.document({ FileHeader: capital }))
            ),
            geometry(
                parseSchematic(name, Streams.document({ FileHeader: records }))
            )
        )
    }

    const entries = parseSchematic(
        'capital-entry.SchDoc',
        Streams.document({ FileHeader: ENTRY_RECORDS.map(capitalNames) })
    )
    const shapes = parseSchematic(
        'capital-geometry.SchDoc',
        Streams.document({ FileHeader: GEOMETRY_RECORDS.map(capitalNames) })
    )

    assert.equal(entries.sheetSymbols[0].y, 285.43307)
    assert.deepEqual(segments(entries), [[270.035, 246.06299, 330, 246.06299]])
    assert.deepEqual(
        entries.nets.map((net) => net.sheetEntries.map((entry) => entry.name)),
        [['LANE_A']]
    )
    assert.equal(shapes.pins[0].length, 30.6)
    assert.equal(shapes.arcs[0].radius, 0.5)
    assert.equal(shapes.sheet.sourceHeight, 300.25)
})

/**
 * Verifies every kind of object reads the numbers of its record with their
 * decimals: positions, sizes, radii, vertices, lengths, margins and the
 * sheet itself, including numbers below one unit and below zero, whose
 * whole field a record leaves out.
 */
test('canonical parser reads the decimals of every kind of schematic geometry', () => {
    const schematic = parseSchematic(
        'off-grid-geometry.SchDoc',
        Streams.document({ FileHeader: GEOMETRY_RECORDS })
    )
    /**
     * Picks numbers of one model object.
     * @param {Record<string, any>} item Model object.
     * @param {...string} keys Property names.
     * @returns {unknown[]}
     */
    const pick = (item, ...keys) => keys.map((key) => item[key])

    assert.deepEqual(
        pick(
            schematic.sheet,
            'sourceWidth',
            'sourceHeight',
            'visibleGrid',
            'snapGrid',
            'marginWidth'
        ),
        [400.5, 300.25, 3.93701, 1.9685, 7.874]
    )
    assert.deepEqual(pick(schematic.components[0], 'x', 'y'), [180.25, 120.5])
    assert.deepEqual(
        pick(schematic.pins[0], 'x', 'y', 'length', 'orientation'),
        [150.3, 120.5, 30.6, 'left']
    )
    assert.deepEqual(
        segments(schematic).filter((_, index) =>
            ['27'].includes(schematic.lines[index].recordType)
        ),
        [
            [119.7, 120.5, 80.75, 120.5],
            [80.75, 120.5, 80.75, 90.125],
            [61, 200.5, 90.5, 200.5]
        ]
    )
    assert.deepEqual(pick(schematic.junctions[0], 'x', 'y'), [80.75, 120.5])
    assert.deepEqual(
        schematic.texts
            .filter((text) => ['25', '17', '4'].includes(text.recordType))
            .map((text) => pick(text, 'text', 'x', 'y')),
        [
            ['RAIL_A', 100.5, 120.5],
            ['RAIL_A', 80.75, 90.125],
            ['NOTE_B', 10.5, -0.2]
        ]
    )
    assert.deepEqual(
        pick(schematic.rectangles[0], 'x', 'y', 'width', 'height'),
        [200.5, 50.25, 40.25, 30.25]
    )
    assert.deepEqual(
        pick(schematic.arcs[0], 'x', 'y', 'radius'),
        [260.5, 60.25, 0.5]
    )
    assert.deepEqual(
        pick(schematic.ellipses[0], 'x', 'y', 'radiusX', 'radiusY'),
        [280.5, 60.25, 5.5, 0.00005]
    )
    assert.deepEqual(
        segments(schematic).find(
            (_, index) => schematic.lines[index].recordType === '13'
        ),
        [300.5, 60.25, 320.75, 70.5]
    )
    assert.deepEqual(schematic.polygons[0].points, [
        { x: 330.5, y: 60.25 },
        { x: 340.5, y: 60.25 },
        { x: 335.5, y: 70.75 }
    ])
    assert.deepEqual(
        pick(
            schematic.textFrames[0],
            'x',
            'y',
            'cornerX',
            'cornerY',
            'textMargin'
        ),
        [200.5, 150.25, 260.75, 180.5, 0.5]
    )
    assert.deepEqual(pick(schematic.ports[0], 'x', 'y', 'width', 'direction'), [
        20.25,
        200.5,
        40.75,
        'right'
    ])
})

/**
 * Verifies points that coincide in a document coincide in the model: the
 * pin, the label, the power port, the junction and the port lie on their
 * wires and join their nets. The end of the pin is a difference of two
 * numbers of its record, and that difference is not the decimal number the
 * wire states, so the comparison of points has to carry the rounding.
 */
test('canonical parser joins points that a document states and points that the model derives', () => {
    const schematic = parseSchematic(
        'off-grid-nets.SchDoc',
        Streams.document({ FileHeader: GEOMETRY_RECORDS })
    )
    const nets = schematic.nets.map((net) => ({
        name: net.name,
        pins: net.pins.map((netPin) => netPin.designator),
        labels: net.labels.map((label) => label.text),
        powerPorts: net.powerPorts.map((port) => port.text),
        junctions: net.junctions.length,
        ports: net.ports.map((port) => port.name)
    }))

    assert.notEqual(150.3 - 30.6, 119.7)
    assert.deepEqual(
        nets.find((net) => net.name === 'RAIL_A'),
        {
            name: 'RAIL_A',
            pins: ['1'],
            labels: ['RAIL_A'],
            powerPorts: ['RAIL_A'],
            junctions: 1,
            ports: []
        }
    )
    assert.deepEqual(
        nets.filter((net) => net.ports.length).map((net) => net.ports),
        [['GATE_A']]
    )
    assert.deepEqual(
        schematic.connectivityQa.findings.filter((finding) =>
            /unconnected-pin|dangling-label|orphan-port|ambiguous-junction/u.test(
                finding.code
            )
        ),
        []
    )
})

/**
 * Verifies the canonical model and the drawing show off-grid geometry at
 * the place the document states.
 */
test('canonical parser carries off-grid geometry into the canonical model and the drawing', () => {
    const document = parseDocument(
        'off-grid-drawing.SchDoc',
        Streams.document({ FileHeader: GEOMETRY_RECORDS })
    )
    const native = document.extensions.altium.native
    const drawn = elementsByType(document.model)
    const markup = SchematicSvgRenderer.render(native)
    // The canonical model and the drawing count y down from the top edge.
    const top = native.schematic.sheet.height

    assert.deepEqual(drawn.schematic_trace[0].edges, [
        { from: { x: 119.7, y: top - 120.5 }, to: { x: 80.75, y: top - 120.5 } }
    ])
    assert.deepEqual(drawn.schematic_trace[1].edges, [
        {
            from: { x: 80.75, y: top - 120.5 },
            to: { x: 80.75, y: top - 90.125 }
        }
    ])
    assert.deepEqual(
        drawn.schematic_rect
            .map((rectangle) => [
                rectangle.center.x,
                rectangle.width,
                rectangle.height
            ])
            .sort(),
        [
            [220.625, 40.25, 30.25],
            [230.625, 60.25, 30.25]
        ]
    )
    assert.deepEqual(
        [drawn.schematic_arc[0].center.x, drawn.schematic_arc[0].radius],
        [260.5, 0.5]
    )
    assert.deepEqual(
        drawn.schematic_port.map((port) => port.center.x),
        [150.3]
    )

    assert.match(markup, /<line x1="119\.70" y1="[^"]+" x2="80\.75" /u)
    assert.match(markup, /<line x1="80\.75" y1="[^"]+" x2="80\.75" /u)
    assert.match(
        markup,
        /<rect class="schematic-rectangle" x="200\.50" y="[^"]+" width="40\.25" height="30\.25"/u
    )
    assert.match(markup, /<ellipse [^>]*cx="280\.50" [^>]*rx="5\.50"/u)
    assert.match(markup, /<circle [^>]*cx="80\.75" /u)
})

/**
 * Verifies a wire end shorter than one unit stays what its record states.
 * Read without its decimals it would have no length, look like a wire that
 * lost a coordinate, and be drawn on to the next pin end, across the part
 * and into the other net.
 */
test('canonical parser keeps a wire end shorter than one unit as its record states it', () => {
    const document = parseDocument(
        'short-wire-end.SchDoc',
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Streams.sheetRecord,
                part('B', 90.5512, 160.28544),
                pin(2, '1', 1, 90.5512, 166.53544, 10),
                pin(2, '2', 3, 90.5512, 154.03544, 10),
                wire(
                    [110.23622, 176.53544],
                    [90.5512, 176.53544],
                    [90.5512, 176.53542]
                ),
                powerPort('RAIL_A', 90.5512, 176.53544),
                wire([90.5512, 144.03544], [60.5, 144.03544]),
                powerPort('RAIL_B', 60.5, 144.03544)
            ]
        })
    )
    const schematic = document.extensions.altium.native.schematic

    assert.deepEqual(segments(schematic), [
        [110.23622, 176.53544, 90.5512, 176.53544],
        [90.5512, 176.53544, 90.5512, 176.53542],
        [90.5512, 144.03544, 60.5, 144.03544]
    ])
    assert.deepEqual(
        schematic.nets
            .map((net) => [
                net.name,
                net.pins.map((netPin) => netPin.designator)
            ])
            .sort(),
        [
            ['RAIL_A', ['1']],
            ['RAIL_B', ['2']]
        ]
    )
    assert.deepEqual(
        document.diagnostics.filter(
            (diagnostic) => diagnostic.severity !== 'info'
        ),
        []
    )
})

/**
 * Verifies the sidecars that describe the document itself still describe
 * it: an ownership row holds the fields of its record as the record writes
 * them, whole field and companion apart, and the stream inventory holds the
 * checksums of the streams of the document.
 */
test('canonical parser keeps the fields and checksums of the document in its sidecars', () => {
    const stream = framed(ENTRY_RECORDS)

    for (const [name, buffer] of [
        ['sidecars-a.SchDoc', Streams.document({ FileHeader: ENTRY_RECORDS })],
        [
            'sidecars-b.SchDoc',
            ScatteredOleTestFactory.write([
                ['FileHeader', stream],
                ['Storage', new Uint8Array(40)]
            ])
        ]
    ]) {
        const schematic = parseSchematic(name, buffer)

        assert.deepEqual(
            schematic.ownership.records.map((row) => ({ ...row.fields })),
            ENTRY_RECORDS.map((record) => ({
                ...AsciiRecordParser.parseRecord(record).fields
            }))
        )
        assert.equal(
            schematic.ownership.records[2].fields['Location.X_Frac'],
            '35000'
        )
        assert.deepEqual(
            schematic.nativeStreams,
            AltiumParser.parseArrayBufferToRendererModel(name, buffer).schematic
                .nativeStreams
        )
        assertNear(schematic.sheetEntries[0].x, 270.035)
    }
})

/**
 * Verifies companions are read wherever a container keeps records: in a
 * short stream inside the small sectors of the root stream, in a long
 * stream whose sectors lie scattered over the file, and in a stream that
 * continues the records of the document.
 */
test('canonical parser reads fraction companions from every stream of a scattered container', () => {
    const filler = Array.from({ length: 60 }, (_, index) =>
        wire([10 + index, 10.5], [10 + index, 20.25])
    )
    const continued = wire([30.125, 280.5], [90.375, 280.5])
    const long = framed([...ENTRY_RECORDS, ...filler])
    const buffer = ScatteredOleTestFactory.write([
        ['FileHeader', long],
        ['Storage', new Uint8Array(40)],
        ['Additional', framed([continued])]
    ])
    const schematic = parseSchematic('scattered-streams.SchDoc', buffer)
    const lines = segments(schematic)

    // The record stream fills whole sectors, the continuation small ones.
    assert.ok(long.length >= 4096)
    assert.equal(lines.length, 62)
    assert.deepEqual(lines[0], [270.035, 246.06299, 330, 246.06299])
    assert.deepEqual(lines[1], [10, 10.5, 10, 20.25])
    assert.deepEqual(lines[60], [69, 10.5, 69, 20.25])
    assert.deepEqual(lines[61], [30.125, 280.5, 90.375, 280.5])
    assert.deepEqual(
        schematic.nets
            .map((net) => net.sheetEntries.map((entry) => entry.name))
            .filter((names) => names.length),
        [['LANE_A']]
    )
    assert.deepEqual(
        { ...schematic.ownership.records.at(-1).fields },
        { ...AsciiRecordParser.parseRecord(continued).fields }
    )
})

/**
 * Verifies companions are read from documents that keep their records as
 * text: a plain text file with one record per line, and a container whose
 * record stream does not divide into frames.
 */
test('canonical parser reads fraction companions from records kept as text', () => {
    const lines = ENTRY_RECORDS.join('\r\n') + '\r\n'
    const unframed = OleCompoundDocumentWriter.write({
        streams: new Map([
            ['FileHeader', new TextEncoder().encode(ENTRY_RECORDS.join(''))]
        ])
    })

    for (const [name, data] of [
        ['text-lines.SchDoc', lines],
        ['text-lines-capital.SchDoc', capitalNames(lines)],
        [
            'text-stream.SchDoc',
            unframed.buffer.slice(
                unframed.byteOffset,
                unframed.byteOffset + unframed.byteLength
            )
        ]
    ]) {
        const schematic = parseSchematic(name, data)

        assert.deepEqual(
            segments(schematic),
            [[270.035, 246.06299, 330, 246.06299]],
            name
        )
        assert.equal(schematic.sheetSymbols[0].y, 285.43307, name)
        assertNear(schematic.sheetEntries[0].x, 270.035)
        assert.deepEqual(
            schematic.nets.map((net) =>
                net.sheetEntries.map((entry) => entry.name)
            ),
            [['LANE_A']],
            name
        )
        // The header line of a text file is no record of its own, so the
        // symbol is found by its record type.
        assert.equal(
            schematic.ownership.records.find(
                (row) => row.fields.RECORD === '15'
            ).fields[
                name.includes('capital') ? 'LOCATION.Y_FRAC' : 'Location.Y_Frac'
            ],
            '43307',
            name
        )
    }
})
