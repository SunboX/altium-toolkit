// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory
const FREE = '|OwnerPartId=-1'

/**
 * Builds the ownership fields of a drawn record.
 * @param {number} owner Owner index of the record.
 * @param {number | null} indexInSheet Drawing order within the owner; null stores none.
 * @returns {string}
 */
function owned(owner, indexInSheet) {
    return (
        '|OwnerIndex=' +
        owner +
        (indexInSheet === null ? '' : '|IndexInSheet=' + indexInSheet) +
        '|OwnerPartId=1'
    )
}

/**
 * Parses fake records and asserts that every id names one element and every
 * reference finds exactly one.
 * @param {string[]} records Records after the sheet, which is object zero.
 * @param {string[]} [auxiliaryRecords] Records of the auxiliary stream.
 * @returns {Record<string, any>} Canonical document.
 */
function parseDistinct(records, auxiliaryRecords) {
    const document = Records.parse(Records.document(records, auxiliaryRecords))

    assert.deepEqual(Probe.sharedIds(document.model), [])
    assert.deepEqual(Probe.looseReferences(document), [])

    return document
}

/**
 * Lists the net names the rows of one type refer to, in row order.
 * @param {object[]} model Canonical rows.
 * @param {string} [type] Element type; the wire traces by default.
 * @returns {string[][]}
 */
function tracedNets(model, type = 'source_trace') {
    const names = new Map(
        Probe.rows(model, 'source_net').map((net) => [
            net.source_net_id,
            net.name
        ])
    )

    return Probe.rows(model, type).map((row) =>
        row.connected_source_net_ids.map((id) => names.get(id))
    )
}

/**
 * Verifies primitives of different parts that store the same drawing order
 * are named by their owner, and that sheet-level primitives keep the drawing
 * order alone.
 */
test('drawn primitives are named by their drawing order within their owner', () => {
    const { model } = parseDistinct([
        ...Records.designatedPart(1, 'R1', 60),
        Records.path(
            '6',
            [
                [60, 100],
                [70, 100]
            ],
            owned(1, 4)
        ),
        '|RECORD=12' +
            owned(1, 4) +
            '|Location.X=60|Location.Y=100|Radius=5|StartAngle=0|EndAngle=90|LineWidth=1|Color=255',
        ...Records.designatedPart(5, 'R2', 200),
        Records.path(
            '6',
            [
                [200, 100],
                [210, 100]
            ],
            owned(5, 4)
        ),
        '|RECORD=12' +
            owned(5, 4) +
            '|Location.X=200|Location.Y=100|Radius=5|StartAngle=0|EndAngle=90|LineWidth=1|Color=255',
        Records.path(
            '6',
            [
                [20, 40],
                [40, 40]
            ],
            '|IndexInSheet=4' + FREE
        )
    ])

    assert.deepEqual(Probe.ids(model, 'schematic_line'), [
        'owner_1_4',
        'owner_5_4',
        '4'
    ])
    assert.deepEqual(Probe.ids(model, 'schematic_arc'), [
        'owner_1_4',
        'owner_5_4'
    ])
    assert.deepEqual(Probe.ids(model, 'schematic_text'), [
        'owner_1_designator',
        'owner_5_designator'
    ])
})

/**
 * Verifies rows that still ask for one id are told apart: a record without
 * a stored drawing order whose stand-in order is the one of its neighbour,
 * and the segments of a polyline that run into the order of the next record.
 */
test('drawn primitives with the same order keep ids of their own', () => {
    const { model } = parseDistinct([
        ...Records.designatedPart(1, 'R1', 60),
        Records.path(
            '6',
            [
                [60, 100],
                [70, 100]
            ],
            owned(1, 1)
        ),
        Records.path(
            '6',
            [
                [60, 90],
                [70, 90]
            ],
            owned(1, null)
        )
    ])
    const long = parseDistinct([
        Records.path(
            '6',
            Array.from({ length: 103 }, (_, index) => [
                20 + index,
                60 + (index % 2)
            ]),
            '|IndexInSheet=1' + FREE
        ),
        Records.path(
            '6',
            [
                [10, 10],
                [20, 10]
            ],
            '|IndexInSheet=2' + FREE
        )
    ]).model

    assert.deepEqual(Probe.ids(model, 'schematic_line'), [
        'owner_1_1',
        'owner_1_1_2'
    ])
    assert.equal(Probe.rows(long, 'schematic_line').length, 103)
    assert.deepEqual(Probe.ids(long, 'schematic_line').slice(-4), [
        '1_99',
        '2',
        '2_2',
        '2_01'
    ])
})

/**
 * Verifies a text keeps its owner apart from a part that has the same object
 * number in another stream of the document.
 */
