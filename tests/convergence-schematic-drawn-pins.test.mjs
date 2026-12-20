// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory
// Step from the body to the outer end of a pin. The canonical y axis runs down.
const STEPS = Object.freeze({
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1]
})

/**
 * Parses fake schematic data and asserts that every id names one element and
 * every reference finds exactly one.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {Record<string, any>} Canonical document with its native model.
 */
function parseDistinct(data) {
    const document = Records.parse(data)

    assert.deepEqual(Probe.sharedIds(document.model), [])
    assert.deepEqual(Probe.looseReferences(document), [])

    return document
}

/**
 * Lists the part every pin is drawn with, as the position of its drawn
 * component, or -1 for a pin that names none.
 * @param {object[]} model Canonical rows.
 * @returns {number[]}
 */
function partsOfPins(model) {
    const ids = Probe.rows(model, 'schematic_component').map(
        (part) => part.schematic_component_id
    )

    return Probe.rows(model, 'schematic_port').map((port) =>
        ids.indexOf(port.schematic_component_id)
    )
}

/**
 * Builds one pin record that stands on a side of its part.
 * @param {number} conglomerate Packed side and label flags of the pin.
 * @param {number} length Stored pin length.
 * @param {string} [fields] Further fields.
 * @returns {string}
 */
function sidePin(conglomerate, length, fields = '') {
    return Records.pin(1, String(conglomerate), 100, 120)
        .replace('PinConglomerate=56', 'PinConglomerate=' + conglomerate)
        .replace('PinLength=20', 'PinLength=' + length + fields)
}

/**
 * Lists the ends of every pin line in the native picture.
 * @param {Record<string, any>} document Canonical document.
 * @returns {number[][]} Body end and outer end per pin.
 */
function drawnPinLines(document) {
    const markup = SchematicSvgRenderer.render(
        document.extensions.altium.native
    )

    return [
        ...markup.matchAll(
            /<line class="schematic-pin-line" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/gu
        )
    ].map((match) => match.slice(1).map(Number))
}

/**
 * Lists the ends of every canonical pin: its center and the point its length
 * away in the direction it faces.
 * @param {object[]} model Canonical rows.
 * @returns {number[][]} Body end and outer end per pin.
 */
function canonicalPinLines(model) {
    return Probe.rows(model, 'schematic_port').map((port) => {
        const [stepX, stepY] = STEPS[port.facing_direction]

        return [
            port.center.x,
            port.center.y,
            port.center.x + stepX * port.pin_length,
            port.center.y + stepY * port.pin_length
        ]
    })
}

/**
 * Verifies a pin states its length, so its line in the native picture
 * follows from the canonical row on every side of a part.
 */
test('a pin states the length of the line that the picture draws', () => {
    const document = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 100),
            sidePin(56, 20),
            sidePin(57, 30),
            sidePin(58, 10),
            sidePin(59, 40)
        ])
    )
    const ports = Probe.rows(document.model, 'schematic_port')

    assert.deepEqual(
        ports.map((port) => [port.facing_direction, port.pin_length]).sort(),
        [
            ['down', 40],
            ['left', 10],
            ['right', 20],
            ['up', 30]
        ]
    )
    assert.deepEqual(canonicalPinLines(document.model), drawnPinLines(document))
})

/**
 * Verifies the decimals of a stored pin length reach the canonical row.
 */
test('a pin states the decimals of its length', () => {
    const { model } = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 100),
            sidePin(56, 19, '|PinLength_Frac=68500')
        ])
    )

    assert.deepEqual(
        Probe.rows(model, 'schematic_port').map((port) => port.pin_length),
        [19.685]
    )
})

/**
 * Verifies the pins of a multi-part component name the part that draws them,
 * although all parts share their source component.
 */
test('a pin names the drawn part of a multi-part component', () => {
    const { model } = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { partCount: 3, partId: 1 }),
            Records.pin(1, '1', 60, 100),
            Records.pin(1, '2', 60, 80),
            ...Records.designatedPart(5, 'U1', 300, {
                partCount: 3,
                partId: 2
            }),
            Records.pin(5, '3', 300, 100, 2)
        ])
    )

    assert.equal(Probe.rows(model, 'source_component').length, 1)
    assert.deepEqual(partsOfPins(model), [0, 0, 1])
})

/**
 * Verifies parts that merely share a designator keep their own pins.
 */
test('a pin names its own part where several share the designator', () => {
    const records = [
        ...Records.designatedPart(1, 'J1', 60),
        Records.pin(1, '1', 60, 100),
        ...Records.designatedPart(4, 'J1', 300),
        Records.pin(4, '1', 300, 100),
        Records.pin(4, '2', 300, 80)
    ]

    for (const data of [
        Records.document(records),
        Records.recordText(records)
    ]) {
        const { model } = parseDistinct(data)
        const parts = Probe.rows(model, 'schematic_component')
        const ports = Probe.rows(model, 'schematic_port')

        assert.deepEqual(partsOfPins(model), [0, 1, 1])
        assert.deepEqual(
            Probe.rows(model, 'source_port').map(
                (port) => port.source_component_id
            ),
            ports.map(
                (port) =>
                    parts.find(
                        (part) =>
                            part.schematic_component_id ===
                            port.schematic_component_id
                    ).source_component_id
            )
        )
    }
})

/**
 * Verifies a pin that no part owns names no drawn component and keeps its
 * length, since the sheet draws it all the same.
 */
test('a pin without a known part names no drawn component', () => {
    const { model } = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60),
            Records.pin(1, '1', 60, 100),
            Records.pin(900, '2', 300, 100)
        ])
    )
    const ports = Probe.rows(model, 'schematic_port')

    assert.deepEqual(partsOfPins(model), [0, -1])
    assert.equal(Object.hasOwn(ports[1], 'schematic_component_id'), false)
    assert.equal(ports[1].pin_length, 20)
})

/**
 * Verifies the pins of a composed schematic find their drawn part by owner
 * index or by name, and that a length is stated only where one is drawn.
 */
test('pins of a composed schematic name their drawn part', () => {
    const model = Probe.projectComposed({
        components: [
            { designator: 'J1', ownerIndex: '3' },
            { designator: 'J1', ownerIndex: '8' },
            { designator: 'J2' }
        ],
        pins: [
            { ownerIndex: '8', componentDesignator: 'J1', length: 12.5 },
            { ownerIndex: '3', componentDesignator: 'J1', length: 0 },
            { owner: 'J2' }
        ].map((pin, index) => ({
            ...pin,
            designator: String(index + 1),
            orientation: 'left',
            x: 10 * index,
            y: 0
        }))
    })

    assert.deepEqual(partsOfPins(model), [1, 0, 2])
    assert.deepEqual(
        Probe.rows(model, 'schematic_port').map((port) => port.pin_length),
        [12.5, undefined, undefined]
    )
})

/**
 * Verifies the entries of a sheet symbol stay with their symbol and state no
 * length, because they stand on its edge without a line.
 */
test('sheet entries name no drawn component and no length', () => {
    const { model } = parseDistinct(
        Records.document([
            Records.sheetSymbol(1, 100, 300),
            Records.sheetEntry(1, 'LANE_A', 1)
        ])
    )
    const [symbol] = Probe.rows(model, 'schematic_sheet_symbol')
    const [entry] = Probe.rows(model, 'schematic_port')

    assert.equal(
        entry.schematic_sheet_symbol_id,
        symbol.schematic_sheet_symbol_id
    )
    assert.equal(Object.hasOwn(entry, 'schematic_component_id'), false)
    assert.equal(Object.hasOwn(entry, 'pin_length'), false)
})
