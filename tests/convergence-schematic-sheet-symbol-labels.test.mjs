// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicSvgRenderer } from 'circuitjson-toolkit/renderers'

import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const HIDDEN = '|IsHidden=T'
// The sheet is native object zero, so the sheet symbols are the objects
// one, four, seven, eight, ten, twelve and fourteen.
const LABEL_RECORDS = [
    // Draws its name and its file name.
    Records.sheetSymbol(1, 20, 280),
    Records.sheetName(1, 'ALPHA', 20, 285),
    Records.sheetFileName(1, 'alpha.SchDoc', 20, 215),
    // Hides its name and draws its file name.
    Records.sheetSymbol(2, 120, 280),
    Records.sheetName(4, 'BETA', 120, 285) + HIDDEN,
    Records.sheetFileName(4, 'beta.SchDoc', 120, 215),
    // Owns no record.
    Records.sheetSymbol(3, 220, 280),
    // Names itself and draws only its file name.
    Records.sheetSymbol(4, 310, 280) + '|Name=DELTA',
    Records.sheetFileName(8, 'delta.SchDoc', 310, 215),
    // Has no name and draws its file name.
    Records.sheetSymbol(5, 20, 180),
    Records.sheetFileName(10, 'epsilon.SchDoc', 20, 115),
    // Has no name and hides its file name.
    Records.sheetSymbol(6, 120, 180),
    Records.sheetFileName(12, 'zeta.SchDoc', 120, 115) + HIDDEN,
    // Names itself and draws another name.
    Records.sheetSymbol(7, 220, 180) + '|Name=ETA',
    Records.sheetName(14, 'ETA_DRAWN', 220, 185)
]
const GENERATED = 'generated'
const EXPECTED_LABELS = {
    ALPHA: false,
    BETA: false,
    'Sheet 3': GENERATED,
    DELTA: GENERATED,
    'epsilon.SchDoc': false,
    'zeta.SchDoc': false,
    ETA: false
}

/**
 * Lists the canonical sheet symbols of one document.
 * @param {Record<string, any>} document Canonical document.
 * @returns {Record<string, any>[]} Sheet symbol rows.
 */
function sheetSymbolRows(document) {
    return document.model.filter(
        (element) => element.type === 'schematic_sheet_symbol'
    )
}

/**
 * Lists the canonical ids of the sheet symbols of one document.
 * @param {Record<string, any>} document Canonical document.
 * @returns {string[]} Sheet symbol ids.
 */
function sheetSymbolIds(document) {
    return sheetSymbolRows(document).map((row) => row.schematic_sheet_symbol_id)
}

/**
 * Reads by sheet symbol name whether the row asks for a generated label.
 * @param {Record<string, any>} document Canonical document.
 * @returns {Record<string, boolean | string>} The `show_label` value, or the marker of a row that leaves the label to the renderer.
 */
function labels(document) {
    return Object.fromEntries(
        sheetSymbolRows(document).map((row) => [
            row.name,
            Object.hasOwn(row, 'show_label') ? row.show_label : GENERATED
        ])
    )
}

/**
 * Lists the drawn texts of one document in a stable order.
 * @param {Record<string, any>} document Canonical document.
 * @returns {string[]} Text values.
 */
function drawnTexts(document) {
    return document.model
        .filter((element) => element.type === 'schematic_text')
        .map((element) => element.text)
        .sort()
}

/**
 * Counts how often one text is drawn in SVG markup.
 * @param {string} svg SVG markup.
 * @param {string} text Text content.
 * @returns {number} Number of text elements with this content.
 */
function drawnCount(svg, text) {
    return svg.split('>' + text + '</text>').length - 1
}

/**
 * Returns true when the installed shared renderer leaves out the generated
 * label of a sheet symbol that presents its label itself.
 * @returns {boolean}
 */
function sharedRendererHonorsShowLabel() {
    return !SchematicSvgRenderer.render([
        {
            type: 'schematic_sheet_symbol',
            schematic_sheet_symbol_id: 'schematic_sheet_symbol_probe',
            name: 'PROBE',
            center: { x: 0, y: 0 },
            width: 2,
            height: 2,
            show_label: false
        }
    ]).includes('PROBE')
}

/**
 * Verifies a sheet symbol tells the shared renderer that the document
 * presents its label when the record that carries the label is drawn or
 * hidden, and leaves the label to the renderer otherwise.
 */
test('sheet symbols mark the label that their own records present', () => {
    const document = Records.parse(Records.document(LABEL_RECORDS))

    assert.deepEqual(labels(document), EXPECTED_LABELS)
    assert.deepEqual(drawnTexts(document), [
        'ALPHA',
        'ETA_DRAWN',
        'alpha.SchDoc',
        'beta.SchDoc',
        'delta.SchDoc',
        'epsilon.SchDoc'
    ])
    assert.deepEqual(
        sheetSymbolRows(document).map((row) => row.source_file_name),
        [
            'alpha.SchDoc',
            'beta.SchDoc',
            undefined,
            'delta.SchDoc',
            'epsilon.SchDoc',
            'zeta.SchDoc',
            undefined
        ]
    )
})

