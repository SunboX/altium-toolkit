// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumPcbBottomViewMirror,
    PcbSvgRenderer
} from '../src/extensions.mjs'
import { PcbTrackMarkup } from '../src/ui/PcbTrackMarkup.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { XmlReader } from './helpers/XmlReader.mjs'

const TOP = 1
const BOTTOM = 32
const TOP_OVERLAY = 33
const MECHANICAL = 57
const CLASS_NAME = () => 'pcb-track'

/**
 * Lists tracks that follow each other to the right.
 * @param {number} count Number of tracks.
 * @returns {{ x1: number, y1: number, x2: number, y2: number, width: number }[]}
 */
function chain(count) {
    return Array.from({ length: count }, (_, index) => ({
        x1: index,
        y1: 5,
        x2: index + 1,
        y2: 5,
        width: 8
    }))
}

/**
 * Parses a board whose tracks lie on several layers, belong to a part or to
 * none, differ in their width, or keep copper away.
 * @returns {Record<string, any>} Native document.
 */
function board() {
    const step = (index, fields) =>
        FakePcbBoard.track([100 + index * 20, 100, 120 + index * 20, 100], {
            ...fields
        })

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
                [1000, 500],
                [0, 500]
            ])
        },
        components: [FakePcbBoard.component('U1')],
        pads: [FakePcbBoard.pad('1', { hole: 20 })],
        tracks: [TOP, BOTTOM, TOP_OVERLAY, MECHANICAL].flatMap((layer) => [
            step(0, { layer }),
            step(1, { layer }),
            step(2, { layer, width: 20 }),
            step(3, { layer, width: 20 }),
            step(4, { layer, width: 20, keepout: layer === TOP }),
            step(5, { layer, owner: 0 }),
            step(6, { layer, owner: 0 }),
            step(7, { layer })
        ])
    }).native
}

/**
 * Lists the elements of a drawing with sorted attributes. Joined tracks count
 * as one line each, and nothing has a key.
 * @param {string} markup SVG markup.
 * @returns {string[]}
 */
function elements(markup) {
    const attributes = (text) =>
        [...text.matchAll(/([\w:-]+)="([^"]*)"/gu)]
            .filter(([, name]) => name !== 'data-element-key')
            .map(([attribute]) => attribute)
            .sort()
            .join(' ')

    return [...markup.matchAll(/<([\w:-]+)([^>]*)>/gu)].flatMap(
        ([, name, text]) => {
            const ways = text.match(/ fill="none" d="(M\d[^"]*)"/u)
            if (!ways) return [name + ' ' + attributes(text)]
            return [...ways[1].matchAll(/M(\S+) (\S+?)L(\S+) ([^M]+)/gu)].map(
                ([, x1, y1, x2, y2]) =>
                    [
                        'line',
                        attributes(
                            text.replace(ways[0], '') +
                                ` x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`
                        )
                    ].join(' ')
            )
        }
    )
}

test('neighboring tracks of one look share an element', () => {
    const [first, second, wide, last] = chain(4)
    wide.width = 20
    const markup = PcbTrackMarkup.renderJoined(
        [first, second, wide, last],
        CLASS_NAME,
        () => ' data-net="A"'
    )

    assert.equal(
        markup,
        '<path class="pcb-track" stroke-width="8" data-net="A" fill="none" d="M0 5L1 5M1 5L2 5" />' +
            '<line class="pcb-track" stroke-width="20" data-net="A" x1="2" y1="5" x2="3" y2="5" />' +
            '<line class="pcb-track" stroke-width="8" data-net="A" x1="3" y1="5" x2="4" y2="5" />'
    )
})

test('tracks of another net or class get an element of their own', () => {
    const tracks = chain(6)
    const nets = tracks.map((track, index) => [track, index < 3 ? 'A' : 'B'])
    const net = new Map(nets)
    const count = (markup) => markup.match(/<path/gu).length

    assert.equal(
        count(
            PcbTrackMarkup.renderJoined(
                tracks,
                CLASS_NAME,
                (track) => ` data-net="${net.get(track)}"`
            )
        ),
        2
    )
    assert.equal(
        count(
            PcbTrackMarkup.renderJoined(
                tracks,
                (track) => 'pcb-track--' + net.get(track),
                () => ''
            )
        ),
        2
    )
    assert.equal(
        PcbTrackMarkup.renderJoined([], CLASS_NAME, () => ''),
        ''
    )
})

test('a joined element stays small', () => {
    const markup = PcbTrackMarkup.renderJoined(chain(40), CLASS_NAME, () => '')
    const ways = [...markup.matchAll(/ d="([^"]*)"/gu)].map(
        ([, way]) => way.split('M').length - 1
    )

    assert.deepEqual(ways, [16, 16, 8])
})

test('boards with joined tracks show the same in the same order', () => {
    const native = board()
    for (const [model, options] of [
        [native, {}],
        [AltiumPcbBottomViewMirror.apply(native), { side: 'bottom' }]
    ]) {
        const usual = PcbSvgRenderer.render(model, options)
        const joined = PcbSvgRenderer.render(model, {
            ...options,
            joinTracks: true
        })

        assert.match(usual, / data-element-key="pcb-track-0"/u)
        assert.ok(
            joined.match(/<line/gu).length < usual.match(/<line/gu).length
        )
        assert.deepEqual(elements(joined), elements(usual))
        assert.equal(XmlReader.fault(joined), '')
        for (const joinTracks of [undefined, null, false]) {
            assert.equal(
                PcbSvgRenderer.render(model, { ...options, joinTracks }),
                usual
            )
        }
    }
})
