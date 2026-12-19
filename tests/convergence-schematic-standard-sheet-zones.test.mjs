// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicStandardSheetZoneRenderer } from '../src/convergence/SchematicStandardSheetZoneRenderer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicSheetZoneRenderer } from '../src/ui/SchematicSheetZoneRenderer.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicStandardSheetTestFactory } from './core/SchematicStandardSheetTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const Sheets = SchematicStandardSheetTestFactory
const Streams = SchematicNativeStreamTestFactory

/**
 * Reads the native model of a fake schematic on one sheet.
 * @param {string} fields Fields of the sheet record.
 * @returns {Record<string, any>} Native document.
 */
function parse(fields) {
    return Records.parse(
        Streams.document({
            FileHeader: [Streams.streamHeader, Sheets.record(fields)]
        })
    ).extensions.altium.native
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
test('schematic renderer divides a standard sheet into its zones', () => {
    for (const [fields, width, height, margin, columns, rows] of [
        ['', 1150, 760, 20, 4, 4],
        ['|SheetStyle=1', 1550, 1110, 20, 8, 4],
        ['|SheetStyle=2', 2230, 1570, 30, 8, 4],
        ['|SheetStyle=1|WorkspaceOrientation=1', 1110, 1550, 20, 4, 8]
    ]) {
        const markup = SchematicSvgRenderer.render(
            parse(fields + '|BorderOn=T')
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
 * Verifies a standard sheet without a border shows no zones, and that the
 * zones of a custom sheet stay as the historical renderer draws them.
 */
test('schematic renderer changes the zones of bordered standard sheets only', () => {
    const custom = parse('|UseCustomSheet=T|BorderOn=T')
    const { sheet } = custom.schematic
    // The historical renderer adds the border above and below the stored
    // height of a custom sheet.
    const zones = SchematicSheetZoneRenderer.buildMarkup(
        sheet.width,
        sheet.height + 2 * sheet.marginWidth,
        sheet.marginWidth,
        sheet
    )

    assert.deepEqual(
        separators(SchematicSvgRenderer.render(parse('|BorderOn=F'))),
        []
    )
    assert.ok(separators(zones).length)
    assert.ok(SchematicSvgRenderer.render(custom).includes(zones))

    for (const schematic of [
        undefined,
        {},
        { sheet: { borderOn: true, width: 400, height: 300 } },
        custom.schematic
    ]) {
        assert.equal(
            SchematicStandardSheetZoneRenderer.apply(zones, schematic),
            zones
        )
    }
})
