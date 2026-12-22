// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SourceComponentBundleNormalizer } from '../core/altium/SourceComponentBundleNormalizer.mjs'
import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumCompoundFileWriter } from './AltiumCompoundFileWriter.mjs'
import { AltiumLibraryNames } from './AltiumLibraryNames.mjs'
import { AltiumSymbolRecords } from './AltiumSymbolRecords.mjs'

/** Settings of the sheet that Altium Designer gives a new library. */
const SHEET = Object.freeze({
    HEADER: 'Protel for Windows - Schematic Library Editor Binary File Version 5.0',
    MinorVersion: 2,
    FontIdCount: 1,
    Size1: 10,
    FontName1: 'Times New Roman',
    UseMBCS: true,
    IsBOC: true,
    SheetStyle: 9,
    BorderOn: true,
    SheetNumberSpaceSize: 12,
    AreaColor: 0xf8fcff,
    SnapGridOn: true,
    SnapGridSize: 10,
    VisibleGridOn: true,
    VisibleGridSize: 10,
    CustomX: 18000,
    CustomY: 18000,
    UseCustomSheet: true,
    ReferenceZonesOn: true,
    Display_Unit: 0
})

/**
 * Exports component bundles as a symbol library that Altium Designer opens.
 */
export class AltiumSchLibExporter {
    /**
     * Exports one or more component bundles as `.SchLib` bytes.
     * @param {object[] | object} bundles Component bundles.
     * @returns {Uint8Array}
     */
    static export(bundles) {
        const parts = (Array.isArray(bundles) ? bundles : [bundles]).map(
            (bundle) => SourceComponentBundleNormalizer.normalize(bundle)
        )
        const names = AltiumLibraryNames.assign(
            parts.map((part) => part.symbol.name)
        )
        // The footprint library names its parts by the same rule.
        const footprints = AltiumLibraryNames.assign(
            parts.map((part) => part.footprint.name)
        )
        const symbols = parts.map((part, index) =>
            AltiumSymbolRecords.build(part, {
                name: names[index].name,
                footprint: Object.keys(part.footprint.raw).length
                    ? footprints[index].name
                    : ''
            })
        )

        const streams = new Map([
            ['FileHeader', AltiumSchLibExporter.#header(parts, names, symbols)],
            [
                'Storage',
                new AltiumByteWriter()
                    .recordBlock({ HEADER: 'Icon storage' })
                    .toBytes()
            ]
        ])
        const renamed = names.filter(({ name, storage }) => name !== storage)
        if (renamed.length) {
            streams.set('SectionKeys', AltiumSchLibExporter.#keys(renamed))
        }
        symbols.forEach(({ data, fractions }, index) => {
            const { storage } = names[index]
            streams.set(storage + '/Data', data)
            if (fractions) streams.set(storage + '/PinFrac', fractions)
        })
        return AltiumCompoundFileWriter.write(streams)
    }

    /**
     * Builds the stream that lists the symbols.
     * @param {object[]} parts Normalized component bundles.
     * @param {import('./AltiumLibraryNames.mjs').LibraryName[]} names Names of the symbols.
     * @param {{ count: number }[]} symbols Records of the symbols.
     * @returns {Uint8Array}
     */
    static #header(parts, names, symbols) {
        const { HEADER, ...settings } = SHEET
        return new AltiumByteWriter()
            .recordBlock({
                HEADER,
                Weight: symbols.reduce((sum, { count }) => sum + count, 0),
                ...settings,
                CompCount: parts.length,
                ...Object.assign(
                    {},
                    ...parts.map(({ metadata }, index) => ({
                        ['LibRef' + index]: names[index].name,
                        ['CompDescr' + index]: metadata.description,
                        ['PartCount' + index]: 2
                    }))
                )
            })
            .toBytes()
    }

    /**
     * Builds the stream that tells the storages of symbols whose name cannot
     * be the name of a storage.
     * @param {import('./AltiumLibraryNames.mjs').LibraryName[]} names Names that differ.
     * @returns {Uint8Array}
     */
    static #keys(names) {
        return new AltiumByteWriter()
            .recordBlock({
                KeyCount: names.length,
                ...Object.assign(
                    {},
                    ...names.map(({ name, storage }, index) => ({
                        ['LibRef' + index]: name,
                        ['SectionKey' + index]: storage
                    }))
                )
            })
            .toBytes()
    }
}
