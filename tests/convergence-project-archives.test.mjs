// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { AltiumWorkerClient } from '../src/convergence/AltiumWorkerClient.mjs'
import { Parser } from '../src/convergence/Parser.mjs'
import { ProjectLoader } from '../src/convergence/ProjectLoader.mjs'

const ENCODER = new TextEncoder()
const END_RECORD_BYTES = 22
const PROJECT = `[Design]
Version=1.0

[Document1]
DocumentPath=Sheets\\01_Neutral.SchDoc

[Parameter1]
Name=Organization
Value=NEUTRAL LAB
`
const BOARD =
    '|RECORD=Board|SELECTION=FALSE|LAYER1NAME=Top Layer|LAYER1NEXT=2' +
    '|LAYER2NAME=Bottom Layer|LAYER2NEXT=0'
// A pointer of the kind a clone without Git LFS holds in place of the file.
const POINTER =
    'version https://git-lfs.github.com/spec/v1\n' +
    `oid sha256:${'5e'.repeat(32)}\nsize 73105\n`
const MODEL = Uint8Array.of(0x49, 0x53, 0x4f, 0x2d, 1, 2, 3, 4)

/**
 * Encodes one sheet that shows a text.
 * @param {string} text Text on the sheet.
 * @returns {Uint8Array} Sheet bytes.
 */
function sheet(text) {
    return ENCODER.encode(
        '|HEADER=Schematic Document' +
            '|RECORD=31|CUSTOMX=300|CUSTOMY=180|VISIBLEGRIDSIZE=10|SNAPGRIDSIZE=5' +
            '|BORDERON=F|TITLEBLOCKON=F|FONTIDCOUNT=1|SIZE1=10|FONTNAME1=Arial' +
            `|RECORD=4|LOCATION.X=20|LOCATION.Y=40|FONTID=1|TEXT=${text}`
    )
}

/**
 * Returns the files of one invented project.
 * @returns {Record<string, Uint8Array>} File bytes by path.
 */
function projectFiles() {
    return {
        'Neutral.PrjPcb': ENCODER.encode(PROJECT),
        'Sheets/01_Neutral.SchDoc': sheet('=Organization'),
        'Neutral.PcbDoc': ENCODER.encode(BOARD),
        'models/body.step': MODEL,
        'notes.txt': ENCODER.encode('Invented notes.')
    }
}

/**
 * Turns files into project entries below one folder.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @param {string} folder Folder name.
 * @returns {{ name: string, data: Uint8Array }[]} Project entries.
 */
function entriesOf(files, folder) {
    return Object.entries(files).map(([name, data]) => ({
        name: `${folder}/${name}`,
        data
    }))
}

/**
 * Changes one payload byte of a member that is stored without compression.
 * @param {Uint8Array} archive Archive bytes.
 * @param {Uint8Array} content Member bytes.
 * @returns {Uint8Array} Archive with one damaged member.
 */
function damage(archive, content) {
    const damaged = archive.slice()
    const offset = damaged.findIndex((_, index) =>
        content.every((value, step) => damaged[index + step] === value)
    )
    assert.ok(offset > 0)
    damaged[offset + 5] ^= 0xff
    return damaged
}

/**
 * Adds a comment to an archive.
 * @param {Uint8Array} archive Archive bytes.
 * @param {Uint8Array} comment Comment bytes.
 * @returns {Uint8Array} Archive with the comment.
 */
function withComment(archive, comment) {
    const joined = new Uint8Array(archive.byteLength + comment.byteLength)
    joined.set(archive)
    joined.set(comment, archive.byteLength)
    new DataView(joined.buffer).setUint16(
        archive.byteLength - 2,
        comment.byteLength,
        true
    )
    return joined
}

/**
 * Lists the source names of the documents of a project.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} File names.
 */
function names(project) {
    return project.documents.map((document) => document.source.fileName)
}

/**
 * Lists diagnostic rows in short form.
 * @param {{ code: string, severity: string, source: string }[]} rows Diagnostics.
 * @returns {string[]} Code, severity, and source of each row.
 */
function summary(rows) {
    return rows.map(({ code, severity, source }) =>
        [code, severity, source].join(' ')
    )
}

/**
 * Lists the texts that a project shows on its sheets.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} Sheet texts.
 */
function texts(project) {
    return project.documents.flatMap((document) =>
        document.model
            .filter((element) => element.type === 'schematic_text')
            .map((element) => element.text)
    )
}

