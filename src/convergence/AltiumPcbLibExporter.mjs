// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SourceComponentBundleNormalizer } from '../core/altium/SourceComponentBundleNormalizer.mjs'
import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumCompoundFileWriter } from './AltiumCompoundFileWriter.mjs'
import { AltiumFootprintMasks } from './AltiumFootprintMasks.mjs'
import { AltiumFootprintModels } from './AltiumFootprintModels.mjs'
import { AltiumFootprintRecords } from './AltiumFootprintRecords.mjs'
import { AltiumLibraryBoard } from './AltiumLibraryBoard.mjs'
import { AltiumLibraryNames } from './AltiumLibraryNames.mjs'

/** First bytes of every footprint library. */
const SIGNATURE = 'PCB 6.0 Binary Library File'

/**
 * Exports component bundles as a footprint library that Altium Designer opens.
 */
export class AltiumPcbLibExporter {
    /**
     * Exports one or more component bundles as `.PcbLib` bytes.
     * @param {object[] | object} bundles Component bundles.
     * @returns {Uint8Array}
     */
    static export(bundles) {
        const parts = (Array.isArray(bundles) ? bundles : [bundles]).map(
            (bundle) => SourceComponentBundleNormalizer.normalize(bundle)
        )
        const names = AltiumLibraryNames.assign(
            parts.map((part) => part.footprint.name)
        )
        const models = parts.map((part) => AltiumFootprintModels.collect(part))
        const drawings = parts.map((part) =>
            AltiumFootprintRecords.build(part.footprint)
        )
        const usedLayers = new Set([
            ...drawings.flatMap(({ layers }) => layers),
            ...(models.flat().length ? [AltiumFootprintModels.layer] : [])
        ])
        const count = (value) => new AltiumByteWriter().i32(value).toBytes()

        const streams = new Map([
            [
                'FileHeader',
                new AltiumByteWriter().textBlock(SIGNATURE).toBytes()
            ],
            ['Library/Header', count(1)],
            ['Library/Data', AltiumPcbLibExporter.#library(names, usedLayers)],
            ['Library/EmbeddedFonts', count(0)],
            ...AltiumFootprintModels.streams(models.flat())
        ])
        const renamed = names.filter(({ name, storage }) => name !== storage)
        if (renamed.length) {
            streams.set('SectionKeys', AltiumPcbLibExporter.#keys(renamed))
        }
        parts.forEach((part, index) => {
            const { name, storage } = names[index]
            const { records, texts, masks } = drawings[index]
            const box = AltiumFootprintRecords.box(part.footprint)
            const bodies = models[index].map((model) =>
                AltiumFootprintModels.body(model, box)
            )
            const data = new AltiumByteWriter().textBlock(name)
            for (const record of [...bodies, ...records]) data.bytes(record)

            streams.set(
                storage + '/Header',
                count(bodies.length + records.length)
            )
            streams.set(storage + '/Data', data.toBytes())
            streams.set(
                storage + '/Parameters',
                new AltiumByteWriter()
                    .recordBlock({
                        PATTERN: name,
                        HEIGHT: '0mil',
                        DESCRIPTION: part.metadata.description
                    })
                    .toBytes()
            )
            streams.set(
                storage + '/WideStrings',
                AltiumPcbLibExporter.#wideTexts(texts)
            )
            for (const [path, bytes] of AltiumFootprintMasks.streams(
                storage,
                masks,
                bodies.length
            )) {
                streams.set(path, bytes)
            }
        })
        return AltiumCompoundFileWriter.write(streams)
    }

    /**
     * Builds the stream that lists the footprints.
     * @param {import('./AltiumLibraryNames.mjs').LibraryName[]} names Names of the footprints.
     * @param {Set<number>} usedLayers Numbers of the layers with drawings.
     * @returns {Uint8Array}
     */
    static #library(names, usedLayers) {
        const writer = new AltiumByteWriter()
            .block(AltiumLibraryBoard.bytes(usedLayers))
            .u32(names.length)
        for (const { name } of names) writer.textBlock(name)
        return writer.toBytes()
    }

    /**
     * Builds the stream that tells the storages of footprints whose name cannot
     * be the name of a storage.
     * @param {import('./AltiumLibraryNames.mjs').LibraryName[]} names Names that differ.
     * @returns {Uint8Array}
     */
    static #keys(names) {
        const writer = new AltiumByteWriter().u32(names.length)
        for (const { name, storage } of names) {
            writer.textBlock(name).textBlock(storage)
        }
        return writer.toBytes()
    }

    /**
     * Builds the stream with the characters of all texts of a footprint.
     * @param {string[]} texts Texts in their order.
     * @returns {Uint8Array}
     */
    static #wideTexts(texts) {
        return new AltiumByteWriter()
            .recordBlock(
                Object.fromEntries(
                    texts.map((text, index) => [
                        'ENCODEDTEXT' + index,
                        Array.from({ length: text.length }, (_, place) =>
                            text.charCodeAt(place)
                        ).join(',')
                    ])
                )
            )
            .toBytes()
    }
}
