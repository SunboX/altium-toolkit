// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumParser,
    AltiumPcbBottomViewMirror,
    PcbSvgRenderer,
    preparePcbSideResolvedRenderModel
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'

const { NOTHING, arc, component, fill, keepout, pad, track, via } = FakePcbBoard
const MULTI_LAYER = 74
const MECHANICAL = 57
const TOP = { copper: 1, overlay: 33, paste: 35, mask: 37 }
const BOTTOM = { copper: 32, overlay: 34, paste: 36, mask: 38 }
/** Kind and length of a record stand before its fields. */
const HEAD_LENGTH = 5
const SIDE = 'data-component-side'
const ROLE = 'data-layer-role'

/**
 * Encodes a text.
 * @param {string} label Content.
 * @param {{ layer: number, owner?: number, at: [number, number], isInverted?: boolean }} options Layer number, index of the part, place in mil, and whether the letters are holes in an area.
 * @returns {Buffer}
 */
function text(label, { layer, owner = NOTHING, at, isInverted = false }) {
    const record = FakePcbBoard.text(owner, label, { size: 252 })
    const fields = record.subarray(HEAD_LENGTH)
    fields[0] = layer
    for (const [index, value] of [...at, 60].entries()) {
        fields.writeInt32LE(value * 10000, 13 + index * 4)
    }
    if (isInverted) {
        fields[43] = 1
        fields.write('Arial', 46, 'utf16le')
        fields[110] = 1
    }
    return record
}

/**
 * Lists the records of a part, or of the board itself, that has something on
 * every layer of a side.
 * @param {number} x Place in mil.
 * @param {{ copper: number, overlay: number, paste: number, mask: number }} layers Layers of the side.
 * @param {number} [owner] Index of the part.
 * @returns {Record<string, Buffer[]>} Records by kind.
 */
function drawings(x, layers, owner = NOTHING) {
    const corners = [
        { x, y: 700 },
        { x: x + 50, y: 700 },
        { x: x + 50, y: 750 }
    ]
    const line = (layer, y) =>
        track([x, y, x + 200, y], { layer, owner, width: 8 })

    return {
        tracks: [
            line(layers.copper, 500),
            line(layers.overlay, 520),
            line(layers.paste, 540),
            line(layers.mask, 560),
            line(MECHANICAL, 580)
        ],
        arcs: [
            arc([x, 600, 30], [0, 90], { layer: layers.copper, owner }),
            arc([x, 600, 50], [0, 90], { layer: layers.overlay, owner })
        ],
        fills: [
            fill([x, 640, x + 40, 660], { layer: layers.copper, owner }),
            fill([x, 670, x + 40, 690], { layer: layers.overlay, owner })
        ],
        regions: [
            FakeRegions.record(corners, { layer: layers.copper, owner }),
            FakeRegions.record(corners, { layer: layers.mask, owner })
        ],
        texts: [
            text('CU', { layer: layers.copper, owner, at: [x, 300] }),
            text('SILK', { layer: layers.overlay, owner, at: [x, 380] }),
            text('INV', {
                layer: layers.overlay,
                owner,
                at: [x, 440],
                isInverted: true
            })
        ]
    }
}

/**
 * Lists the records of a board with a part on each side. The first part lies
 * on the top.
 * @param {Buffer[]} [fills] Further fills.
 * @returns {Parameters<typeof FakePcbBoard.file>[0]}
 */
function records(fills = []) {
    const groups = [
        drawings(200, TOP, 0),
        drawings(600, BOTTOM, 1),
        drawings(1000, TOP),
        drawings(1400, BOTTOM)
    ]
    const all = (kind) => groups.flatMap((group) => group[kind])
    const pads = [0, 1].flatMap((owner) => [
        pad('1', {
            owner,
            x: 200 + owner * 400,
            y: 800,
            layer: owner ? BOTTOM.copper : TOP.copper
        }),
        pad('2', {
            owner,
            x: 300 + owner * 400,
            y: 800,
            layer: MULTI_LAYER,
            shape: 1,
            hole: 20
        })
    ])

    return {
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER32NAME: 'Bottom Layer',
            LAYER33NAME: 'Top Overlay',
            LAYER34NAME: 'Bottom Overlay',
            LAYER35NAME: 'Top Paste',
            LAYER36NAME: 'Bottom Paste',
            LAYER37NAME: 'Top Solder',
            LAYER38NAME: 'Bottom Solder',
            LAYER57NAME: 'Mechanical 1',
            LAYER74NAME: 'Multi-Layer',
            ...FakePcbBoard.contour([
                [0, 0],
                [2000, 0],
                [2000, 1000],
                [0, 1000]
            ])
        },
        components: [
            component('T1', { X: '250mil', Y: '800mil' }),
            component('B1', { X: '650mil', Y: '800mil', LAYER: 'BOTTOM' })
        ],
        pads,
        vias: [via(1800, 1, 32)],
        tracks: all('tracks'),
        arcs: all('arcs'),
        fills: [...all('fills'), ...fills],
        texts: all('texts'),
        streams: FakeRegions.storage('Regions6', all('regions'))
    }
}

