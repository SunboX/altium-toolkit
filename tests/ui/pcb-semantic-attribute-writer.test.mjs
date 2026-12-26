// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbSemanticAttributeWriter } from '../../src/ui/PcbSemanticAttributeWriter.mjs'

const LAYER = { layerId: 1, layerKey: 'L1', displayName: 'Top "Front"' }
const COMPONENT = { componentIndex: 0, designator: 'U1', uniqueId: 'A&B' }
const LAYER_TEXT =
    ' data-layer-key="L1" data-layer-display-name="Top &quot;Front&quot;"' +
    ' data-layer-id="1"'
const COMPONENT_TEXT =
    ' data-component="U1" data-component-index="0"' +
    ' data-component-unique-id="A&amp;B"'

test('PcbSemanticAttributeWriter states everything in a fixed order', () => {
    const markup = new PcbSemanticAttributeWriter().write('pad', 3, {
        layer: LAYER,
        netName: 'N$1<+>',
        netIndex: 0,
        netClasses: ['Fast', 'Wide'],
        component: COMPONENT,
        padNumber: '7"'
    })

    assert.equal(
        markup,
        ' data-primitive="pad" data-element-key="pcb-pad-3"' +
            LAYER_TEXT +
            ' data-net="N$1&lt;+&gt;" data-net-index="0"' +
            ' data-net-class="Fast" data-net-classes="Fast,Wide"' +
            COMPONENT_TEXT +
            ' data-pad-number="7&quot;"'
    )
})

/**
 * Verifies objects that share a layer, a net, and a part keep what is their
 * own: their number, and the index that marks them for later stages.
 */
test('PcbSemanticAttributeWriter keeps the own values of every object', () => {
    const writer = new PcbSemanticAttributeWriter()
    const owner = {
        layer: LAYER,
        netName: 'SIG',
        netClasses: ['Fast'],
        component: COMPONENT
    }
    const text = (kind, index, netIndex) =>
        ` data-primitive="${kind}" data-element-key="pcb-${kind}-${index}"` +
        LAYER_TEXT +
        ` data-net="SIG" data-net-index="${netIndex}" data-net-class="Fast"` +
        COMPONENT_TEXT

    for (const [kind, index, netIndex] of [
        ['track', 0, 5],
        ['track', 1, 5],
        ['arc', 0, 'arc-0'],
        ['arc', 1, 'arc-1']
    ]) {
        assert.equal(
            writer.write(kind, index, { ...owner, netIndex }),
            text(kind, index, netIndex)
        )
    }
    assert.equal(
        writer.write('track', 2, {
            ...owner,
            layer: { ...LAYER, layerId: 32, layerKey: 'L32' },
            netName: 'OTHER',
            netIndex: 6,
            netClasses: [],
            component: { ...COMPONENT, designator: 'U2' }
        }),
        text('track', 2, 6)
            .replace('L1', 'L32')
            .replace('id="1"', 'id="32"')
            .replace('SIG', 'OTHER')
            .replace(' data-net-class="Fast"', '')
            .replace('U1', 'U2')
    )
})

test('PcbSemanticAttributeWriter leaves out what an object does not have', () => {
    const writer = new PcbSemanticAttributeWriter()

    for (const owner of [
        { netClasses: [] },
        { layer: null, netName: '', component: null, netClasses: [] },
        { layer: {}, component: {}, padNumber: '', netClasses: [] }
    ]) {
        assert.equal(
            writer.write('via', 4, owner),
            ' data-primitive="via" data-element-key="pcb-via-4"'
        )
    }
})

/**
 * Verifies what a page needs to fade everything of a part or of a layer: also
 * parts that the drawing does not name, and no roles that would take copper or
 * pads for a drawing.
 */
test('PcbSemanticAttributeWriter states side and purpose of an object', () => {
    const writer = new PcbSemanticAttributeWriter()
    const marks = (kind, role, owner = {}) =>
        writer
            .write(kind, 0, {
                layer: { ...LAYER, role },
                netClasses: [],
                ...owner
            })
            .split('data-layer-id="1"')[1]

    assert.equal(
        marks('track', 'overlay', { componentSide: 'bottom' }),
        ' data-component-side="bottom" data-layer-role="overlay"'
    )
    assert.equal(
        marks('pad', 'paste', {
            component: COMPONENT,
            componentSide: 'top',
            padNumber: '1'
        }),
        COMPONENT_TEXT + ' data-component-side="top" data-pad-number="1"'
    )
    assert.equal(marks('track', 'copper'), '')
    assert.equal(marks('via', 'multi-layer'), '')
    assert.equal(marks('region', 'mask'), ' data-layer-role="mask"')
})
