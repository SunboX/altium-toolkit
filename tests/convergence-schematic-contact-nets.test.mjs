// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicContactNetNormalizer } from '../src/convergence/AltiumSchematicContactNetNormalizer.mjs'
import { AltiumSchematicNetNaming } from '../src/convergence/AltiumSchematicNetNaming.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { SchematicNetlistBuilder } from '../src/core/altium/SchematicNetlistBuilder.mjs'
import { LoadedDesignNetlistService } from '../src/core/netlist-query/LoadedDesignNetlistService.mjs'
import { SchematicContactSheetTestFactory } from './core/SchematicContactSheetTestFactory.mjs'

// Connection objects that are put on the end of one pin, each placed by the
// point at which it connects.
const TOUCHING_OBJECTS = {
    'a power port': (sheet, x, y) => sheet.powerPort('RAIL_A', x, y),
    'a net label': (sheet, x, y) => sheet.netLabel('LINE_A', x, y),
    'an off-sheet connector': (sheet, x, y) =>
        sheet.offSheetConnector('LINK_A', x, y),
    'the first end of a port': (sheet, x, y) => sheet.port('GATE_A', x, y),
    'the second end of a port': (sheet, x, y) =>
        sheet.port('GATE_A', x - 40, y, { alignment: 2 }),
    'the lower end of an upright port': (sheet, x, y) =>
        sheet.port('GATE_A', x, y, { vertical: true }),
    'the upper end of an upright port': (sheet, x, y) =>
        sheet.port('GATE_A', x, y - 40, { vertical: true }),
    'a sheet entry': (sheet, x, y) =>
        sheet.sheetSymbol(x, y + 20, [
            { name: 'LANE_A', step: 2, side: 'left' }
        ]),
    'a pin of another part': (sheet, x, y) =>
        sheet.part('N2', [
            { number: '7', name: 'SIG_7', at: [x, y], towards: 'left' }
        ]),
    'a pin of the same name and number': (sheet, x, y) =>
        sheet.part('N2', [
            { number: '1', name: 'SIG_1', at: [x, y], towards: 'bottom' }
        ])
}

/**
 * Starts one fake sheet.
 * @returns {SchematicContactSheetTestFactory}
 */
function newSheet() {
    return new SchematicContactSheetTestFactory()
}

/**
 * Starts one fake sheet with a part whose pins end at the given points.
 * @param {...[number, number]} ends Electrical ends, for pins numbered from one.
 * @returns {SchematicContactSheetTestFactory}
 */
function sheetWithPins(...ends) {
    return newSheet().part(
        'N1',
        ends.map((at, index) => ({
            number: String(index + 1),
            name: 'SIG_' + (index + 1),
            at
        }))
    )
}

/**
 * Describes one net by its naming fields and the names of its members, and
 * leaves out what it has none of.
 * @param {Record<string, any>} net Native schematic net.
 * @returns {Record<string, any>}
 */
function outline(net) {
    return Object.fromEntries(
        Object.entries({
            name: net.name,
            autoName: net.autoName,
            autoNameSource: net.autoNameSource,
            aliasCandidates: net.aliasCandidates,
            labels: net.labels.map((label) => label.text),
            powerPorts: net.powerPorts.map((powerPort) => powerPort.text),
            connectors: net.crossSheetConnectors.map(
                (connector) => connector.name
            ),
            pins: net.pins.map(
                (pin) => pin.componentDesignator + '.' + pin.designator
            ),
            ports: net.ports.map((port) => port.name),
            junctions: net.junctions.map(({ x, y }) => [x, y]),
            busEntries: net.busEntries.map(({ x1, y1 }) => [x1, y1]),
            sheetEntries: net.sheetEntries.map((entry) => entry.name)
        }).filter(([, value]) => value !== undefined && value.length)
    )
}

/**
 * Lists the pins of every net of one schematic.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, string[]>} Pins by net name.
 */
function pinsByNet(schematic) {
    return Object.fromEntries(
        schematic.nets.map((net) => [net.name, outline(net).pins || []])
    )
}