test('objects of the auxiliary stream do not join a part of the primary stream', () => {
    const { model } = parseDistinct(
        [
            ...Records.designatedPart(1, 'R1', 60),
            Records.path(
                '6',
                [
                    [60, 100],
                    [70, 100]
                ],
                owned(1, 1)
            )
        ],
        [
            Records.harnessConnector(200),
            Records.harnessConnector(300),
            Records.harnessTypeLabel(1, 'BUNDLE', 300)
        ]
    )
    const owners = Object.fromEntries(
        Probe.rows(model, 'schematic_text').map((row) => [
            row.text,
            row.schematic_component_id
        ])
    )
    const [part] = Probe.rows(model, 'schematic_component')

    assert.deepEqual(owners, {
        R1: part.schematic_component_id,
        BUNDLE: undefined
    })
    assert.equal(
        Probe.rows(model, 'schematic_line')[0].schematic_component_id,
        part.schematic_component_id
    )
})

/**
 * Verifies every wire refers to its net, conductors with one name share a
 * net, and names that only differ in characters an id does not keep are
 * separate nets.
 */
test('wires refer to the net they belong to', () => {
    const { model } = parseDistinct([
        Records.path(
            '27',
            [
                [20, 200],
                [80, 200]
            ],
            '|IndexInSheet=1' + FREE
        ),
        Records.netLabel(2, '+5V', 30, 200),
        Records.path(
            '27',
            [
                [20, 180],
                [80, 180]
            ],
            '|IndexInSheet=3' + FREE
        ),
        Records.netLabel(4, '-5V', 30, 180),
        Records.path(
            '27',
            [
                [20, 160],
                [80, 160],
                [80, 150]
            ],
            '|IndexInSheet=5' + FREE
        ),
        Records.netLabel(6, '+5V', 30, 160),
        Records.path(
            '27',
            [
                [20, 140],
                [80, 140]
            ],
            '|IndexInSheet=7' + FREE
        ),
        Records.netLabel(8, '5V_2', 30, 140)
    ])
    const names = Probe.rows(model, 'source_net').map((net) => net.name)

    assert.deepEqual([...names].sort(), ['+5V', '-5V', '5V_2'])
    assert.equal(Probe.ids(model, 'source_net')[names.indexOf('5V_2')], '5v_2')
    assert.deepEqual(tracedNets(model), [
        ['+5V'],
        ['-5V'],
        ['+5V'],
        ['+5V'],
        ['5V_2']
    ])
})

/**
 * Verifies a wire that belongs to a part takes no part in the nets and
 * therefore names none, instead of a net that does not exist.
 */
test('wires outside every net refer to none', () => {
    const { model } = parseDistinct([
        ...Records.designatedPart(1, 'R1', 60),
        Records.path(
            '27',
            [
                [60, 100],
                [70, 100]
            ],
            owned(1, 1)
        )
    ])

    assert.deepEqual(tracedNets(model), [[]])
})

/**
 * Verifies pins refer to the nets by the same ids as the wires.
 */
test('pins and wires of one net refer to the same element', () => {
    const { model } = parseDistinct([
        ...Records.designatedPart(1, 'J1', 60),
        Records.pin(1, '1', 60, 200),
        Records.pin(1, '2', 60, 180),
        Records.path(
            '27',
            [
                [80, 200],
                [140, 200]
            ],
            '|IndexInSheet=1' + FREE
        ),
        Records.netLabel(2, '+5V', 100, 200),
        Records.path(
            '27',
            [
                [80, 180],
                [140, 180]
            ],
            '|IndexInSheet=3' + FREE
        ),
        Records.netLabel(4, '-5V', 100, 180)
    ])
    const traces = Probe.rows(model, 'source_trace')
    const ports = Probe.rows(model, 'source_port')

    assert.equal(ports.length, 2)
    assert.deepEqual(
        ports.map((port) => port.connected_source_net_ids),
        traces.map((trace) => trace.connected_source_net_ids)
    )
    assert.notDeepEqual(
        ports[0].connected_source_net_ids,
        ports[1].connected_source_net_ids
    )
})

/**
 * Verifies the nets are told apart by their names alone: some run through no
 * wire, two carry one name, one looks like them as an id, and one has no
 * name, so neither the wires nor the names give the number of nets.
 */
