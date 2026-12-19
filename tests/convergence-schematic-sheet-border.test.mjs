// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSheetBorderRenderer } from '../src/convergence/SchematicSheetBorderRenderer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicSheetZoneRenderer } from '../src/ui/SchematicSheetZoneRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Sheets = SchematicStandardSheetTestFactory
const Streams = SchematicNativeStreamTestFactory
const PORTRAIT = '|WorkspaceOrientation=1'

/**
 * Reads the native model of a fake schematic on one sheet.
 * @param {string} fields Fields of the sheet record.
 * @param {string} [customSize] Fields of its custom size.
 * @returns {Record<string, any>} Native document.
 */
function parse(fields, customSize) {
    return Records.parse(
        Streams.document({
            FileHeader: [
                Streams.streamHeader,
                Sheets.record(fields, customSize)
            ]
        })
    ).extensions.altium.native
}

/**
 * Reads the area of schematic markup that shows the content of the sheet.
 * @param {string} markup Schematic markup.
 * @returns {number[]} Left and upper edge, width and height.
 */
function contentArea(markup) {
    return /<clipPath id="[^"]+"><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" \/><\/clipPath>/u
        .exec(markup)
        .slice(1)
        .map(Number)
}

/**
 * Lists the separators between the zones in schematic markup.
 * @param {string} markup Schematic markup.
 * @returns {number[][]} Start and end point per separator.
 */
function separators(markup) {
    return [
        ...markup.matchAll(
            /<line class="sheet-zone-separator" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/gu
        )
    ].map((match) => match.slice(1, 5).map(Number))
}

/**
 * Lists the labels of the zones in schematic markup.
 * @param {string} markup Schematic markup.
 * @returns {[string, number, number][]} Text and place per label.
 */
function labels(markup) {
    return [
        ...markup.matchAll(
            /<text class="sheet-zone-label" x="([^"]+)" y="([^"]+)"[^>]*text-anchor="middle"[^>]*>([^<]+)</gu
        )
    ].map(([, x, y, text]) => [text, Number(x), Number(y)])
}

/**
 * Lists the places that divide a length into equal parts.
 * @param {number} length Length to divide.
 * @param {number} count Number of parts.
 * @returns {number[]} Places between the parts.
 */
function divisions(length, count) {
    return Array.from(
        { length: count - 1 },
        (_, index) => (length * (index + 1)) / count
    )
}

/**
 * Verifies the zones divide the whole sheet from edge to edge, number the
 * columns from the left and letter the rows from the top, on both sides of
 * the sheet, and stay inside the border around the frame.
 */
test('schematic renderer divides a sheet into its zones', () => {
    const custom = '|UseCustomSheet=T'
    const own =
        '|CustomX=1200|CustomY=1000|CustomXZones=5|CustomYZones=2' +
        '|CustomMarginWidth=40'

    for (const [fields, customSize, width, height, margin, columns, rows] of [
        ['', undefined, 1150, 760, 20, 4, 4],
        ['|SheetStyle=1', undefined, 1550, 1110, 20, 8, 4],
        ['|SheetStyle=2', undefined, 2230, 1570, 30, 8, 4],
        ['|SheetStyle=1' + PORTRAIT, undefined, 1110, 1550, 20, 4, 8],
        [custom, undefined, 1500, 950, 20, 6, 4],
        [custom + '|SheetStyle=1', own, 1200, 1000, 40, 5, 2],
        [custom + PORTRAIT, own, 1000, 1200, 40, 2, 5]
    ]) {
        const markup = SchematicSvgRenderer.render(
            parse(fields + '|BorderOn=T', customSize)
        )
        const lines = separators(markup)
        const texts = labels(markup)

        assert.match(
            markup,
            new RegExp(
                '<rect class="sheet-frame" x="' +
                    [margin, margin].join('" y="') +
                    '" width="' +
                    (width - 2 * margin) +
                    '" height="' +
                    (height - 2 * margin) +
                    '"',
                'u'
            )
        )
        assert.equal(lines.length, 2 * (columns - 1 + rows - 1))
        for (const x of divisions(width, columns)) {
            assert.ok(
                lines.some((line) => `${line}` === `${[x, 0, x, margin]}`)
            )
            assert.ok(
                lines.some(
                    (line) => `${line}` === `${[x, height - margin, x, height]}`
                )
            )
        }
        for (const y of divisions(height, rows)) {
            assert.ok(
                lines.some((line) => `${line}` === `${[0, y, margin, y]}`)
            )
            assert.ok(
                lines.some(
                    (line) => `${line}` === `${[width - margin, y, width, y]}`
                )
            )
        }

        assert.equal(texts.length, 2 * (columns + rows))
        for (let index = 0; index < columns; index += 1) {
            const pair = texts.filter(([text]) => text === String(index + 1))

            assert.deepEqual(
                pair.map(([, x]) => x),
                Array(2).fill(
                    Number(((width * (index + 0.5)) / columns).toFixed(2))
                )
            )
            assert.ok(pair[0][2] > 0 && pair[0][2] < margin)
            assert.ok(pair[1][2] > height - margin && pair[1][2] < height)
        }
        for (let index = 0; index < rows; index += 1) {
            const center = (height * (index + 0.5)) / rows
            const pair = texts.filter(([text]) => text === 'ABCDEFGH'[index])

            assert.deepEqual(
                pair.map(([, x]) => x),
                [margin / 2, width - margin / 2]
            )
            for (const [, , y] of pair) assert.ok(Math.abs(y - center) <= 10)
        }
    }
})

