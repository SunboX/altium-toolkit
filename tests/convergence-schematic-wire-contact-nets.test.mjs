// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicContactNetNormalizer } from '../src/convergence/AltiumSchematicContactNetNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicContactSheetTestFactory } from './core/SchematicContactSheetTestFactory.mjs'
import { SchematicNetOutlineTestHelper } from './core/SchematicNetOutlineTestHelper.mjs'

const { outline, openEnds } = SchematicNetOutlineTestHelper

// Both ends of a port that lies or stands at 100 / 100, and the point a wire
// at that end leads to.
const PORT_ENDS = {
    'the left end of a port': { end: [100, 100], to: [40, 100] },
    'the right end of a port': { end: [140, 100], to: [200, 100] },
    'the lower end of an upright port': {
        end: [100, 100],
        to: [100, 40],
        vertical: true
    },
    'the upper end of an upright port': {
        end: [100, 140],
        to: [100, 200],
        vertical: true
    }
}

// One object for every member list of a net, placed by the point at which it
// connects.
const OBJECTS = {
    labels: (sheet, x, y) => sheet.netLabel('LINE_A', x, y),
    powerPorts: (sheet, x, y) => sheet.powerPort('RAIL_A', x, y),
    crossSheetConnectors: (sheet, x, y) =>
        sheet.offSheetConnector('LINK_A', x, y),
    pins: (sheet, x, y) => sheet.pins('N1', [x, y]),
    ports: (sheet, x, y) => sheet.port('GATE_A', x, y - 40, { vertical: true }),
    junctions: (sheet, x, y) => sheet.junction(x, y),
    busEntries: (sheet, x, y) => sheet.busEntry(x, y, x + 10, y + 10),
    sheetEntries: (sheet, x, y) =>
        sheet.sheetSymbol(x, y + 20, [
            { name: 'LANE_A', step: 2, side: 'left' }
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
 * Verifies a wire gives its net to a port at either end, whichever way the
 * arrow of the port points.
 */
for (const [label, { end, to, vertical }] of Object.entries(PORT_ENDS)) {
    test(`a wire at ${label} connects it`, () => {
        for (const alignment of [1, 2]) {
            const schematic = newSheet()
                .port('GATE_A', 100, 100, { vertical, alignment })
                .wire(...end, ...to)
                .netLabel('LINE_A', ...to)
                .schematic()

            assert.deepEqual(schematic.nets.map(outline), [
                { name: 'LINE_A', labels: ['LINE_A'], ports: ['GATE_A'] }
            ])
            assert.equal(schematic.nets[0].ports[0], schematic.ports[0])
            assert.equal(openEnds(schematic).ports, 0)
        }
    })
}

/**
 * Verifies a port is one object with two ends: the wires at both of them are
 * one net, with the warning a wire between them would bring.
 */
test('a port joins the wires at its two ends', () => {
    for (const alignment of [1, 2]) {
        const document = newSheet()
            .pins('N1', [60, 100])
            .wire(60, 100, 100, 100)
            .netLabel('LINE_A', 80, 100)
            .port('GATE_A', 100, 100, { alignment })
            .wire(140, 100, 200, 100)
            .netLabel('LINE_B', 170, 100)
            .wire(20, 200, 60, 200)
            .parse()
        const { schematic } = document.extensions.altium.native

        assert.deepEqual(schematic.nets.map(outline), [
            {
                name: 'LINE_A',
                labels: ['LINE_A', 'LINE_B'],
                pins: ['N1.1'],
                ports: ['GATE_A']
            },
            { name: 'UnknownNet0' }
        ])
        assert.equal(schematic.nets[0].segments.length, 2)
        assert.equal(
            document.diagnostics.filter((diagnostic) =>
                diagnostic.message.endsWith('net: LINE_A, LINE_B.')
            ).length,
            1
        )
    }
})

/**
 * Verifies a wire holds the objects on it and within their reach beside it,
 * whatever its length, and none further away.
 */
for (const [list, place] of Object.entries(OBJECTS)) {
    test(`a wire of any length holds the ${list} on it`, () => {
        for (const length of [20, 400, 3000]) {
            for (const shift of [0, 0.00001, -0.0394, 0.1599, -0.1601, 0.2]) {
                const schematic = place(
                    newSheet().wire(100, 200, 100 + length, 200),
                    100 + length / 2,
                    200 + shift
                ).schematic()

                assert.equal(schematic.nets.length, 1)
                assert.equal(
                    schematic.nets[0][list].length,
                    Math.abs(shift) <= 0.16 ? 1 : 0,
                    `length ${length}, shift ${shift}`
                )
            }
        }
    })
}

/**
 * Verifies the reach beside a slanted wire is the one between two objects:
 * some point of the wire is within it on each axis.
 */
test('a slanted wire holds what is within the reach on each axis', () => {
    for (const [dx, dy, connected] of [
        [0.2799, 0, true],
        [-0.2799, 0, true],
        [0.1599, -0.1599, true],
        [0.2801, 0, false],
        [0, 0.3734, false],
        [0.1601, -0.1601, false]
    ]) {
        const schematic = newSheet()
            .wire(100, 100, 400, 500)
            .pins('N1', [250 + dx, 300 + dy])
            .schematic()

        assert.equal(
            schematic.nets[0].pins.length,
            connected ? 1 : 0,
            `shift ${dx} / ${dy}`
        )
    }
})

/**
 * Verifies what a wire gains reaches its name, the connectivity report and
 * the canonical elements.
 */
test('objects beside a long wire complete its net', () => {
    const document = newSheet()
        .wire(100, 200, 900, 200)
        .pins('N1', [100, 200.004], [400, 200], [100, 120])
        .netLabel('LINE_A', 700, 200.004)
        .port('GATE_A', 900, 200, { alignment: 2 })
        .parse()
    const { schematic } = document.extensions.altium.native
    const ofType = (type) =>
        document.model.filter((element) => element.type === type)
    const [sourceNet, ...otherNets] = ofType('source_net')

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'LINE_A',
            labels: ['LINE_A'],
            pins: ['N1.2', 'N1.1'],
            ports: ['GATE_A']
        }
    ])
    assert.deepEqual(openEnds(schematic), {
        unnamed: 0,
        labels: 0,
        ports: 0,
        pins: 1,
        junctions: 0
    })
    assert.equal(sourceNet.name, 'LINE_A')
    assert.deepEqual(otherNets, [])
    assert.deepEqual(
        ofType('source_port').map((port) => [
            port.name,
            port.connected_source_net_ids
        ]),
        [
            ['SIG_1', [sourceNet.source_net_id]],
            ['SIG_2', [sourceNet.source_net_id]],
            ['SIG_3', undefined]
        ]
    )
})