/**
 * Counts the findings of the connectivity report that follow from the nets.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {{ unnamed: number, labels: number, ports: number, pins: number, junctions: number }}
 */
function openEnds(schematic) {
    const { summary } = schematic.connectivityQa

    return {
        unnamed: summary.implicitNetCount,
        labels: summary.danglingLabelCount,
        ports: summary.orphanPortCount,
        pins: summary.unconnectedPinCount,
        junctions: summary.ambiguousJunctionCount
    }
}

/**
 * Parses one fake sheet with the preserved historical parser alone.
 * @param {SchematicContactSheetTestFactory} sheet Fake sheet.
 * @returns {Record<string, any>} Native document before the contact stage.
 */
function historicalDocument(sheet) {
    return AltiumParser.parseArrayBuffer('contact-sheet.SchDoc', sheet.bytes())
}

/**
 * Verifies a power port without a wire names the net of the pin it sits on,
 * in the native model, the connectivity report and the canonical elements.
 */
test('a power port on a pin end names the net of the pin', () => {
    const document = sheetWithPins([100, 100], [100, 60])
        .powerPort('RAIL_A', 100, 100)
        .parse()
    const { schematic } = document.extensions.altium.native
    const unconnected = schematic.connectivityQa.findings.filter(
        (finding) => finding.code === 'schematic.connectivity.unconnected-pin'
    )
    const [sourceNet, ...otherNets] = document.model.filter(
        (element) => element.type === 'source_net'
    )
    const [touched, open] = document.model.filter(
        (element) => element.type === 'source_port'
    )

    assert.deepEqual(schematic.nets.map(outline), [
        { name: 'RAIL_A', powerPorts: ['RAIL_A'], pins: ['N1.1'] }
    ])
    assert.deepEqual(schematic.nets[0].segments, [])
    assert.deepEqual(
        unconnected.map((finding) => finding.designator),
        ['2']
    )
    assert.equal(schematic.connectivityQa.summary.unconnectedPinCount, 1)
    assert.equal(sourceNet.name, 'RAIL_A')
    assert.deepEqual(otherNets, [])
    assert.deepEqual(touched.connected_source_net_ids, [
        sourceNet.source_net_id
    ])
    assert.equal('connected_source_net_ids' in open, false)
})

/**
 * Verifies that a contact gives the net that a wire between the same two
 * objects gives, with the same name, aliases, members and findings.
 */
for (const [label, place] of Object.entries(TOUCHING_OBJECTS)) {
    test(`a pin end on ${label} makes the net a wire between them makes`, () => {
        const touching = place(sheetWithPins([100, 100]), 100, 100).schematic()
        const wired = place(sheetWithPins([100, 100]), 130, 100)
            .wire(100, 100, 130, 100)
            .schematic()

        assert.equal(touching.nets.length, 1)
        assert.deepEqual(
            Object.keys(touching.nets[0]),
            Object.keys(wired.nets[0])
        )
        assert.deepEqual(touching.nets.map(outline), wired.nets.map(outline))
        assert.deepEqual(touching.nets[0].segments, [])
        assert.deepEqual(
            touching.connectivityQa.summary,
            wired.connectivityQa.summary
        )
    })
}

/**
 * Verifies contacts that no pin takes part in follow the same rule.
 */
test('connection objects that touch without a pin are one net', () => {
    const entry = newSheet()
        .sheetSymbol(20, 120, [{ name: 'LANE_A', step: 2 }])
        .powerPort('RAIL_A', 100, 100)
        .schematic()
    const entries = newSheet()
        .sheetSymbol(20, 120, [{ name: 'LANE_A', step: 2 }])
        .sheetSymbol(100, 130, [{ name: 'LANE_B', step: 3, side: 'left' }])
        .netLabel('LINE_A', 100, 100)
        .schematic()
    const port = newSheet()
        .port('GATE_A', 100, 100)
        .offSheetConnector('LINK_A', 140, 100)
        .schematic()

    assert.deepEqual(entry.nets.map(outline), [
        { name: 'RAIL_A', powerPorts: ['RAIL_A'], sheetEntries: ['LANE_A'] }
    ])
    assert.deepEqual(entries.nets.map(outline), [
        {
            name: 'LINE_A',
            labels: ['LINE_A'],
            sheetEntries: ['LANE_A', 'LANE_B']
        }
    ])
    assert.deepEqual(port.nets.map(outline), [
        {
            name: 'LINK_A',
            powerPorts: ['LINK_A'],
            connectors: ['LINK_A'],
            ports: ['GATE_A']
        }
    ])
    assert.equal(openEnds(port).ports, 0)
})

