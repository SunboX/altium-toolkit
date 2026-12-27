// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'

import {
    AltiumPcbBottomViewMirror,
    preparePcbSideResolvedRenderModel,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeTrueTypeFont } from './FakeTrueTypeFont.mjs'

const NAMES = {
    1: 'Top Layer',
    32: 'Bottom Layer',
    33: 'Top Overlay',
    34: 'Bottom Overlay',
    57: 'Mechanical 1'
}
const FONT = {
    name: 'Fake Blocks',
    style: '',
    payloadBase64: Buffer.from(
        FakeTrueTypeFont.create({
            ' ': { advance: 300 },
            '-': { advance: 500, box: [50, 200, 450, 300] },
            I: { advance: 250, box: [50, 0, 200, 700] },
            W: { advance: 1500, box: [60, 0, 1440, 700] },
            g: { advance: 900, box: [60, -240, 840, 500] }
        })
    ).toString('base64'),
    metrics: { weightClass: 400, emScaleFromPcbHeight: 1 }
}
// The font size is the height of the text here, so 1000 units are 100 mils.
const TEXT = {
    x: 300,
    y: 200,
    height: 100,
    rotation: 0,
    layerId: 33,
    fontType: 1,
    fontFamily: 'Fake Blocks',
    fontMetrics: FONT.metrics,
    isInverted: true,
    marginBorderWidth: 10
}

/**
 * Builds fake boards with inverted texts in a font that comes with them, draws
 * them, and reads the texts of a drawing.
 */
export class FakeInvertedTexts {
    /** Fields of a text whose area has a size of its own. */
    static SIZED = Object.freeze({
        text: 'WI',
        useInvertedRectangle: true,
        textboxRectWidth: 400,
        textboxRectHeight: 200
    })

    /**
     * Builds a board document.
     * @param {...object} texts Fields of the texts.
     * @returns {Record<string, any>}
     */
    static board(...texts) {
        const corners = [
            [0, 0],
            [1000, 0],
            [1000, 600],
            [0, 600]
        ]

        return {
            kind: 'pcb',
            summary: { title: 'Made-up board' },
            pcb: {
                boardOutline: {
                    minX: 0,
                    minY: 0,
                    widthMil: 1000,
                    heightMil: 600,
                    segments: corners.map(([x1, y1], index) => {
                        const [x2, y2] = corners[(index + 1) % corners.length]
                        return { type: 'line', x1, y1, x2, y2 }
                    })
                },
                primitiveLayers: Object.entries(NAMES).map(([id, name]) => ({
                    layerId: Number(id),
                    name
                })),
                embeddedFonts: [FONT],
                texts: texts.map((text) => ({ ...TEXT, ...text }))
            }
        }
    }

    /**
     * Prepares one side the way an application does it.
     * @param {Record<string, any>} board Board document.
     * @param {'top' | 'bottom'} [side] Board side.
     * @returns {Record<string, any>}
     */
    static prepare(board, side = 'top') {
        const prepared = preparePcbSideResolvedRenderModel(board, {
            includeOppositeCopper: true,
            side: side === 'bottom' ? 'back' : 'front'
        })

        return side === 'bottom'
            ? AltiumPcbBottomViewMirror.apply(prepared)
            : prepared
    }

    /**
     * Draws one side.
     * @param {Record<string, any>} board Board document.
     * @param {'top' | 'bottom'} [side] Board side.
     * @returns {string}
     */
    static draw(board, side = 'top') {
        return PcbSvgRenderer.render(FakeInvertedTexts.prepare(board, side), {
            side
        })
    }

    /**
     * Reads the attributes of a tag.
     * @param {string} tag Tag.
     * @returns {Record<string, string>}
     */
    static attributes(tag) {
        return Object.fromEntries(
            [...tag.matchAll(/ ([\w:-]+)="([^"]*)"/gu)].map((match) =>
                match.slice(1)
            )
        )
    }

    /**
     * Reads the inverted texts of a drawing.
     * @param {string} markup Drawing.
     * @returns {{ index: number, transform: string, area: number[], letters: Record<string, string>, content: string, lines: string[] }[]} Number, place, filled area from its left and upper edge with width and height, attributes of the letters, their markup, and start and baseline of all lines.
     */
    static read(markup) {
        const { attributes } = FakeInvertedTexts

        return [
            ...markup.matchAll(
                /<g class="pcb-text [^>]*--inverted"[^>]*>.*?<\/g>/gu
            )
        ].map(([group]) => {
            const [mask, area] = [
                ...group.matchAll(/<rect class="pcb-text__knockout-[^>]*>/gu)
            ].map(([tag]) => attributes(tag))
            const place = ({ x, y, width, height }) =>
                [x, y, width, height].map(Number)
            const [, tag, content] = /(<text [^>]*>)(.*?)<\/text>/u.exec(group)
            const letters = attributes(tag)
            const lines = [...content.matchAll(/<tspan [^>]*>/gu)].map(
                ([line]) => attributes(line)
            )

            // What is cut out must be as large as the area, or edges are missing.
            assert.deepEqual(place(mask), place(area))
            assert.deepEqual(
                place(attributes(/<mask [^>]*>/u.exec(group)[0])),
                place(area)
            )
            assert.equal(
                area.mask,
                `url(#${attributes(/<mask [^>]*>/u.exec(group)[0]).id})`
            )

            return {
                index: Number(/key="pcb-text-(\d+)"/u.exec(group)[1]),
                transform: attributes(/<g [^>]*>/u.exec(group)[0]).transform,
                area: place(area),
                letters,
                content,
                lines: (lines.length ? lines : [letters]).map(
                    ({ x, y }) => `${Number(x)} ${Number(y)}`
                )
            }
        })
    }
}