/**
 * Verifies the mark does not depend on the spelling of the field names.
 */
test('sheet symbols mark their label under any field name spelling', () => {
    const document = Records.parse(
        Records.document(LABEL_RECORDS.map(Records.upperCased))
    )

    assert.deepEqual(labels(document), EXPECTED_LABELS)
})

/**
 * Verifies the canonical id of a marked row is found for a sheet symbol
 * with a unique id, with only a drawing order and with neither, where the
 * position among the sheet symbols identifies it.
 */
test('sheet symbols are marked under every kind of canonical id', () => {
    const document = Records.parse(
        Records.document([
            Records.sheetSymbol(1, 20, 280),
            Records.sheetName(1, 'ALPHA', 20, 285),
            Records.sheetSymbol(7, 120, 280).replace('|UniqueID=BOX7', ''),
            Records.sheetName(3, 'BETA', 120, 285),
            Records.sheetSymbol(0, 220, 280).replace('|UniqueID=BOX0', ''),
            Records.sheetName(5, 'GAMMA', 220, 285),
            Records.sheetSymbol(9, 310, 280).replace('|UniqueID=BOX9', '')
        ])
    )

    assert.equal(new Set(sheetSymbolIds(document)).size, 4)
    assert.deepEqual(labels(document), {
        ALPHA: false,
        BETA: false,
        GAMMA: false,
        'Sheet 4': GENERATED
    })
})

/**
 * Verifies sheet symbols that share a canonical id are only marked when
 * every one of them presents its label, because the rows cannot be told
 * apart.
 */
test('sheet symbols with a shared canonical id are marked only together', () => {
    const shared = (indexInSheet, x) =>
        Records.sheetSymbol(indexInSheet, x, 280).replace(
            'BOX' + indexInSheet,
            'SHARED'
        )
    const mixed = Records.parse(
        Records.document([
            shared(1, 20),
            Records.sheetName(1, 'ALPHA', 20, 285),
            shared(2, 120)
        ])
    )
    const unanimous = Records.parse(
        Records.document([
            shared(1, 20),
            Records.sheetName(1, 'ALPHA', 20, 285),
            shared(2, 120),
            Records.sheetName(3, 'BETA', 120, 285)
        ])
    )

    assert.equal(new Set(sheetSymbolIds(mixed)).size, 1)
    assert.equal(new Set(sheetSymbolIds(unanimous)).size, 1)
    assert.deepEqual(labels(mixed), { ALPHA: GENERATED, 'Sheet 2': GENERATED })
    assert.deepEqual(labels(unanimous), { ALPHA: false, BETA: false })
})

/**
 * Verifies a document whose owner indexes are no native object numbers
 * keeps the generated label of every sheet symbol.
 */
test('documents without native object numbers keep generated labels', () => {
    const recovered = Records.parse(Records.recordText(LABEL_RECORDS))
    const stray = Records.parse(
        Records.document([
            Records.part(1, 'A', 300),
            Records.sheetSymbol(2, 20, 280),
            Records.sheetName(2, 'ALPHA', 20, 285),
            // This name addresses the part instead of a sheet symbol.
            Records.sheetName(1, 'STRAY', 300, 285)
        ])
    )

    for (const document of [recovered, stray]) {
        assert.equal(sheetSymbolRows(document).length > 0, true)
        assert.equal(
            sheetSymbolRows(document).some((row) =>
                Object.hasOwn(row, 'show_label')
            ),
            false
        )
    }
})

/**
 * Verifies the shared renderer draws the label of every sheet symbol once:
 * a drawn name at its authored position only, a hidden name nowhere, and
 * the name that no record presents as the generated label.
 */
test('shared renderer draws every sheet symbol label once', (context) => {
    if (!sharedRendererHonorsShowLabel()) {
        context.skip(
            'the installed circuitjson-toolkit predates show_label on ' +
                'schematic_sheet_symbol'
        )
        return
    }

    const svg = SchematicSvgRenderer.render(
        Records.parse(Records.document(LABEL_RECORDS))
    )

    assert.equal(svg.split('class="schematic-sheet-symbol"').length - 1, 7)
    assert.deepEqual(
        Object.fromEntries(
            [
                'ALPHA',
                'alpha.SchDoc',
                'BETA',
                'beta.SchDoc',
                'Sheet 3',
                'DELTA',
                'delta.SchDoc',
                'epsilon.SchDoc',
                'zeta.SchDoc',
                'ETA',
                'ETA_DRAWN'
            ].map((text) => [text, drawnCount(svg, text)])
        ),
        {
            ALPHA: 1,
            'alpha.SchDoc': 1,
            BETA: 0,
            'beta.SchDoc': 1,
            'Sheet 3': 1,
            DELTA: 1,
            'delta.SchDoc': 1,
            'epsilon.SchDoc': 1,
            'zeta.SchDoc': 0,
            ETA: 0,
            ETA_DRAWN: 1
        }
    )
    assert.equal(
        svg.split('class="schematic-sheet-symbol__label"').length - 1,
        2
    )
})