/**
 * Verifies a place is one net however many objects meet there, and lists the
 * junction and the bus entry that lie on it.
 */
test('all objects at one place are members of one net', () => {
    const schematic = newSheet()
        .part('N1', [
            { number: '1', name: 'SIG_1', at: [100, 100] },
            { number: '2', name: 'SIG_2', at: [100, 100], towards: 'top' }
        ])
        .part('N2', [
            { number: '7', name: 'SIG_7', at: [100, 100], towards: 'left' }
        ])
        .junction(100, 100)
        .busEntry(100, 100, 110, 110)
        .powerPort('RAIL_A', 100, 100)
        .schematic()

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'RAIL_A',
            powerPorts: ['RAIL_A'],
            pins: ['N1.1', 'N1.2', 'N2.7'],
            junctions: [[100, 100]],
            busEntries: [[100, 100]]
        }
    ])
    assert.deepEqual(openEnds(schematic), {
        unnamed: 0,
        labels: 0,
        ports: 0,
        pins: 0,
        junctions: 0
    })
})

/**
 * Verifies contacts join the net of their power port name the way separate
 * wires do, with or without a wire net of that name.
 */
test('contacts join the net that carries their power port name', () => {
    const schematic = sheetWithPins(
        [100, 180],
        [100, 160],
        [100, 140],
        [100, 120],
        [100, 100]
    )
        .wire(100, 160, 140, 160)
        .powerPort('RAIL_A', 140, 160)
        .powerPort('rail_a', 100, 180)
        .powerPort('RAIL_A', 100, 140)
        .powerPort('RAIL_B', 100, 120)
        .powerPort('RAIL_B', 100, 100)
        .schematic()

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'RAIL_A',
            powerPorts: ['RAIL_A', 'RAIL_A', 'rail_a'],
            pins: ['N1.2', 'N1.3', 'N1.1']
        },
        {
            name: 'RAIL_B',
            powerPorts: ['RAIL_B', 'RAIL_B'],
            pins: ['N1.5', 'N1.4']
        }
    ])
    assert.equal(schematic.nets[0].segments.length, 1)
    assert.equal(schematic.connectivityQa.summary.netCount, 2)
})

/**
 * Verifies the nets of wires keep their place and number when contacts are
 * added below them on the sheet.
 */
test('contact nets follow the nets of wires and continue their count', () => {
    const schematic = sheetWithPins(
        [100, 180],
        [100, 160],
        [100, 60],
        [100, 40]
    )
        .wire(100, 160, 140, 160)
        .wire(100, 180, 140, 180)
        .part('N2', [
            { number: '1', name: 'SIG_A', at: [100, 60], towards: 'left' },
            { number: '2', name: 'SIG_B', at: [100, 40], towards: 'left' }
        ])
        .schematic()

    assert.deepEqual(pinsByNet(schematic), {
        UnknownNet0: ['N1.2'],
        UnknownNet1: ['N1.1'],
        UnknownNet2: ['N1.4', 'N2.2'],
        UnknownNet3: ['N1.3', 'N2.1']
    })
    assert.deepEqual(openEnds(schematic), {
        unnamed: 4,
        labels: 0,
        ports: 0,
        pins: 0,
        junctions: 0
    })
})

/**
 * Verifies a port carries a net from one end to the other, to a contact as
 * well as to a wire, whichever way its arrow points.
 */
