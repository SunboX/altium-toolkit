// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicOwnershipGraphParser } from '../core/altium/SchematicOwnershipGraphParser.mjs'
import { AltiumRecordFieldView } from './AltiumRecordFieldView.mjs'

const { getField, parseNumericField } = ParserUtils

/**
 * Lists the records of a schematic in the ownership sidecar, one row for each
 * with its identity and its fields as they are stored. A row stands under its
 * record index and its index in the sheet as well. The links between the rows
 * are left open here: the ownership stage resolves them from the rows.
 */
export class AltiumSchematicOwnershipRows {
    /**
     * Builds the sidecar without its links.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @returns {Record<string, any>}
     */
    static of(records) {
        const rows = records.map((record) =>
            AltiumSchematicOwnershipRows.#row(record)
        )
        const recordsByRecordIndex = {}
        const recordsByIndexInSheet = {}

        for (const row of rows) {
            recordsByRecordIndex[row.recordIndex] = row
            if (Number.isInteger(row.indexInSheet)) {
                recordsByIndexInSheet[row.indexInSheet] = row
            }
        }

        return {
            schema: SchematicOwnershipGraphParser.SCHEMA_ID,
            records: rows,
            hierarchy: [],
            recordsByRecordIndex,
            recordsByIndexInSheet,
            childrenByParentKey: {},
            parentsByChildKey: {}
        }
    }

    /**
     * Builds the row of one record. It omits what the record does not store.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }} record Record.
     * @returns {Record<string, any>}
     */
    static #row({ fields, recordIndex }) {
        const row = { key: 'schematic-record-' + recordIndex, recordIndex }
        const recordType = getField(fields, 'RECORD')
        const indexInSheet = parseNumericField(fields, 'IndexInSheet')
        const ownerIndex = getField(fields, 'OwnerIndex')
        const uniqueId =
            getField(fields, 'UniqueID') || getField(fields, 'UniqueId')
        const name = getField(fields, 'Name')
        const text = getField(fields, 'Text')

        if (recordType) row.recordType = recordType
        if (indexInSheet !== null) row.indexInSheet = indexInSheet
        if (ownerIndex) row.ownerIndex = ownerIndex
        if (uniqueId) row.uniqueId = uniqueId
        if (name) row.name = name
        if (text) row.text = text
        row.fields = AltiumSchematicOwnershipRows.#copied(fields)

        return row
    }

    /**
     * Copies the fields of a record, so that no reader of the model shares
     * them with the parser.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {Record<string, string | string[]>}
     */
    static #copied(fields) {
        const copy = { ...AltiumRecordFieldView.stored(fields) }

        for (const name in copy) {
            if (Array.isArray(copy[name])) copy[name] = [...copy[name]]
        }

        return copy
    }
}

Object.freeze(AltiumSchematicOwnershipRows.prototype)
Object.freeze(AltiumSchematicOwnershipRows)
