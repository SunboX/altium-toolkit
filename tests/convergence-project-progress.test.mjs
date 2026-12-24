// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { AltiumWorkerClient } from '../src/convergence/AltiumWorkerClient.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { ProjectLoader } from '../src/convergence/ProjectLoader.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const ENCODER = new TextEncoder()

/**
 * Writes a board with many parts, pads, and tracks.
 * @param {number} count Number of parts.
 * @returns {Uint8Array}
 */
function board(count) {
    const places = Array.from({ length: count }, (_, index) => [
        (index % 100) * 40,
        Math.floor(index / 100) * 40
    ])

    return new Uint8Array(
        FakePcbBoard.file({
            board: {
                RECORD: 'Board',
                ...FakePcbBoard.contour([
                    [0, 0],
                    [4000, 0],
                    [4000, 3000],
                    [0, 3000]
                ])
            },
            components: places.map((_, index) =>
                FakePcbBoard.component('R' + index)
            ),
            pads: places.map(([x], index) => FakePcbBoard.pad('1', { x })),
            tracks: places.map(([x, y]) =>
                FakePcbBoard.track([x, y, x + 20, y])
            )
        })
    )
}

/**
 * Encodes a sheet with many texts.
 * @param {number} count Number of texts.
 * @returns {Uint8Array}
 */
function sheet(count) {
    return ENCODER.encode(
        '|HEADER=Schematic Document' +
            '|RECORD=31|CUSTOMX=300|CUSTOMY=180|USECUSTOMSHEET=T' +
            '|FONTIDCOUNT=1|SIZE1=10|FONTNAME1=Arial' +
            Array.from(
                { length: count },
                (_, index) =>
                    `|RECORD=4|LOCATION.X=${index % 300}` +
                    `|LOCATION.Y=${index % 180}|FONTID=1|TEXT=NOTE ${index}`
            ).join('')
    )
}

/**
 * Turns files into project entries.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @returns {{ name: string, data: Uint8Array }[]}
 */
function entriesOf(files) {
    return Object.entries(files).map(([name, data]) => ({ name, data }))
}

/**
 * Loads files and collects the rows about their documents.
 * @param {{ name: string, data: Uint8Array }[]} entries Project entries.
 * @param {Record<string, any>} [options] Loader options.
 * @returns {Promise<{ project: Record<string, any>, rows: Record<string, any>[] }>}
 */
async function load(entries, options = {}) {
    const rows = []
    const project = await ProjectLoader.loadAsync(entries, {
        worker: false,
        documentProgress: true,
        onProgress: (row) => rows.push(row),
        ...options
    })

    return { project, rows: rows.filter(({ stage }) => stage === 'project') }
}

/**
 * Sets a clock on which every report comes late enough for a row.
 * @param {import('node:test').TestContext} t Running test.
 * @returns {void}
 */
function hastenClock(t) {
    let now = 0
    t.mock.method(Date, 'now', () => (now += 50))
}

for (const [fileName, data, phases, counted] of [
    [
        'Large.PcbDoc',
        board(1500),
        ['streams', 'records', 'index', 'adapt', 'project', 'elements'],
        ['streams', 'records', 'elements']
    ],
    [
        'Large.SchDoc',
        sheet(1500),
        ['adapt', 'project', 'elements'],
        ['elements']
    ]
]) {
    test(`${fileName} tells how far it is`, async (t) => {
        const entries = entriesOf({ [fileName]: data })
        const expected = ProjectLoader.load(entries)
        hastenClock(t)
        const { project, rows } = await load(entries)

        assert.deepEqual(project, expected)
        const inside = rows.filter(({ document }) => document)
        assert.ok(inside.every(({ detail }) => detail === fileName))
        assert.deepEqual(
            [...new Set(inside.map(({ document }) => document.phase))],
            ['decode', ...phases, 'validate']
        )
        for (const phase of counted) {
            const { document } = inside.findLast(
                (row) => row.document.phase === phase && row.document.total
            )
            assert.equal(document.completed, document.total, phase)
        }

        // Some steps run in one piece, but none is most of the work.
        const { total } = rows[0].work
        const ways = rows.slice(1).map(({ work }, index) => {
            assert.equal(work.total, total)
            return (work.completed - rows[index].work.completed) / total
        })
        assert.ok(rows.length > 60, rows.length + ' rows')
        assert.ok(Math.min(...ways) >= 0)
        assert.ok(Math.max(...ways) < 0.25, ways.join(' '))
        assert.equal(rows.at(-1).work.completed, total)
    })
}

test('files of an archive count with their real size', async (t) => {
    const files = { 'Large.SchDoc': sheet(600), 'Small.SchDoc': sheet(60) }
    const entries = [{ name: 'Made.zip', data: zipSync(files) }]
    const expected = ProjectLoader.load(entries)
    hastenClock(t)
    const { project, rows } = await load(entries)

    assert.deepEqual(project, expected)
    const done = rows.filter(({ document }) => !document)
    assert.deepEqual(
        done.map(({ detail, completed }) => [detail, completed]),
        [
            [undefined, 0],
            ['Made/Large.SchDoc', 1],
            ['Made/Small.SchDoc', 2]
        ]
    )
    const [, large, all] = done.map(({ work }) => work.completed)
    assert.ok(large > 0.8 * all && large < 0.95 * all, large / all + '')

    for (const { detail, document, completed } of rows) {
        if (!document) continue
        assert.equal(detail, project.documents[completed].source.fileName)
    }
})

test('what a viewer does with an early model is no part of the load', async (t) => {
    const other = entriesOf({ 'Other.SchDoc': sheet(20) })
    let isSeen = false
    hastenClock(t)
    const { rows } = await load(entriesOf({ 'Made.SchDoc': sheet(20) }), {
        firstDocument: {
            select: ([fileName]) => fileName,
            onNativeModel: () => {
                isSeen = true
                ProjectLoader.load(other)
            }
        }
    })
    const phases = rows
        .filter(({ document }) => document)
        .map(({ document }) => document.phase)

    assert.ok(isSeen)
    assert.ok(phases.lastIndexOf('decode') < phases.indexOf('adapt'))
    assert.ok(phases.lastIndexOf('elements') < phases.indexOf('validate'))
})

test('a file that cannot be read counts as done', async () => {
    const { project, rows } = await load(
        entriesOf({
            'Broken.SchDoc': ENCODER.encode('No sheet at all.'),
            'Whole.SchDoc': sheet(5)
        })
    )
    const { work } = rows.at(-1)

    assert.equal(project.documents.length, 1)
    assert.equal(work.completed, work.total)
})

test('the rows stay as they were without the request', async () => {
    const entries = entriesOf({ 'Made.SchDoc': sheet(5) })
    const { rows } = await load(entries, { documentProgress: undefined })

    assert.equal(rows.length, 2)
    assert.ok(rows.every((row) => !('document' in row) && !('work' in row)))
})

test('a worker passes the work of a document on', async () => {
    const original = globalThis.Worker
    AltiumWorkerClient.dispose()
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    try {
        const entries = entriesOf({ 'Made.SchDoc': sheet(5) })
        const { project, rows } = await load(entries, { worker: true })
        const inside = rows.filter(({ document }) => document)

        assert.equal(project.documents.length, 1)
        assert.ok(inside.length > 3)
        assert.ok(inside.every(({ detail }) => detail === 'Made.SchDoc'))
        assert.ok(inside.some(({ work }) => work.completed > 0))
        assert.equal(rows.at(-1).work.completed, rows.at(-1).work.total)
    } finally {
        AltiumWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
