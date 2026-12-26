// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumPcbBottomViewMirror,
    PcbInteractionIndex,
    PcbSvgRenderer,
    preparePcbSideResolvedRenderModel
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const HEIGHT = 1000
const MULTI_LAYER = 74
/** Layers by their numbers: the usual name, and the word for it in a record. */
const LAYERS = new Map([
    [1, ['Top Layer', 'TOP']],
    [2, ['Mid-Layer 1', 'MID1']],
    [3, ['Mid-Layer 2', 'MID2']],
    [32, ['Bottom Layer', 'BOTTOM']],
    [33, ['Top Overlay', 'TOPOVERLAY']],
    [34, ['Bottom Overlay', 'BOTTOMOVERLAY']],
    [35, ['Top Paste', 'TOPPASTE']],
    [36, ['Bottom Paste', 'BOTTOMPASTE']],
    [37, ['Top Solder', 'TOPSOLDER']],
    [38, ['Bottom Solder', 'BOTTOMSOLDER']],
    [39, ['Internal Plane 1', 'PLANE1']],
    [57, ['Top Assembly', 'MECHANICAL1']],
    [58, ['Bottom Assembly', 'MECHANICAL2']],
    [59, ['Notes', 'MECHANICAL3']],
    [MULTI_LAYER, ['Multi-Layer', 'MULTILAYER']]
])
/** Layers with poured areas, which state their layer as a word only. */
const POURED = [1, 2, 3, 32, 39]
const TRACKED = [...LAYERS.keys()].filter((layer) => layer !== MULTI_LAYER)
/** Boards that name their layers as usual, on their own, or on the other side. */
const NAMINGS = {
    'usual names': ([usual]) => usual,
    'own names': (_words, layer) => 'Own ' + layer,
    'names of the other side': (_words, layer) =>
        (layer === 1 ? 'Bottom ' : 'Top ') + layer
}

/**
 * Lists the names of all layers of a board.
 * @param {keyof typeof NAMINGS} naming Way in which the board names its layers.
 * @returns {Map<number, string>} Names by layer number.
 */
function namesOf(naming) {
    return new Map(
        [...LAYERS].map(([layer, words]) => [
            layer,
            NAMINGS[naming](words, layer)
        ])
    )
}

/**
 * Returns the height at which a board holds the shapes of one layer.
 * @param {number} layer Layer number.
 * @returns {number} Place in mil.
 */
function rowOf(layer) {
    return 40 + [...LAYERS.keys()].indexOf(layer) * 60
}

/**
 * Encodes a poured area.
 * @param {number} layer Layer number.
 * @returns {Buffer}
 */
function area(layer) {
    const y = rowOf(layer)

    return FakePcbBoard.fields({
        // Marks the start of a record.
        SELECTION: 'FALSE',
        LAYER: LAYERS.get(layer)[1],
        ...FakePcbBoard.contour([
            [500, y - 20],
            [600, y - 20],
            [600, y + 20],
            [500, y + 20]
        ])
    })
}

/**
 * Encodes a text of the board.
 * @param {number} layer Layer number.
 * @returns {Buffer} Text that tells its layer.
 */
function note(layer) {
    const record = FakePcbBoard.text(FakePcbBoard.NOTHING, 'NOTE ' + layer, {
        size: 252
    })
    // The fields follow the kind and the length of the record.
    const fields = record.subarray(5)
    fields[0] = layer
    for (const [index, value] of [700, rowOf(layer), 30].entries()) {
        fields.writeInt32LE(value * 10000, 13 + index * 4)
    }

    return record
}

/**
 * Parses a board with a track on every layer, with areas on the copper, a text
 * on every mechanical layer, a drilled pad, and a via.
 * @param {keyof typeof NAMINGS} naming Way in which the board names its layers.
 * @param {{ stacked?: boolean }} [options] Whether the board lists the stack of its copper.
 * @returns {Record<string, any>} Native document.
 */
function board(naming, { stacked = false } = {}) {
    const names = namesOf(naming)
    const stack = [1, 2, 3, 32].flatMap((layer, index) => [
        ['V9_STACK_LAYER' + index + '_NAME', names.get(layer)],
        [
            'V9_STACK_LAYER' + index + '_LAYERID',
            layer === 32 ? 0x0100ffff : 0x01000000 + layer
        ]
    ])

    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            ...Object.fromEntries(
                [...names].map(([layer, name]) => [`LAYER${layer}NAME`, name])
            ),
            ...(stacked ? Object.fromEntries(stack) : {}),
            ...FakePcbBoard.contour([
                [0, 0],
                [1000, 0],
                [1000, HEIGHT],
                [0, HEIGHT]
            ])
        },
        components: [FakePcbBoard.component('U1')],
        pads: [
            FakePcbBoard.pad('1', {
                x: 900,
                y: 900,
                layer: MULTI_LAYER,
                hole: 20
            })
        ],
        tracks: TRACKED.map((layer) =>
            FakePcbBoard.track([100, rowOf(layer), 300, rowOf(layer)], {
                layer
            })
        ),
        texts: [57, 58, 59].map(note),
        vias: [FakePcbBoard.via(900, 1, 32)],
        streams: [['Polygons6/Data', Buffer.concat(POURED.map(area))]]
    }).native
}