test('a port carries its net from one end to the other', () => {
    const between = sheetWithPins([100, 100])
        .port('GATE_A', 100, 100)
        .part('N2', [
            { number: '7', name: 'SIG_7', at: [140, 100], towards: 'left' }
        ])
        .schematic()

    assert.deepEqual(between.nets.map(outline), [
        {
            name: 'UnknownNet0',
            autoName: 'N1.1',
            autoNameSource: 'component-pin',
            aliasCandidates: ['N1.1', 'N1.SIG_1', 'N2.7', 'N2.SIG_7'],
            pins: ['N1.1', 'N2.7'],
            ports: ['GATE_A']
        }
    ])

    for (const alignment of [1, 2]) {
        const wired = sheetWithPins([100, 100])
            .port('GATE_A', 100, 100, { alignment })
            .wire(140, 100, 180, 100)
            .netLabel('LINE_A', 160, 100)
            .schematic()

        assert.deepEqual(wired.nets.map(outline), [
            {
                name: 'LINE_A',
                labels: ['LINE_A'],
                pins: ['N1.1'],
                ports: ['GATE_A']
            }
        ])
        assert.equal(wired.nets[0].segments.length, 1)
        assert.deepEqual(openEnds(wired), {
            unnamed: 0,
            labels: 0,
            ports: 0,
            pins: 0,
            junctions: 0
        })
    }
})

/**
 * Verifies a wire net without a name takes the name that a contact at the
 * far end of its port brings, and then belongs to the net of that name.
 */
test('a contact names the wire net that a port leads to', () => {
    const schematic = sheetWithPins([100, 60], [100, 40])
        .wire(100, 40, 160, 40)
        .wire(100, 60, 160, 60)
        .powerPort('RAIL_A', 160, 40)
        .port('GATE_A', 160, 60)
        .powerPort('RAIL_A', 200, 60)
        .wire(20, 200, 60, 200)
        .schematic()

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'RAIL_A',
            powerPorts: ['RAIL_A', 'RAIL_A'],
            pins: ['N1.2', 'N1.1'],
            ports: ['GATE_A']
        },
        { name: 'UnknownNet1' }
    ])
    assert.equal(schematic.nets[0].segments.length, 2)
})

/**
 * Verifies two ports that touch make one net of the wires at their far ends.
 */
test('ports that touch join the nets of their wires', () => {
    const document = newSheet()
        .wire(20, 100, 60, 100)
        .netLabel('LINE_A', 40, 100)
        .port('GATE_A', 60, 100)
        .port('GATE_B', 100, 100)
        .wire(140, 100, 180, 100)
        .netLabel('LINE_B', 160, 100)
        .wire(20, 200, 60, 200)
        .parse()
    const { schematic } = document.extensions.altium.native

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'LINE_A',
            labels: ['LINE_A', 'LINE_B'],
            ports: ['GATE_A', 'GATE_B']
        },
        { name: 'UnknownNet0' }
    ])
    assert.equal(schematic.nets[0].segments.length, 2)
    assert.deepEqual(
        document.diagnostics
            .map((diagnostic) => diagnostic.message)
            .filter((message) => message.startsWith('Multiple explicit')),
        [
            'Multiple explicit net names were recovered for one schematic net: LINE_A, LINE_B.'
        ]
    )
})

/**
 * Verifies a contact never connects wires that cross without a junction.
 */
test('a port on the crossing of two wires joins neither of them', () => {
    const schematic = sheetWithPins([100, 100])
        .port('GATE_A', 100, 100)
        .wire(120, 100, 180, 100)
        .wire(140, 60, 140, 140)
        .netLabel('LINE_A', 170, 100)
        .netLabel('LINE_B', 140, 70)
        .schematic()

    assert.deepEqual(
        schematic.nets.map((net) => [
            net.name,
            net.segments.length,
            net.pins.length
        ]),
        [
            ['LINE_B', 1, 0],
            ['LINE_A', 1, 0],
            ['UnknownNet0', 0, 1]
        ]
    )
})

/**
 * Verifies the contact rule calls two points the same place exactly when
 * the historical net builder connects two wire ends there.
 */
