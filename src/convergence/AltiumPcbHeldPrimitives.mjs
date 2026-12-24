// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserDiagnosticNormalizer } from '../core/altium/ParserDiagnosticNormalizer.mjs'
import { PcbComponentPrimitiveIndexer } from '../core/altium/PcbComponentPrimitiveIndexer.mjs'
import { PcbCustomPadShapeParser } from '../core/altium/PcbCustomPadShapeParser.mjs'
import { PcbGeometryFlipper } from '../core/altium/PcbGeometryFlipper.mjs'
import { PcbPickPlacePositionResolver } from '../core/altium/PcbPickPlacePositionResolver.mjs'
import { PcbStatisticsBuilder } from '../core/altium/PcbStatisticsBuilder.mjs'

const KINDS = Object.freeze([
    'fills',
    'tracks',
    'arcs',
    'vias',
    'pads',
    'regions',
    'shapeBasedRegions'
])

const COUNT_MESSAGE = /^Decoded \d+ tracks, /u

/**
 * Keeps the primitives of a board away from the historical parser, which
 * writes its reports about every single one of them: routes, reviews, masks,
 * owners. Viewers get a board without these reports and without the source
 * records, so nobody would read them. The primitives follow when the parser is
 * done, with all that it would have done to them.
 */
export class AltiumPcbHeldPrimitives {
    /** @type {Record<string, object[]>} */
    #lists

    /** @type {Record<string, any>} */
    #extraction

    /**
     * Takes the primitives out of an extraction.
     * @param {Record<string, any>} extraction Extraction of a board, which stays as it is.
     * @param {{ hasOutline: boolean }} options Whether the board states its outline. The parser searches one in the tracks otherwise, so these stay.
     */
    constructor(extraction, { hasOutline }) {
        const { binaryPrimitives } = extraction
        const held = KINDS.filter((kind) => hasOutline || kind !== 'tracks')
        this.#lists = Object.fromEntries(
            held.map((kind) => [kind, binaryPrimitives[kind] || []])
        )
        this.#extraction = {
            ...extraction,
            rawRecords: [],
            binaryPrimitives: {
                ...binaryPrimitives,
                ...Object.fromEntries(held.map((kind) => [kind, []]))
            }
        }
    }

    /**
     * Extraction for the historical parser.
     * @returns {Record<string, any>}
     */
    get extraction() {
        return this.#extraction
    }

    /**
     * Gives the parsed board its primitives.
     * @param {Record<string, any>} document Native document of the extraction without them.
     * @returns {void}
     */
    restore(document) {
        const { pcb, summary } = document
        this.#nameNets(pcb.nets)
        const { boardOutline } = pcb
        const flipped = PcbGeometryFlipper.flipGeometryVertically({
            ...this.#lists,
            boardOutline
        })
        for (const kind of Object.keys(this.#lists)) pcb[kind] = flipped[kind]
        PcbCustomPadShapeParser.attachToPads(pcb.pads, pcb.customPadShapes, pcb)

        pcb.componentPrimitiveGroups = PcbComponentPrimitiveIndexer.buildGroups(
            pcb.components,
            pcb,
            pcb.componentBodies
        )
        pcb.pickPlace = AltiumPcbHeldPrimitives.#pickPlace(pcb)
        document.pnp = pcb.pickPlace
        pcb.statistics = PcbStatisticsBuilder.build(pcb)

        summary.trackCount = pcb.tracks.length
        summary.arcCount = pcb.arcs.length
        summary.viaCount = pcb.vias.length
        AltiumPcbHeldPrimitives.#count(document)
    }

    /**
     * States the nets of the primitives by their names.
     * @param {{ netIndex: number, name: string }[]} nets Nets of the board.
     * @returns {void}
     */
    #nameNets(nets) {
        const names = new Map(
            nets
                .filter(
                    ({ netIndex, name }) => Number.isInteger(netIndex) && name
                )
                .map(({ netIndex, name }) => [netIndex, name])
        )
        for (const rows of Object.values(this.#lists)) {
            for (const row of rows) {
                const name = names.get(Number(row.netIndex))
                if (name) row.netName = name
            }
        }
    }

    /**
     * Places the parts by their pads. The parser placed them by their origins,
     * and turned them as the board states it, before the board was flipped.
     * @param {Record<string, any>} pcb Native board with its pads.
     * @returns {Record<string, any>}
     */
    static #pickPlace(pcb) {
        return PcbPickPlacePositionResolver.buildModel(
            pcb.components,
            pcb.componentPrimitiveGroups,
            {
                sourceComponents: pcb.components.map(
                    ({ componentIndex }, index) => ({
                        componentIndex,
                        rotation: pcb.pickPlace.entries[index].rotation
                    })
                )
            }
        )
    }

    /**
     * Corrects the message that counts the primitives.
     * @param {Record<string, any>} document Native document with its primitives.
     * @returns {void}
     */
    static #count({ diagnostics, pcb }) {
        const place = diagnostics.findIndex(({ message }) =>
            COUNT_MESSAGE.test(message)
        )
        if (place < 0) return

        const counts = {
            severity: 'info',
            message:
                `Decoded ${pcb.tracks.length} tracks, ` +
                `${pcb.arcs.length} arcs, ${pcb.vias.length} vias, ` +
                `${pcb.pads.length} pads, ${pcb.texts.length} texts, and ` +
                `${pcb.regions.length} regions, ` +
                `${pcb.shapeBasedRegions.length} shape-based regions, and ` +
                `${pcb.fills.length} fills, and ` +
                `${pcb.polygons.length} polygons.`
        }
        // The code of a message follows from its words.
        const [row] = ParserDiagnosticNormalizer.normalizeMany([counts])
        diagnostics[place] = row
    }
}

Object.freeze(AltiumPcbHeldPrimitives.prototype)
Object.freeze(AltiumPcbHeldPrimitives)
