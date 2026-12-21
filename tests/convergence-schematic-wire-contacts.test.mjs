// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicConnectivityReport } from '../src/convergence/AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicWireContacts } from '../src/convergence/AltiumSchematicWireContacts.mjs'
import { SchematicConnectivityQaBuilder } from '../src/core/altium/SchematicConnectivityQaBuilder.mjs'

/**
 * Creates a generator of repeatable pseudo random numbers.
 * @param {number} seed Start value.
 * @returns {(limit: number) => number} Returns an integer below the limit.
 */
function repeatable(seed) {
    let state = seed

    return (limit) => {
        state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff

        return state % limit
    }
}

/**
 * Builds one fake line row.
 * @param {number} x1 Start x.
 * @param {number} y1 Start y.
 * @param {number} x2 End x.
 * @param {number} y2 End y.
 * @returns {{ x1: number, y1: number, x2: number, y2: number }}
 */
function line(x1, y1, x2, y2) {
    return { x1, y1, x2, y2 }
}

/**
 * Lists the wire contacts that the historical report finds.
 * @param {Record<string, any>[]} lines Line rows.
 * @param {{ x: number, y: number }[]} junctions Junctions.
 * @returns {Record<string, any>[]}
 */
function historicalContacts(lines, junctions) {
    return SchematicConnectivityQaBuilder.build({
        nets: [],
        lines,
        texts: [],
        pins: [],
        ports: [],
        junctions,
        sheetEntries: [],
        harnesses: null
    }).findings.filter(({ code }) => code.endsWith('unjunctioned-tee-contact'))
}

/**
 * Builds a fake sheet with lines of every kind on a coarse grid, so that
 * many of them touch.
 * @param {(limit: number) => number} random Number generator.
 * @returns {{ lines: Record<string, any>[], junctions: { x: number, y: number }[] }}
 */
function randomSheet(random) {
    const offsets = [0, 0, 0, 0.004, 0.01, 0.02, -0.01, 5]
    const coordinate = () =>
        random(24) * 10 - 40 + offsets[random(offsets.length)]
    const lines = Array.from({ length: 60 }, () => {
        const x = coordinate()
        const y = coordinate()

        switch (random(6)) {
            case 0:
                return line(x, y, coordinate(), coordinate())
            case 1:
                return line(x, y, x, y)
            case 2:
                return line(x, y, x + 1_000, y)
            case 3:
                return line(x, y, x, coordinate())
            default:
                return line(x, y, coordinate(), y)
        }
    })
    const junctions = Array.from({ length: random(12) }, () => ({
        x: coordinate(),
        y: coordinate()
    }))

    return { lines, junctions }
}

test('wire contacts are found where an end meets another line between its ends', () => {
    const lines = [
        line(0, 0, 100, 0),
        line(50, 0, 50, 40),
        line(100, 0, 100, 40),
        line(20, 0, 20, -30),
        line(0, 40, 200, 40)
    ]

    assert.deepEqual(
        AltiumSchematicWireContacts.findings(lines, [{ x: 20, y: 0 }]).map(
            ({ x, y, segmentIndex, touchedSegmentIndex }) => [
                x,
                y,
                segmentIndex,
                touchedSegmentIndex
            ]
        ),
        [
            [50, 0, 1, 0],
            [50, 40, 1, 4],
            [100, 40, 2, 4]
        ]
    )
})

test('wire contacts are those of the historical report at the limits of touching', () => {
    const steps = [-0.03, -0.015, -0.01, -0.005, 0, 0.005, 0.01, 0.015, 0.03]
    // Lines of every direction, short and long, on and beside the borders
    // of the strips by which they are looked up.
    const touched = [
        line(20, 10, 60, 10),
        line(20, 9.995, 21, 9.995),
        line(10, 20, 10, 60),
        line(9.995, 20, 9.995, 21),
        line(20, 20, 60, 60),
        line(0, 0, 1_000, 1_000),
        line(-1_000, 990, 1_000, -1_010),
        line(-500, 0, 500, 0)
    ]
    let contacts = 0

    for (const other of touched) {
        for (const share of [0, 0.5, 1]) {
            const x = other.x1 + (other.x2 - other.x1) * share
            const y = other.y1 + (other.y2 - other.y1) * share

            for (const dx of steps) {
                for (const dy of steps) {
                    const lines = [
                        line(x + dx, y + dy, x + 333, y + 777),
                        other
                    ]

                    for (const junctions of [[], [{ x: x + 0.005, y }]]) {
                        const expected = historicalContacts(lines, junctions)

                        assert.deepEqual(
                            AltiumSchematicWireContacts.findings(
                                lines,
                                junctions
                            ),
                            expected,
                            JSON.stringify({ lines, junctions })
                        )
                        contacts += expected.length
                    }
                }
            }
        }
    }

    assert.ok(contacts > 100, String(contacts))
})

test('wire contacts are those of the historical report on random sheets', () => {
    const random = repeatable(7)
    let contacts = 0

    for (let round = 0; round < 60; round += 1) {
        const { lines, junctions } = randomSheet(random)
        const expected = historicalContacts(lines, junctions)

        assert.deepEqual(
            AltiumSchematicWireContacts.findings(lines, junctions),
            expected
        )
        contacts += expected.length
    }

    assert.ok(contacts > 1_000)
})

test('connectivity report lists wire contacts between its other findings', () => {
    const objects = {
        nets: [
            { name: 'LANE_A', pins: [], segments: [], labels: [] },
            { name: 'LANE_B', pins: [], segments: [], labels: [] }
        ],
        lines: [line(0, 0, 100, 0), line(50, 0, 50, 40)],
        texts: [
            { recordType: '25', x: 300, y: 300, text: 'LANE_C', color: '#000' }
        ],
        pins: [
            {
                x: 500,
                y: 500,
                name: 'EN',
                designator: '1',
                labelMode: 'hidden',
                electricalType: 'power',
                ownerIndex: '1'
            }
        ],
        ports: [{ x: 10, y: 90, width: 40, height: 10, name: 'PORT_A' }],
        junctions: [{ x: 700, y: 700 }],
        sheetEntries: [],
        harnesses: null
    }
    const report = AltiumSchematicConnectivityReport.build(objects)

    assert.equal(report.summary.unjunctionedTeeContactCount, 1)
    assert.equal(
        JSON.stringify(report),
        JSON.stringify(SchematicConnectivityQaBuilder.build(objects))
    )
})

test('connectivity report without wire contacts is the historical report', () => {
    const objects = {
        nets: [],
        lines: [line(0, 0, 100, 0), line(100, 0, 100, 40)],
        texts: [],
        pins: [],
        ports: [],
        junctions: [],
        sheetEntries: [],
        harnesses: null
    }

    assert.deepEqual(
        AltiumSchematicConnectivityReport.build(objects),
        SchematicConnectivityQaBuilder.build(objects)
    )
})