test('nets without a wire and nets with one name keep their references', () => {
    const pin = (ownerIndex, designator) => ({
        ownerIndex,
        designator,
        name: 'SIG_' + designator,
        x: Number(ownerIndex) * 10,
        y: Number(designator) * 10
    })
    const wire = (y) => ({ recordType: '27', x1: 0, y1: y, x2: 20, y2: y })
    const nets = [
        { name: 'NET_A', segments: [wire(0)], pins: [pin('3', '1')] },
        {
            name: 'UnknownNet1',
            segments: [],
            pins: [pin('3', '2'), pin('8', '1')]
        },
        { name: 'NET_A', segments: [wire(40)], pins: [pin('8', '2')] },
        {
            name: 'NET-A',
            segments: [],
            pins: [pin('3', '3'), pin('8', '3')]
        },
        { segments: [], pins: [pin('3', '4')] }
    ]
    const model = Probe.projectComposed({
        components: [
            { designator: 'J1', ownerIndex: '3' },
            { designator: 'J2', ownerIndex: '8' }
        ],
        pins: nets.flatMap((net) => net.pins),
        lines: [wire(40), wire(0)],
        nets
    })

    assert.deepEqual(Probe.sharedIds(model), [])
    assert.deepEqual(Probe.looseReferences({ model }), [])
    assert.deepEqual(
        Probe.rows(model, 'source_net').map((net) => net.name),
        ['NET_A', 'UnknownNet1', 'NET-A', 'NET_5']
    )
    assert.deepEqual(tracedNets(model), [['NET_A'], ['NET_A']])
    assert.deepEqual(tracedNets(model, 'source_port'), [
        ['NET_A'],
        ['UnknownNet1'],
        ['UnknownNet1'],
        ['NET_A'],
        ['NET-A'],
        ['NET-A'],
        ['NET_5']
    ])
})

/**
 * Verifies conductors that share a name through a wire with several names
 * are one net, which the wire on which the names meet names, and that other
 * nets stay apart.
 */
test('a wire with several names joins the nets of all of them', () => {
    const wire = (y, indexInSheet) =>
        Records.path(
            '27',
            [
                [80, y],
                [140, y]
            ],
            '|IndexInSheet=' + indexInSheet + FREE
        )
    const { model } = parseDistinct([
        ...Records.designatedPart(1, 'J1', 60),
        Records.pin(1, '1', 60, 200),
        Records.pin(1, '2', 60, 180),
        Records.pin(1, '3', 60, 160),
        wire(200, 1),
        Records.netLabel(2, 'SIG_A', 100, 200),
        wire(180, 3),
        Records.netLabel(4, 'SIG_B', 100, 180),
        wire(160, 5),
        Records.netLabel(6, 'SIG_C', 100, 160),
        wire(140, 7),
        Records.netLabel(8, 'SIG_B', 90, 140),
        Records.netLabel(9, 'SIG_A', 120, 140)
    ])

    assert.deepEqual(
        Probe.rows(model, 'source_net').map((net) => net.name),
        ['SIG_B', 'SIG_C']
    )
    assert.deepEqual(tracedNets(model), [
        ['SIG_B'],
        ['SIG_B'],
        ['SIG_C'],
        ['SIG_B']
    ])
    assert.deepEqual(tracedNets(model, 'source_port'), [
        ['SIG_B'],
        ['SIG_B'],
        ['SIG_C']
    ])
})

/**
 * Verifies names meet along several wires in any order of the nets, a
 * joined net is named like one wire with all the objects, by a power port
 * before an off-sheet connector and before a net label, and wires and net
 * labels refer to it by any of its names.
 */
test('a joined net has the strongest of its names', () => {
    const wire = (y) => ({ recordType: '27', x1: 0, y1: y, x2: 20, y2: y })
    const net = (names, y, members) => ({
        name: names[0],
        segments: [wire(y)],
        ...members
    })
    const labels = (...texts) => texts.map((text) => ({ text }))
    const nets = [
        net(['SIG_A'], 0, { labels: labels('SIG_A', 'SIG_B') }),
        net(['SIG_B'], 10, { labels: labels('SIG_B', 'VCC_IO') }),
        net(['VCC_IO'], 20, { powerPorts: labels('VCC_IO') }),
        net(['LINK'], 30, { crossSheetConnectors: [{ name: 'LINK' }] }),
        net(['SIG_C'], 40, { labels: labels('SIG_C', 'LINK') }),
        net(['GND'], 50, { powerPorts: labels('GND', 'GND_PLL') }),
        net(['GND_PLL'], 60, { powerPorts: labels('GND_PLL') }),
        net(['SIG_D'], 70, { labels: labels('SIG_D') }),
        net(['UnknownNet8'], 80, {})
    ]

    const expected = {
        SIG_A: 'VCC_IO',
        SIG_B: 'VCC_IO',
        VCC_IO: 'VCC_IO',
        LINK: 'LINK',
        SIG_C: 'LINK',
        GND: 'GND',
        GND_PLL: 'GND',
        SIG_D: 'SIG_D',
        UnknownNet8: 'UnknownNet8'
    }

    for (const ordered of [nets, [...nets].reverse()]) {
        const model = Probe.projectComposed({
            lines: ordered.flatMap((row) => row.segments),
            texts: ordered.map((row) => ({
                role: 'net-label',
                text: row.name,
                x: 5,
                y: row.segments[0].y1
            })),
            nets: ordered
        })
        const rows = Probe.rows(model, 'source_net')
        const nameOf = new Map(rows.map((row) => [row.source_net_id, row.name]))

        assert.deepEqual(Probe.sharedIds(model), [])
        assert.deepEqual(Probe.looseReferences({ model }), [])
        assert.deepEqual(rows.map((row) => row.name).sort(), [
            'GND',
            'LINK',
            'SIG_D',
            'UnknownNet8',
            'VCC_IO'
        ])
        assert.deepEqual(
            Object.fromEntries(
                tracedNets(model).map(([name], index) => [
                    ordered[index].name,
                    name
                ])
            ),
            expected
        )
        assert.deepEqual(
            Object.fromEntries(
                Probe.rows(model, 'schematic_net_label').map((label) => [
                    label.text,
                    nameOf.get(label.source_net_id)
                ])
            ),
            expected
        )
    }
})

