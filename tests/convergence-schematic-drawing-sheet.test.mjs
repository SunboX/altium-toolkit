// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from '../src/extensions.mjs'
import { SchematicSvgRenderer as NativeRenderer } from '../src/ui/SchematicSvgRenderer.mjs'
import { SchematicOwnedRecordTestFactory as Records } from './core/SchematicOwnedRecordTestFactory.mjs'
import { SchematicStandardSheetTestFactory as Sheets } from './core/SchematicStandardSheetTestFactory.mjs'

const GENERATED =
    /class="sheet-(?:frame|title-block|zone-label|zone-separator)"/u
const FRAME_AND_TITLE = '|BorderOn=T|TitleBlockOn=T'

/**
 * Parses a fake sheet with a line in the lower right of the page.
 * @param {string} fields Format and drawing sheet settings.
 * @param {string} [size] Custom size fields.
 * @returns {Record<string, any>} Parsed native document.
 */
function documentWithLine(fields, size) {
    return Records.parse(
        Sheets.textDocument([
            Sheets.record(fields, size),
            '|RECORD=6|OwnerPartId=-1|LineWidth=1|Color=8388608' +
                '|LocationCount=2|X1=1100|Y1=44|X2=1160|Y2=44'
        ])
    ).extensions.altium.native
}

/**
 * Reads the generated title block, independent of the border and source content.
 * @param {string} markup Rendered SVG.
 * @returns {string} Title block SVG.
 */
function block(markup) {
    return /<g class="sheet-title-block"[^>]*>[\s\S]*?<\/g>/u.exec(markup)?.[0]
}

test('standard drawing sheet uses a fixed title block and the native grid', () => {
    const document = documentWithLine('|SheetStyle=1' + FRAME_AND_TITLE)
    const snapshot = structuredClone(document)

    for (const renderer of [NativeRenderer, SchematicSvgRenderer]) {
        const source = renderer.render(document, { drawingSheet: 'source' })
        assert.equal(renderer.render(document), source)
        const title = block(source)
        assert.match(
            title,
            /<rect x="1180" y="1010" width="350" height="80" \/>/u
        )
        assert.deepEqual(
            [
                ...title.matchAll(
                    /<line x1="(\d+)" y1="(\d+)" x2="(\d+)" y2="(\d+)"/gu
                )
            ].map((match) => match.slice(1).map(Number)),
            [
                [1180, 1040, 1530, 1040],
                [1180, 1070, 1530, 1070],
                [1180, 1080, 1530, 1080],
                [1230, 1040, 1230, 1070],
                [1430, 1040, 1430, 1070],
                [1380, 1070, 1380, 1090]
            ]
        )
        assert.match(title, /x="1185" y="1048"[^>]*>Size</u)
        assert.match(title, /x="1190" y="1063"[^>]*>A3</u)
        assert.match(source, /x1="1100" y1="1066" x2="1160" y2="1066"/u)

        const empty = renderer.render(document, { drawingSheet: 'empty' })
        assert.doesNotMatch(empty, GENERATED)
        assert.match(empty, /x1="1100" y1="1066" x2="1160" y2="1066"/u)
        assert.equal(renderer.render(document), source)
    }
    assert.deepEqual(document, snapshot)
})

test('source honors the two drawing flags independently and empty omits both', () => {
    for (const border of ['T', 'F']) {
        for (const title of ['T', 'F']) {
            const document = documentWithLine(
                '|SheetStyle=2|BorderOn=' + border + '|TitleBlockOn=' + title
            )
            const source = SchematicSvgRenderer.render(document)
            for (const name of [
                'sheet-frame',
                'sheet-zone-label',
                'sheet-zone-separator'
            ]) {
                assert.equal(
                    source.includes('class="' + name + '"'),
                    border === 'T'
                )
            }
            assert.equal(Boolean(block(source)), title === 'T')
            if (title === 'T') {
                assert.match(
                    block(source),
                    /x="1850" y="1460" width="350" height="80"/u
                )
            }
            const empty = SchematicSvgRenderer.render(document, {
                drawingSheet: 'empty',
                repairLegacyModel: false,
                includeSemanticMetadata: false
            })
            assert.doesNotMatch(empty, GENERATED)
            assert.match(
                empty,
                /<clipPath [^>]+><rect x="0" y="0" width="2230" height="1570"/u
            )
            assert.doesNotMatch(empty, /<metadata id="schematic-semantic-/u)
        }
    }
})

test('a small custom sheet shrinks the whole title block uniformly inside the frame', () => {
    for (const [width, height, margin, transform] of [
        [215, 160, 20, 'translate(20 100) scale(0.5)'],
        [500, 100, 30, 'translate(295 30) scale(0.5)']
    ]) {
        const document = documentWithLine(
            '|UseCustomSheet=T' + FRAME_AND_TITLE,
            '|CustomX=' +
                width +
                '|CustomY=' +
                height +
                '|CustomMarginWidth=' +
                margin
        )
        const title = block(SchematicSvgRenderer.render(document))
        assert.ok(title.includes('transform="' + transform + '"'))
        assert.match(title, /x="0" y="0" width="350" height="80"/u)
        assert.match(title, /x="10" y="53"[^>]*>Custom</u)
    }
})

test('empty keeps authored footer graphics and source projection on legacy sheets', () => {
    for (const paperSize of ['A3', undefined]) {
        const document = {
            summary: {},
            schematic: {
                sheet: {
                    width: 900,
                    height: 600,
                    paperSize,
                    sourceWidth: paperSize ? 850 : 900,
                    sourceHeight: 600,
                    marginWidth: 20,
                    borderOn: true,
                    titleBlockOn: true
                },
                components: [],
                texts: [],
                lines: [
                    {
                        x1: 670,
                        y1: 40,
                        x2: 800,
                        y2: 40,
                        width: 1,
                        color: '#000080',
                        ownerIndex: '83'
                    }
                ]
            }
        }
        const source = SchematicSvgRenderer.render(document)
        const empty = SchematicSvgRenderer.render(document, {
            drawingSheet: 'empty'
        })
        assert.doesNotMatch(empty, GENERATED)
        assert.ok(block(source))
        const drawing =
            /<g class="schematic-content"[\s\S]*?<g class="schematic-junctions">[\s\S]*?<\/g><\/g>/u
        assert.equal(drawing.exec(empty)[0], drawing.exec(source)[0])
        if (paperSize) {
            const footer = /<g class="schematic-native-footer"[\s\S]*?<\/g>/u
            assert.equal(footer.exec(empty)[0], footer.exec(source)[0])
            assert.match(empty, /x1="670" y1="560" x2="800" y2="560"/u)
        } else {
            assert.match(empty, /viewBox="0 0 900 640"/u)
            assert.match(empty, /x1="670" y1="580" x2="800" y2="580"/u)
        }
    }
})
