// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { AltiumPcbOwnerLinks } from '../src/convergence/AltiumPcbOwnerLinks.mjs'

/** Verifies primitives without an owner do not name one. */
test('links without a target are left out', () => {
    const owned = { x: 1, netIndex: 0, componentIndex: 3, polygonIndex: 2 }
    const collections = {
        tracks: [
            { netIndex: null, x: 1, componentIndex: 0, hole: null },
            owned
        ],
        vias: [{ x: 2, ownerIndex: null, polygonIndex: null }],
        arcs: []
    }

    AltiumPcbOwnerLinks.normalize(collections)

    assert.deepEqual(collections, {
        tracks: [{ x: 1, componentIndex: 0, hole: null }, owned],
        vias: [{ x: 2 }],
        arcs: []
    })
    assert.deepEqual(Object.keys(collections.tracks[0]), [
        'x',
        'componentIndex',
        'hole'
    ])
    assert.equal(collections.tracks[1], owned)
})

/** Verifies the objects of all lists are counted together up to the last one. */
test('the progress of the links is counted', () => {
    const counts = []
    const follower = {
        part: (_, work) => work(),
        at: () => assert.fail('The numbers of the objects are shown.'),
        count(completed, total) {
            counts.push([completed, total])

            return Math.min(completed + 1000, total)
        }
    }
    const rows = (length) =>
        Array.from({ length }, (_, x) => ({ x, netIndex: null }))

    WorkProgress.during(follower, () => {
        AltiumPcbOwnerLinks.normalize({ tracks: rows(1500), pads: rows(3) })
        AltiumPcbOwnerLinks.normalize({})
    })

    assert.deepEqual(counts, [
        [1, 1503],
        [1001, 1503],
        [1503, 1503]
    ])
})
