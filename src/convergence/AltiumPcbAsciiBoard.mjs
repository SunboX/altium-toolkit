// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbStreamExtractor } from '../core/altium/PcbStreamExtractor.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumPcbAsciiPads } from './AltiumPcbAsciiPads.mjs'
import { AltiumPcbAsciiRecord } from './AltiumPcbAsciiRecord.mjs'
import { AltiumPcbAsciiRegions } from './AltiumPcbAsciiRegions.mjs'
import { AltiumPcbAsciiShapes } from './AltiumPcbAsciiShapes.mjs'
import { AltiumPcbAsciiTexts } from './AltiumPcbAsciiTexts.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'

// A record begins at the start of a line, with or without a bar. Some
// writers put several records into one line, which needs the bar. All other
// lines continue a text of several lines.
const RECORD_START = /[\r\n](?=\|?RECORD=)|(?=\|RECORD=)/u
const ANY_RECORD = /(?:^|[\r\n|])RECORD=/u
const LINE_END = /(?<![\r\n])[\r\n]+$/u

// Storages of the records that both formats state as fields.
const TABLES = new Map([
    ['NET', 'Nets6'],
    ['COMPONENT', 'Components6'],
    ['CLASS', 'Classes6'],
    ['POLYGON', 'Polygons6'],
    ['DIFFERENTIALPAIR', 'DifferentialPairs6'],
    ['ADVANCEDPLACEROPTIONS', 'Advanced Placer Options6'],
    ['DESIGNRULECHECKEROPTIONS', 'Design Rule Checker Options6'],
    ['PINSWAPOPTIONS', 'Pin Swap Options6']
])
// Newer files state every rule twice. The second form is the one that
// binary boards hold.
const RULE_KINDS = ['DXPRULE', 'RULE']
const ROW_NUMBERS = new Set(['RECORD', 'ID', 'INDEXFORSAVE', 'SELECTION'])
const LINKED_TABLES = [
    ['components', 'COMPONENT'],
    ['nets', 'NET'],
    ['polygons', 'POLYGON']
]
const COMPOUND_SOURCE = 'PCB data streams from the compound document.'
const TEXT_SOURCE = 'kinds of PCB records from the text format.'
const PARAMETER_OWNER = /^COMPONENT#(\d+)$/iu
// Objects whose own mask openings are stated in a separate storage.
const MASKED_KINDS = [
    ['TRACK', 'Track'],
    ['ARC', 'Arc'],
    ['FILL', 'Fill'],
    ['REGION', 'Region']
]

/**
 * Reads a board in the text format into the streams of a binary board, so
 * that both formats go through the same readers.
 */
export class AltiumPcbAsciiBoard {
    /**
     * Returns the streams of a text board.
     * @param {ArrayBuffer} buffer Document bytes.
     * @returns {Map<string, Uint8Array> | null} Streams by their names, or null when the bytes are no text board.
     */
    static streams(buffer) {
        if (PcbStreamExtractor.isCompoundDocument(buffer)) return null

        const text = AltiumByteText.read(new Uint8Array(buffer))
        if (!ANY_RECORD.test(text)) return null

        const groups = AltiumPcbAsciiBoard.#groups(text)
        const places = AltiumPcbAsciiBoard.#places(groups)
        const streams = new Map()
        AltiumPcbAsciiBoard.#addTables(streams, groups)
        AltiumPcbAsciiBoard.#addPrimitives(streams, groups, places)
        AltiumPcbAsciiBoard.#addMaskOpenings(streams, groups)
        AltiumPcbAsciiBoard.#addParameters(streams, groups, places)

        return streams.size ? streams : null
    }

    /**
     * Names the text format as the source where the shared reader names a
     * compound document.
     * @param {{ diagnostics?: { message?: string }[] }} document Native board document.
     * @returns {void}
     */
    static describeSource(document) {
        // The strings of a text board stand in its text records.
        for (const text of document.pcb?.texts || []) delete text.textSource
        for (const diagnostic of document.diagnostics || []) {
            diagnostic.message = String(diagnostic.message).replace(
                COMPOUND_SOURCE,
                TEXT_SOURCE
            )
        }
    }