test('contacts use the tolerance of the nets of wires', () => {
    const shifts = [0, 0.00001, 0.005, 0.0099, 0.0101, 0.02, 0.5, 2]
    const connected = (schematic) => schematic.nets.length === 1

    for (const [dx, dy] of shifts.flatMap((shift) => [
        [shift, 0],
        [0, -shift],
        [-shift, shift]
    ])) {
        const contact = sheetWithPins([100, 100])
            .powerPort('RAIL_A', 100 + dx, 100 + dy)
            .schematic()
        const wires = SchematicNetlistBuilder.build({
            lines: [
                { x1: 60, y1: 100, x2: 100, y2: 100 },
                { x1: 100 + dx, y1: 100 + dy, x2: 100 + dx, y2: 160 }
            ]
        })

        assert.equal(
            connected(contact),
            connected(wires),
            `shift ${dx} / ${dy}`
        )
        assert.equal(
            connected(contact),
            Math.max(Math.abs(dx), Math.abs(dy)) <= 0.01,
            `shift ${dx} / ${dy}`
        )
        assert.equal(openEnds(contact).pins, connected(contact) ? 0 : 1)
    }
})

/**
 * Verifies a place on a bus connects nothing, because the wires that leave
 * a bus at one point are different nets.
 */
test('objects that meet on a bus stay apart', () => {
    const schematic = sheetWithPins([100, 100], [100, 80])
        .bus(120, 40, 120, 160)
        .busEntry(110, 100, 120, 90)
        .busEntry(110, 80, 120, 90)
        .wire(100, 100, 110, 100)
        .wire(100, 80, 110, 80)
        .netLabel('LINE_A', 105, 100)
        .netLabel('LINE_B', 105, 80)
        .sheetSymbol(120, 150, [{ name: 'LANE[0..1]', step: 2, side: 'left' }])
        .netLabel('LINE[0..1]', 120, 130)
        .schematic()

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'LINE_B',
            labels: ['LINE_B'],
            pins: ['N1.2'],
            busEntries: [[110, 80]]
        },
        {
            name: 'LINE_A',
            labels: ['LINE_A'],
            pins: ['N1.1'],
            busEntries: [[110, 100]]
        }
    ])
})

/**
 * Verifies marks on a pin end are no connection: the pin still hangs open.
 */
test('marks on a pin end do not connect it', () => {
    const marks = {
        marker: sheetWithPins([100, 100]).checkMarker(100, 100),
        junction: sheetWithPins([100, 100]).junction(100, 100),
        busEntry: sheetWithPins([100, 100]).busEntry(100, 100, 110, 110),
        labels: newSheet()
            .netLabel('LINE_A', 100, 100)
            .netLabel('LINE_B', 100, 100)
            .busEntry(100, 100, 110, 110),
        connector: newSheet().offSheetConnector('LINK_A', 100, 100)
    }

    for (const [label, sheet] of Object.entries(marks)) {
        assert.deepEqual(sheet.schematic().nets, [], label)
    }
    assert.equal(openEnds(marks.marker.schematic()).pins, 1)
    assert.deepEqual(openEnds(marks.junction.schematic()), {
        unnamed: 0,
        labels: 0,
        ports: 0,
        pins: 1,
        junctions: 1
    })
})

/**
 * Verifies several names at one place give the first name and the warning
 * that a wire with these names gives.
 */
test('a contact with several names warns like a wire', () => {
    const place = (x) =>
        sheetWithPins([100, 100])
            .netLabel('LINE_A', x, 100)
            .powerPort('RAIL_A', x, 100)
            .offSheetConnector('LINK_A', x, 100)
    const warnings = (document) =>
        document.diagnostics.filter((diagnostic) =>
            diagnostic.message.startsWith('Multiple explicit net names')
        )
    const touching = place(100).parse()
    const wired = place(130).wire(100, 100, 130, 100).parse()

    assert.equal(warnings(wired).length, 1)
    assert.deepEqual(warnings(touching), warnings(wired))
    assert.deepEqual(
        touching.extensions.altium.native.schematic.nets.map(outline),
        wired.extensions.altium.native.schematic.nets.map(outline)
    )
})