/**
 * Verifies a label and pins that miss a wire by a hair reach its name, the
 * connectivity report and the canonical elements.
 */
test('objects a hair beside a wire complete its net', () => {
    const document = newSheet()
        .wire(100, 200, 300, 200)
        .pins('N1', [99.8425, 200], [300, 200.0394])
        .netLabel('LINE_A', 200, 200.1575)
        .parse()
    const { schematic } = document.extensions.altium.native
    const ofType = (type) =>
        document.model.filter((element) => element.type === type)

    assert.deepEqual(schematic.nets.map(outline), [
        { name: 'LINE_A', labels: ['LINE_A'], pins: ['N1.1', 'N1.2'] }
    ])
    assert.deepEqual(openEnds(schematic), {
        unnamed: 0,
        labels: 0,
        ports: 0,
        pins: 0,
        junctions: 0
    })
    assert.deepEqual(
        ofType('source_net').map((net) => net.name),
        ['LINE_A']
    )
    assert.deepEqual(
        ofType('source_port').map((port) => port.connected_source_net_ids),
        ofType('source_port').map(() => [ofType('source_net')[0].source_net_id])
    )
})

/**
 * Verifies a wire that an object touches decides over a wire close by, and
 * an object that touches neither of two wires close by joins neither. The
 * wires are so long that the historical net builder finds none of these
 * objects.
 */
for (const [list, place] of Object.entries(OBJECTS)) {
    if (list === 'junctions') continue

    test(`the ${list} follow the wire they touch`, () => {
        const members = (y) =>
            place(
                newSheet()
                    .wire(100, 100, 900, 100)
                    .wire(100, 100.15, 900, 100.15),
                500,
                y
            )
                .schematic()
                .nets.map((net) => net[list].length)

        assert.deepEqual(members(100.005), [1, 0])
        assert.deepEqual(members(100.145), [0, 1])
        assert.deepEqual(members(100.075), [0, 0])
        assert.deepEqual(members(99.9), [1, 0])
    })
}

