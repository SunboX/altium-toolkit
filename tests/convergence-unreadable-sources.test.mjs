// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'

import { AltiumWorkerClient } from '../src/convergence/AltiumWorkerClient.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { ProjectLoader } from '../src/convergence/ProjectLoader.mjs'
import { OleCompoundDocumentWriter } from '../src/core/ole/OleCompoundDocumentWriter.mjs'
import { PcbSidecarTestFactory } from './core/PcbSidecarTestFactory.mjs'
import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const OBJECT_ID = '5e'.repeat(32)
// A pointer of the kind a clone without Git LFS holds in place of the file.
const POINTER =
    'version https://git-lfs.github.com/spec/v1\n' +
    'oid sha256:' +
    OBJECT_ID +
    '\n' +
    'size 73105\n'
// A web page of the kind a download link answers with instead of the file.
const PAGE =
    '<!DOCTYPE html>\n<html lang="en"><head><title>Placeholder</title>' +
    '</head><body><p>Placeholder page.</p></body></html>\n'
const UNREADABLE = [
    {
        label: 'Git LFS pointer',
        text: POINTER,
        reason: 'git-lfs-pointer',
        message: /Git LFS pointer.*73105 bytes.*git lfs pull/su
    },
    {
        label: 'web page',
        text: PAGE,
        reason: 'no-records',
        message: /No Altium record could be read/u
    },
    {
        label: 'empty file',
        text: '',
        reason: 'empty',
        message: /This file is empty/u
    }
]
// Every kind whose reader returned an empty model for such files.
const SUFFIXES = ['SchDoc', 'PcbDoc', 'SchLib', 'PcbLib', 'PrjPcb', 'PrjScr']
const BOARD_RECORD =
    '|RECORD=Board|SELECTION=FALSE|LAYER1NAME=Top Layer|LAYER1NEXT=2' +
    '|LAYER2NAME=Bottom Layer|LAYER2NEXT=0'

/**
 * Encodes text as the bytes of a file.
 * @param {string} text File text.
 * @returns {ArrayBuffer} File bytes.
 */
function bytes(text) {
    return new TextEncoder().encode(text).buffer
}

/**
 * Builds one compound document from raw stream bytes.
 * @param {Record<string, Uint8Array>} streams Stream bytes by name.
 * @returns {ArrayBuffer} Compound document bytes.
 */
function compound(streams) {
    const written = OleCompoundDocumentWriter.write({
        streams: new Map(Object.entries(streams))
    })
    return written.buffer.slice(
        written.byteOffset,
        written.byteOffset + written.byteLength
    )
}

/**
 * Returns a matcher for the failure of a source without Altium records.
 * @param {string} fileName Source file name.
 * @param {{ reason: string, message: RegExp }} expected Expected reason and message.
 * @returns {(error: Record<string, any>) => boolean} Error matcher.
 */
function unrecognized(fileName, expected) {
    return (error) => {
        assert.equal(error.name, 'ToolkitError')
        assert.equal(error.code, 'ERR_FORMAT_UNRECOGNIZED')
        assert.equal(error.category, 'unsupported')
        assert.equal(error.format, 'altium')
        assert.equal(error.source, fileName)
        assert.equal(error.details.reason, expected.reason)
        assert.match(error.message, expected.message)
        return true
    }
}

/**
 * Lists failures in a fixed order, since the loader orders its candidates.
 * @param {Array<{ code: string, severity: string, source: string }>} diagnostics Loader diagnostics.
 * @returns {string[]} Code, severity, and source of each failure.
 */
function failures(diagnostics) {
    return diagnostics
        .map(({ code, severity, source }) => [code, severity, source].join(' '))
        .sort()
}

/**
 * Runs one callback with a temporary Worker constructor.
 * @param {Function} WorkerConstructor Worker replacement.
 * @param {Function} callback Test callback.
 * @returns {Promise<void>} Completion promise.
 */
