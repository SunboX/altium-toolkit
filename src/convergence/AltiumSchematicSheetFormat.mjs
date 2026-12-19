// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { parseBoolean } = ParserUtils
const { read } = AltiumSchematicRecordFields
// Native record type of the sheet.
const SHEET_RECORD = '31'
// Orientation under which a sheet stands upright.
const PORTRAIT = 1
// Frame of the formats whose frame has not been measured: the margin of the
// smaller measured formats, and the zones the historical parser counts.
const UNMEASURED_FRAME = { marginWidth: 20, xZones: 4, yZones: 4 }
// The standard formats in the order of their stored numbers, lying on their
// long side. Lengths count schematic units of a hundredth of an inch. The
// frames of A4, A3 and A2 are measured on exported sheets.
const FORMATS = [
    { label: 'A4', width: 1150, height: 760 },
    {
        label: 'A3',
        width: 1550,
        height: 1110,
        frame: { marginWidth: 20, xZones: 8, yZones: 4 }
    },
    {
        label: 'A2',
        width: 2230,
        height: 1570,
        frame: { marginWidth: 30, xZones: 8, yZones: 4 }
    },
    { label: 'A1', width: 3150, height: 2230 },
    { label: 'A0', width: 4460, height: 3150 },
    { label: 'A', width: 950, height: 750 },
    { label: 'B', width: 1500, height: 950 },
    { label: 'C', width: 2000, height: 1500 },
    { label: 'D', width: 3200, height: 2000 },
    { label: 'E', width: 4200, height: 3200 },
    { label: 'Letter', width: 1100, height: 850 },
    { label: 'Legal', width: 1400, height: 850 },
    { label: 'Tabloid', width: 1700, height: 1100 },
    { label: 'OrCAD A', width: 990, height: 790 },
    { label: 'OrCAD B', width: 1540, height: 990 },
    { label: 'OrCAD C', width: 2060, height: 1560 },
    { label: 'OrCAD D', width: 3260, height: 2060 },
    { label: 'OrCAD E', width: 4280, height: 3280 }
]

/**
 * Knows the sheet a schematic stands on when it uses a standard format. The
 * sheet record names the format by a number and always stores a custom size
 * as well, which counts only for a sheet that asks for it.
 */
export class AltiumSchematicSheetFormat {
    /**
     * Returns the standard format a schematic names in its sheet record.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {{ paperSize: string, width: number, height: number, marginWidth: number, xZones: number, yZones: number } | null} Format, or null for a custom sheet, an unknown format and a schematic without a sheet record.
     */
    static ofSchematic(schematic) {
        const records = schematic?.ownership?.records
        const record = Array.isArray(records)
            ? records.find(AltiumSchematicSheetFormat.isSheetRecord)
            : undefined

        return record
            ? AltiumSchematicSheetFormat.ofFields(record.fields)
            : null
    }

    /**
     * Returns the standard format that the fields of a sheet record name.
     * @param {Record<string, string | string[]> | undefined} fields Fields of the sheet record under any spelling.
     * @returns {{ paperSize: string, width: number, height: number, marginWidth: number, xZones: number, yZones: number } | null} Format in the stored orientation, or null for a custom sheet, an unknown format and a record without fields.
     */
    static ofFields(fields) {
        if (!fields || parseBoolean(read(fields, 'UseCustomSheet'))) return null

        // A record leaves out every number that is zero.
        const format = FORMATS[Number(read(fields, 'SheetStyle') || 0)]
        if (!format) return null

        const { marginWidth, xZones, yZones } = format.frame || UNMEASURED_FRAME

        return Number(read(fields, 'WorkspaceOrientation') || 0) === PORTRAIT
            ? {
                  paperSize: format.label,
                  width: format.height,
                  height: format.width,
                  marginWidth,
                  xZones: yZones,
                  yZones: xZones
              }
            : {
                  paperSize: format.label,
                  width: format.width,
                  height: format.height,
                  marginWidth,
                  xZones,
                  yZones
              }
    }

    /**
     * Tells whether an ownership row is the sheet record.
     * @param {{ recordType?: string | number, fields?: Record<string, string | string[]> } | undefined} record Ownership row or parsed record.
     * @returns {boolean} Whether the row describes the sheet.
     */
    static isSheetRecord(record) {
        return (
            String(record?.recordType || read(record?.fields, 'RECORD')) ===
            SHEET_RECORD
        )
    }
}

Object.freeze(AltiumSchematicSheetFormat.prototype)
Object.freeze(AltiumSchematicSheetFormat)