/**
 * Verifies the stage leaves a document alone when no objects touch outside
 * the wires, including ports that the wire rule leaves open.
 */
test('a document without contacts is returned as it is', () => {
    const apart = historicalDocument(
        sheetWithPins([100, 180], [100, 100], [100, 60])
            .wire(100, 100, 160, 100)
            .netLabel('LINE_A', 130, 100)
            .powerPort('RAIL_A', 160, 100)
            .junction(100, 100)
            .port('GATE_A', 20, 100, { alignment: 1 })
            .port('GATE_B', 160, 100, { alignment: 2 })
    )
    const empty = historicalDocument(newSheet())
    const library = { kind: 'pcb', pcb: {} }

    assert.equal(apart.schematic.connectivityQa.summary.orphanPortCount, 2)
    assert.equal(AltiumSchematicContactNetNormalizer.normalize(apart), apart)
    assert.equal(AltiumSchematicContactNetNormalizer.normalize(empty), empty)
    assert.equal(
        AltiumSchematicContactNetNormalizer.normalize(library),
        library
    )
})

/**
 * Verifies the stage hands on every part of the model it does not change,
 * lists the objects of the model themselves, and changes no input.
 */
test('contact nets share their members with the model', () => {
    const native = historicalDocument(
        sheetWithPins([100, 100], [100, 60], [100, 20])
            .powerPort('RAIL_A', 100, 100)
            .wire(100, 60, 160, 60)
            .wire(20, 200, 60, 200)
            .powerPort('RAIL_A', 160, 60)
            .port('GATE_A', 100, 20)
    )
    const before = structuredClone(native)
    const { schematic } = AltiumSchematicContactNetNormalizer.normalize(native)
    const [rail, idle, gate] = schematic.nets
    const powerPorts = schematic.texts.filter(
        (text) => text.recordType === '17'
    )

    assert.deepEqual(native, before)
    assert.deepEqual(outline(rail).pins, ['N1.2', 'N1.1'])
    assert.equal(rail.segments[0], native.schematic.nets[0].segments[0])
    assert.equal(rail.powerPorts[0], powerPorts[1])
    assert.equal(rail.powerPorts[1], powerPorts[0])
    assert.equal(idle, native.schematic.nets[1])
    assert.equal(gate.ports[0], schematic.ports[0])
    for (const part of Object.keys(native.schematic)) {
        if (part === 'nets' || part === 'connectivityQa') continue
        assert.equal(schematic[part], native.schematic[part], part)
    }
})

/**
 * Verifies the connectivity report changes only what follows from the nets.
 */
test('the connectivity report keeps the findings that nets do not decide', () => {
    const native = historicalDocument(
        sheetWithPins([100, 100], [100, 60], [100, 20])
            .powerPort('RAIL_A', 100, 100)
            .wire(100, 60, 160, 60)
            .wire(130, 60, 130, 160)
            .junction(100, 20)
    )
    const { schematic } = AltiumSchematicContactNetNormalizer.normalize(native)
    const codes = (report) =>
        report.findings.map((finding) => finding.code.split('.').pop())
    const before = native.schematic.connectivityQa
    const after = schematic.connectivityQa

    assert.deepEqual(codes(before).slice(0, 6), [
        'implicit-net-name',
        'implicit-net-name',
        'unconnected-pin',
        'unconnected-pin',
        'ambiguous-junction',
        'unjunctioned-tee-contact'
    ])
    assert.deepEqual(
        codes(after),
        codes(before).filter((_, index) => index !== 3)
    )
    assert.deepEqual(
        after.findings.slice(4),
        before.findings.slice(5),
        'findings that nets do not decide'
    )
    assert.deepEqual(after.summary, {
        ...before.summary,
        netCount: 3,
        findingCount: before.summary.findingCount - 1,
        unconnectedPinCount: 1
    })
    assert.deepEqual(Object.keys(after.summary), Object.keys(before.summary))
})

/**
 * Verifies the naming rules restated for contact nets are those of the
 * historical net builder, for pins with and without a part or an owner.
 */
