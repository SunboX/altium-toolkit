// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPcbTrackProjection } from '../src/convergence/AltiumPcbTrackProjection.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const { component, fields, keepout, pad, track, via } = FakePcbBoard
const BOTTOM = 32
const TOP_OVERLAY = 33
const PLANE = 39

/**
 * Encodes the nets of a board.
 * @param {string[]} names Names in the order of their numbers.
 * @returns {[string, Buffer]} Stream of the nets.
 */
function nets(names) {
    return [
        'Nets6/Data',
        Buffer.concat(
            names.map((name) =>
                fields({
                    SELECTION: 'FALSE',
                    LAYER: 'TOP',
                    LOCKED: 'FALSE',
                    NAME: name
                })
            )
        )
    ]
}

/**
 * Connects a track to a net.
 * @param {number} net Number of the net.
 * @param {Buffer} record Encoded track.
 * @returns {Buffer} Connected copy.
 */
function on(net, record) {
    const connected = Buffer.from(record)
    // Behind the kind, the length, the layer, and two bytes of flags.
    connected.writeUInt16LE(net, 8)

    return connected
}

/** Verifies every net has one source trace in front of its first trace. */
test('tracks of one net share the source trace in front of them', () => {
    const { model } = FakePcbBoard.parse({
        streams: [nets(['ALPHA', 'BETA'])],
        tracks: [
            on(1, track([0, 0, 90, 0])),
            on(0, track([0, 10, 90, 10])),
            on(1, track([0, 20, 90, 20], { layer: BOTTOM })),
            track([0, 30, 90, 30]),
            track([0, 40, 90, 40])
        ]
    })
    const netNames = new Map(
        model
            .filter(({ type }) => type === 'source_net')
            .map((row) => [row.source_net_id, row.name])
    )
    const rows = model.filter(({ type }) =>
        ['source_trace', 'pcb_trace'].includes(type)
    )
    const described = rows.map((row) =>
        row.type === 'source_trace'
            ? row.connected_source_net_ids.map((id) => netNames.get(id))
            : row.route[0].layer
    )

    assert.deepEqual(described, [
        ['BETA'],
        'top',
        ['ALPHA'],
        'top',
        'bottom',
        [],
        'top',
        [],
        'top'
    ])
    const [beta, first, alpha, second, third, ...loose] = rows
    assert.equal(first.source_trace_id, beta.source_trace_id)
    assert.equal(third.source_trace_id, beta.source_trace_id)
    assert.equal(second.source_trace_id, alpha.source_trace_id)
    assert.equal(loose[1].source_trace_id, loose[0].source_trace_id)
    assert.equal(loose[3].source_trace_id, loose[2].source_trace_id)
    assert.equal(
        new Set(
            rows
                .filter(({ type }) => type === 'source_trace')
                .map((row) => row.source_trace_id)
        ).size,
        4
    )
})

/** Verifies strokes that carry no signal are no traces, wherever they stand. */
test('drawings, gaps of planes, and keepouts are no traces', () => {
    const strokes = [
        track([0, 0, 90, 0], { layer: TOP_OVERLAY }),
        track([0, 0, 90, 0], { layer: PLANE }),
        keepout(track([0, 0, 90, 0]))
    ]
    const wire = track([0, 0, 90, 0], { owner: 0 })
    const kinds = (tracks) =>
        FakePcbBoard.parse({
            components: [component('U1')],
            pads: [pad('1')],
            vias: [via(300, 1, BOTTOM)],
            tracks
        })
            .model.map(({ type }) => type)
            .filter((type) =>
                ['pcb_smtpad', 'source_trace', 'pcb_trace', 'pcb_via'].includes(
                    type
                )
            )

    assert.deepEqual(kinds(strokes), ['pcb_smtpad', 'pcb_via'])
    for (const tracks of [
        [...strokes, wire],
        [wire, ...strokes]
    ]) {
        assert.deepEqual(kinds(tracks), [
            'pcb_smtpad',
            'source_trace',
            'pcb_trace',
            'pcb_via'
        ])
    }
})

/** Verifies the adapter gets one track, and all others stand at its place. */
test('the first track holds the place of all others', () => {
    const tracks = [{ x1: 1 }, { x1: 2 }, { x1: 3 }]
    const native = { kind: 'pcb', pcb: { tracks, pads: [] } }
    const single = { kind: 'pcb', pcb: { tracks: [tracks[0]] } }
    const sheet = { kind: 'schematic' }

    assert.deepEqual(AltiumPcbTrackProjection.withFirstTrack(native), {
        kind: 'pcb',
        pcb: { tracks: [tracks[0]], pads: [] }
    })
    assert.equal(native.pcb.tracks.length, 3)
    assert.equal(AltiumPcbTrackProjection.withFirstTrack(single), single)
    assert.equal(AltiumPcbTrackProjection.withFirstTrack(sheet), sheet)

    const [before, source, trace, after] = [
        { type: 'pcb_smtpad' },
        { type: 'source_trace' },
        { type: 'pcb_trace' },
        { type: 'pcb_via' }
    ]
    const traces = [{ type: 'pcb_trace', pcb_trace_id: 'a' }]
    assert.deepEqual(
        AltiumPcbTrackProjection.insert([before, source, trace, after], traces),
        [before, ...traces, after]
    )
    const plain = [before, after]
    assert.equal(AltiumPcbTrackProjection.insert(plain, []), plain)
})