test('a ZIP archive opens like the folder that it holds', () => {
    const files = projectFiles()
    const zipped = ProjectLoader.load([
        { name: 'neutral.zip', data: zipSync(files) }
    ])
    const folder = ProjectLoader.load(entriesOf(files, 'neutral'))

    assert.deepEqual(names(zipped), [
        'neutral/Neutral.PcbDoc',
        'neutral/Neutral.PrjPcb',
        'neutral/Sheets/01_Neutral.SchDoc'
    ])
    assert.deepEqual(zipped.documents, folder.documents)
    assert.deepEqual(texts(zipped), ['NEUTRAL LAB'])
    assert.equal(zipped.project.name, 'neutral/Neutral.PrjPcb')
    assert.deepEqual(zipped.assets, folder.assets)
    assert.deepEqual(zipped.diagnostics, [])
    assert.deepEqual(zipped.source.entryNames, ['neutral.zip'])
    assert.deepEqual(
        zipped.extensions.altium.entryNames,
        folder.extensions.altium.entryNames
    )
    const bytes = Object.values(files).reduce(
        (total, content) => total + content.byteLength,
        0
    )
    assert.equal(zipped.statistics.entryCount, 1)
    assert.equal(zipped.statistics.expandedEntryCount, 5)
    assert.equal(zipped.statistics.expandedBytes, bytes)
    assert.equal(folder.statistics.expandedBytes, 0)
})

test('archives open from every payload type, stored and deflated', async () => {
    for (const level of [0, 6]) {
        const archive = zipSync({ 'one.SchDoc': sheet('ONE') }, { level })
        const framed = new Uint8Array(archive.byteLength + 7)
        framed.set(archive, 5)
        for (const data of [
            archive,
            archive.buffer.slice(
                archive.byteOffset,
                archive.byteOffset + archive.byteLength
            ),
            framed.subarray(5, 5 + archive.byteLength)
        ]) {
            const project = await ProjectLoader.loadAsync(
                [{ name: 'set/Archive.ZIP', data }],
                { worker: false }
            )
            assert.deepEqual(names(project), ['set/Archive/one.SchDoc'])
            assert.deepEqual(texts(project), ['ONE'])
        }
    }
})

test('files of an archive become companions according to the decode mode', () => {
    const entries = [{ name: 'neutral.zip', data: zipSync(projectFiles()) }]
    const names = ['neutral/models/body.step', 'neutral/notes.txt']
    const load = (decodeAssets) => ProjectLoader.load(entries, { decodeAssets })

    assert.deepEqual(load('none').assets, [])
    const metadata = load('metadata').assets
    assert.deepEqual(
        metadata.map((asset) => asset.name),
        names
    )
    assert.equal(metadata[0].data, null)
    assert.equal(metadata[0].byteLength, MODEL.byteLength)
    const full = load('full').assets
    assert.deepEqual(
        full.map((asset) => asset.name),
        names
    )
    assert.deepEqual(full[0].data, MODEL)
})

test('an unreadable or damaged file does not cost the others', () => {
    const good = sheet('GOOD')
    const bad = sheet('BAD PAYLOAD')
    const archive = damage(
        zipSync(
            {
                'good.SchDoc': good,
                'bad.SchDoc': bad,
                'pointer.PcbDoc': ENCODER.encode(POINTER)
            },
            { level: 0 }
        ),
        bad
    )
    const project = ProjectLoader.load([{ name: 'mixed.zip', data: archive }])

    assert.deepEqual(names(project), ['mixed/good.SchDoc'])
    assert.deepEqual(summary(project.diagnostics), [
        'ERR_ARCHIVE_INVALID error mixed/bad.SchDoc',
        'ERR_FORMAT_UNRECOGNIZED error mixed/pointer.PcbDoc'
    ])
    assert.match(project.diagnostics[0].message, /damaged in its ZIP archive/u)
    assert.equal(project.statistics.failureCount, 2)

    const broken = zipSync({ 'bad.SchDoc': bad })
    broken.fill(0xff, 45, 60)
    assert.throws(
        () => ProjectLoader.load([{ name: 'broken.zip', data: broken }]),
        (error) => {
            assert.equal(error.code, 'ERR_PROJECT_NO_DOCUMENTS')
            assert.deepEqual(summary(error.details.diagnostics), [
                'ERR_ARCHIVE_INVALID error broken/bad.SchDoc'
            ])
            return true
        }
    )
})

