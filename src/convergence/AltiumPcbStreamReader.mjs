// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { EmbeddedFileInventoryBuilder } from '../core/altium/EmbeddedFileInventoryBuilder.mjs'
import { NativeStreamInventoryBuilder } from '../core/altium/NativeStreamInventoryBuilder.mjs'
import { PcbBinaryPrimitiveParser } from '../core/altium/PcbBinaryPrimitiveParser.mjs'
import { PcbCustomPadShapeParser } from '../core/altium/PcbCustomPadShapeParser.mjs'
import { PcbEmbeddedFontExtractor } from '../core/altium/PcbEmbeddedFontExtractor.mjs'
import { PcbEmbeddedModelExtractor } from '../core/altium/PcbEmbeddedModelExtractor.mjs'
import { PcbExtendedPrimitiveInformationParser } from '../core/altium/PcbExtendedPrimitiveInformationParser.mjs'
import { PcbPrimitiveParameterParser } from '../core/altium/PcbPrimitiveParameterParser.mjs'
import { PcbSidecarRecordParser } from '../core/altium/PcbSidecarRecordParser.mjs'
import { PcbUnionParser } from '../core/altium/PcbUnionParser.mjs'
import { PcbViaStructureParser } from '../core/altium/PcbViaStructureParser.mjs'
import { PcbWideStringTableParser } from '../core/altium/PcbWideStringTableParser.mjs'
import { AltiumPcbSourceRecords } from './AltiumPcbSourceRecords.mjs'
import { AltiumRecordReader } from './AltiumRecordReader.mjs'

const DATA = '/Data'
const HEADER = '/Header'
const MODELS = 'Models/'

/**
 * How long the steps of the extraction usually take for each byte that they
 * read. Only the proportions matter. An embedded 3D model is just unpacked,
 * while all other streams are read several times.
 */
const DURATIONS = {
    records: 26,
    primitives: 30,
    bodies: 25,
    others: 16,
    models: 45
}

/**
 * Storages with binary primitives, in the order in which the historical
 * extractor lists them. A board can hold its texts in one of two storages.
 */
const PRIMITIVES = Object.freeze([
    { kind: 'fills', storages: ['Fills6'], parse: 'parseFillStream' },
    { kind: 'tracks', storages: ['Tracks6'], parse: 'parseTrackStream' },
    { kind: 'arcs', storages: ['Arcs6'], parse: 'parseArcStream' },
    { kind: 'vias', storages: ['Vias6'], parse: 'parseViaStream' },
    { kind: 'pads', storages: ['Pads6'], parse: 'parsePadStream' },
    { kind: 'texts', storages: ['Texts6', 'Texts'], parse: 'parseTextStream' },
    { kind: 'regions', storages: ['Regions6'], parse: 'parseRegionStream' },
    {
        kind: 'shapeBasedRegions',
        storages: ['ShapeBasedRegions6'],
        parse: 'parseRegionStream',
        options: { shapeBased: true }
    },
    {
        kind: 'boardRegions',
        storages: ['BoardRegions'],
        parse: 'parseRegionStream'
    }
])

/** Streams with other records that only look like printable ones. */
const SIDECARS = Object.freeze({
    primitiveParameters: 'PrimitiveParameters',
    wideStrings: 'WideStrings6',
    viaStructures: 'ViaStructures',
    viaStructureManager: 'ViaStructureManager',
    extendedPrimitiveInformation: 'ExtendedPrimitiveInformation',
    customPadShapes: 'CustomShapes',
    unionNames: 'UnionNames',
    smartUnions: 'SmartUnions'
})
const SIDECAR_STREAMS = new Set(
    Object.values(SIDECARS).map((storage) => storage + DATA)
)

/** Printable streams whose records can state their length instead. */
const FRAMED_STREAMS = new Set(['EmbeddedBoards6/Data', 'Rooms6/Data'])

