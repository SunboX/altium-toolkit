// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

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

/** Verifies long lists report how far they are, and short ones their end. */
test('the progress of the links is reported', () => {
    const reports = []
    const report = (...values) => reports.push(values)
    const rows = (length) =>
        Array.from({ length }, (_, x) => ({ x, netIndex: null }))

    AltiumPcbOwnerLinks.normalize({ tracks: rows(1500), pads: rows(3) }, report)
    AltiumPcbOwnerLinks.normalize({}, report)

    assert.deepEqual(reports, [
        ['records', 0, 1503],
        ['records', 1024, 1503],
        ['records', 1503, 1503],
        ['records', 0, 0]
    ])
})