test('a damaged companion is only warned about when its bytes are needed', () => {
    const archive = damage(
        zipSync(
            { 'good.SchDoc': sheet('GOOD'), 'body.step': MODEL },
            { level: 0 }
        ),
        MODEL
    )
    const entries = [{ name: 'model.zip', data: archive }]

    assert.deepEqual(ProjectLoader.load(entries).diagnostics, [])
    const project = ProjectLoader.load(entries, { decodeAssets: 'full' })
    assert.deepEqual(names(project), ['model/good.SchDoc'])
    assert.deepEqual(summary(project.diagnostics), [
        'ERR_ARCHIVE_INVALID warning model/body.step'
    ])
    assert.equal(project.assets[0].name, 'model/body.step')
    assert.equal(project.assets[0].data, null)
})

test('an unreadable archive is named and leaves the other entries open', () => {
    const valid = zipSync({ 'one.SchDoc': sheet('ONE') })
    const limits = { maxEntries: 3 }
    const crowded = zipSync({
        'a.txt': MODEL,
        'b.txt': MODEL,
        'c.txt': MODEL,
        'one.SchDoc': sheet('ONE')
    })
    // The last archive is only too large for the limits of this load.
    const cases = [
        ['ERR_ARCHIVE_INVALID', ENCODER.encode('no archive at all'), false],
        ['ERR_ARCHIVE_INVALID', valid.slice(0, valid.byteLength - 8), false],
        ['ERR_ARCHIVE_INVALID', new Uint8Array(), false],
        ['ERR_ARCHIVE_INVALID', 'text', false],
        ['ERR_ARCHIVE_PATH', zipSync({ '../one.SchDoc': MODEL }), false],
        ['ERR_ARCHIVE_LIMIT_EXCEEDED', crowded, true]
    ]
    for (const [code, data, supported] of cases) {
        const archive = { name: 'set/broken.zip', data }
        const project = ProjectLoader.load(
            [{ name: 'loose.SchDoc', data: sheet('LOOSE') }, archive],
            { archiveLimits: limits, decodeAssets: 'metadata' }
        )
        assert.deepEqual(names(project), ['loose.SchDoc'])
        assert.deepEqual(summary(project.diagnostics), [
            `${code} error set/broken.zip`
        ])
        assert.deepEqual(
            project.assets.map((asset) => asset.name),
            ['set/broken.zip']
        )

        assert.equal(ProjectLoader.supports([archive]), supported)
        assert.throws(
            () => ProjectLoader.load([archive], { archiveLimits: limits }),
            (error) => {
                assert.equal(error.code, code)
                assert.equal(error.source, 'set/broken.zip')
                assert.deepEqual(summary(error.details.diagnostics), [
                    `${code} error set/broken.zip`
                ])
                return true
            }
        )
    }
})

test('archive limits count the archives and the files that they hold', () => {
    const content = sheet('ONE')
    const data = zipSync({ 'one.SchDoc': content })
    const cases = [
        ['maxArchiveDepth', 0],
        ['maxEntryBytes', content.byteLength - 1],
        ['maxTotalBytes', data.byteLength + content.byteLength - 1],
        ['maxCompressionRatio', 1.01]
    ]
    for (const [limit, value] of cases) {
        assert.throws(
            () =>
                ProjectLoader.load([{ name: 'one.zip', data }], {
                    archiveLimits: { [limit]: value }
                }),
            (error) =>
                error?.code === 'ERR_ARCHIVE_LIMIT_EXCEEDED' &&
                error.source === 'one.zip' &&
                error.details.limit === limit,
            limit
        )
    }
})

test('archives inside archives stay closed companions', () => {
    const inner = zipSync({ 'inner.SchDoc': sheet('INNER') })
    const project = ProjectLoader.load(
        [
            {
                name: 'outer.zip',
                data: zipSync({
                    'outer.SchDoc': sheet('OUTER'),
                    'more/inner.zip': inner
                })
            },
            { name: 'extracted/again.zip', data: inner, archiveDepth: 1 }
        ],
        { decodeAssets: 'full' }
    )

    assert.deepEqual(names(project), ['outer/outer.SchDoc'])
    assert.deepEqual(
        project.assets.map((asset) => [asset.name, asset.data]),
        [
            ['outer/more/inner.zip', inner],
            ['extracted/again.zip', inner]
        ]
    )
    assert.throws(
        () =>
            ProjectLoader.load([
                { name: 'only.zip', data: zipSync({ 'inner.zip': inner }) }
            ]),
        (error) => error?.code === 'ERR_PROJECT_UNSUPPORTED'
    )
})