/** Storages that only the inventory of the streams names. */
const OTHER_STORAGES = Object.freeze([
    'Board6',
    'Nets6',
    'ComponentBodies6',
    'Polygons6',
    'Components6',
    'Classes6',
    'DifferentialPairs6',
    'EmbeddedBoards6',
    'Rooms6',
    'Rules6',
    'Models'
])
const KNOWN_STORAGES = new Set([
    ...PRIMITIVES.flatMap(({ storages }) => storages),
    ...Object.values(SIDECARS),
    ...OTHER_STORAGES
])

/**
 * Extracts the records and primitives of a board from its streams. It returns
 * what the historical extractor returns, and reads the printable records in
 * one pass. Requests for viewers go without the check sums of the streams and
 * without most of the source records.
 */
export class AltiumPcbStreamReader {
    /** @type {Map<string, Uint8Array>} */
    #streams

    /** @type {Set<string>} */
    #used = new Set()

    /**
     * Prepares the streams of one board.
     * @param {Map<string, Uint8Array>} streams Streams by their names.
     */
    constructor(streams) {
        this.#streams = streams
    }

    /**
     * Extracts the content of a board.
     * @param {Map<string, Uint8Array>} streams Streams by their names.
     * @param {{ isView?: boolean }} [options] Whether only viewers get the board.
     * @returns {Record<string, any>} Extraction for the historical board parser.
     */
    static extract(streams, options = {}) {
        return new AltiumPcbStreamReader(streams).#extract(options)
    }

    /**
     * Extracts the content of the board.
     * @param {{ isView?: boolean }} options Whether only viewers get the board.
     * @returns {Record<string, any>}
     */
    #extract({ isView = false }) {
        const shares = this.#shares()
        const { records, printableStreamCount } = WorkProgress.part(
            shares.records,
            () => this.#printableRecords()
        )
        const sidecars = this.#sidecars()
        const binaryPrimitives = WorkProgress.part(shares.primitives, () =>
            this.#primitives(sidecars)
        )
        const embeddedModels = WorkProgress.part(shares.models, () =>
            PcbEmbeddedModelExtractor.extractFromStreams(this.#streams)
        )
        const embeddedFonts = PcbEmbeddedFontExtractor.extractFromStreams(
            this.#streams
        )
        const rawRecords = AltiumPcbSourceRecords.collect(
            this.#streams,
            binaryPrimitives,
            { isView }
        )
        for (const name of AltiumPcbSourceRecords.streamNames(this.#streams)) {
            this.#used.add(name)
        }
        const { models, componentBodies } = embeddedModels
        if (models.length || componentBodies.length) {
            this.#used.add('Models' + DATA)
            this.#use([...models, ...componentBodies])
        }
        this.#use(embeddedFonts.fonts)
        const embeddedFiles = EmbeddedFileInventoryBuilder.buildFromStreams(
            this.#streams,
            { skipStreamNames: this.#used }
        )
        this.#use([...embeddedFiles.files, ...embeddedFiles.diagnostics])

        return {
            records,
            streamNames: [...this.#used].sort((left, right) =>
                left.localeCompare(right)
            ),
            nativeStreams: isView ? this.#streamCounts() : this.#inventory(),
            binaryPrimitives,
            ...sidecars,
            embeddedModels,
            embeddedFonts,
            embeddedFiles,
            rawRecords,
            diagnostics: AltiumPcbStreamReader.#counts({
                records,
                printableStreamCount,
                binaryPrimitives,
                ...sidecars,
                embeddedModels,
                embeddedFonts,
                embeddedFiles,
                rawRecords
            })
        }
    }

