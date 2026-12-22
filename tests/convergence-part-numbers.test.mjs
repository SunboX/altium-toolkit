// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumPartNumbers } from '../src/convergence/AltiumPartNumbers.mjs'
import { AltiumCircuitJsonProjection } from '../src/convergence/AltiumCircuitJsonProjection.mjs'
import { CircuitJsonModelAdapter } from '../src/core/circuit-json/CircuitJsonModelAdapter.mjs'

/**
 * Projects a document the way the parser does.
 * @param {Record<string, any>} native Native document.
 * @returns {Record<string, any>[]} Source components.
 */
function sourceParts(native) {
    return AltiumCircuitJsonProjection.project(
        [...CircuitJsonModelAdapter.fromRendererModel(native)],
        native
    ).filter((row) => row.type === 'source_component')
}

/**
 * Describes a board with made-up parts.
 * @param {object[]} components Fields of the parts.
 * @returns {Record<string, any>} Native document.
 */
function board(components) {
    return {
        kind: 'pcb',
        fileType: 'PcbDoc',
        fileName: 'made.PcbDoc',
        summary: {},
        bom: [],
        pcb: {
            boardOutline: { widthMil: 100, heightMil: 100, segments: [] },
            components: components.map((component, componentIndex) => ({
                componentIndex,
                x: 10 * componentIndex,
                y: 0,
                layer: 'TOP',
                pattern: 'MADE_0603',
                source: 'RES_THIN',
                ...component
            })),
            pads: [],
            tracks: [],
            vias: []
        }
    }
}

test('parts of a board state their library entry apart from their number', () => {
    const [plain, numbered, bare] = sourceParts(
        board([
            { designator: 'R1' },
            {
                designator: 'R2',
                parameters: { Manufacturer: 'Made', MPN: 'MADE-1' }
            },
            { designator: 'R3', source: '' }
        ])
    )

    assert.equal(plain.library_reference, 'RES_THIN')
    assert.equal(Object.hasOwn(plain, 'manufacturer_part_number'), false)
    assert.equal(numbered.library_reference, 'RES_THIN')
    assert.equal(numbered.manufacturer_part_number, 'MADE-1')
    assert.equal(Object.hasOwn(bare, 'library_reference'), false)
    assert.equal(Object.hasOwn(bare, 'manufacturer_part_number'), false)
})

test('rows of the bill of materials state no library entry as number', () => {
    const [part] = sourceParts({
        ...board([]),
        bom: [
            {
                designators: ['R9'],
                quantity: 1,
                pattern: 'MADE_0603',
                source: 'RES_THIN',
                value: '10k'
            }
        ]
    })

    assert.equal(part.name, 'R9')
    assert.equal(part.library_reference, 'RES_THIN')
    assert.equal(Object.hasOwn(part, 'manufacturer_part_number'), false)
})

test('parameters name the manufacturer number in several spellings', () => {
    for (const name of [
        'mpn',
        'Manufacturer Part Number',
        'Manufacturer_Part_Number 1',
        'ManufacturerPartNumber',
        'MFR_PN',
        'Mfg Part No.',
        'Mfr. #'
    ]) {
        const number = AltiumPartNumbers.ofParameters({ [name]: ' MADE-1 ' })
        assert.equal(number, 'MADE-1', name)
    }
})

test('a value that shows another parameter states the text of that one', () => {
    const read = (parameters) => AltiumPartNumbers.ofParameters(parameters)

    assert.equal(read({ MPN: '=Order Code', 'order code': 'MADE-1' }), 'MADE-1')
    assert.equal(
        read({ MPN: '= First', First: '=Second', Second: 'MADE-2' }),
        'MADE-2'
    )
    // Without a text behind the reference the next parameter counts.
    assert.equal(read({ MPN: '=Missing', 'MFR PN': 'MADE-3' }), 'MADE-3')
    assert.equal(read({ MPN: '=Loop', Loop: '=MPN' }), '')
})

test('other parameters state no manufacturer number', () => {
    assert.equal(
        AltiumPartNumbers.ofParameters({
            Manufacturer: 'Made',
            'Manufacturer Name': 'Made',
            'Manufacturer #2': 'Other',
            'Manufacturer Part Number URL': 'made',
            'Part Number': 'HOUSE-1',
            'Supplier Part Number': 'SHOP-1',
            MPN: '*'
        }),
        ''
    )
    assert.equal(AltiumPartNumbers.ofParameters(undefined), '')
})
