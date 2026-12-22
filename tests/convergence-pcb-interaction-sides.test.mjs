// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbInteractionIndex } from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const TOP = 1
const INNER = 2
const BOTTOM = 32
const PLANE = 39
const MULTI = 74
const HEIGHT = 1000
const PLACE = { x: 500, y: 500 }
const DRILLED = { x: 100, y: 100 }
const STANDARD = {
    LAYER1NAME: 'Top Layer',
    LAYER2NAME: 'Mid-Layer 1',
    LAYER32NAME: 'Bottom Layer',
    LAYER33NAME: 'Top Overlay',
    LAYER34NAME: 'Bottom Overlay',
    LAYER35NAME: 'Top Paste',
    LAYER36NAME: 'Bottom Paste',
    LAYER37NAME: 'Top Solder',
    LAYER38NAME: 'Bottom Solder',
    LAYER39NAME: 'Internal Plane 1',
    LAYER57NAME: 'Mechanical 1',
    LAYER74NAME: 'Multi-Layer'
}

/**
 * Names every layer of a board in the same way.
 * @param {(key: string) => string} name Names one layer.
 * @returns {Record<string, string>}
 */
function named(name) {
    return Object.fromEntries(
        Object.keys(STANDARD).map((key) => [key, name(key)])
    )
}

/**
 * Parses a board with the given layer names. Two parts lie on top of each
 * other, one on each side.
 * @param {Record<string, string>} names Names of layers.
 * @param {number[]} [layers] Layers that hold a track and a region.
 * @returns {Record<string, any>} Native document.
 */
function board(names, layers = []) {
    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            ...names,
            ...FakePcbBoard.contour([
                [0, 0],
                [1000, 0],
                [1000, HEIGHT],
                [0, HEIGHT]
            ])
        },
        components: [
            FakePcbBoard.component('U1', { LAYER: 'TOP' }),
            FakePcbBoard.component('U2', { LAYER: 'BOTTOM' })
        ],
        pads: [
            FakePcbBoard.pad('1', { ...PLACE, owner: 0, layer: TOP }),
            FakePcbBoard.pad('1', { ...PLACE, owner: 1, layer: BOTTOM }),
            FakePcbBoard.pad('2', {
                ...DRILLED,
                owner: 1,
                layer: MULTI,
                hole: 20
            })
        ],
        tracks: layers.map((layer) =>
            FakePcbBoard.track([700, 100, 900, 100], { layer })
        ),
        streams: FakeRegions.storage(
            'Regions6',
            layers.map((layer) =>
                FakeRegions.record(
                    [
                        { x: 700, y: 700 },
                        { x: 800, y: 700 },
                        { x: 800, y: 800 }
                    ],
                    { layer }
                )
            )
        )
    }).native
}

/**
 * Lists the parts whose pads lie below a point.
 * @param {Record<string, any>} native Native document.
 * @param {'front' | 'back'} side Shown side.
 * @param {{ x: number, y: number }} [point] Clicked point.
 * @returns {string[]}
 */
function partsAt(native, side, point = PLACE) {
    return PcbInteractionIndex.hitTest(native, point, { side })
        .filter(({ type }) => type === 'pad')
        .map(({ componentKey }) => componentKey)
}

/**
 * Lists the sides of the tracks and regions by the number of their layer.
 * @param {Record<string, any>} native Native document.
 * @returns {Record<string, string[]>}
 */
function sides(native) {
    const found = {}
    for (const { type, side, source } of PcbInteractionIndex.build(native)) {
        if (type !== 'track' && type !== 'zone') continue
        ;(found[source.layerId ?? source.layerCode] ??= []).push(side)
    }

    return found
}

for (const [title, names] of [
    ['usual names', STANDARD],
    ['own names', named((key) => 'Own ' + key.length)],
    ['no names', {}],
    ['names of the other side', named(() => 'Top and Bottom')]
]) {
    test(`pads on layers with ${title} belong to the side of their layer`, () => {
        const native = board(names)

        assert.deepEqual(partsAt(native, 'front'), ['U1'])
        assert.deepEqual(partsAt(native, 'back'), ['U2'])
        // A drilled pad can be reached from both sides. The model turns y over.
        const drilled = { x: DRILLED.x, y: HEIGHT - DRILLED.y }
        for (const side of ['front', 'back']) {
            assert.deepEqual(partsAt(native, side, drilled), ['U2'])
        }
    })

    test(`tracks and regions on layers with ${title} belong to the side of their layer`, () => {
        const front = [TOP, 33, 35, 37]
        const back = [BOTTOM, 34, 36, 38]
        const found = sides(board(names, [...front, ...back, INNER, PLANE]))

        for (const [layers, side] of [
            [front, 'front'],
            [back, 'back'],
            [[INNER, PLANE], 'both']
        ]) {
            for (const layer of layers) {
                assert.deepEqual(found[layer], [side, side], 'layer ' + layer)
            }
        }
    })
}

test('the name of a mechanical layer tells its side', () => {
    const mechanical = 57
    for (const [name, side] of [
        ['Top Assembly', 'front'],
        ['Bottom Assembly', 'back'],
        ['Notes', 'both']
    ]) {
        const native = board({ LAYER57NAME: name }, [mechanical])

        assert.deepEqual(sides(native)[mechanical], [side, side], name)
    }
})

test('items without a layer number keep the side of their layer name', () => {
    const track = { x1: 0, y1: 0, x2: 100, y2: 0, width: 10 }
    const items = PcbInteractionIndex.build({
        pcb: {
            tracks: ['Top Layer', 'Bottom Layer', 'Other'].map((layer) => ({
                ...track,
                layer
            }))
        }
    })

    assert.deepEqual(
        items.map(({ side }) => side),
        ['front', 'back', 'both']
    )
})