/**
 * Reads the board. The historical parser states `null` for the part of an
 * object of the board itself, the other one leaves the field out.
 */
const READERS = {
    current: () => FakePcbBoard.parse(records()).native,
    historical: () =>
        AltiumParser.parseArrayBuffer(
            'neutral-board.PcbDoc',
            FakePcbBoard.file(records())
        )
}

/**
 * Draws one side the way an application does it, and lists the elements with
 * the elements around them.
 * @param {'top' | 'bottom'} side Board side.
 * @param {object} [options] Further render options.
 * @param {() => Record<string, any>} [read] Reads the native document.
 * @returns {{ attributes: Record<string, string>, outer: object[] }[]}
 */
function drawn(side, options = {}, read = READERS.current) {
    const prepared = preparePcbSideResolvedRenderModel(read(), {
        includeOppositeCopper: true,
        side: side === 'bottom' ? 'back' : 'front'
    })
    const markup = PcbSvgRenderer.render(
        side === 'bottom'
            ? AltiumPcbBottomViewMirror.apply(prepared)
            : prepared,
        { side, includeSemanticMetadata: false, ...options }
    )
    const elements = []
    const outer = []
    for (const [, end, tag, empty] of markup.matchAll(
        /<(\/?)[a-z]+((?:\s[^>]*?)?)(\/?)>/gu
    )) {
        if (end) {
            outer.pop()
            continue
        }
        const attributes = Object.fromEntries(
            [...tag.matchAll(/([\w-]+)="([^"]*)"/gu)].map(([, name, value]) => [
                name,
                value
            ])
        )
        const element = { attributes, outer: [...outer] }
        elements.push(element)
        if (!empty) outer.push(element)
    }
    return elements
}

/**
 * Lists the marked elements by the value of one mark.
 * @param {ReturnType<typeof drawn>} elements Elements of a drawing.
 * @param {string} mark Name of the attribute.
 * @returns {Record<string, string[]>} Kinds and layer numbers by value, sorted.
 */
function marked(elements, mark) {
    const found = {}
    for (const { attributes } of elements) {
        if (!(mark in attributes)) continue
        const value = attributes[mark]
        const name = [
            attributes['data-primitive'],
            attributes['data-layer-id']
        ].join(' ')
        found[value] = [...(found[value] || []), name].sort()
    }
    return found
}

/** Verifies that a page finds everything of the parts on one side. */
test('objects of parts state the side of their part in both views', () => {
    const own = ({ copper, overlay, paste, mask }) =>
        [
            `arc ${copper}`,
            `arc ${overlay}`,
            `component ${copper}`,
            `fill ${copper}`,
            `fill ${overlay}`,
            `pad ${copper}`,
            `pad ${MULTI_LAYER}`,
            `region ${copper}`,
            `region ${mask}`,
            `text ${copper}`,
            `text ${overlay}`,
            `text ${overlay}`,
            `track ${copper}`,
            `track ${mask}`,
            `track ${MECHANICAL}`,
            `track ${overlay}`,
            `track ${paste}`
        ].sort()
    // Copper shows through the board, and mechanical layers belong to no side.
    const opposite = ({ copper }) =>
        [
            `arc ${copper}`,
            `fill ${copper}`,
            `pad ${copper}`,
            `pad ${MULTI_LAYER}`,
            `region ${copper}`,
            `track ${copper}`,
            `track ${MECHANICAL}`
        ].sort()

    assert.deepEqual(marked(drawn('top'), SIDE), {
        top: own(TOP),
        bottom: opposite(BOTTOM)
    })
    assert.deepEqual(marked(drawn('bottom'), SIDE), {
        top: opposite(TOP),
        bottom: own(BOTTOM)
    })
})