    /**
     * Sorts the records of a file by their kinds.
     * @param {string} text File text with one character per byte.
     * @returns {(kind: string) => AltiumPcbAsciiRecord[]} Records of a kind in their order.
     */
    static #groups(text) {
        const groups = new Map()
        for (const raw of text.split(RECORD_START)) {
            const record = new AltiumPcbAsciiRecord(raw.replace(LINE_END, ''))
            const group = groups.get(record.kind)
            if (group) group.push(record)
            else groups.set(record.kind, [record])
        }

        return (kind) => groups.get(kind) || []
    }

    /**
     * Maps the numbers of parts, nets, and polygons to their places. A
     * record without a number is known by its place.
     * @param {(kind: string) => AltiumPcbAsciiRecord[]} groups Records by their kinds.
     * @returns {{ components: Map<number, number>, nets: Map<number, number>, polygons: Map<number, number>, pads: AltiumPcbAsciiRecord[] }} Places by numbers, and the pads in their order.
     */
    static #places(groups) {
        const places = Object.fromEntries(
            LINKED_TABLES.map(([name, kind]) => [
                name,
                new Map(
                    groups(kind).map((record, place) => [
                        record.number('ID', place),
                        place
                    ])
                )
            ])
        )

        return { ...places, pads: groups('PAD') }
    }

    /**
     * Adds the storages that hold records of fields.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {(kind: string) => AltiumPcbAsciiRecord[]} groups Records by their kinds.
     * @returns {void}
     */
    static #addTables(streams, groups) {
        AltiumPcbBinaryStreams.add(
            streams,
            'Board6',
            groups('BOARD').map((record) =>
                AltiumPcbBinaryStreams.fields(record.parts(() => true))
            )
        )
        for (const [kind, storage] of TABLES) {
            AltiumPcbAsciiBoard.#addTable(streams, storage, groups(kind))
        }
        AltiumPcbAsciiBoard.#addTable(
            streams,
            'Rules6',
            RULE_KINDS.map(groups).find((rules) => rules.length) || []
        )
        AltiumPcbAsciiBoard.#addTable(
            streams,
            'Dimensions6',
            groups('EMBEDDED')
                .filter((record) => record.has('DIMENSIONKIND'))
                .map((record) => record.inner())
        )
    }

    /**
     * Adds one storage of records of fields. Each record begins with its
     * selection, which marks the start of a record in such a storage.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {string} storage Storage name.
     * @param {AltiumPcbAsciiRecord[]} records Records in their order.
     * @returns {void}
     */
    static #addTable(streams, storage, records) {
        AltiumPcbBinaryStreams.add(
            streams,
            storage,
            records.map((record) =>
                AltiumPcbBinaryStreams.fields([
                    'SELECTION=' +
                        (record.flag('SELECTION') ? 'TRUE' : 'FALSE'),
                    // Binary boards state this for every record, text
                    // boards only where it is true.
                    ...(record.has('KEEPOUT') ? [] : ['KEEPOUT=FALSE']),
                    ...record.parts((name) => !ROW_NUMBERS.has(name))
                ])
            )
        )
    }

    /**
     * Adds the storages that hold drawn objects.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {(kind: string) => AltiumPcbAsciiRecord[]} groups Records by their kinds.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {void}
     */
    static #addPrimitives(streams, groups, places) {
        const add = (storage, records, write) =>
            AltiumPcbBinaryStreams.add(
                streams,
                storage,
                records
                    .map((record, index) => write(record, places, index))
                    .filter(Boolean)
            )
        const isBoardRegion = (record) =>
            record.text('OBJECTKIND').toUpperCase() === 'BOARDREGION'
        const regions = groups('REGION').filter(
            (record) => !isBoardRegion(record)
        )
        const texts = groups('TEXT')

        add('Tracks6', groups('TRACK'), AltiumPcbAsciiShapes.track)
        add('Arcs6', groups('ARC'), AltiumPcbAsciiShapes.arc)
        add('Vias6', groups('VIA'), AltiumPcbAsciiShapes.via)
        add('Fills6', groups('FILL'), AltiumPcbAsciiShapes.fill)
        add('Pads6', places.pads, AltiumPcbAsciiPads.pad)
        add('CustomShapes', places.pads, (record, _, index) =>
            AltiumPcbAsciiPads.customShape(record, index)
        )
        add('Texts6', texts, AltiumPcbAsciiTexts.text)
        add('WideStrings6', texts, (record, _, index) =>
            AltiumPcbAsciiTexts.wideString(record, index)
        )
        add('Regions6', regions, AltiumPcbAsciiRegions.region)
        add('ShapeBasedRegions6', regions, AltiumPcbAsciiRegions.shapeRegion)
        add(
            'BoardRegions',
            groups('REGION').filter(isBoardRegion),
            AltiumPcbAsciiRegions.boardRegion
        )
        add(
            'ShapeBasedComponentBodies6',
            groups('COMPONENTBODY'),
            AltiumPcbAsciiRegions.componentBody
        )
    }

    /**
     * Adds the mask openings that single objects state for themselves.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {(kind: string) => AltiumPcbAsciiRecord[]} groups Records by their kinds.
     * @returns {void}
     */
    static #addMaskOpenings(streams, groups) {
        const isStated = (name) => /^(?:SOLDER|PASTE)MASKEXPANSION/u.test(name)
        const hasMode = (record, name) =>
            record.has(name) && record.text(name).toUpperCase() !== 'NONE'
        const records = MASKED_KINDS.flatMap(([kind, name]) =>
            groups(kind).flatMap((record, index) =>
                // The shape of a pad opens its masks with the pad.
                !record.has('PADINDEX') &&
                (hasMode(record, 'SOLDERMASKEXPANSIONMODE') ||
                    hasMode(record, 'PASTEMASKEXPANSIONMODE'))
                    ? [
                          AltiumPcbBinaryStreams.fields([
                              'PRIMITIVEINDEX=' + index,
                              'PRIMITIVEOBJECTID=' + name,
                              'TYPE=Mask',
                              ...record.parts(isStated)
                          ])
                      ]
                    : []
            )
        )
        AltiumPcbBinaryStreams.add(
            streams,
            'ExtendedPrimitiveInformation',
            records
        )
    }

    /**
     * Adds the parameters of the parts, grouped by the part they belong to.
     * @param {Map<string, Uint8Array>} streams Streams of the board.
     * @param {(kind: string) => AltiumPcbAsciiRecord[]} groups Records by their kinds.
     * @param {{ components: Map<number, number> }} places Places of the parts by their numbers.
     * @returns {void}
     */
    static #addParameters(streams, groups, places) {
        const components = groups('COMPONENT')
        const parameters = new Map()
        for (const record of groups('PARAMITEM')) {
            const [, number] =
                PARAMETER_OWNER.exec(record.text('PRIMITIVEINDEX')) || []
            const place = places.components.get(Number(number))
            const id = components[place]?.text('UNIQUEID')
            if (!id) continue

            const list = parameters.get(place)
            if (list) list.push(record)
            else parameters.set(place, [record])
        }

        const records = [...parameters].flatMap(([place, list]) => [
            AltiumPcbBinaryStreams.fields([
                'PRIMITIVEID=' + components[place].text('UNIQUEID'),
                'ID=Component#' + place,
                'VARIANTGUID=',
                'COUNT=' + list.length
            ]),
            ...list.map((record) =>
                AltiumPcbBinaryStreams.fields(
                    record.parts(
                        (name) => name !== 'RECORD' && name !== 'PRIMITIVEINDEX'
                    )
                )
            )
        ])
        AltiumPcbBinaryStreams.add(streams, 'PrimitiveParameters', records)
    }
}

Object.freeze(AltiumPcbAsciiBoard.prototype)
Object.freeze(AltiumPcbAsciiBoard)