/**
 * Verifies content shows up to the edge of the sheet with and without a
 * border, so a drawn template that fills a sheet is complete.
 */
test('schematic renderer shows content up to the edge of the sheet', () => {
    const own = '|CustomX=600|CustomY=400|CustomMarginWidth=50'

    for (const [fields, customSize, width, height] of [
        ['', undefined, 1150, 760],
        ['|SheetStyle=2', undefined, 2230, 1570],
        ['|UseCustomSheet=T', undefined, 1500, 950],
        ['|UseCustomSheet=T', own, 600, 400]
    ]) {
        for (const border of ['|BorderOn=F', '|BorderOn=T']) {
            assert.deepEqual(
                contentArea(
                    SchematicSvgRenderer.render(
                        parse(fields + border, customSize)
                    )
                ),
                [0, 0, width, height]
            )
        }
    }
})

/**
 * Verifies the zones fit a sheet that is drawn larger than it is, because
 * it falls below the smallest sheet and the narrowest margin that the
 * historical renderer draws.
 */
test('schematic renderer fits the zones to a very small sheet', () => {
    const markup = SchematicSvgRenderer.render(
        parse(
            '|UseCustomSheet=T|BorderOn=T',
            '|CustomX=80|CustomY=60|CustomXZones=4|CustomYZones=2' +
                '|CustomMarginWidth=5'
        )
    )

    assert.match(markup, /viewBox="0 0 100 100"/u)
    assert.deepEqual(contentArea(markup), [0, 0, 100, 100])
    assert.deepEqual(separators(markup), [
        [25, 0, 25, 10],
        [25, 90, 25, 100],
        [50, 0, 50, 10],
        [50, 90, 50, 100],
        [75, 0, 75, 10],
        [75, 90, 75, 100],
        [0, 50, 10, 50],
        [90, 50, 100, 50]
    ])
})

/**
 * Verifies a sheet without a border shows no zones, and that a sheet of
 * unknown size keeps the zones and the content area of the historical
 * renderer.
 */
test('schematic renderer leaves the border of a sheet of unknown size alone', () => {
    const unknown = parse('|SheetStyle=18|BorderOn=T')
    const { sheet } = unknown.schematic
    // The historical renderer adds the border above and below the height of
    // a sheet without a paper name.
    const height = sheet.height + 2 * sheet.marginWidth
    const zones = SchematicSheetZoneRenderer.buildMarkup(
        sheet.width,
        height,
        sheet.marginWidth,
        sheet
    )
    const markup = SchematicSvgRenderer.render(unknown)

    for (const fields of ['', '|UseCustomSheet=T']) {
        assert.deepEqual(
            separators(
                SchematicSvgRenderer.render(parse(fields + '|BorderOn=F'))
            ),
            []
        )
    }
    assert.ok(separators(zones).length)
    assert.ok(markup.includes(zones))
    assert.deepEqual(contentArea(markup), [
        sheet.marginWidth,
        sheet.marginWidth,
        sheet.width - 2 * sheet.marginWidth,
        height - 2 * sheet.marginWidth
    ])

    for (const schematic of [
        undefined,
        {},
        { sheet: { borderOn: true, width: 400, height: 300 } },
        unknown.schematic
    ]) {
        assert.equal(
            SchematicSheetBorderRenderer.apply(markup, schematic),
            markup
        )
    }
})
