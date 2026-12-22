// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CanonicalModelTestProbe } from './core/CanonicalModelTestProbe.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Probe = CanonicalModelTestProbe
const Records = SchematicOwnedRecordTestFactory

/**
 * Parses fake schematic data and asserts that every id names one element and
 * every reference finds exactly one.
 * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
 * @returns {object[]} Canonical rows.
 */
function parseDistinct(data) {
    const document = Records.parse(data)

    assert.deepEqual(Probe.sharedIds(document.model), [])
    assert.deepEqual(Probe.looseReferences(document), [])

    return document.model
}

/**
 * Projects a schematic without native records, as a caller may compose it,
 * and asserts that its ids and references are distinct.
 * @param {Record<string, any>} schematic Composed native schematic.
 * @returns {object[]} Canonical rows.
 */
function projectComposed(schematic) {
    const model = Probe.projectComposed(schematic)

    assert.deepEqual(Probe.sharedIds(model), [])
    assert.deepEqual(Probe.looseReferences({ model }), [])

    return model
}

/**
 * Lists the component every drawn part belongs to, as the position of its
 * source component.
 * @param {object[]} model Canonical rows.
 * @returns {number[]}
 */
function componentsOfParts(model) {
    const ids = Probe.rows(model, 'source_component').map(
        (component) => component.source_component_id
    )

    return Probe.rows(model, 'schematic_component').map((part) =>
        ids.indexOf(part.source_component_id)
    )
}

/**
 * Builds one owned polyline record at a part.
 * @param {number} owner Owner index of the line.
 * @param {number} x Line x position.
 * @param {number} [partId] Part of the symbol that the line belongs to.
 * @returns {string}
 */
function line(owner, x, partId = 1) {
    return Records.path(
        '6',
        [
            [x, 100],
            [x + 10, 100]
        ],
        '|OwnerIndex=' + owner + '|IndexInSheet=1|OwnerPartId=' + partId
    )
}

/**
 * Verifies the parts of a multi-part component are drawn on their own and
 * share the component, whose ids stay the ones its designator gives it.
 */
test('the parts of one component share their source component', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { partCount: 4, partId: 1 }),
            line(1, 60),
            ...Records.designatedPart(4, 'U1', 160, {
                partCount: 4,
                partId: 2
            }),
            line(4, 160, 2),
            ...Records.designatedPart(7, 'U2', 260, {
                partCount: 4,
                partId: 3
            })
        ])
    )

    assert.deepEqual(Probe.ids(model, 'source_component'), ['u1', 'u2'])
    assert.deepEqual(Probe.ids(model, 'schematic_component'), [
        'u1',
        'u1_uid4',
        'u2'
    ])
    assert.deepEqual(componentsOfParts(model), [0, 0, 1])
    assert.deepEqual(
        Probe.rows(model, 'schematic_line').map(
            (row) => row.schematic_component_id
        ),
        Probe.rows(model, 'schematic_component')
            .slice(0, 2)
            .map((row) => row.schematic_component_id)
    )
})

/**
 * Verifies parts with one designator are separate components where they
 * cannot be the parts of one: they show the same part, come from different
 * library components or have a single part.
 */
test('separate components keep rows of their own under one designator', () => {
    const repeated = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { partCount: 3, partId: 1 }),
            ...Records.designatedPart(3, 'U1', 140, {
                partCount: 3,
                partId: 2
            }),
            ...Records.designatedPart(5, 'U1', 220, {
                partCount: 3,
                partId: 2
            }),
            ...Records.designatedPart(7, 'U1', 300, { partCount: 3, partId: 1 })
        ])
    )
    const different = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { partCount: 3, partId: 1 }),
            ...Records.designatedPart(3, 'U1', 140, {
                partCount: 3,
                partId: 2,
                library: 'OTHER'
            })
        ])
    )
    const single = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'R1', 60),
            ...Records.designatedPart(3, 'R1', 140),
            ...Records.designatedPart(5, 'R1', 220, { uniqueId: '' })
        ])
    )

    assert.deepEqual(componentsOfParts(repeated), [0, 0, 1, 1])
    assert.deepEqual(Probe.ids(repeated, 'source_component'), ['u1', 'u1_uid5'])
    assert.deepEqual(componentsOfParts(different), [0, 1])
    assert.deepEqual(componentsOfParts(single), [0, 1, 2])
    assert.deepEqual(Probe.ids(single, 'source_component'), [
        'r1',
        'r1_uid3',
        'r1_2'
    ])
    assert.deepEqual(Probe.ids(single, 'schematic_component'), [
        'r1',
        'r1_uid3',
        'r1_2'
    ])
})