test('hidden members and folders of an archive are left out', () => {
    const project = ProjectLoader.load(
        [
            {
                name: 'hidden.zip',
                data: zipSync({
                    'board/': new Uint8Array(),
                    'board/one.SchDoc': sheet('ONE'),
                    '__MACOSX/board/._one.SchDoc': MODEL,
                    'board/.cache/two.SchDoc': sheet('TWO'),
                    '.settings': MODEL
                })
            }
        ],
        { decodeAssets: 'full' }
    )

    assert.deepEqual(names(project), ['hidden/board/one.SchDoc'])
    assert.deepEqual(project.assets, [])
    assert.deepEqual(project.diagnostics, [])
})

test('an unpacked copy beside its archive opens once', () => {
    const files = { 'one.SchDoc': sheet('ONE'), 'two.SchDoc': sheet('TWO') }
    const project = ProjectLoader.load([
        { name: 'set/copy.zip', data: zipSync(files) },
        { name: 'set/copy/one.SchDoc', data: sheet('EDITED') }
    ])

    assert.deepEqual(names(project), [
        'set/copy/one.SchDoc',
        'set/copy/two.SchDoc'
    ])
    assert.deepEqual(texts(project), ['EDITED', 'TWO'])
    assert.deepEqual(project.diagnostics, [])
})

test('older versions stay closed beside a document and open on their own', () => {
    const stored = [1, 12].map((version) => ({
        name: `History/neutral.~(${version}).SchDoc.Zip`,
        data: zipSync({
            [`neutral.~(${version}).SchDoc`]: sheet(`VERSION ${version}`)
        })
    }))
    const project = ProjectLoader.load([
        ...stored,
        { name: 'neutral.SchDoc', data: sheet('CURRENT') }
    ])
    assert.deepEqual(names(project), ['neutral.SchDoc'])
    assert.deepEqual(project.diagnostics, [])

    assert.equal(ProjectLoader.supports(stored), true)
    assert.deepEqual(texts(ProjectLoader.load(stored)), [
        'VERSION 1',
        'VERSION 12'
    ])
})

test('support is decided from the names in the archive alone', () => {
    const damaged = zipSync({ 'one.SchDoc': sheet('ONE') })
    damaged.fill(0xff, 45, 60)
    const supports = (data) =>
        ProjectLoader.supports([{ name: 'neutral.zip', data }])

    assert.equal(supports(zipSync(projectFiles())), true)
    assert.equal(supports(damaged), true)
    assert.equal(
        supports(zipSync({ 'layer.gtl': MODEL, SchDoc: MODEL })),
        false
    )
    assert.equal(supports(zipSync({})), false)
    assert.equal(supports(ENCODER.encode('no archive')), false)
})

test('only the checked directory of an archive is read', () => {
    // An end record inside the comment whose own comment length is wrong: a
    // reader that takes the last signature finds an empty archive there.
    const decoy = new Uint8Array(END_RECORD_BYTES)
    const view = new DataView(decoy.buffer)
    view.setUint32(0, 0x06054b50, true)
    view.setUint16(END_RECORD_BYTES - 2, 1, true)
    const data = withComment(zipSync({ 'one.SchDoc': sheet('ONE') }), decoy)

    assert.deepEqual(texts(ProjectLoader.load([{ name: 'decoy.zip', data }])), [
        'ONE'
    ])
})

test('worker loading of an archive matches direct loading', async () => {
    const Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    const entries = [
        {
            name: 'neutral.zip',
            data: zipSync({
                ...projectFiles(),
                'pointer.SchDoc': ENCODER.encode(POINTER)
            })
        }
    ]
    const options = { decodeAssets: 'full' }
    const direct = await ProjectLoader.loadAsync(entries, {
        ...options,
        worker: false
    })
    const original = globalThis.Worker
    AltiumWorkerClient.dispose()
    globalThis.Worker = Worker
    try {
        const worker = await ProjectLoader.loadAsync(entries, {
            ...options,
            worker: true
        })
        assert.deepEqual(names(worker), names(direct))
        assert.deepEqual(worker.diagnostics, direct.diagnostics)
        assert.deepEqual(worker.assets, direct.assets)
        assert.deepEqual(worker.statistics, direct.statistics)
    } finally {
        AltiumWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