/**
 * Verifies objects on the wires of different nets connect these nets neither
 * by lying close to one another nor by an open object between them. Only a
 * junction there does.
 */
test('objects on two wires close by keep the nets apart', () => {
    const members = (sheet) =>
        sheet
            .schematic()
            .nets.map((net) => [net.name, net.pins.length, net.ports.length])

    for (const gap of [0.0394, 0.0787, 0.1575]) {
        const sheet = () =>
            newSheet()
                .wire(100, 100, 200, 100)
                .wire(200 + gap, 100, 300, 100)
                .pins('N1', [200, 100], [300, 100])
                .netLabel('LINE_A', 200 + gap, 100)
        const between = 200 + gap / 2

        assert.deepEqual(
            members(sheet()),
            [
                ['UnknownNet0', 1, 0],
                ['LINE_A', 1, 0]
            ],
            `gap ${gap}`
        )
        assert.deepEqual(
            members(sheet().port('GATE_A', between, 100, { vertical: true })),
            members(sheet()),
            `gap ${gap} with a port`
        )
        assert.deepEqual(
            members(sheet().junction(between, 100)),
            [['LINE_A', 2, 0]],
            `gap ${gap} with a junction`
        )
    }
})

/**
 * Verifies a bus close by keeps an object open that touches no wire, and does
 * not take an object from the wire it touches.
 */
test('a bus close by connects nothing and parts nothing', () => {
    const openPins = (y) =>
        openEnds(
            newSheet()
                .wire(100, 100, 900, 100)
                .bus(100, 100.15, 900, 100.15)
                .pins('N1', [500, y])
                .schematic()
        ).pins

    assert.equal(openPins(100.005), 0)
    assert.equal(openPins(100.075), 1)
})

/**
 * Verifies objects that touch one another beside a long wire join its net
 * together, and a supply name they bring joins it to the net of that name.
 */
test('objects that touch on a wire join its net together', () => {
    const schematic = newSheet()
        .wire(100, 200, 900, 200)
        .pins('N1', [500, 200.004])
        .powerPort('RAIL_A', 500, 200.004)
        .port('GATE_A', 500, 200.004, { alignment: 2 })
        .pins('N2', [100, 400])
        .wire(100, 400, 160, 400)
        .powerPort('RAIL_A', 160, 400)
        .schematic()

    assert.deepEqual(schematic.nets.map(outline), [
        {
            name: 'RAIL_A',
            powerPorts: ['RAIL_A', 'RAIL_A'],
            pins: ['N1.1', 'N2.1'],
            ports: ['GATE_A']
        }
    ])
    assert.equal(schematic.nets[0].segments.length, 2)
})

/**
 * Verifies a line that is drawn and not wired connects nothing, and does not
 * keep a wire at the same place from doing so.
 */
test('a drawn line connects nothing', () => {
    const open = newSheet()
        .pins('N1', [500, 200.004])
        .port('GATE_A', 60, 200)
        .drawnLine(100, 200, 900, 200)
        .schematic()
    const wired = newSheet()
        .pins('N1', [500, 200.004])
        .port('GATE_A', 60, 200)
        .drawnLine(100, 200, 900, 200)
        .wire(100, 200, 100, 260)
        .wire(500, 200, 500, 900)
        .schematic()

    assert.deepEqual(open.nets.map(outline), [{ name: 'UnknownNet0' }])
    assert.deepEqual([openEnds(open).ports, openEnds(open).pins], [1, 1])
    assert.deepEqual([openEnds(wired).ports, openEnds(wired).pins], [0, 0])
})

/**
 * Verifies objects that meet beside a drawn line are one net like anywhere
 * else. Only those that the historical net builder has found on the line stay
 * as they are.
 */
test('objects that meet beside a drawn line are connected', () => {
    const nets = (y) =>
        newSheet()
            .pins('N1', [500, y])
            .powerPort('RAIL_A', 500, y)
            .drawnLine(100, 200, 900, 200)
            .schematic()
            .nets.map((net) => [
                net.name,
                net.segments.length,
                net.pins.length,
                net.powerPorts.length
            ])

    assert.deepEqual(nets(200), [['RAIL_A', 1, 1, 1]])
    assert.deepEqual(nets(200.1), [
        ['UnknownNet0', 1, 0, 0],
        ['RAIL_A', 0, 1, 1]
    ])
})

