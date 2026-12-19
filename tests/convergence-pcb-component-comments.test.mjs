// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { Parser } from '../src/parser.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'

/**
 * Encodes one native component record.
 * @param {string} designator Component designator.
 * @param {string} [fields] Additional native fields.
 * @returns {Buffer} Length-prefixed record.
 */
function componentRecord(designator, fields = '') {
    const bytes = Buffer.from(
        '|SELECTION=FALSE|LAYER=TOP|X=100mil|Y=100mil|ROTATION=0' +
            '|PATTERN=CHIP_SMALL|SOURCELIBREFERENCE=GENERIC_PART' +
            '|SOURCEDESCRIPTION=Generic two terminal part' +
            `|SOURCEDESIGNATOR=${designator}|NAMEON=TRUE|COMMENTON=FALSE` +
            `${fields}\0`
    )
    const length = Buffer.alloc(4)
    length.writeUInt32LE(bytes.length)
    return Buffer.concat([length, bytes])
}

/**
 * Encodes one framed component text with its native role flags.
 * @param {number} owner Native component index.
 * @param {string} label Text content.
 * @param {{ comment?: boolean, font?: number, payloadSize?: number }} [options] Text properties.
 * @returns {Buffer} Framed text record.
 */
function textRecord(
    owner,
    label,
    { comment = false, font = 1, payloadSize = 136 } = {}
) {
    const text = Buffer.from(label, 'utf8')
    const data = Buffer.alloc(5 + payloadSize + 5 + text.length)
    data[0] = 5
    data.writeUInt32LE(payloadSize, 1)
    data[5] = 33
    data.writeUInt16LE(owner, 5 + 7)
    data.writeUInt16LE(font, 5 + 25)
    data[5 + 40] = Number(comment)
    if (payloadSize >= 119) data.writeUInt32LE(0xffffffff, 5 + 115)
    data.writeUInt32LE(1 + text.length, 5 + payloadSize)
    data[9 + payloadSize] = text.length
    text.copy(data, 10 + payloadSize)
    return data
}

/**
 * Parses a synthetic board through the canonical import.
 * @param {Buffer[]} components Component records.
 * @param {Buffer[]} [texts] Text records.
 * @returns {Record<string, string>} Display values by designator.
 */
function displayValues(components, texts = []) {
    const header = Buffer.alloc(4)
    header.writeUInt32LE(texts.length)
    const file = OleCompoundDocumentWriter.write({
        streams: [
            ['Components6/Data', Buffer.concat(components)],
            ['Texts6/Header', header],
            ['Texts6/Data', Buffer.concat(texts)]
        ]
    })
    const document = Parser.parse({
        fileName: 'neutral-board.PcbDoc',
        data: file.buffer.slice(
            file.byteOffset,
            file.byteOffset + file.byteLength
        )
    })
    return Object.fromEntries(
        document.model
            .filter((element) => element.type === 'source_component')
            .map((element) => [element.name, element.display_value])
    )
}

test('PCB components carry their flagged comment as display value', () => {
    assert.deepEqual(
        displayValues(
            [
                componentRecord('R1'),
                componentRecord('R2'),
                componentRecord('C1'),
                componentRecord('U1')
            ],
            [
                // The stroke font says nothing about the role, and neither
                // does the order of the texts.
                textRecord(0, 'KEEP CLEAR'),
                textRecord(0, '4k7', { comment: true, font: 2 }),
                textRecord(0, '.Designator'),
                textRecord(1, ' 10k ', { comment: true }),
                textRecord(2, '100nF', { comment: true }),
                textRecord(3, 'LOGIC-A', { comment: true })
            ]
        ),
        { R1: '4k7', R2: '10k', C1: '100nF', U1: 'LOGIC-A' }
    )
})

test('PCB component values fall back to the comment and value parameters', () => {
    const parameters = (...rows) =>
        `|PARAMETERCOUNT=${rows.length}` +
        rows
            .map(
                ([name, value], index) =>
                    `|PARAMETER${index}NAME=${name}|PARAMETER${index}VALUE=${value}`
            )
            .join('')

    assert.deepEqual(
        displayValues(
            [
                componentRecord('R1', parameters(['Comment', '33R'])),
                componentRecord(
                    'R2',
                    parameters(['VALUE', '47R'], ['comment', '33R'])
                ),
                componentRecord('R3', parameters(['Value', '47R']))
            ],
            [textRecord(0, '22R', { comment: true })]
        ),
        { R1: '22R', R2: '33R', R3: '47R' }
    )
})

test('PCB components without a comment get no invented value', () => {
    assert.deepEqual(
        displayValues(
            [
                componentRecord('J1'),
                componentRecord('J2'),
                componentRecord('J3'),
                componentRecord('J4')
            ],
            [
                textRecord(0, 'Comment', { comment: true }),
                textRecord(1, 'KEEP CLEAR'),
                // Older records end before the flags have a defined meaning.
                textRecord(3, 'KEEP CLEAR', { payloadSize: 112 })
            ]
        ),
        { J1: '', J2: '', J3: '', J4: '' }
    )
})