async function withWorker(WorkerConstructor, callback) {
    const original = globalThis.Worker
    AltiumWorkerClient.dispose()
    globalThis.Worker = WorkerConstructor
    try {
        await callback()
    } finally {
        AltiumWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
}

/**
 * Returns documents that hold Altium records but nothing else.
 * @returns {Array<[string, ArrayBuffer]>} File names and bytes.
 */
function emptyDocuments() {
    const lengthPrefixed = (records) =>
        PcbSidecarTestFactory.createLengthPrefixedRecords(records)
    return [
        [
            'stream-sheet.SchDoc',
            Streams.document({
                FileHeader: [Streams.streamHeader, Streams.sheetRecord]
            })
        ],
        [
            'text-sheet.SchDoc',
            bytes(Streams.streamHeader + '\r\n' + Streams.sheetRecord + '\r\n')
        ],
        [
            'stream-board.PcbDoc',
            compound({
                FileHeader: lengthPrefixed(['|HEADER=PCB 6.0 Binary File']),
                'Board6/Data': lengthPrefixed([BOARD_RECORD])
            })
        ],
        ['text-board.PcbDoc', bytes(BOARD_RECORD + '\r\n')],
        [
            'stream-symbols.SchLib',
            compound({
                FileHeader: new TextEncoder().encode(
                    '|HEADER=Protel for Windows - Schematic Library Editor ' +
                        'Binary File Version 5.0|Weight=1|CompCount=0'
                )
            })
        ],
        [
            'stream-footprints.PcbLib',
            compound({
                FileHeader: lengthPrefixed(['PCB 6.0 Binary Library File']),
                'Library/Data': lengthPrefixed([
                    '|HEADER=PCB 6.0 Binary Library File|'
                ])
            })
        ],
        ['plain.PrjPcb', bytes('[Design]\r\nVersion=1.0\r\n')],
        ['plain.PrjScr', bytes('[Design]\r\nVersion=1.0\r\n')]
    ]
}

test('public parser rejects files of which no Altium record can be read', () => {
    for (const source of UNREADABLE) {
        for (const suffix of SUFFIXES) {
            const fileName = 'neutral.' + suffix
            assert.throws(
                () => Parser.parse({ fileName, data: bytes(source.text) }),
                unrecognized(fileName, source),
                source.label + ' as ' + suffix
            )
        }
    }
})

test('public parser names the stored object of a Git LFS pointer', () => {
    for (const lineEnd of ['\n', '\r\n']) {
        const text = POINTER.replaceAll('\n', lineEnd)
        assert.throws(
            () =>
                Parser.parse({
                    fileName: 'neutral.SchDoc',
                    data: new TextEncoder().encode(text)
                }),
            (error) => {
                assert.equal(error.details.reason, 'git-lfs-pointer')
                assert.equal(error.details.byteLength, text.length)
                assert.deepEqual(error.details.gitLfs, {
                    oid: 'sha256:' + OBJECT_ID,
                    size: 73105
                })
                return true
            }
        )
    }
})

test('public parser results report unreadable files without throwing', async () => {
    const fileName = 'neutral.PcbDoc'
    const result = Parser.tryParse({ fileName, data: bytes(PAGE) })

    assert.equal(result.ok, false)
    unrecognized(fileName, UNREADABLE[1])(result.error)
    assert.deepEqual(
        result.diagnostics.map(({ code, severity, source }) => ({
            code,
            severity,
            source
        })),
        [
            {
                code: 'ERR_FORMAT_UNRECOGNIZED',
                severity: 'error',
                source: fileName
            }
        ]
    )
    await assert.rejects(
        Parser.parseAsync(
            { fileName, data: bytes(POINTER) },
            { worker: false }
        ),
        unrecognized(fileName, UNREADABLE[0])
    )
})

test('documents that hold records but nothing else still open', () => {
    for (const [fileName, data] of emptyDocuments()) {
        const document = Parser.parse({ fileName, data })
        assert.equal(document.source.fileName, fileName)
        assert.equal(document.source.format, 'altium')
    }
})

test('compound documents of another program are no Altium documents', () => {
    const foreign = compound({
        WordDocument: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    })
    for (const fileName of ['neutral.SchDoc', 'neutral.PcbDoc']) {
        assert.throws(
            () => Parser.parse({ fileName, data: foreign.slice(0) }),
            unrecognized(fileName, UNREADABLE[1])
        )
    }
})

test('integrated libraries and drawings keep their own reports', () => {
    assert.throws(
        () =>
            Parser.parse({ fileName: 'neutral.IntLib', data: bytes(POINTER) }),
        (error) => {
            assert.equal(error.name, 'ToolkitError')
            assert.equal(error.source, 'neutral.IntLib')
            return true
        }
    )
    const drawing = Parser.parse({
        fileName: 'neutral.PcbDwf',
        data: bytes(POINTER)
    })
    assert.ok(
        drawing.diagnostics.some(
            (diagnostic) =>
                diagnostic.code === 'draftsman.digest.unsupported-container'
        )
    )
})

test('project loader opens readable files and reports the unreadable ones', async () => {
    const [[sheetName, sheet]] = emptyDocuments()
    const project = await ProjectLoader.loadAsync(
        [
            { name: sheetName, data: sheet },
            { name: 'pointer.SchDoc', data: bytes(POINTER) },
            { name: 'page.PcbDoc', data: bytes(PAGE) }
        ],
        { worker: false }
    )

    assert.deepEqual(
        project.documents.map((document) => document.source.fileName),
        [sheetName]
    )
    assert.deepEqual(failures(project.diagnostics), [
        'ERR_FORMAT_UNRECOGNIZED error page.PcbDoc',
        'ERR_FORMAT_UNRECOGNIZED error pointer.SchDoc'
    ])
    assert.match(
        project.diagnostics.find(({ source }) => source === 'pointer.SchDoc')
            .message,
        /Git LFS pointer/u
    )
    assert.equal(project.statistics.failureCount, 2)
})

test('project loader fails with every unreadable file when none opens', async () => {
    const entries = [
        { name: 'pointer.SchDoc', data: bytes(POINTER) },
        { name: 'blank.PcbDoc', data: bytes('') }
    ]
    const expected = [
        'ERR_FORMAT_UNRECOGNIZED error blank.PcbDoc',
        'ERR_FORMAT_UNRECOGNIZED error pointer.SchDoc'
    ]

    await assert.rejects(
        ProjectLoader.loadAsync(entries, { worker: false }),
        (error) => {
            assert.equal(error.code, 'ERR_PROJECT_NO_DOCUMENTS')
            assert.deepEqual(failures(error.details.diagnostics), expected)
            return true
        }
    )
    const result = ProjectLoader.tryLoad(entries)
    assert.equal(result.ok, false)
    assert.deepEqual(failures(result.diagnostics), expected)
})

test('worker parsing keeps the failure of an unreadable file', async () => {
    const Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    await withWorker(Worker, async () => {
        await assert.rejects(
            Parser.parseAsync(
                { fileName: 'neutral.SchDoc', data: bytes(POINTER) },
                { worker: true }
            ),
            unrecognized('neutral.SchDoc', UNREADABLE[0])
        )
        const [[sheetName, sheet]] = emptyDocuments()
        const project = await ProjectLoader.loadAsync(
            [
                { name: sheetName, data: sheet },
                { name: 'blank.SchDoc', data: bytes('') }
            ],
            { worker: true }
        )
        assert.equal(project.documents.length, 1)
        assert.deepEqual(failures(project.diagnostics), [
            'ERR_FORMAT_UNRECOGNIZED error blank.SchDoc'
        ])
    })
})