/**
 * Verifies the ports of sheet entries with one drawing order are told apart,
 * the rows of a sheet symbol avoid the id of a part, and the labels of the
 * symbol are named by their record type.
 */
test('sheet symbols and their entries have ids of their own', () => {
    const { model } = parseDistinct([
        Records.sheetSymbol(1, 20, 280),
        Records.sheetEntry(1, 'A', 1, '|IndexInSheet=4'),
        Records.sheetEntry(1, 'B', 2, '|IndexInSheet=4'),
        Records.sheetName(1, 'ALPHA', 20, 285),
        Records.sheetFileName(1, 'alpha.SchDoc', 20, 215),
        ...Records.designatedPart(6, 'SHEET BOX1', 200)
    ])
    const [symbol] = Probe.rows(model, 'schematic_sheet_symbol')
    const ports = Probe.rows(model, 'source_port')

    assert.deepEqual(
        ports.map((port) => port.name),
        ['A', 'B']
    )
    assert.deepEqual(
        Probe.rows(model, 'schematic_port').map((port) => [
            port.display_pin_label,
            port.schematic_sheet_symbol_id,
            port.source_port_id
        ]),
        ports.map((port) => [
            port.name,
            symbol.schematic_sheet_symbol_id,
            port.source_port_id
        ])
    )
    assert.deepEqual(Probe.ids(model, 'schematic_text'), [
        'owner_1_record_32',
        'owner_1_record_33',
        'owner_6_designator'
    ])
})

/**
 * Verifies a sheet symbol stands for another sheet: neither the symbol nor its
 * entries add a component to the document.
 */
test('sheet symbols are no components', () => {
    const sheets = [
        Records.sheetSymbol(1, 20, 280),
        Records.sheetEntry(1, 'A', 1),
        Records.sheetName(1, 'ALPHA', 20, 285),
        Records.sheetSymbol(2, 120, 280),
        Records.sheetEntry(4, 'A', 1)
    ]
    const componentsOf = (records) => {
        const { model } = parseDistinct(records)
        assert.equal(Probe.rows(model, 'schematic_sheet_symbol').length, 2)
        assert.equal(Probe.rows(model, 'schematic_port').length, 2)
        assert.deepEqual(
            Probe.rows(model, 'source_port').filter(
                (port) => 'source_component_id' in port
            ),
            []
        )
        return Probe.rows(model, 'source_component').map(
            (component) => component.name
        )
    }

    assert.deepEqual(componentsOf(sheets), [])
    assert.deepEqual(
        componentsOf([...sheets, ...Records.designatedPart(6, 'U1', 200)]),
        ['U1']
    )
})

/**
 * Verifies the ids do not depend on how a stream spells its field names.
 */
test('canonical ids do not depend on the spelling of the field names', () => {
    const records = [
        ...Records.designatedPart(1, 'U1', 60, { partCount: 3 }),
        Records.path(
            '6',
            [
                [60, 100],
                [70, 100]
            ],
            owned(1, 4)
        ),
        ...Records.designatedPart(4, 'U1', 200, { partCount: 3, partId: 2 }),
        Records.pin(4, '1', 200, 100, 2),
        Records.sheetSymbol(1, 20, 280),
        Records.sheetEntry(7, 'A', 1)
    ]
    const ids = (document) =>
        document.model.map((element) => element[element.type + '_id'])

    assert.deepEqual(
        ids(parseDistinct(records.map(Records.upperCased))),
        ids(parseDistinct(records))
    )
})
