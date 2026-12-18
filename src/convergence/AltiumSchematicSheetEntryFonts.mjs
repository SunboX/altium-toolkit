// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { getField, parseNumericField } = ParserUtils
const SHEET_ENTRY_RECORD = '16'

/**
 * Finds the font of the name of every sheet entry. A sheet entry of the
 * native model keeps its geometry and colours only; the record it was read
 * from names the font of its name in the font table of the sheet.
 */
export class AltiumSchematicSheetEntryFonts {
    /**
     * Maps the sheet entries of one schematic to the font their record
     * names. A sheet entry carries the owner index, the name and the
     * drawing order of its record, so these three pair it with that record;
     * entries that share all three pair in serialization order.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {Map<Record<string, any>, { size: number, family: string, bold: boolean, italic?: boolean }>} Font by sheet entry; an entry whose record or font is unknown is left out.
     */
    static byEntry(schematic) {
        const fonts = schematic?.sheet?.fonts
        const records = schematic?.ownership?.records
        const sheetEntries = schematic?.sheetEntries
        const fontByEntry = new Map()

        if (
            !fonts ||
            !Array.isArray(records) ||
            !Array.isArray(sheetEntries) ||
            !sheetEntries.length
        ) {
            return fontByEntry
        }

        const fontIds = AltiumSchematicSheetEntryFonts.#fontIds(records)

        for (const sheetEntry of sheetEntries) {
            // Every entry takes one record, also when that record names no
            // known font, so the entries behind it keep their own record.
            const fontId = fontIds
                .get(
                    AltiumSchematicSheetEntryFonts.#signature(
                        sheetEntry?.ownerIndex,
                        sheetEntry?.name,
                        sheetEntry?.renderOrder
                    )
                )
                ?.shift()
            const font = fontId ? fonts[fontId] : undefined

            if (font) fontByEntry.set(sheetEntry, font)
        }

        return fontByEntry
    }

    /**
     * Queues the font identifiers of all sheet entry records under the
     * identity a sheet entry of the model keeps of its record.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Map<string, string[]>} Font identifiers by record identity.
     */
    static #fontIds(records) {
        const fontIds = new Map()

        for (const record of records) {
            if (
                AltiumSchematicNativeOwnership.recordType(record) !==
                SHEET_ENTRY_RECORD
            ) {
                continue
            }

            // Native field names are not case sensitive, so the row is read
            // the way the historical sheet parser reads its record.
            const fields = AltiumSchematicRecordFields.view(record.fields)
            const signature = AltiumSchematicSheetEntryFonts.#signature(
                record.ownerIndex ?? getField(fields, 'OwnerIndex'),
                getField(fields, 'Name'),
                parseNumericField(fields, 'IndexInSheet') ?? record.recordIndex
            )

            if (!fontIds.has(signature)) fontIds.set(signature, [])
            fontIds.get(signature).push(getField(fields, 'TextFontID'))
        }

        return fontIds
    }

    /**
     * Builds the identity a sheet entry and its record have in common.
     * @param {string | number | undefined} ownerIndex Stored owner index.
     * @param {string | undefined} name Entry name.
     * @param {number | undefined} renderOrder Drawing order of the record.
     * @returns {string}
     */
    static #signature(ownerIndex, name, renderOrder) {
        return JSON.stringify([
            String(ownerIndex ?? ''),
            String(name ?? ''),
            Number(renderOrder)
        ])
    }
}

Object.freeze(AltiumSchematicSheetEntryFonts.prototype)
Object.freeze(AltiumSchematicSheetEntryFonts)