    /**
     * Estimates by the sizes of the streams how the time is spread over the
     * steps of the extraction.
     * @returns {{ records: number, primitives: number, models: number }} Shares of the time.
     */
    #shares() {
        let modelBytes = 0
        let otherBytes = 0
        for (const [name, bytes] of this.#streams) {
            if (name.startsWith(MODELS)) modelBytes += bytes.length
            else otherBytes += bytes.length
        }
        const duration = (names) =>
            names.reduce((sum, name) => sum + DURATIONS[name], 0) * otherBytes
        const models = modelBytes * DURATIONS.models
        const total =
            models + duration(['records', 'primitives', 'bodies', 'others']) ||
            1

        return {
            records: duration(['records']) / total,
            primitives: duration(['primitives']) / total,
            models: (models + duration(['bodies'])) / total
        }
    }

    /**
     * Reads the printable records of all data streams.
     * @returns {{ records: object[], printableStreamCount: number }}
     */
    #printableRecords() {
        const records = []
        const sources = [...this.#streams].filter(
            ([name]) =>
                name.endsWith(DATA) &&
                !SIDECAR_STREAMS.has(name) &&
                !this.#isSuperseded(name)
        )
        const byteLength = sources.reduce(
            (sum, [, bytes]) => sum + bytes.length,
            0
        )
        let readBytes = 0
        let printableStreamCount = 0

        for (const [name, bytes] of sources) {
            const found = AltiumPcbStreamReader.#recordsOf(name, bytes)
            readBytes += bytes.length
            WorkProgress.at(readBytes, byteLength)
            if (!found.length) continue

            for (const record of found) records.push(record)
            printableStreamCount += 1
            this.#used.add(name)
        }

        return { records, printableStreamCount }
    }

    /**
     * Reads the printable records of one stream.
     * @param {string} name Name of the stream.
     * @param {Uint8Array} bytes Content of the stream.
     * @returns {object[]}
     */
    static #recordsOf(name, bytes) {
        const framed = FRAMED_STREAMS.has(name)
            ? PcbSidecarRecordParser.parseLengthPrefixedRecords(bytes, name)
            : []
        if (framed.length) return framed

        const { buffer, byteOffset, byteLength } = bytes

        return AltiumRecordReader.read(
            buffer.slice(byteOffset, byteOffset + byteLength)
        ).map(({ raw, fields }) => ({ raw, fields, sourceStream: name }))
    }

    /**
     * Tells whether the board has a newer stream with the same content.
     * @param {string} name Name of a data stream.
     * @returns {boolean}
     */
    #isSuperseded(name) {
        const path = name.slice(0, -DATA.length)

        return (
            !path.endsWith('/') &&
            path !== '' &&
            !/\d$/u.test(path) &&
            this.#streams.has(path + '6' + DATA)
        )
    }

    /**
     * Reads the tables beside the primitives.
     * @returns {Record<string, any>} Tables by their names in the extraction.
     */
    #sidecars() {
        const read = (parser, storage) => {
            const table = parser.parse(this.#streams.get(storage + DATA))
            const rows = table.groups || table.entries
            if (rows.length) this.#used.add(storage + DATA)
            return table
        }
        const primitiveParameters = read(
            PcbPrimitiveParameterParser,
            SIDECARS.primitiveParameters
        )
        const wideStrings = read(PcbWideStringTableParser, SIDECARS.wideStrings)
        const viaStructures = PcbViaStructureParser.extractFromStreams(
            this.#streams
        )
        const extendedPrimitiveInformation = read(
            PcbExtendedPrimitiveInformationParser,
            SIDECARS.extendedPrimitiveInformation
        )
        const customPadShapes = read(
            PcbCustomPadShapeParser,
            SIDECARS.customPadShapes
        )
        const unions = PcbUnionParser.extractFromStreams(this.#streams)
        this.#use([
            ...viaStructures.structures,
            ...viaStructures.links,
            ...unions.userUnions,
            ...unions.smartUnions
        ])

        return {
            primitiveParameters,
            wideStrings,
            viaStructures,
            extendedPrimitiveInformation,
            customPadShapes,
            unions
        }
    }

    /**
     * Decodes the binary primitives and links them to their tables.
     * @param {Record<string, any>} sidecars Tables beside the primitives.
     * @returns {Record<string, object[]>} Primitives by kind.
     */
    #primitives({
        wideStrings,
        viaStructures,
        extendedPrimitiveInformation,
        unions
    }) {
        const primitives = {}
        for (const [
            index,
            { kind, storages, parse, options }
        ] of PRIMITIVES.entries()) {
            WorkProgress.at(index, PRIMITIVES.length)
            const stream = (part) =>
                storages.find((storage) => this.#streams.has(storage + part)) +
                part
            const header = this.#streams.get(stream(HEADER))
            const data = this.#streams.get(stream(DATA))
            primitives[kind] =
                header && data
                    ? PcbBinaryPrimitiveParser[parse](
                          header,
                          data,
                          ...(kind === 'texts' ? [{ wideStrings }] : []),
                          ...(options ? [options] : [])
                      )
                    : []
            if (primitives[kind].length) this.#used.add(stream(DATA))
        }
        PcbViaStructureParser.attachToVias(primitives.vias, viaStructures)
        PcbExtendedPrimitiveInformationParser.attachToPrimitives(
            primitives,
            extendedPrimitiveInformation
        )
        PcbUnionParser.attachToPrimitives(primitives, unions)

        return primitives
    }

    /**
     * Counts the streams. This tells a board from another compound document
     * without a check sum of every byte.
     * @returns {{ summary: { streamCount: number, consumedStreamCount: number } }}
     */
    #streamCounts() {
        const names = [...this.#streams.keys()]

        return {
            summary: {
                streamCount: names.length,
                consumedStreamCount: names.filter((name) =>
                    this.#used.has(name)
                ).length
            }
        }
    }

    /**
     * Lists all streams with their check sums.
     * @returns {object}
     */
    #inventory() {
        return NativeStreamInventoryBuilder.buildFromStreams(this.#streams, {
            source: 'pcbdoc',
            consumedStreamNames: this.#used,
            knownStreamNames: [...this.#streams.keys()].filter(
                (name) =>
                    name === 'FileHeader' ||
                    KNOWN_STORAGES.has(name.split('/')[0])
            )
        })
    }

    /**
     * Marks the streams that rows come from.
     * @param {{ sourceStream?: string }[]} rows Extracted rows.
     * @returns {void}
     */
    #use(rows) {
        for (const { sourceStream } of rows) {
            if (sourceStream) this.#used.add(sourceStream)
        }
    }

    /**
     * Counts what was found.
     * @param {Record<string, any>} found Records, primitives, and tables.
     * @returns {Record<string, number>}
     */
    static #counts(found) {
        return {
            printableRecordCount: found.records.length,
            printableStreamCount: found.printableStreamCount,
            embeddedFontCount: found.embeddedFonts.fonts.length,
            embeddedFileCount: found.embeddedFiles.files.length,
            embeddedFileIssueCount: found.embeddedFiles.diagnostics.length,
            embeddedModelIssueCount:
                found.embeddedModels.integrity?.issues?.length || 0,
            rawRecordCount: found.rawRecords.length,
            primitiveParameterGroupCount:
                found.primitiveParameters.groups.length,
            wideStringCount: found.wideStrings.entries.length,
            viaStructureCount: found.viaStructures.structures.length,
            viaStructureLinkCount: found.viaStructures.links.length,
            extendedPrimitiveInformationCount:
                found.extendedPrimitiveInformation.entries.length,
            customPadShapeCount: found.customPadShapes.entries.length,
            userUnionCount: found.unions.userUnions.length,
            smartUnionCount: found.unions.smartUnions.length,
            binaryPrimitiveCount: Object.values(found.binaryPrimitives).reduce(
                (count, rows) => count + rows.length,
                0
            )
        }
    }
}

Object.freeze(AltiumPcbStreamReader.prototype)
Object.freeze(AltiumPcbStreamReader)