/**
 * Draws one side the way an application does it.
 * @param {Record<string, any>} native Native document.
 * @param {'top' | 'bottom'} side Board side.
 * @returns {{ markup: string, elements: Record<string, string>[] }} Drawing, and the attributes of its elements.
 */
function drawn(native, side) {
    const prepared = preparePcbSideResolvedRenderModel(native, {
        includeOppositeCopper: true,
        side: side === 'bottom' ? 'back' : 'front'
    })
    const markup = PcbSvgRenderer.render(
        side === 'bottom'
            ? AltiumPcbBottomViewMirror.apply(prepared)
            : prepared,
        { side, includeSemanticMetadata: false }
    )
    const elements = [...markup.matchAll(/<[a-z]+(\s[^>]*)>/gu)].map(
        ([, attributes]) =>
            Object.fromEntries(
                [...attributes.matchAll(/([\w-]+)="([^"]*)"/gu)].map(
                    ([, name, value]) => [name, value]
                )
            )
    )

    return { markup, elements }
}

/**
 * Lists the kinds of the items below a point.
 * @param {Record<string, any>} native Native document.
 * @param {{ x: number, y: number }} place Place in mil, counted from below as in the file.
 * @param {string[]} [hiddenLayers] Names of hidden layers.
 * @param {'front' | 'back'} [side] Shown side.
 * @returns {string[]}
 */
function kindsAt(native, { x, y }, hiddenLayers = [], side = 'front') {
    return PcbInteractionIndex.hitTest(
        native,
        { x, y: HEIGHT - y },
        { side, hiddenLayers }
    )
        .filter(({ type }) => type !== 'component')
        .map(({ type }) => type)
}

for (const naming of Object.keys(NAMINGS)) {
    test(`both views name the layers of a board with ${naming} as the board does`, () => {
        const names = namesOf(naming)
        const native = board(naming)

        for (const side of ['top', 'bottom']) {
            const stated = drawn(native, side).elements.filter(
                (attributes) => 'data-layer-id' in attributes
            )
            const layers = new Set(
                stated.map((attributes) => Number(attributes['data-layer-id']))
            )

            for (const layer of [1, 2, 3, 32, MULTI_LAYER]) {
                assert.ok(layers.has(layer), side + ' ' + layer)
            }
            for (const attributes of stated) {
                assert.equal(
                    attributes['data-layer-display-name'],
                    names.get(Number(attributes['data-layer-id'])),
                    side + ' ' + attributes['data-element-key']
                )
            }
        }
    })

    test(`poured areas of a board with ${naming} state the layer of their record in both views`, () => {
        const names = namesOf(naming)
        for (const stacked of [false, true]) {
            const native = board(naming, { stacked })

            for (const side of ['top', 'bottom']) {
                const areas = drawn(native, side)
                    .elements.filter(
                        (attributes) =>
                            attributes['data-primitive'] === 'polygon'
                    )
                    .map((attributes) => [
                        attributes['data-element-key'],
                        attributes['data-layer-display-name']
                    ])

                assert.deepEqual(
                    Object.fromEntries(areas),
                    Object.fromEntries(
                        POURED.map((layer, index) => [
                            'pcb-polygon-' + index,
                            names.get(layer)
                        ])
                    ),
                    side
                )
            }
        }
    })

    test(`areas and vias of a board with ${naming} can be selected while their layer is shown`, () => {
        const names = namesOf(naming)
        const native = board(naming)
        const via = { x: 900, y: 100 }

        for (const [index, layer] of POURED.entries()) {
            const place = { x: 550, y: rowOf(layer) }
            const side = layer === 32 ? 'back' : 'front'
            const others = [...names.values()].filter(
                (name) => name !== names.get(layer)
            )

            assert.deepEqual(kindsAt(native, place, others, side), ['zone'])
            assert.deepEqual(
                kindsAt(native, place, [names.get(layer)], side),
                [],
                'area ' + index
            )
        }
        for (const side of ['front', 'back']) {
            const copper = [1, 2, 3, 32].map((layer) => names.get(layer))

            assert.deepEqual(kindsAt(native, via, copper, side), ['via'])
            assert.deepEqual(
                kindsAt(native, via, [names.get(MULTI_LAYER)], side),
                []
            )
        }
    })
}

test('each view shows the texts of its own drawing layers', () => {
    const native = board('usual names')
    const texts = (side) =>
        [...drawn(native, side).markup.matchAll(/NOTE (\d+)</gu)].map(
            ([, layer]) => LAYERS.get(Number(layer))[0]
        )

    assert.deepEqual(texts('top'), ['Top Assembly', 'Notes'])
    assert.deepEqual(texts('bottom'), ['Bottom Assembly', 'Notes'])
})
