// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumPcbBottomViewMirror,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { FakeRegions } from './helpers/FakeRegions.mjs'
import { SvgArcs } from './helpers/SvgArcs.mjs'
import { XmlReader } from './helpers/XmlReader.mjs'

const TOP = 1
const BOTTOM = 32
const NET = 0
const LAYERS = [TOP, BOTTOM]
const ARC = [500, 500, 50]
// Altium names nets without a label like the first. The others are what a
// replacement could take for a pattern, and what markup has to escape.
const NAMES = ['NetR1_1', 'N$1', '$&', "A$'B", 'A$`B', '$$', 'A&B', '<"$1">']
const KINDS = ['track', 'arc', 'fill', 'region', 'via', 'pad']

/**
 * Puts a record on the net of the board.
 * @param {Buffer} record Encoded record.
 * @returns {Buffer}
 */
function connected(record) {
    const copy = Buffer.from(record)
    copy.writeUInt16LE(NET, 8)

    return copy
}

/**
 * Parses a board of 1000 by 1000 mil with objects of one net on both outer
 * layers: tracks, a short and a long arc, a straight and a turned fill, and
 * regions. Keepouts of every kind lie between them.
 * @param {string} name Name of the net.
 * @returns {Record<string, any>} Native document.
 */
function board(name) {
    const everyLayer = (encode) => LAYERS.flatMap(encode)
    const withKeepout = (record) => [
        connected(record),
        FakePcbBoard.keepout(record)
    ]
    const corners = [
        { x: 700, y: 700 },
        { x: 800, y: 700 },
        { x: 800, y: 800 }
    ]

    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER1NEXT: BOTTOM,
            LAYER32NAME: 'Bottom Layer',
            LAYER32PREV: TOP,
            ...FakePcbBoard.contour([
                [0, 0],
                [1000, 0],
                [1000, 1000],
                [0, 1000]
            ])
        },
        tracks: everyLayer((layer) =>
            withKeepout(FakePcbBoard.track([100, 100, 300, 100], { layer }))
        ),
        arcs: everyLayer((layer) =>
            [
                [0, 90],
                [0, 270]
            ].flatMap((angles) =>
                withKeepout(FakePcbBoard.arc(ARC, angles, { layer }))
            )
        ),
        fills: everyLayer((layer) =>
            [0, 30].flatMap((rotation) =>
                withKeepout(
                    FakePcbBoard.fill([800, 100, 900, 150], { layer, rotation })
                )
            )
        ),
        streams: [
            [
                'Nets6/Data',
                FakePcbBoard.fields({
                    SELECTION: 'FALSE',
                    LAYER: 'TOP',
                    NAME: name
                })
            ],
            ...FakeRegions.storage(
                'Regions6',
                everyLayer((layer) =>
                    withKeepout(FakeRegions.record(corners, { layer }))
                )
            )
        ]
    }).native
}

/**
 * Adds a via and a pad to a native board, whose rows state their net.
 * @param {Record<string, any>} native Native document.
 * @returns {Record<string, any>}
 */
function withHoles(native) {
    const hole = { x: 200, holeDiameter: 20, netIndex: NET }
    const sizes = Object.fromEntries(
        ['Top', 'Mid', 'Bottom'].flatMap((side) =>
            ['X', 'Y'].map((axis) => [`size${side}${axis}`, 60])
        )
    )

    return {
        ...native,
        pcb: {
            ...native.pcb,
            vias: [{ ...hole, y: 400, diameter: 40 }],
            pads: [{ ...hole, ...sizes, y: 600, layerId: 74, name: '1' }]
        }
    }
}

/**
 * Reads the names of the nets that a drawing states.
 * @param {string} markup SVG markup.
 * @returns {Map<string, Set<string | undefined>>} Names by the kind of the object.
 */
function netNames(markup) {
    const names = new Map()
    for (const element of markup.match(/<[a-z]+ [^>]*>/gu)) {
        const key = SvgArcs.attribute(element, 'data-element-key')
        const kind = /^pcb-([a-z]+)-\d+$/u.exec(key)?.[1]
        if (!KINDS.includes(kind) || element.includes('"keepout"')) continue

        const name = SvgArcs.attribute(element, 'data-net')
            ?.replaceAll('&quot;', '"')
            .replaceAll('&gt;', '>')
            .replaceAll('&lt;', '<')
            .replaceAll('&amp;', '&')
        names.set(kind, (names.get(kind) || new Set()).add(name))
    }

    return names
}

/**
 * Verifies the drawings of both sides and of single layers state every net by
 * its name, whatever characters it has.
 */
test('drawings keep the names of nets', () => {
    for (const name of NAMES) {
        const native = withHoles(board(name))
        const views = [
            PcbSvgRenderer.render(native),
            PcbSvgRenderer.render(AltiumPcbBottomViewMirror.apply(native), {
                side: 'bottom'
            })
        ]
        for (const markup of views) {
            const names = netNames(markup)

            assert.equal(XmlReader.fault(markup), '', name)
            assert.match(markup, / transform="rotate\(-(?:30|150) /u)
            assert.equal(
                markup.split(' data-primitive="keepout"').length - 1,
                LAYERS.length * 6
            )
            assert.deepEqual([...names.keys()].sort(), [...KINDS].sort())
            for (const [kind, stated] of names) {
                assert.deepEqual([...stated], [name], kind)
            }
        }
        for (const { svg } of PcbSvgRenderer.renderLayerSvgs(native)) {
            assert.equal(XmlReader.fault(svg), '', name)
            for (const [kind, stated] of netNames(svg)) {
                assert.deepEqual([...stated], [name], kind)
            }
        }
    }
})

/**
 * Verifies a name changes nothing else: the drawings of two boards that
 * differ in the name of their net differ there alone.
 */
test('names of nets change nothing but themselves', () => {
    const drawn = (name) => PcbSvgRenderer.render(board(name))

    assert.equal(drawn('N$1').replaceAll('N$1', 'SIGNAL'), drawn('SIGNAL'))
})
