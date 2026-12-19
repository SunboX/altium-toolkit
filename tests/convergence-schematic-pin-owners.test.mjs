// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory

/**
 * Builds one fake pin record.
 * @param {number | string} owner Owner index of the pin.
 * @param {string} number Pin number.
 * @param {number} x Pin x position.
 * @param {number} y Pin y position.
 * @returns {string} Record text.
 */
function pin(owner, number, x, y) {
    return (
        `|RECORD=2|OwnerIndex=${owner}|OwnerPartId=1|PinConglomerate=48` +
        `|PinLength=10|Location.X=${x}|Location.Y=${y}` +
        `|Name=${number}|Designator=${number}`
    )
}

/**
 * Builds one fake designator record.
 * @param {number} owner Owner index of the designator.
 * @param {string} label Designator text.
 * @param {number} x Text x position.
 * @returns {string} Record text.
 */
function designator(owner, label, x) {
    return (
        `|RECORD=34|OwnerIndex=${owner}|IndexInSheet=-1|OwnerPartId=-1` +
        `|Location.X=${x}|Location.Y=140|FontID=1|Text=${label}` +
        '|Name=Designator'
    )
}

/**
 * Builds one fake wire record.
 * @param {number} x1 Start x position.
 * @param {number} y1 Start y position.
 * @param {number} x2 End x position.
 * @param {number} y2 End y position.
 * @returns {string} Record text.
 */
function wire(x1, y1, x2, y2) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
        `|X1=${x1}|Y1=${y1}|X2=${x2}|Y2=${y2}`
    )
}

/**
 * Builds the records of two parts with two pins each. A wire reaches the
 * first part only, so no net knows the pins of the second part. The sheet
 * is native object zero, which makes the parts the objects one and five.
 * @param {string} label Designator of the second part.
 * @returns {string[]} Record texts after the sheet.
 */
function twoParts(label) {
    return [
        Records.part(20, 'A', 100),
        pin(1, '1', 110, 120),
        pin(1, '2', 110, 100),
        designator(1, 'Q1', 100),
        Records.part(30, 'B', 300),
        pin(5, '1', 310, 120),
        pin(5, '2', 310, 100),
        designator(5, label, 300),
        wire(120, 120, 200, 120)
    ]
}

/**
 * Lists the pin numbers of every component of a canonical model.
 * @param {object[]} model Canonical document elements.
 * @returns {Record<string, number[]>} Pin numbers by component name.
 */
function pinsByComponent(model) {
    const ports = model.filter((element) => element.type === 'source_port')

    return Object.fromEntries(
        model
            .filter((element) => element.type === 'source_component')
            .map((component) => [
                component.name,
                ports
                    .filter(
                        (port) =>
                            port.source_component_id ===
                            component.source_component_id
                    )
                    .map((port) => port.pin_number)
            ])
    )
}

/**
 * Lists the ports that name no component.
 * @param {object[]} model Canonical document elements.
 * @returns {object[]} Source ports without an owner.
 */
function unownedPorts(model) {
    return model.filter(
        (element) =>
            element.type === 'source_port' &&
            !Object.hasOwn(element, 'source_component_id')
    )
}

/**
 * Verifies a part keeps its pins when none of them is on a net.
 */
test('pins without a net belong to the component their owner index addresses', () => {
    const document = Records.parse(Records.document(twoParts('Q2')))
    const { nets } = document.extensions.altium.native.schematic

    assert.deepEqual(
        nets.flatMap((net) => net.pins.map((row) => row.componentDesignator)),
        ['Q1']
    )
    assert.deepEqual(pinsByComponent(document.model), {
        Q1: [1, 2],
        Q2: [1, 2]
    })
    assert.deepEqual(unownedPorts(document.model), [])
})

/**
 * Verifies parts without a designator own their pins as well.
 */
test('pins belong to a component without a designator', () => {
    const records = twoParts('Q2').filter(
        (record) => !record.includes('Text=Q2')
    )
    const { model } = Records.parse(Records.document(records))
    const pins = pinsByComponent(model)

    assert.equal(Object.keys(pins).length, 2)
    assert.deepEqual(Object.values(pins), [
        [1, 2],
        [1, 2]
    ])
})

/**
 * Verifies an owner index that addresses no object leaves the pin without a
 * component, next to parts whose pins keep their owner.
 */
test('a pin without a resolvable owner creates no component', () => {
    const { model } = Records.parse(
        Records.document([
            ...twoParts('Q2'),
            pin(900, '1', 350, 200),
            pin(900, '7', 350, 220)
        ])
    )
    const ports = unownedPorts(model)

    assert.deepEqual(pinsByComponent(model), { Q1: [1, 2], Q2: [1, 2] })
    assert.deepEqual(
        ports.map((port) => port.pin_number),
        [1, 7]
    )
    // The pins stay on the sheet, each with its own place.
    assert.equal(new Set(ports.map((port) => port.source_port_id)).size, 2)
    for (const port of ports) {
        assert.equal(
            model.filter(
                (element) =>
                    element.type === 'schematic_port' &&
                    element.source_port_id === port.source_port_id
            ).length,
            1
        )
    }
})

/**
 * Verifies a component whose name looks like a pin number is kept and takes
 * no pins of others.
 */
test('a component named like a pin number owns its own pins only', () => {
    const { model } = Records.parse(
        Records.document([...twoParts('1'), pin(900, '1', 350, 200)])
    )

    assert.deepEqual(pinsByComponent(model), { Q1: [1, 2], 1: [1, 2] })
    assert.equal(unownedPorts(model).length, 1)
})

/**
 * Verifies one stray owner index does not change the owner of other pins.
 */
test('an owner index that leads nowhere says nothing about other pins', () => {
    // The drawing order of the first part is next to the object number of
    // the second, which the historical lookup takes for the first part.
    const records = [Records.part(4, 'A', 100), ...twoParts('Q2').slice(1)]
    const strays = {
        'pin without an owner': pin(900, '7', 350, 220),
        'designator without an owner': designator(900, 'Q3', 500),
        'sheet entry that a part owns':
            '|RECORD=16|OwnerIndex=1|Side=0|DistanceFromTop=1|Name=IN'
    }

    for (const [name, stray] of Object.entries(strays)) {
        const { model } = Records.parse(Records.document([...records, stray]))

        assert.deepEqual(
            pinsByComponent(model),
            { Q1: [1, 2], Q2: [1, 2] },
            name
        )
    }
})

/**
 * Verifies records recovered from text, which carry no object numbers, find
 * their component through the historical owner lookup.
 */
test('pins of recovered text records find their component without a net', () => {
    const { model } = Records.parse(Records.recordText(twoParts('Q2')))

    assert.deepEqual(pinsByComponent(model), { Q1: [1, 2], Q2: [1, 2] })
})

/**
 * Verifies a pin that addresses another record than a part shows that the
 * owner indexes of the document are no native object numbers.
 */
test('owner indexes with another identity go through the historical lookup', () => {
    // These owner indexes repeat the drawing order of the parts. The second
    // one is also the object number of the first designator.
    const { model } = Records.parse(
        Records.document([
            Records.part(1, 'A', 100),
            pin(1, '1', 110, 120),
            designator(1, 'Q1', 100),
            Records.part(3, 'B', 300),
            pin(3, '2', 310, 120),
            designator(3, 'Q2', 300)
        ])
    )

    assert.deepEqual(pinsByComponent(model), { Q1: [1], Q2: [2] })
    assert.deepEqual(unownedPorts(model), [])
})
