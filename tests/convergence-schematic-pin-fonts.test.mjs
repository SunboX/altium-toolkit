// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicNativeStreamTestFactory as Streams } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory as Records } from './core/SchematicOwnedRecordTestFactory.mjs'

const SHEET =
    Streams.sheetRecord.replace('FontIdCount=1', 'FontIdCount=3') +
    '|Size2=5|FontName2=Arial|Bold2=T' +
    '|Size3=4|FontName3=Courier New|Italic3=T'
const NAME =
    '|PinName_PositionConglomerate=16|Name_CustomFontID=2|Name_CustomColor=255'
const NUMBER =
    '|PinDesignator_PositionConglomerate=16|Designator_CustomFontID=3|Designator_CustomColor=128'

/**
 * Builds a pin with independent settings for each label.
 * @param {string} extra Additional pin fields.
 * @param {number} flags Visibility and direction.
 * @returns {string} Pin record.
 */
function pin(extra, flags = 56) {
    return (
        '|RECORD=2|OwnerIndex=1|OwnerPartId=1|Location.X=140|Location.Y=120' +
        '|PinLength=10|Name=IN|Designator=Z9|PinConglomerate=' +
        flags +
        extra
    )
}

/**
 * Builds schematic bytes or ASCII with the same components.
 * @param {string[]} pins Records of the symbol.
 * @param {boolean} [ascii] Use uppercase fields in an ASCII sheet.
 * @returns {ArrayBuffer | string}
 */
function sheet(pins, ascii = false) {
    const records = [SHEET, Records.part(1, 'Q', 120), ...pins]
    return ascii
        ? '|HEADER=Schematic Document' +
              records.map(Records.upperCased).join('')
        : Streams.document({ FileHeader: [Streams.streamHeader, ...records] })
}

/**
 * Finds the SVG label of one pin.
 * @param {string} svg Drawing.
 * @param {string} kind Name or number.
 * @returns {string} Label tag.
 */
function label(svg, kind) {
    return (
        svg.match(
            new RegExp('<text class="schematic-pin-' + kind + '"[^>]*>', 'u')
        )?.[0] ?? ''
    )
}

test('the name and number use their own sheet fonts, colours and baselines', () => {
    for (const ascii of [false, true]) {
        const data = sheet([pin(NAME + NUMBER)], ascii)
        const native = Records.parse(data).extensions.altium.native
        const original = structuredClone(native)
        const [row] = native.schematic.pins
        assert.equal(row.nameFontId, 2)
        assert.equal(row.designatorFontId, 3)
        const drawings = [
            SchematicSvgRenderer.render(native, { repairLegacyModel: false }),
            SchematicSvgRenderer.render(native),
            SchematicSvgRenderer.render(Records.historicalDocument(data))
        ]
        for (const drawing of drawings) {
            const name = label(drawing, 'name')
            const number = label(drawing, 'number')
            assert.match(
                name,
                /font-size="4" font-family="Arial" font-weight="700"/u
            )
            assert.match(name, /fill="var\(--schematic-alert-color\)"/u)
            assert.match(name, /y="181.39"/u)
            assert.match(
                number,
                /font-size="3" font-family="Courier New" font-weight="400" font-style="italic"/u
            )
            assert.match(number, /fill="var\(--schematic-power-color\)"/u)
            assert.match(number, /y="179.10"/u)
            // A two-character number must fit on this short pin.
            const x = Number(number.match(/ x="([^"]+)"/u)[1])
            assert.ok(x > 140 && x + 3.6 < 150)
        }
        assert.deepEqual(native, original)
    }
})

test('custom font flags are independent of label visibility and rotation', () => {
    for (const [flags, visible, hidden, family, extra] of [
        [41, 'name', 'number', 'Arial', NAME],
        [51, 'number', 'name', 'Courier New', NUMBER]
    ]) {
        const drawing = SchematicSvgRenderer.render({
            schematic: Records.schematic(sheet([pin(extra, flags)]))
        })
        assert.ok(
            label(drawing, visible).includes('font-family="' + family + '"')
        )
        assert.match(label(drawing, visible), /rotate\(-90 /u)
        assert.equal(label(drawing, hidden), '')
    }
})

test('disabled and missing custom fonts fall back to the sheet font independently', () => {
    for (const extra of [
        NAME.replace('=16', '=0'),
        NAME.replace('=16', '=1'),
        NAME.replace('=2|', '=77|'),
        '|PinName_PositionConglomerate=16',
        '|Name_CustomFontID=2'
    ]) {
        const drawing = SchematicSvgRenderer.render({
            schematic: Records.schematic(sheet([pin(extra + NUMBER)]))
        })
        assert.match(
            label(drawing, 'name'),
            /font-size="9" font-family="Times New Roman"/u
        )
        assert.match(label(drawing, 'name'), /x="133"/u)
        assert.match(label(drawing, 'number'), /font-family="Courier New"/u)
    }
})

test('coincident records contribute only the fonts of the labels they show', () => {
    const data = sheet([
        pin(NAME + NUMBER.replace('=3|', '=2|'), 40),
        pin(NAME.replace('=2|', '=3|') + NUMBER, 48)
    ])
    const drawing = SchematicSvgRenderer.render({
        schematic: Records.schematic(data)
    })
    assert.match(label(drawing, 'name'), /font-family="Arial"/u)
    assert.match(label(drawing, 'number'), /font-family="Courier New"/u)
})