test('contact nets are named by the rules of the historical net builder', () => {
    const at = (fields) => ({
        x: 10,
        y: 0,
        length: 10,
        orientation: 'left',
        ...fields
    })
    const pins = [
        at({ ownerIndex: '4', designator: '1', name: 'SIG_1' }),
        at({ ownerIndex: '4', designator: 'SIG_1', name: '1' }),
        at({ ownerIndex: ' 5 ', designator: '', name: ' SIG_2 ' }),
        at({ ownerIndex: '6', designator: '3', name: '' }),
        at({ designator: '9', name: 'SIG_3' }),
        at({ designator: '9', name: '' }),
        at({ componentDesignator: 'N9', designator: '1', name: 'SIG_4' })
    ]
    const text = (recordType, name) => ({ recordType, text: name, x: 0, y: 0 })
    const named = [
        [text('25', 'LINE_A'), text('17', 'RAIL_A'), text('17', 'rail_a')],
        [text('25', 'LINE_B'), text('25', 'LINE_A'), text('25', 'LINE_B')],
        [text('17', ''), text('25', 'LINE_A')],
        []
    ]

    for (const texts of named) {
        const { nets, diagnostics } = SchematicNetlistBuilder.build({
            lines: [{ x1: 0, y1: 0, x2: 0, y2: 50 }],
            texts,
            pins,
            componentDesignatorsByOwnerIndex: new Map([['4', 'N4']])
        })
        const [net] = nets
        const names = AltiumSchematicNetNaming.explicitNames(net)
        const { name, autoName, autoNameSource, aliasCandidates } = net

        if (names.length) assert.equal(names[0], name)
        else {
            assert.equal(AltiumSchematicNetNaming.unknownNames([])(), name)
            assert.deepEqual(AltiumSchematicNetNaming.implicit(net.pins), {
                autoName,
                autoNameSource,
                aliasCandidates
            })
        }
        assert.deepEqual(
            names.length > 1
                ? [AltiumSchematicNetNaming.ambiguityDiagnostic(names)]
                : [],
            diagnostics
        )
    }
})

/**
 * Verifies readers of the net model see a contact net like any other: the
 * pins reach their part, the drawing links its objects, and a query by pin
 * finds the net.
 */
test('contact nets reach the readers of the net model', () => {
    const document = sheetWithPins([100, 100])
        .part('N2', [
            { number: '7', name: 'SIG_7', at: [100, 100], towards: 'left' }
        ])
        .netLabel('LINE_A', 100, 100)
        .parse()
    const { native } = document.extensions.altium
    const ofType = (type) =>
        document.model.filter((element) => element.type === type)
    const parts = new Map(
        ofType('source_component').map((part) => [
            part.source_component_id,
            part.name
        ])
    )
    const queries = new LoadedDesignNetlistService({
        getDocuments: () => [{ id: 'sheet', documentModel: native }]
    })
    const [, sidecar] = /<metadata[^>]*>([^<]*)<\/metadata>/u.exec(
        SchematicSvgRenderer.render(native)
    )
    const drawing = JSON.parse(sidecar.replaceAll('&quot;', '"'))

    assert.deepEqual([...parts.values()], ['N1', 'N2'])
    assert.deepEqual(
        ofType('source_port').map((port) => [
            parts.get(port.source_component_id),
            port.name,
            port.connected_source_net_ids
        ]),
        [
            ['N1', 'SIG_1', [ofType('source_net')[0].source_net_id]],
            ['N2', 'SIG_7', [ofType('source_net')[0].source_net_id]]
        ]
    )
    assert.deepEqual(
        drawing.nets.map(({ name, components, pins }) => ({
            name,
            components,
            pins
        })),
        [
            {
                name: 'LINE_A',
                components: ['N1', 'N2'],
                pins: ['N1:1', 'N2:7']
            }
        ]
    )
    assert.equal(queries.queryXnetByPinName({ pin_name: 'N1.1' }).net, 'LINE_A')
    assert.equal(queries.queryXnetByPinName({ pin_name: 'N2.7' }).net, 'LINE_A')
})
