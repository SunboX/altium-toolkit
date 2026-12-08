// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { AltiumPcbBodyRecordReader } from '../../src/convergence/AltiumPcbBodyRecordReader.mjs'
import { OleCompoundDocumentWriter } from '../../src/core/ole/OleCompoundDocumentWriter.mjs'

/** Encodes one framed text and its Pascal string. */
function textRecord(
    label,
    {
        owner = 0,
        font = 2,
        comment = false,
        designator = false,
        wideIndex = 0xffffffff,
        layer = 33,
        payloadSize = 136
    } = {}
) {
    const data = Buffer.alloc(5 + payloadSize + 5 + label.length)
    data[0] = 5
    data.writeUInt32LE(payloadSize, 1)
    data[5] = layer
    data.writeUInt16LE(owner, 5 + 7)
    data.writeInt32LE(1800000, 5 + 13)
    data.writeUInt16LE(font, 5 + 25)
    data[5 + 40] = Number(comment)
    data[5 + 41] = Number(designator)
    data.writeUInt32LE(wideIndex, 5 + 115)
    data.writeUInt32LE(1 + label.length, 5 + payloadSize)
    data[9 + payloadSize] = label.length
    data.write(label, 10 + payloadSize, 'ascii')
    return data
}

/** Builds a small native document with independent name and comment settings. */
function parse(texts, extraStreams = []) {
    const components = [
        '|SELECTION=FALSE|PATTERN=A|SOURCEDESIGNATOR=A1|NAMEON=TRUE|COMMENTON=FALSE',
        '|SELECTION=FALSE|PATTERN=B|SOURCEDESIGNATOR=B1|NAMEON=FALSE|COMMENTON=TRUE'
    ]
    const header = Buffer.alloc(4)
    header.writeUInt32LE(texts.length)
    const file = OleCompoundDocumentWriter.write({
        streams: [
            [
                'Components6/Data',
                Buffer.concat(
                    components.map((fields) => {
                        const bytes = Buffer.from(fields + '\0')
                        const length = Buffer.alloc(4)
                        length.writeUInt32LE(bytes.length)
                        return Buffer.concat([length, bytes])
                    })
                )
            ],
            ['Texts6/Header', header],
            ['Texts6/Data', Buffer.concat(texts)],
            ...extraStreams
        ]
    })
    return AltiumPcbBodyRecordReader.parseDocument(
        'example.PcbDoc',
        file.buffer
    ).pcb
}

test('modern text roles and owner settings control visibility independently of font, contents or position', () => {
    const pcb = parse([
        textRecord('A1', { designator: true }),
        textRecord('A1', { comment: true }),
        textRecord('normal', { font: 1 }),
        textRecord('B1', { designator: true, owner: 1 }),
        textRecord('value', { comment: true, owner: 1 }),
        textRecord('B1', { owner: 1, font: 1 }),
        textRecord('legend', { owner: 0xffff, layer: 1 })
    ])
    assert.deepEqual(
        pcb.texts.map((t) => [t.text, t.role, t.visible]),
        [
            ['A1', 'designator', true],
            ['A1', 'comment', false],
            ['normal', undefined, true],
            ['B1', 'designator', false],
            ['value', 'comment', true],
            ['B1', undefined, true],
            ['legend', undefined, true]
        ]
    )
    assert.equal(pcb.texts[2].strokeFontType, 1)
    assert.equal(pcb.texts[6].layerId, 1)
})

test('empty native records do not shift visibility onto adjacent wide-string labels', () => {
    const utf16 = Buffer.from('wide\0', 'utf16le')
    const entry = Buffer.alloc(8 + utf16.length)
    entry.writeUInt32LE(7)
    entry.writeUInt32LE(utf16.length, 4)
    utf16.copy(entry, 8)
    const pcb = parse(
        [
            textRecord(''),
            textRecord('', { wideIndex: 7, comment: true }),
            textRecord('note', { font: 1 })
        ],
        [['WideStrings6/Data', entry]]
    )
    assert.deepEqual(
        pcb.texts.map((t) => [t.text, t.visible]),
        [
            ['wide', false],
            ['note', true]
        ]
    )
})

test('extended string envelopes distinguish frame bounds and the selected border', () => {
    const free = textRecord('A', { owner: 0xffff, payloadSize: 252 })
    free.writeInt32LE(18000, 5 + 111)
    free.writeInt32LE(23000, 5 + 133)
    free[5 + 231] = 1
    const frame = Buffer.from(free)
    frame[5 + 230] = 1
    frame[5 + 231] = 0
    const old = textRecord('A', { owner: 0xffff })
    const { texts } = parse([free, frame, old])
    assert.deepEqual(
        texts.map(({ isFrame, textBorderMil }) => [isFrame, textBorderMil]),
        [
            [false, 2.3],
            [true, 1.8],
            [undefined, undefined]
        ]
    )
})