/**
 * Verifies parts whose designators are not annotated yet stay apart, since
 * their shared placeholder names no component.
 */
test('parts without an annotated designator stay separate components', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U?', 60, { partCount: 3, partId: 1 }),
            ...Records.designatedPart(3, 'U?', 140, { partCount: 3, partId: 2 })
        ])
    )

    assert.deepEqual(componentsOfParts(model), [0, 1])
    assert.deepEqual(
        Probe.rows(model, 'source_component').map((row) => row.name),
        ['U?', 'U?']
    )
})

/**
 * Verifies designators that form the same id text belong to components with
 * ids of their own, also where the ordinal of one is the name of another.
 */
test('designators that look alike as an id name separate components', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'J1+', 60, { uniqueId: '' }),
            ...Records.designatedPart(3, 'J1-', 140, { uniqueId: '' }),
            ...Records.designatedPart(5, 'J1.2', 220, { uniqueId: '' })
        ])
    )

    assert.deepEqual(Probe.ids(model, 'source_component'), [
        'j1',
        'j1_3',
        'j1_2'
    ])
    assert.deepEqual(
        Probe.rows(model, 'source_component').map((row) => row.name),
        ['J1+', 'J1-', 'J1.2']
    )
})

/**
 * Verifies a pin refers to the component of the part that owns it, not to
 * the first one with that designator.
 */
test('pins refer to the component that owns them', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'J1', 60),
            Records.pin(1, '1', 60, 100),
            ...Records.designatedPart(4, 'J1', 200),
            Records.pin(4, '1', 200, 100),
            Records.pin(4, '2', 200, 80)
        ])
    )
    const components = Probe.rows(model, 'source_component').map(
        (component) => component.source_component_id
    )

    assert.equal(components.length, 2)
    assert.deepEqual(
        Probe.rows(model, 'source_port').map((port) => [
            port.name,
            components.indexOf(port.source_component_id)
        ]),
        [
            ['SIG_1', 0],
            ['SIG_1', 1],
            ['SIG_2', 1]
        ]
    )
})

/**
 * Verifies a pin that no part owns stays on the sheet without a component:
 * none is made up from its number, and it joins no part that is named like
 * the number.
 */
test('pins without a known part name no component', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, '1', 60),
            Records.pin(1, '1', 60, 100),
            Records.pin(900, '1', 200, 100),
            Records.pin(900, '2', 200, 80)
        ])
    )
    const [component, ...others] = Probe.rows(model, 'source_component')
    const ports = Probe.rows(model, 'source_port')

    assert.deepEqual(others, [])
    assert.deepEqual(
        ports.map((port) => port.source_component_id),
        [component.source_component_id, undefined, undefined]
    )
    assert.deepEqual(
        Probe.rows(model, 'schematic_port').map((port) => port.source_port_id),
        ports.map((port) => port.source_port_id)
    )
})

/**
 * Verifies the pins of both parts of a component refer to the one source
 * component while their parts are drawn separately.
 */
test('pins of every part refer to the shared component', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { partCount: 3, partId: 1 }),
            Records.pin(1, '1', 60, 100),
            ...Records.designatedPart(4, 'U1', 200, {
                partCount: 3,
                partId: 2
            }),
            Records.pin(4, '5', 200, 100, 2)
        ])
    )
    const [component, ...others] = Probe.rows(model, 'source_component')

    assert.deepEqual(others, [])
    assert.deepEqual(
        Probe.rows(model, 'source_port').map(
            (port) => port.source_component_id
        ),
        [component.source_component_id, component.source_component_id]
    )
})

/**
 * Verifies every part keeps its own label state where several parts share a
 * designator.
 */
test('parts with one designator show or hide their own label', () => {
    const [part, label] = Records.designatedPart(1, 'U1', 60, {
        partCount: 3,
        partId: 1
    })
    const model = parseDistinct(
        Records.document([
            part,
            label + '|IsHidden=T',
            ...Records.designatedPart(3, 'U1', 200, { partCount: 3, partId: 2 })
        ])
    )

    assert.deepEqual(
        Probe.rows(model, 'schematic_component').map((row) => row.show_label),
        [false, undefined]
    )
})

