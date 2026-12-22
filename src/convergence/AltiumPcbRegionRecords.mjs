// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbExtendedPrimitiveInformationParser } from '../core/altium/PcbExtendedPrimitiveInformationParser.mjs'
import { PcbUnionParser } from '../core/altium/PcbUnionParser.mjs'
import { AltiumPcbRegionRecord } from './AltiumPcbRegionRecord.mjs'

const STORAGES = [
    { name: 'Regions6', collection: 'regions', shapeBased: false },
    {
        name: 'ShapeBasedRegions6',
        collection: 'shapeBasedRegions',
        shapeBased: true
    },
    { name: 'BoardRegions', collection: 'boardRegions', shapeBased: false }
]

/**
 * Completes the regions of boards and footprints. The historical reader
 * misses the contour of some records. In a board it then gives up all
 * regions behind them, in a footprint it takes them for unknown records.
 */
export class AltiumPcbRegionRecords {
    /**
     * Completes the regions of a freshly extracted board. Storages whose
     * records the historical reader understands keep its rows.
     * @param {Map<string, Uint8Array>} streams Native PCB streams.
     * @param {Record<string, any>} extraction Decoded primitives and source records.
     * @returns {{ severity: 'warning', code: string, message: string }[]} Warnings for records that nobody can read.
     */
    static applyToBoard(streams, extraction) {
        const warnings = []
        for (const { name, collection, shapeBased } of STORAGES) {
            const { count, records } = AltiumPcbRegionRecord.split(
                streams.get(name + '/Header'),
                streams.get(name + '/Data')
            )
            let missing = count - records.length
            if (
                !records.every((record) =>
                    AltiumPcbRegionRecord.isPlain(record, shapeBased)
                )
            ) {
                const rows = records.map((record) =>
                    AltiumPcbRegionRecord.read(record, shapeBased)
                )
                missing += rows.filter((row) => !row).length
                AltiumPcbRegionRecords.#replace(
                    extraction,
                    { stream: name + '/Data', collection },
                    rows
                )
            }
            if (missing) {
                warnings.push({
                    severity: 'warning',
                    code: 'pcb.region.unreadable-record',
                    message: `Skipped ${missing} of ${count} region records in ${name}/Data that could not be read.`
                })
            }
        }

        return warnings
    }

    /**
     * Completes the regions of a freshly extracted footprint.
     * @param {Record<string, any>} footprint Decoded primitives and source records.
     * @returns {void}
     */
    static applyToFootprint(footprint) {
        const { rawRecords, primitiveOrder } = footprint
        let place = 0
        let index = 0
        for (const raw of rawRecords) {
            if (raw.family === 'regions') {
                const record = Uint8Array.from(atob(raw.rawBase64), (byte) =>
                    byte.charCodeAt(0)
                )
                const region = AltiumPcbRegionRecord.isPlain(record, false)
                    ? null
                    : AltiumPcbRegionRecord.read(record, false)
                if (region) {
                    footprint.regions.splice(index, raw.parsed ? 1 : 0, region)
                }
                if (region && !raw.parsed) {
                    raw.parsed = true
                    primitiveOrder.splice(place, 0, {
                        type: raw.type,
                        collection: raw.family,
                        index
                    })
                    footprint.unknownRecords = footprint.unknownRecords.filter(
                        ({ offset }) => offset !== raw.offset
                    )
                }
                if (raw.parsed) primitiveOrder[place].index = index++
            }
            // Every record that was read has one place in the order.
            if (raw.parsed) place += 1
        }
        footprint.primitiveCount = primitiveOrder.length
    }

    /**
     * Puts complete rows in place of those of the historical reader. Side
     * tables name a region by the place of its record, so they are applied
     * before the places of unreadable records are closed.
     * @param {Record<string, any>} extraction Decoded primitives and source records.
     * @param {{ stream: string, collection: string }} storage Data stream and collection of the rows.
     * @param {(Record<string, any> | null)[]} rows One row per record, null for an unreadable one.
     * @returns {void}
     */
    static #replace(extraction, { stream, collection }, rows) {
        const primitives = { [collection]: rows }
        PcbExtendedPrimitiveInformationParser.attachToPrimitives(
            primitives,
            extraction.extendedPrimitiveInformation
        )
        PcbUnionParser.attachToPrimitives(primitives, extraction.unions)

        const regions = rows.filter(Boolean)
        extraction.diagnostics.binaryPrimitiveCount +=
            regions.length - extraction.binaryPrimitives[collection].length
        extraction.binaryPrimitives[collection] = regions
        for (const raw of extraction.rawRecords) {
            // A stream that could not be cut into records is kept as one.
            if (raw.sourceStream === stream && raw.payloadByteLength !== null) {
                raw.parsed = Boolean(rows[raw.recordIndex])
            }
        }
    }
}

Object.freeze(AltiumPcbRegionRecords.prototype)
Object.freeze(AltiumPcbRegionRecords)
