// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'

const { getField, parseBoolean } = ParserUtils
const PRIMARY_STREAM = 'FileHeader'

/**
 * Resolves native schematic `OwnerIndex` values to their owner records.
 *
 * Altium numbers schematic objects in serialization order. A stream header is
 * not an object, so the record that follows the first header is object zero,
 * and the numbering continues through the auxiliary streams that follow the
 * primary stream. An owned record stores the number of the object that owns
 * it, and an owner is always serialized before the records it owns.
 */
export class AltiumSchematicOwnerIndexResolver {
    /**
     * Resolves the owner of every record in one record sequence.
     * @param {{ ownerIndex?: string, fields?: Record<string, string | string[]> }[]} records Ownership rows in serialization order.
     * @param {number[][]} [unreadableFrames] Per stream, in serialization order, the frame positions that hold no readable record.
     * @returns {number[]} Array position of each record's owner, or -1 when its owner index addresses no earlier object.
     */
    static resolveOwnerPositions(records, unreadableFrames = []) {
        const rows = AltiumSchematicOwnerIndexResolver.#rows(
            records || [],
            unreadableFrames || []
        )
        const documentObjects = new Map()
        const streamObjects = new Map()

        for (const row of rows) {
            if (row.isHeader) continue

            if (!streamObjects.has(row.stream)) {
                streamObjects.set(row.stream, new Map())
            }

            documentObjects.set(row.documentObject, row.position)
            streamObjects.get(row.stream).set(row.streamObject, row.position)
        }

        return rows.map((row) => {
            if (row.ownerNumber === null) return -1

            const owner = (
                row.ownerInOwnStream
                    ? streamObjects.get(row.stream)
                    : documentObjects
            )?.get(row.ownerNumber)

            // An owner is serialized before the records it owns, so a number
            // that addresses the record itself or a later record is not a
            // native owner reference.
            return owner !== undefined && owner < row.position ? owner : -1
        })
    }

    /**
     * Resolves the owner of every ownership row of one native schematic
     * model, keeping the object numbers of the frames that the historical
     * parser preserved as opaque frames instead of records.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {number[]} Array position of each row's owner, or -1 when its owner index addresses no earlier object.
     */
    static resolveSchematicOwnerPositions(schematic) {
        return AltiumSchematicOwnerIndexResolver.resolveOwnerPositions(
            schematic?.ownership?.records,
            AltiumSchematicOwnerIndexResolver.#unreadableFrames(schematic)
        )
    }

    /**
     * Collects, per stream in serialization order, the frame positions that
     * the historical parser preserved as opaque frames instead of records.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {number[][]} Unreadable frame positions per stream.
     */
    static #unreadableFrames(schematic) {
        const opaqueRecords = Array.isArray(schematic?.opaqueRecords)
            ? schematic.opaqueRecords
            : []
        if (!opaqueRecords.length) return []

        // The stream inventory lists the auxiliary record streams in the
        // order in which their records follow the primary stream.
        const streamNames = [
            PRIMARY_STREAM,
            ...(Array.isArray(schematic.nativeStreams?.streams)
                ? schematic.nativeStreams.streams
                : []
            )
                .filter(
                    (row) => row?.known && row.sourceStream !== PRIMARY_STREAM
                )
                .map((row) => String(row.sourceStream))
        ]

        return streamNames.map((streamName) =>
            opaqueRecords
                .filter((frame) => frame?.sourceStream === streamName)
                .map((frame) => frame.recordIndex)
        )
    }

    /**
     * Numbers the objects of one record sequence. Every frame of a stream is
     * one object except the stream header, so frames without a readable
     * record keep their number.
     * @param {{ ownerIndex?: string, fields?: Record<string, string | string[]> }[]} records Ownership rows in serialization order.
     * @param {number[][]} unreadableFrames Unreadable frame positions per stream.
     * @returns {{ position: number, stream: number, isHeader: boolean, documentObject: number, streamObject: number, ownerNumber: number | null, ownerInOwnStream: boolean }[]}
     */
    static #rows(records, unreadableFrames) {
        const rows = []
        let stream = 0
        let unreadable = AltiumSchematicOwnerIndexResolver.#framePositions(
            unreadableFrames[stream]
        )
        let framePosition = 0
        let documentObject = 0
        let streamObject = 0

        for (const [position, record] of records.entries()) {
            const isHeader = AltiumSchematicOwnerIndexResolver.#isStreamHeader(
                record?.fields
            )

            // Every stream opens with its header, so a header after the first
            // record starts the next stream.
            if (isHeader && position > 0) {
                documentObject += [...unreadable].filter(
                    (unreadablePosition) => unreadablePosition >= framePosition
                ).length
                stream += 1
                unreadable = AltiumSchematicOwnerIndexResolver.#framePositions(
                    unreadableFrames[stream]
                )
                framePosition = 0
                streamObject = 0
            }

            while (unreadable.has(framePosition)) {
                framePosition += 1
                documentObject += 1
                streamObject += 1
            }

            rows.push({
                position,
                stream,
                isHeader,
                documentObject,
                streamObject,
                ownerNumber:
                    AltiumSchematicOwnerIndexResolver.#ownerNumber(record),
                // Altium flags owner numbers that count the objects of the
                // record's own auxiliary stream instead of the whole document.
                ownerInOwnStream: parseBoolean(
                    getField(record?.fields, 'OwnerIndexAdditionalList')
                )
            })

            framePosition += 1
            if (!isHeader) {
                documentObject += 1
                streamObject += 1
            }
        }

        return rows
    }

    /**
     * Collects the valid frame positions of one stream.
     * @param {number[] | undefined} positions Candidate frame positions.
     * @returns {Set<number>}
     */
    static #framePositions(positions) {
        return new Set(
            (Array.isArray(positions) ? positions : []).filter(
                (position) => Number.isInteger(position) && position >= 0
            )
        )
    }

    /**
     * Returns true for a stream header, which precedes the numbered objects.
     * @param {Record<string, string | string[]> | undefined} fields Record fields.
     * @returns {boolean}
     */
    static #isStreamHeader(fields) {
        return (
            Boolean(getField(fields, 'HEADER')) && !getField(fields, 'RECORD')
        )
    }

    /**
     * Parses the explicit owner object number of one record.
     * @param {{ ownerIndex?: string, fields?: Record<string, string | string[]> } | undefined} record Ownership row.
     * @returns {number | null}
     */
    static #ownerNumber(record) {
        const raw = String(
            record?.ownerIndex ?? getField(record?.fields, 'OwnerIndex')
        ).trim()

        if (!/^\d+$/.test(raw)) {
            return null
        }

        const ownerNumber = Number(raw)

        return Number.isSafeInteger(ownerNumber) ? ownerNumber : null
    }
}

Object.freeze(AltiumSchematicOwnerIndexResolver.prototype)
Object.freeze(AltiumSchematicOwnerIndexResolver)