/**
 * Verifies every drawn part states the library entry of its symbol, also where
 * several parts share a designator, and that no name is made up.
 */
test('drawn parts name the symbol of their library', () => {
    const model = parseDistinct(
        Records.document([
            ...Records.designatedPart(1, 'U1', 60, { library: 'ODD GATE' }),
            ...Records.designatedPart(3, 'U1', 160, {
                library: 'ODD GATE',
                partId: 2
            }),
            ...Records.designatedPart(5, 'U2', 260, { library: 'EVEN/2' })
        ])
    )
    const composed = projectComposed({
        components: [
            { designator: 'R1', libReference: ' ' },
            { designator: 'R2' }
        ]
    })

    assert.deepEqual(
        Probe.rows(model, 'schematic_component').map((row) => row.symbol_name),
        ['ODD GATE', 'ODD GATE', 'EVEN/2']
    )
    assert.deepEqual(
        Probe.rows(composed, 'schematic_component').map((row) =>
            Object.hasOwn(row, 'symbol_name')
        ),
        [false, false]
    )
})

/**
 * Verifies a schematic without native records, as a caller may compose it,
 * names its parts by the same rule: each keeps its own rotation, and its
 * pins find it by their owner index where the designator is ambiguous.
 */
test('parts of a composed schematic keep their own rotation and pins', () => {
    const model = projectComposed({
        components: [
            { designator: 'J1', ownerIndex: '3', rotation: 90 },
            { designator: 'J1', ownerIndex: '8', rotation: 180 }
        ],
        pins: ['8', '3', '5'].map((ownerIndex, index) => ({
            ownerIndex,
            componentDesignator: 'J1',
            designator: '1',
            name: 'SIG_' + ownerIndex,
            x: 10 * index,
            y: 0
        })),
        lines: ['8', '3'].map((ownerIndex, index) => ({
            ownerIndex,
            renderOrder: 1,
            x1: 10 * index,
            y1: 0,
            x2: 10 * index + 5,
            y2: 0
        }))
    })
    const [first, second] = Probe.rows(model, 'schematic_component')

    assert.deepEqual([first.rotation, second.rotation], [-90, -180])
    assert.deepEqual(
        Probe.rows(model, 'source_port').map((row) => row.source_component_id),
        [second, first, first].map((row) => row.source_component_id)
    )
    assert.deepEqual(
        Probe.rows(model, 'schematic_line').map(
            (row) => row.schematic_component_id
        ),
        [second, first].map((row) => row.schematic_component_id)
    )
})

/**
 * Verifies a composed schematic whose pins state their owner by name keeps
 * that owner, and that a pin without any owner names no component.
 */
test('pins of a composed schematic find their component by name', () => {
    const model = projectComposed({
        components: [{ designator: 'J1' }, { designator: 'J2' }],
        pins: [
            { owner: 'J2', name: 'SIG_1' },
            { ownerDesignator: 'J2', designator: '2', name: 'SIG_2' },
            { designator: '3', name: 'SIG_3' },
            { name: 'SIG_4' }
        ].map((pin, index) => ({ ...pin, x: 10 * index, y: 0 }))
    })
    const [, second] = Probe.rows(model, 'source_component')

    assert.deepEqual(Probe.ids(model, 'source_component'), ['j1', 'j2'])
    assert.deepEqual(
        Probe.rows(model, 'source_port').map((row) => row.source_component_id),
        [
            second.source_component_id,
            second.source_component_id,
            undefined,
            undefined
        ]
    )
})

/**
 * Verifies recovered record text, whose owner indexes are no native object
 * numbers, still yields one element per id and resolvable references.
 */
test('recovered record text keeps its parts apart', () => {
    const model = parseDistinct(
        Records.recordText([
            ...Records.designatedPart(1, 'R1', 60),
            line(1, 60),
            Records.pin(1, '1', 60, 100),
            ...Records.designatedPart(5, 'R1', 200),
            line(5, 200),
            Records.pin(5, '1', 200, 100)
        ])
    )
    const parts = Probe.rows(model, 'schematic_component')

    assert.equal(parts.length, 2)
    assert.deepEqual(
        Probe.rows(model, 'schematic_line').map(
            (row) => row.schematic_component_id
        ),
        parts.map((part) => part.schematic_component_id)
    )
    assert.deepEqual(
        Probe.rows(model, 'source_port').map(
            (port) => port.source_component_id
        ),
        parts.map((part) => part.source_component_id)
    )
})
