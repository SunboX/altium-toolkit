// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'
import { ParserUtils } from '../core/altium/ParserUtils.mjs'

const { parseNumericField } = ParserUtils
const DRAWING_ORDER_FIELD = 'IndexInSheet'

/**
 * Numbers the records that share one key namespace so every record has a
 * number of its own.
 *
 * A record carries up to two numbers: the drawing order it stores as
 * `IndexInSheet`, and its record index, which no other record of the document
 * shares. Three rules settle which of them identifies a record:
 *
 * - A record without a drawing order is identified by its record index. A
 *   negative `IndexInSheet` is not a drawing order.
 * - A drawing order identifies the first record of the namespace that carries
 *   it, in serialization order. A later record with the same drawing order is
 *   identified by its record index.
 * - A number identifies one record only. A record whose drawing order equals
 *   the record index that identifies another record is identified by its own
 *   record index instead.
 */
export class AltiumSchematicRowIdentity {
    /**
     * Reads the `IndexInSheet` value one ownership row stores, as the
     * historical parsers read it.
     * @param {Record<string, any> | undefined} row Ownership row.
     * @returns {number | null} Stored value, or null when the row stores none.
     */
    static storedOrder(row) {
        if (Number.isFinite(row?.indexInSheet)) return row.indexInSheet

        return parseNumericField(
            {
                [DRAWING_ORDER_FIELD]: AltiumSchematicRecordFields.read(
                    row?.fields,
                    DRAWING_ORDER_FIELD
                )
            },
            DRAWING_ORDER_FIELD
        )
    }

    /**
     * Reads the drawing order of one ownership row.
     * @param {Record<string, any> | undefined} row Ownership row.
     * @returns {number | null} Drawing order, or null when the row has none.
     */
    static drawingOrder(row) {
        const stored = AltiumSchematicRowIdentity.storedOrder(row)

        return stored !== null && stored >= 0 ? stored : null
    }

    /**
     * Resolves the number that identifies every record of one namespace.
     * @param {Record<string, any>[]} rows Ownership rows of the records of the namespace, in any order.
     * @returns {Map<number, number>} Identifying number by record index.
     */
    static numbers(rows) {
        const orders = new Map(
            rows.map((row) => [
                row.recordIndex,
                AltiumSchematicRowIdentity.drawingOrder(row)
            ])
        )
        const recordIndexes = [...orders.keys()].sort(
            (left, right) => left - right
        )
        // Record index of the first record by the drawing order it carries.
        const carriers = new Map()
        // Records that their record index identifies.
        const indexed = new Set()

        for (const recordIndex of recordIndexes) {
            const order = orders.get(recordIndex)

            if (order === null || carriers.has(order)) {
                indexed.add(recordIndex)
            } else {
                carriers.set(order, recordIndex)
            }
        }

        // A record that gives way is identified by its record index from
        // then on, and that number can be the drawing order of yet another
        // record. Records only ever give way, so the outcome does not depend
        // on the order in which they are visited.
        const pending = [...indexed]

        while (pending.length) {
            const carrier = carriers.get(pending.pop())

            if (carrier !== undefined && !indexed.has(carrier)) {
                indexed.add(carrier)
                pending.push(carrier)
            }
        }

        return new Map(
            recordIndexes.map((recordIndex) => [
                recordIndex,
                indexed.has(recordIndex) ? recordIndex : orders.get(recordIndex)
            ])
        )
    }
}

Object.freeze(AltiumSchematicRowIdentity.prototype)
Object.freeze(AltiumSchematicRowIdentity)
