// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicContactNetNormalizer } from '../src/convergence/AltiumSchematicContactNetNormalizer.mjs'
import { SchematicContactSheetTestFactory } from './core/SchematicContactSheetTestFactory.mjs'
import { SchematicNetOutlineTestHelper } from './core/SchematicNetOutlineTestHelper.mjs'

const { outline, openEnds } = SchematicNetOutlineTestHelper

// One object for every member list of a net, placed by the point at which it
// connects.
const OBJECTS = {
    labels: (sheet, x, y) => sheet.netLabel('LINE_A', x, y),
    powerPorts: (sheet, x, y) => sheet.powerPort('RAIL_A', x, y),
    crossSheetConnectors: (sheet, x, y) =>
        sheet.offSheetConnector('LINK_A', x, y),
    pins: (sheet, x, y) => sheet.pins('N3', [x, y]),
    ports: (sheet, x, y) => sheet.port('GATE_A', x - 40, y),
    junctions: (sheet, x, y) => sheet.junction(x, y),
    busEntries: (sheet, x, y) => sheet.busEntry(x, y, x + 10, y + 10),
    sheetEntries: (sheet, x, y) =>
        sheet.sheetSymbol(x, y + 20, [
            { name: 'LANE_A', step: 2, side: 'left' }
        ])
}

// Where the objects are placed, seen from the junction. The historical net
// builder joins wires that hold the same supply symbol by its name, so such
// a symbol is placed beside the wires, where that builder misses it.
const SHIFTS = { powerPorts: [0.004], crossSheetConnectors: [0.004] }

/**
 * Starts one fake sheet.
 * @returns {SchematicContactSheetTestFactory}
 */
function newSheet() {
    return new SchematicContactSheetTestFactory()
}

/**
 * Starts one fake sheet with two wires that cross at 500 / 500 and a pin at
 * each of their four ends.
 * @returns {SchematicContactSheetTestFactory}
 */
function crossingSheet() {
    return newSheet()
        .wire(500, 100, 500, 900)
        .wire(100, 500, 900, 500)
        .pins('N1', [500, 100], [500, 900])
        .pins('N2', [100, 500], [900, 500])
}

/**
 * Starts the same sheet with four wires that end where the two wires cross,
 * which makes them one net by their ends.
 * @returns {SchematicContactSheetTestFactory}
 */
function meetingSheet() {
    return newSheet()
        .wire(500, 100, 500, 500)
        .wire(500, 500, 500, 900)
        .wire(100, 500, 500, 500)
        .wire(500, 500, 900, 500)
        .pins('N1', [500, 100], [500, 900])
        .pins('N2', [100, 500], [900, 500])
}

/**
 * Describes the nets of a schematic with the members of each in one order.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, any>[]}
 */
function sortedOutlines(schematic) {
    return schematic.nets.map((net) =>
        Object.fromEntries(
            Object.entries(outline(net)).map(([field, value]) => [
                field,
                Array.isArray(value) ? [...value].sort() : value
            ])
        )
    )
}

/**
 * Verifies a junction is what tells a connection from a mere crossing, in
 * the nets, the connectivity report and the canonical elements.
 */
test('a junction makes crossing wires one net', () => {
    const sourceNets = (document) =>
        document.model
            .filter((element) => element.type === 'source_net')
            .map((element) => [
                element.name,
                document.model
                    .filter(
                        (port) =>
                            port.type === 'source_port' &&
                            port.connected_source_net_ids?.includes(
                                element.source_net_id
                            )
                    )
                    .map((port) => port.name)
            ])
    const apart = crossingSheet().netLabel('LINE_A', 200, 500).parse()
    const joined = crossingSheet()
        .netLabel('LINE_A', 200, 500)
        .junction(500, 500)
        .parse()
    const [before, after] = [apart, joined].map(
        (document) => document.extensions.altium.native.schematic
    )

    assert.deepEqual(
        before.nets.map((net) => [net.name, outline(net).pins]),
        [
            ['UnknownNet0', ['N1.1', 'N1.2']],
            ['LINE_A', ['N2.1', 'N2.2']]
        ]
    )
    assert.deepEqual(after.nets.map(outline), [
        {
            name: 'LINE_A',
            labels: ['LINE_A'],
            pins: ['N1.1', 'N1.2', 'N2.1', 'N2.2'],
            junctions: [[500, 500]]
        }
    ])
    assert.equal(after.nets[0].segments.length, 2)
    assert.equal(openEnds(before).unnamed, 1)
    assert.deepEqual(openEnds(after), {
        unnamed: 0,
        labels: 0,
        ports: 0,
        pins: 0,
        junctions: 0
    })
    assert.equal(after.connectivityQa.summary.netCount, 1)
    assert.deepEqual(
        sourceNets(apart).map(([name, pins]) => [name, pins.length]),
        [
            ['UnknownNet0', 2],
            ['LINE_A', 2]
        ]
    )
    assert.deepEqual(
        sourceNets(joined).map(([name, pins]) => [name, pins.length]),
        [['LINE_A', 4]]
    )
    assert.deepEqual(
        joined.diagnostics.filter((diagnostic) =>
            diagnostic.message.includes('explicit net names')
        ),
        []
    )
})

/**
 * Verifies the junction has to lie on both wires or within its reach of them,
 * whatever the length of the wires.
 */
test('a junction joins only the wires at its place', () => {
    for (const length of [20, 400, 3000]) {
        for (const [dx, dy, nets] of [
            [0, 0, 1],
            [0.0099, 0, 1],
            [-0.1, 0.1575, 1],
            [0.1599, 0, 1],
            [0.1601, 0, 2],
            [0, -0.2, 2],
            [5, 0, 2]
        ]) {
            const schematic = newSheet()
                .wire(500, 500 - length, 500, 500 + length)
                .wire(500 - length, 500, 500 + length, 500)
                .junction(500 + dx, 500 + dy)
                .schematic()

            assert.equal(
                schematic.nets.length,
                nets,
                `length ${length}, shift ${dx} / ${dy}`
            )
        }
    }
})

