// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { loadHistoricalNativeSource } from '../benchmarks/AltiumConvergenceBenchmark.mjs'
import { SchematicSvgRenderer } from '../src/extensions.mjs'

const { AltiumParser, SchematicSvgRenderer: LegacySchematicSvgRenderer } =
    await loadHistoricalNativeSource()

// The sheet names no known format, so its historical size stays.
const FIXTURE = new TextEncoder().encode(
    [
        '|HEADER=Schematic Document',
        '|RECORD=31|CustomX=220|CustomY=140|VisibleGridSize=10|SnapGridSize=5' +
            '|SheetStyle=18' +
            '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=10|CustomXZones=6|CustomYZones=4' +
            '|FontIdCount=1|Size1=10|FontName1=Times New Roman|Bold1=F|Rotation1=0',
        '|RECORD=1|IndexInSheet=10|Location.X=50|Location.Y=60|LibReference=NEUTRAL_HIDE|UniqueID=CMP-H',
        '|RECORD=6|OwnerIndex=710|OwnerPartID=1|LocationCount=2|X1=45|Y1=55|X2=55|Y2=55',
        '|RECORD=34|OwnerIndex=710|OwnerPartID=-1|Location.X=50|Location.Y=70|FontID=1|IsHidden=T|Text=HID1|Name=Designator',
        '|RECORD=1|IndexInSheet=20|Location.X=140|Location.Y=60|LibReference=NEUTRAL_SHOW|UniqueID=CMP-V',
        '|RECORD=6|OwnerIndex=720|OwnerPartID=1|LocationCount=2|X1=135|Y1=55|X2=145|Y2=55',
        '|RECORD=34|OwnerIndex=720|OwnerPartID=-1|Location.X=140|Location.Y=70|FontID=1|Text=VIS1|Name=Designator'
    ].join('\u0000')
).buffer

/**
 * Builds the neutral native renderer fixture.
 * @returns {Record<string, any>} Parsed native renderer model.
 */
function createFixture() {
    return AltiumParser.parseArrayBufferToRendererModel(
        'hidden-fallback-labels.SchDoc',
        FIXTURE.slice(0)
    )
}

test('native convergence renderer suppresses hidden fallback designators without mutating input', () => {
    const documentModel = createFixture()
    const hiddenComponent = documentModel.schematic.components[0]
    const legacyMarkup = LegacySchematicSvgRenderer.render(documentModel)
    const markup = SchematicSvgRenderer.render(documentModel)

    assert.equal(hiddenComponent.schematicDesignatorVisible, false)
    assert.equal(hiddenComponent.designator, 'HID1')
    assert.match(legacyMarkup, />HID1</u)
    assert.doesNotMatch(markup, />HID1</u)
    assert.match(markup, />VIS1</u)
    assert.equal(hiddenComponent.designator, 'HID1')
})

test('native convergence renderer is byte-for-byte legacy-compatible but for the height of texts', () => {
    const documentModel = createFixture()
    const { schematic } = documentModel
    schematic.components[0].schematicDesignatorVisible = true
    const snapshot = structuredClone(documentModel)
    const withTexts = (texts) => ({
        ...documentModel,
        schematic: { ...schematic, texts }
    })
    // The native editor stands a text on its stored point, so the baseline
    // of a Times New Roman drawn 9 units high runs 1.944 units above it.
    const raised = schematic.texts.map((text) => ({
        ...text,
        y: text.y + 1.944
    }))

    assert.equal(SchematicSvgRenderer.render.length, 1)
    assert.equal(
        SchematicSvgRenderer.render(documentModel),
        LegacySchematicSvgRenderer.render(withTexts(raised))
    )
    assert.equal(
        SchematicSvgRenderer.render(withTexts([])),
        LegacySchematicSvgRenderer.render(withTexts([]))
    )
    assert.deepEqual(documentModel, snapshot)
})

test('native convergence renderer never caches mutable rows behind shallow-frozen containers', () => {
    const documentModel = createFixture()
    const hiddenComponent = documentModel.schematic.components[0]
    Object.freeze(documentModel.schematic.components)
    Object.freeze(documentModel.schematic)
    Object.freeze(documentModel)

    assert.doesNotMatch(SchematicSvgRenderer.render(documentModel), />HID1</u)

    hiddenComponent.schematicDesignatorVisible = true
    assert.match(SchematicSvgRenderer.render(documentModel), />HID1</u)
})

test('renderer comparisons use the exact historical modules from the pinned package', async () => {
    const manifest = JSON.parse(
        await readFile(
            new URL(
                '../spec/native-source-manifest-v1.1.41.json',
                import.meta.url
            ),
            'utf8'
        )
    )
    const root = new URL(
        '../',
        pathToFileURL(
            createRequire(import.meta.url).resolve('altium-toolkit-baseline')
        )
    )
    for (const [path, name, implementation] of [
        ['src/core/altium/AltiumParser.mjs', 'AltiumParser', AltiumParser],
        [
            'src/ui/SchematicSvgRenderer.mjs',
            'SchematicSvgRenderer',
            LegacySchematicSvgRenderer
        ]
    ]) {
        const row = manifest.files.find((entry) => entry.path === path)
        const url = new URL(path, root)
        assert.ok(row)
        assert.equal(
            createHash('sha256')
                .update(await readFile(url))
                .digest('hex'),
            row.sha256
        )
        assert.equal((await import(url.href))[name], implementation)
    }
})
