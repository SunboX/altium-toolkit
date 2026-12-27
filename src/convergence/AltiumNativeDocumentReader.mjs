// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumParser } from '../core/altium/AltiumParser.mjs'
import { DraftsmanDigestParser } from '../core/altium/DraftsmanDigestParser.mjs'
import { IntLibModelParser } from '../core/altium/IntLibModelParser.mjs'
import { IntLibStreamExtractor } from '../core/altium/IntLibStreamExtractor.mjs'
import { PcbLibModelParser } from '../core/altium/PcbLibModelParser.mjs'
import { PcbModelParser } from '../core/altium/PcbModelParser.mjs'
import { PcbStreamExtractor } from '../core/altium/PcbStreamExtractor.mjs'
import { PrjPcbModelParser } from '../core/altium/PrjPcbModelParser.mjs'
import { PrjScrModelParser } from '../core/altium/PrjScrModelParser.mjs'
import { SchLibModelParser } from '../core/altium/SchLibModelParser.mjs'
import { SchLibStreamExtractor } from '../core/altium/SchLibStreamExtractor.mjs'
import { AltiumPcbFillCorners } from './AltiumPcbFillCorners.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { AltiumPcbLibShortRecords } from './AltiumPcbLibShortRecords.mjs'
import { AltiumPcbPadNames } from './AltiumPcbPadNames.mjs'
import { AltiumPcbRegionRecords } from './AltiumPcbRegionRecords.mjs'
import { AltiumPcbTextFonts } from './AltiumPcbTextFonts.mjs'
import { AltiumRecordReader } from './AltiumRecordReader.mjs'
import { AltiumSchematicDocumentReader } from './AltiumSchematicDocumentReader.mjs'
import { ParserInput } from './ParserInput.mjs'

/**
 * Readers of the document kinds by the suffix of their file names.
 * @type {Map<string, (fileName: string, buffer: ArrayBuffer, options: { isView?: boolean, isStated?: boolean }) => Record<string, any>>}
 */
const READERS = new Map([
    ['schdoc', AltiumSchematicDocumentReader.read],
    [
        'pcbdoc',
        (fileName, buffer) => {
            const extraction = PcbStreamExtractor.extractFromArrayBuffer(buffer)

            return PcbModelParser.parse(
                fileName,
                extraction?.records || AltiumRecordReader.read(buffer),
                extraction
            )
        }
    ],
    [
        'pcblib',
        (fileName, buffer) => {
            const extraction = AltiumPcbLibShortRecords.extract(buffer)
            for (const footprint of extraction?.footprints || []) {
                AltiumPcbPadNames.apply(footprint.pads, footprint.rawRecords)
                AltiumPcbFillCorners.apply(
                    footprint.fills,
                    footprint.rawRecords
                )
                AltiumPcbKeepouts.apply(footprint, footprint.rawRecords)
                AltiumPcbRegionRecords.applyToFootprint(footprint)
                AltiumPcbTextFonts.apply(footprint.texts)
            }

            return PcbLibModelParser.parse(fileName, extraction)
        }
    ],
    [
        'schlib',
        (fileName, buffer) =>
            SchLibModelParser.parse(
                fileName,
                SchLibStreamExtractor.extractFromArrayBuffer(buffer)
            )
    ],
    [
        'intlib',
        (fileName, buffer) =>
            IntLibModelParser.parse(
                fileName,
                IntLibStreamExtractor.extractFromArrayBuffer(buffer)
            )
    ],
    ['prjpcb', (fileName, buffer) => PrjPcbModelParser.parse(fileName, buffer)],
    ['prjscr', (fileName, buffer) => PrjScrModelParser.parse(fileName, buffer)],
    [
        'pcbdwf',
        (fileName, buffer) => DraftsmanDigestParser.parse(fileName, buffer)
    ]
])

/**
 * Reads a native document into the model of the historical parser. That
 * parser reads every file as text first, whatever its kind, and needs this
 * text only for a file that keeps no records in streams or whose name does
 * not tell its kind. Here, each kind is read by the reader it needs.
 */
export class AltiumNativeDocumentReader {
    /**
     * Reads one document.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} buffer Document bytes.
     * @param {{ isView?: boolean, isStated?: boolean }} [options] How a schematic is read: whether its reports and catalogs may be missing, because viewers do not get them, and whether its numbers are read with their decimals and its sheet in the size its record describes.
     * @returns {Record<string, any>} Native renderer model.
     */
    static read(fileName, buffer, options = {}) {
        const reader = READERS.get(ParserInput.suffix(fileName))

        return reader
            ? reader(fileName, buffer, options)
            : AltiumParser.parseArrayBufferToRendererModel(fileName, buffer)
    }
}

Object.freeze(AltiumNativeDocumentReader.prototype)
Object.freeze(AltiumNativeDocumentReader)