/**
 * Verifies a place that belongs to several nets connects nothing: a bus,
 * also where a wire ends on it, and the crossing of two wires.
 */
test('an object on a bus or on crossing wires stays open', () => {
    const bus = newSheet()
        .bus(140, 40, 140, 900)
        .port('GATE_A', 100, 100)
        .port('GATE_B', 100, 200)
        .wire(140, 200, 200, 200)
        .pins('N1', [140.004, 500])
        .powerPort('RAIL_A', 140.004, 500)
        .schematic()
    const crossing = newSheet()
        .wire(100, 500, 900, 500)
        .wire(500, 100, 500, 900)
        .port('GATE_A', 460, 500)
        .pins('N1', [500.004, 499.996])
        .schematic()

    assert.deepEqual(bus.nets.map(outline), [{ name: 'UnknownNet0' }])
    assert.deepEqual([openEnds(bus).ports, openEnds(bus).pins], [2, 1])
    assert.deepEqual(
        crossing.nets.map((net) => [net.ports.length, net.pins.length]),
        [
            [0, 0],
            [1, 0]
        ]
    )
    assert.equal(openEnds(crossing).pins, 1)
})

/**
 * Verifies a net lists every object once when the stage adds to it, however
 * many wires and ends of the object meet, and keeps the order it had.
 */
test('a completed net lists its objects once', () => {
    const sheet = newSheet()
        .wire(100, 100, 900, 100)
        .wire(100, 100, 100, 300)
        .wire(100, 300, 140, 300)
        .wire(180, 300, 900, 300)
        .wire(900, 300, 900, 100)
        .port('GATE_A', 140, 300)
        .port('GATE_B', 900, 100, { alignment: 2 })
        .pins('N1', [300, 100], [500, 100.004], [300, 300])
        .powerPort('RAIL_A', 400, 100)
        .offSheetConnector('LINK_A', 600, 100)
        .netLabel('LINE_A', 700, 100)
        .junction(800, 100)
        .busEntry(200, 100, 210, 110)
        .busEntry(440, 100, 450, 100)
        .sheetSymbol(900, 220, [{ name: 'LANE_A', step: 2, side: 'left' }])
    const historical = sheet.historicalDocument()
    const before = structuredClone(historical)
    const [{ ports, segments }] =
        AltiumSchematicContactNetNormalizer.normalize(historical).schematic.nets
    const { native } = sheet.parse().extensions.altium
    const [net, ...others] = native.schematic.nets

    assert.deepEqual(historical, before)
    assert.deepEqual(ports, historical.schematic.ports)
    assert.equal(segments, historical.schematic.nets[0].segments)
    assert.deepEqual(others, [])
    assert.deepEqual(outline(net), {
        name: 'RAIL_A',
        labels: ['LINE_A'],
        powerPorts: ['RAIL_A', 'LINK_A'],
        connectors: ['LINK_A'],
        pins: ['N1.1', 'N1.3', 'N1.2'],
        ports: ['GATE_A', 'GATE_B'],
        junctions: [[800, 100]],
        busEntries: [
            [200, 100],
            [440, 100]
        ],
        sheetEntries: ['LANE_A']
    })
    assert.equal(AltiumSchematicContactNetNormalizer.normalize(native), native)
})

/**
 * Verifies the drawing links a port to the net of the wire at either end.
 */
test('the drawing links a port to the net of its wire', () => {
    const { native } = newSheet()
        .port('GATE_A', 100, 100, { alignment: 2 })
        .wire(40, 100, 100, 100)
        .netLabel('LINE_A', 60, 100)
        .parse().extensions.altium
    const [, sidecar] = /<metadata[^>]*>([^<]*)<\/metadata>/u.exec(
        SchematicSvgRenderer.render(native)
    )
    const { elements } = JSON.parse(sidecar.replaceAll('&quot;', '"'))

    assert.deepEqual(
        elements
            .filter((element) => element.primitive === 'port')
            .map((element) => element.net),
        ['LINE_A']
    )
})
