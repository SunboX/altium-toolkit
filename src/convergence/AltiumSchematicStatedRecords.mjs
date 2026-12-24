// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumRecordFieldView } from './AltiumRecordFieldView.mjs'
import { AltiumSchematicFractionCompanions } from './AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicSheetFormat } from './AltiumSchematicSheetFormat.mjs'

// What a sheet record says about the size and the frame of its sheet. The
// fields that name a format or ask for the custom size are used up once the
// size is stated, and the frame is read from the record of the document.
const SIZE_FIELDS = new Set([
    'sheetstyle',
    'workspaceorientation',
    'usecustomsheet',
    'customx',
    'customx_frac',
    'customy',
    'customy_frac',
    'customxzones',
    'customyzones',
    'custommarginwidth'
])

/**
 * Gives the records of a schematic the fields that the functions of the
 * historical parser read rightly. Those take the whole field of most numbers
 * only and miss the decimals that a record keeps in a field of their own.
 * They take every sheet for a custom one, and a custom sheet for the paper
 * its template is named after, and they need the size while they read: free
 * lines beyond the sheet are dropped, and texts in the lower right corner
 * count as the title block. So every number stands in one field here, and
 * the sheet record states the size of its sheet, and nothing else about it,
 * where they look for it.
 */
export class AltiumSchematicStatedRecords {
    /**
     * Returns the records with these fields. A record that needs no change
     * is returned as it is, and no record changes in place.
     * @template {{ fields: Record<string, string | string[]> }} T
     * @param {T[]} records Records in file order, as they are stored.
     * @returns {T[]}
     */
    static of(records) {
        const sheet = records.findIndex(
            AltiumSchematicSheetFormat.isSheetRecord
        )

        return records.map((record, index) => {
            const stored = AltiumRecordFieldView.stored(record.fields)
            const joined = AltiumSchematicFractionCompanions.merge(stored)
            const fields =
                (index === sheet &&
                    AltiumSchematicStatedRecords.sheetFields(joined)) ||
                joined

            return fields === stored
                ? record
                : { ...record, fields: AltiumRecordFieldView.of(fields) }
        })
    }

    /**
     * Gives the fields of a sheet record that states its size: those of the
     * document without the fields that name a format or ask for the custom
     * size, followed by the size.
     * @param {Record<string, string | string[]>} fields Fields of the sheet record in the document.
     * @returns {Record<string, string | string[]> | null} Fields, or null when the record describes no sheet.
     */
    static sheetFields(fields) {
        const format = AltiumSchematicSheetFormat.ofFields(fields)
        if (!format) return null

        return {
            ...Object.fromEntries(
                Object.entries(fields).filter(
                    ([name]) => !SIZE_FIELDS.has(name.toLowerCase())
                )
            ),
            CustomX: String(format.width),
            CustomY: String(format.height)
        }
    }
}

Object.freeze(AltiumSchematicStatedRecords.prototype)
Object.freeze(AltiumSchematicStatedRecords)
