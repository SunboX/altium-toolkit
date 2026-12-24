// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import {
    AltiumExtensionResolver,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../src/extensions.mjs'
import { AltiumWorkerClient } from '../src/convergence/AltiumWorkerClient.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { ProjectLoader } from '../src/convergence/ProjectLoader.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'

const ENCODER = new TextEncoder()
const BOARD = 'Neutral.PcbDoc'
const PROJECT = 'Neutral.PrjPcb'
const FIRST_SHEET = 'Sheets/01_Neutral.SchDoc'
const SECOND_SHEET = 'Sheets/02_Neutral.SchDoc'
const VIEW = { worker: false, extensions: ['altium.view-model'] }

/**
 * Encodes one sheet that shows a text.
 * @param {string} text Text on the sheet.
 * @returns {Uint8Array} Sheet bytes.
 */
function sheet(text) {
    return ENCODER.encode(
        '|HEADER=Schematic Document' +
            '|RECORD=31|CUSTOMX=300|CUSTOMY=180|USECUSTOMSHEET=T' +
            '|FONTIDCOUNT=1|SIZE1=10|FONTNAME1=Arial' +
            `|RECORD=4|LOCATION.X=20|LOCATION.Y=40|FONTID=1|TEXT=${text}`
    )
}

/**
 * Returns the files of one invented project, not in the order of their names.
 * @returns {Record<string, Uint8Array>} File bytes by path.
 */
function projectFiles() {
    return {
        [SECOND_SHEET]: sheet('=DocumentName'),
        [FIRST_SHEET]: sheet('=Organization'),
        [PROJECT]: ENCODER.encode(
            '[Design]\nVersion=1.0\n' +
                '[Document1]\nDocumentPath=Sheets\\01_Neutral.SchDoc\n' +
                '[Document2]\nDocumentPath=Sheets\\02_Neutral.SchDoc\n' +
                '[Parameter1]\nName=Organization\nValue=NEUTRAL LAB\n'
        ),
        [BOARD]: new Uint8Array(
            FakePcbBoard.file({
                board: {
                    RECORD: 'Board',
                    ...FakePcbBoard.contour([
                        [0, 0],
                        [1000, 0],
                        [1000, 800],
                        [0, 800]
                    ])
                },
                components: [FakePcbBoard.component('U1')],
                pads: [FakePcbBoard.pad('1', { x: 100 })],
                tracks: [FakePcbBoard.track([100, 100, 200, 100])]
            })
        )
    }
}

/**
 * Turns files into project entries.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @returns {{ name: string, data: Uint8Array }[]} Project entries.
 */
function entriesOf(files) {
    return Object.entries(files).map(([name, data]) => ({ name, data }))
}

/**
 * Creates a viewer that chooses one file and keeps what it gets.
 * @param {string | undefined} name Chosen file.
 * @param {(native: Record<string, any>) => unknown} [read] What it takes from the model.
 * @returns {{ option: object, offered: string[][], seen: object[] }}
 */
function viewer(name, read = () => undefined) {
    const offered = []
    const seen = []
    return {
        offered,
        seen,
        option: {
            select: (fileNames) => {
                offered.push(fileNames)
                return name
            },
            onNativeModel: (native, fileName) =>
                seen.push({ fileName, value: read(native) })
        }
    }
}

/**
 * Lists the texts of a native sheet.
 * @param {Record<string, any>} native Native model.
 * @returns {string[]}
 */
function textsOf(native) {
    return native.schematic.texts.map((text) => text.text)
}

/**
 * Lists the source names of the documents of a project.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} File names.
 */
function names(project) {
    return project.documents.map((document) => document.source.fileName)
}

test('a viewer has one file read first without changing the project', async (t) => {
    // Sheets can show the time at which they were read.
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 5) })
    const plain = await ProjectLoader.loadAsync(entriesOf(projectFiles()), VIEW)
    for (const name of [BOARD, FIRST_SHEET, SECOND_SHEET, PROJECT]) {
        const { option, offered, seen } = viewer(name)
        const rows = []
        const project = await ProjectLoader.loadAsync(
            entriesOf(projectFiles()),
            {
                ...VIEW,
                firstDocument: option,
                onProgress: (row) => rows.push(row)
            }
        )

        assert.deepEqual(offered, [[BOARD, PROJECT, FIRST_SHEET, SECOND_SHEET]])
        assert.deepEqual(
            seen.map((call) => call.fileName),
            [name]
        )
        assert.deepEqual(names(project), offered[0])
        assert.deepEqual(project, plain)
        const read = rows
            .filter((row) => row.stage === 'project' && row.detail)
            .map((row) => row.detail)
        const isSheet = name.startsWith('Sheets/')
        assert.deepEqual(read.slice(0, isSheet ? 2 : 1), [
            ...(isSheet ? [PROJECT] : []),
            name
        ])
        assert.deepEqual(read.toSorted(), offered[0])
    }
})