/**
 * Verifies a junction that touches the end of one wire takes in the other
 * wire within its reach.
 */
test('a junction joins a wire that ends beside a long wire', () => {
    for (const [shift, nets] of [
        [0, 1],
        [0.053, 1],
        [0.1599, 1],
        [0.1601, 2]
    ]) {
        const schematic = newSheet()
            .wire(500, 100, 500, 900)
            .wire(500 + shift, 500, 700, 500)
            .junction(500 + shift, 500)
            .schematic()

        assert.equal(schematic.nets.length, nets, `shift ${shift}`)
    }
})

/**
 * Verifies one junction joins all wires through it, several junctions join
 * their wires in a chain, and the remaining nets keep their place and number.
 */
test('junctions join any number of wires', () => {
    const star = newSheet()
        .wire(500, 100, 500, 900)
        .wire(100, 500, 900, 500)
        .wire(100, 100, 900, 900)
        .junction(500, 500)
        .schematic()
    const chain = newSheet()
        .wire(100, 40, 160, 40)
        .wire(200, 100, 200, 900)
        .wire(400, 110, 400, 900)
        .wire(600, 120, 600, 900)
        .wire(100, 300, 900, 300)
        .wire(100, 700, 900, 700)
        .junction(200, 300)
        .junction(400, 300)
        .junction(400, 700)
        .schematic()

    assert.deepEqual(
        star.nets.map((net) => net.segments.length),
        [3]
    )
    assert.deepEqual(
        chain.nets.map((net) => [
            net.name,
            net.segments.map(({ x1, y1 }) => [x1, y1])
        ]),
        [
            ['UnknownNet0', [[100, 40]]],
            [
                'UnknownNet1',
                [
                    [200, 100],
                    [400, 110],
                    [100, 300],
                    [100, 700]
                ]
            ],
            ['UnknownNet3', [[600, 120]]]
        ]
    )
    assert.deepEqual(outline(chain.nets[1]).junctions, [
        [200, 300],
        [400, 300],
        [400, 700]
    ])
})

/**
 * Verifies the joined net is named like the net of one wire: by its first
 * explicit name, with one warning where the two wires bring different ones.
 */
test('joined wires take one name', () => {
    const document = crossingSheet()
        .netLabel('LINE_A', 500, 200)
        .netLabel('LINE_B', 200, 500)
        .junction(500, 500)
        .parse()
    const supply = crossingSheet()
        .netLabel('LINE_A', 500, 200)
        .powerPort('RAIL_A', 200, 500)
        .wire(1000, 100, 1100, 100)
        .powerPort('RAIL_A', 1000, 100)
        .junction(500, 500)
        .schematic()

    assert.deepEqual(
        document.extensions.altium.native.schematic.nets.map(
            (net) => outline(net).labels
        ),
        [['LINE_A', 'LINE_B']]
    )
    assert.equal(
        document.diagnostics.filter((diagnostic) =>
            diagnostic.message.endsWith('net: LINE_A, LINE_B.')
        ).length,
        1
    )
    assert.deepEqual(
        supply.nets.map((net) => [
            net.name,
            net.segments.length,
            net.powerPorts.length
        ]),
        [['RAIL_A', 3, 2]]
    )
})

/**
 * Verifies the joined net is the one of wires that end at the crossing: an
 * object there is in it once, although it lies on the wires of both nets.
 */
for (const [list, place] of Object.entries(OBJECTS)) {
    test(`a joined crossing holds the ${list} on it once`, () => {
        for (const shift of SHIFTS[list] || [0, 0.004]) {
            const [joined, met] = [crossingSheet(), meetingSheet()].map(
                (sheet) =>
                    place(sheet, 500 + shift, 500 + shift)
                        .junction(500, 500)
                        .schematic()
            )

            assert.equal(joined.nets.length, 1)
            assert.deepEqual(
                sortedOutlines(joined),
                sortedOutlines(met),
                `shift ${shift}`
            )
            assert.deepEqual(openEnds(joined), openEnds(met))
        }
    })
}

/**
 * Verifies a junction connects wires only: the wires on a bus stay different
 * nets, and a line that is drawn takes no part.
 */
test('a junction joins nothing on a bus or on a drawn line', () => {
    const bus = crossingSheet()
        .bus(500, 100, 500, 900)
        .junction(500, 500)
        .schematic()
    const drawing = newSheet()
        .wire(500, 100, 500, 900)
        .drawnLine(100, 500, 900, 500)
        .junction(500, 500)
        .schematic()

    assert.deepEqual(
        bus.nets.map((net) => outline(net).pins),
        [
            ['N1.1', 'N1.2'],
            ['N2.1', 'N2.2']
        ]
    )
    assert.deepEqual(
        drawing.nets.map((net) => net.segments.length),
        [1, 1]
    )
})

/**
 * Verifies the stage leaves the historical model as it is and has nothing to
 * add to its own result.
 */
test('joining crossing wires leaves its input unchanged', () => {
    const sheet = crossingSheet()
        .netLabel('LINE_A', 500, 500)
        .junction(500, 500)
    const historical = sheet.historicalDocument()
    const before = structuredClone(historical)
    const normalized = AltiumSchematicContactNetNormalizer.normalize(historical)

    assert.deepEqual(historical, before)
    assert.equal(historical.schematic.nets.length, 2)
    assert.equal(normalized.schematic.nets.length, 1)
    assert.equal(
        AltiumSchematicContactNetNormalizer.normalize(normalized),
        normalized
    )
})