/** Verifies that copper, pads, and vias are not taken for a drawing. */
test('objects beside the copper state what their layer is for', () => {
    for (const [side, { overlay, paste, mask }] of [
        ['top', TOP],
        ['bottom', BOTTOM]
    ]) {
        const texts = Array(4).fill(`text ${overlay}`)
        const twice = (...names) => names.flatMap((name) => [name, name]).sort()

        assert.deepEqual(marked(drawn(side), ROLE), {
            overlay: [
                ...twice(`arc ${overlay}`, `fill ${overlay}`),
                ...texts,
                ...twice(`track ${overlay}`)
            ],
            paste: twice(`track ${paste}`),
            mask: twice(`region ${mask}`, `track ${mask}`),
            mechanical: Array(4).fill(`track ${MECHANICAL}`)
        })
    }
})

/**
 * Verifies objects of the board. That they state no part must not make them
 * objects of the first one.
 */
test('objects of the board belong to no part', () => {
    const own = ({ copper, overlay, paste, mask }) =>
        [
            `arc ${copper}`,
            `arc ${overlay}`,
            `fill ${copper}`,
            `fill ${overlay}`,
            `region ${copper}`,
            `region ${mask}`,
            `text ${copper}`,
            `text ${overlay}`,
            `text ${overlay}`,
            `track ${copper}`,
            `track ${mask}`,
            `track ${overlay}`,
            `track ${paste}`
        ].sort()
    const isOnBoth = (name) =>
        [`track ${MECHANICAL}`, `via ${MULTI_LAYER}`].includes(name)

    for (const [parser, read] of Object.entries(READERS)) {
        for (const [side, layers, opposite] of [
            ['top', TOP, BOTTOM],
            ['bottom', BOTTOM, TOP]
        ]) {
            const free = drawn(side, {}, read)
                .map(({ attributes }) => attributes)
                .filter(
                    (attributes) =>
                        attributes['data-layer-id'] && !(SIDE in attributes)
                )
            const names = free
                .map(
                    (attributes) =>
                        attributes['data-primitive'] +
                        ' ' +
                        attributes['data-layer-id']
                )
                .filter((name) => !isOnBoth(name))
            const visible = own(layers)

            assert.deepEqual(
                names
                    .filter((name) => !name.endsWith(' ' + opposite.copper))
                    .sort(),
                visible,
                parser + ' ' + side
            )
            assert.ok(
                free.every((attributes) => !('data-component' in attributes)),
                parser + ' ' + side
            )
        }
    }
})

/** Verifies that tracks of a part and of the board stay apart when joined. */
test('joined tracks share their marks', () => {
    const sides = (options) => [
        ...new Set(
            drawn('top', options)
                .map(({ attributes }) => attributes)
                .filter(
                    (attributes) => attributes['data-primitive'] === 'track'
                )
                .map((attributes) =>
                    [
                        attributes['data-layer-id'],
                        attributes[SIDE],
                        attributes[ROLE]
                    ].join(' ')
                )
        )
    ]

    assert.deepEqual(sides({ joinTracks: true }).sort(), sides().sort())
})

/** Verifies that keepouts, which belong to no part, follow no part. */
test('keepouts carry no marks', () => {
    const fills = [undefined, 0].map((owner) =>
        keepout(fill([100, 100, 200, 200], { layer: TOP.copper, owner }))
    )
    const read = () => FakePcbBoard.parse(records(fills)).native
    const keepouts = drawn('top', {}, read).filter(
        ({ attributes }) => attributes['data-primitive'] === 'keepout'
    )

    assert.equal(keepouts.length, 2)
    for (const { attributes } of keepouts) {
        assert.equal(SIDE in attributes || ROLE in attributes, false)
    }
})

/** Verifies that no page fades the inner elements of an object once more. */
test('only the outermost element of an object is marked', () => {
    for (const mark of [SIDE, ROLE]) {
        const inner = [...drawn('top'), ...drawn('bottom')].filter(
            ({ attributes, outer }) =>
                mark in attributes &&
                outer.some((element) => mark in element.attributes)
        )

        assert.deepEqual(inner, [])
    }
})
