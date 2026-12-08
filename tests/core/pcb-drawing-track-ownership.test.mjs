// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { Parser } from '../../src/parser.mjs'
import { OleCompoundDocumentWriter } from '../../src/core/ole/OleCompoundDocumentWriter.mjs'

/**
 * Builds a small PCB with native drawing and signal-layer strokes.
 * @param {{layer: number, net?: number, component?: number}[]} tracks Track definitions.
 * @returns {Uint8Array} Local synthetic compound file.
 */
function buildBoard(tracks) {
    const header = new Uint8Array(4)
    new DataView(header.buffer).setUint32(0, tracks.length, true)
    const data = new Uint8Array(tracks.length * 49)
    for (const [index, track] of tracks.entries()) {
        const view = new DataView(data.buffer, index * 49, 49)
        view.setUint8(0, track.layer)
        view.setUint16(3, track.net ?? 0xffff, true)
        view.setUint16(5, 0xffff, true)
        view.setUint16(7, track.component ?? 0xffff, true)
        view.setInt32(13, index * 10000, true)
        view.setInt32(21, (index + 10) * 10000, true)
        view.setInt32(29, 20000, true)
    }
    return OleCompoundDocumentWriter.write({
        streams: [
            ['Tracks6/Header', header],
            ['Tracks6/Data', data],
            [
                'Nets6/Data',
                new TextEncoder().encode('|NAME=SIGNAL|VISIBLE=TRUE')
            ]
        ]
    })
}

test('drawing tracks retain their geometry without acquiring electrical routes or implicit owners', () => {
    const drawings = Array.from({ length: 512 }, (_, index) => ({
        layer: index % 2 ? 33 : 58
    }))
    const tracks = [
        ...drawings,
        { layer: 58, component: 0, net: 0 },
        { layer: 32, net: 0 },
        { layer: 3 }
    ]
    const document = Parser.parse(
        { fileName: 'drawing.PcbDoc', data: buildBoard(tracks) },
        { extensions: ['altium.native-model'] }
    )
    const pcb = document.extensions.altium.native.pcb
    assert.equal(pcb.tracks.length, tracks.length)
    assert.equal(pcb.tracks[0].netName, undefined)
    assert.equal(pcb.tracks[drawings.length + 1].netName, 'SIGNAL')
    assert.deepEqual(
        pcb.ownership.primitiveOwners.map((owner) => [
            owner.primitiveKey,
            owner.netIndex,
            owner.componentIndex,
            owner.polygonIndex
        ]),
        [
            ['track-' + drawings.length, 0, 0, null],
            ['track-' + (drawings.length + 1), 0, null, null]
        ]
    )
    const routes = document.model.filter((row) => row.type === 'pcb_trace')
    const sources = document.model.filter((row) => row.type === 'source_trace')
    assert.equal(routes.length, 2)
    assert.equal(sources.length, 2)
    assert.deepEqual(
        routes.map((route) => route.source_trace_id).sort(),
        sources.map((source) => source.source_trace_id).sort()
    )
    const signal = document.model.find((row) => row.type === 'source_net')
    assert.deepEqual(
        sources.find(
            (source) => source.source_trace_id === routes[0].source_trace_id
        ).connected_source_net_ids,
        [signal.source_net_id]
    )
})