test('a viewer draws the picture of the finished document', () => {
    const { option, seen } = viewer(BOARD, (native) =>
        PcbSvgRenderer.render(native, { side: 'top' })
    )
    const project = ProjectLoader.load(entriesOf(projectFiles()), {
        ...VIEW,
        firstDocument: option
    })
    const board = AltiumExtensionResolver.nativeModel(project.documents[0])

    assert.match(seen[0].value, /<svg\b/u)
    assert.equal(seen[0].value, PcbSvgRenderer.render(board, { side: 'top' }))
})

test('a sheet that is read first shows the values of its project', () => {
    for (const [name, text, index] of [
        [FIRST_SHEET, 'NEUTRAL LAB', 2],
        [SECOND_SHEET, '02_Neutral.SchDoc', 3]
    ]) {
        const { option, seen } = viewer(name, (native) => ({
            texts: textsOf(native),
            drawing: SchematicSvgRenderer.render(native)
        }))
        const project = ProjectLoader.load(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: option
        })
        const native = AltiumExtensionResolver.nativeModel(
            project.documents[index]
        )

        assert.deepEqual(seen[0].value.texts, [text])
        assert.deepEqual(textsOf(native), [text])
        assert.equal(seen[0].value.drawing, SchematicSvgRenderer.render(native))
    }
})

test('a sheet outside of the project keeps its own texts when it is read first', () => {
    const files = projectFiles()
    const { option, seen } = viewer('Other.SchDoc', textsOf)
    ProjectLoader.load(
        entriesOf({ ...files, 'Other.SchDoc': files[FIRST_SHEET] }),
        { ...VIEW, firstDocument: option }
    )
    assert.deepEqual(seen, [
        { fileName: 'Other.SchDoc', value: ['=Organization'] }
    ])
})

test('without a choice the files are read in their order', async () => {
    for (const name of [undefined, null, '', 'Missing.PcbDoc']) {
        const { option, offered, seen } = viewer(name)
        const rows = []
        await ProjectLoader.loadAsync(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: option,
            onProgress: (row) => rows.push(row)
        })
        assert.equal(offered.length, 1)
        assert.deepEqual(seen, [])
        assert.deepEqual(
            rows
                .filter((row) => row.stage === 'project' && row.detail)
                .map((row) => row.detail),
            offered[0]
        )
    }
})

test('a file in an archive can be read first', () => {
    const { option, offered, seen } = viewer(`Neutral/${BOARD}`)
    const project = ProjectLoader.load(
        [{ name: 'Neutral.zip', data: zipSync(projectFiles()) }],
        { ...VIEW, firstDocument: option }
    )
    assert.deepEqual(
        offered[0],
        [BOARD, PROJECT, FIRST_SHEET, SECOND_SHEET].map(
            (name) => `Neutral/${name}`
        )
    )
    assert.deepEqual(names(project), offered[0])
    assert.equal(seen.length, 1)
})

test('unreadable files are reported in the order of the files', () => {
    const files = {
        ...projectFiles(),
        [BOARD]: ENCODER.encode('nothing of a board'),
        [SECOND_SHEET]: ENCODER.encode('nothing of a sheet')
    }
    const { option, seen } = viewer(SECOND_SHEET)
    const project = ProjectLoader.load(entriesOf(files), {
        ...VIEW,
        firstDocument: option
    })
    assert.deepEqual(names(project), [PROJECT, FIRST_SHEET])
    assert.deepEqual(
        project.diagnostics.map((row) => row.source),
        [BOARD, SECOND_SHEET]
    )
    assert.deepEqual(seen, [])
})

test('an error of the viewer ends the load and does not count for its file', async () => {
    const failure = new RangeError('The viewer has no room.')
    const firstDocument = {
        select: () => BOARD,
        onNativeModel: () => {
            throw failure
        }
    }
    await assert.rejects(
        ProjectLoader.loadAsync(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument
        }),
        (error) => error === failure
    )
    assert.throws(
        () =>
            ProjectLoader.load(entriesOf(projectFiles()), {
                ...VIEW,
                firstDocument
            }),
        (error) =>
            error?.code === 'ERR_PROJECT_LOAD' &&
            error.message === failure.message
    )
})

test('the choice of a viewer needs both functions', () => {
    for (const firstDocument of [
        BOARD,
        [],
        {},
        { select: () => BOARD },
        { onNativeModel: () => {} },
        { select: BOARD, onNativeModel: () => {} }
    ]) {
        assert.throws(
            () =>
                ProjectLoader.load(entriesOf(projectFiles()), {
                    ...VIEW,
                    firstDocument
                }),
            (error) => error?.code === 'ERR_PROJECT_INPUT'
        )
    }
    assert.equal(
        ProjectLoader.load(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: undefined
        }).documents.length,
        4
    )
})

test('a worker of the toolkit reads the files in their order', async () => {
    const original = globalThis.Worker
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    const { option, offered, seen } = viewer(BOARD)
    try {
        const project = await ProjectLoader.loadAsync(
            entriesOf(projectFiles()),
            { ...VIEW, worker: true, firstDocument: option }
        )
        assert.equal(project.documents.length, 4)
        assert.deepEqual([offered, seen], [[], []])
    } finally {
        AltiumWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
