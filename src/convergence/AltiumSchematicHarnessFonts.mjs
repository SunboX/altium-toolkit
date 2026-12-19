// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

// Field that names the font of a harness text, by the type of its record:
// the name of a harness entry and the harness type label.
const FONT_FIELDS = Object.freeze({ 216: 'TextFontID', 217: 'FontID' })

/**
 * Finds the fonts of the texts of harness connectors. A harness entry and a
 * harness type label of the read model keep their text and place only; the
 * record they were read from names their font in the font table of the sheet.
 */
export class AltiumSchematicHarnessFonts {
    /**
     * Maps the entries and the type labels of all harness connectors of one
     * schematic to the font their record names.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {Map<Record<string, any>, { size: number, family: string, bold: boolean, italic?: boolean }>} Font by harness entry or type label; a text whose record or font is unknown is left out.
     */
    static byText(schematic) {
        const fonts = schematic?.sheet?.fonts
        const rows = schematic?.ownership?.records
        const connectors = schematic?.harnesses?.connectors
        const fontByText = new Map()

        if (!fonts || !Array.isArray(rows) || !connectors?.length) {
            return fontByText
        }

        const fontIds = AltiumSchematicHarnessFonts.#fontIds(rows)

        for (const { entries, typeLabel } of connectors) {
            for (const text of [...(entries || []), typeLabel]) {
                const font = fonts[fontIds.get(text?.recordKey)]

                if (font) fontByText.set(text, font)
            }
        }

        return fontByText
    }

    /**
     * Reads the font identifier every harness text record stores.
     * @param {Record<string, any>[]} rows Ownership rows.
     * @returns {Map<string, string>} Font identifier by the key of the row.
     */
    static #fontIds(rows) {
        const fontIds = new Map()

        for (const row of rows) {
            const field =
                FONT_FIELDS[AltiumSchematicNativeOwnership.recordType(row)]

            if (row?.key && field) {
                fontIds.set(
                    row.key,
                    AltiumSchematicRecordFields.read(row.fields, field)
                )
            }
        }

        return fontIds
    }
}

Object.freeze(AltiumSchematicHarnessFonts.prototype)
Object.freeze(AltiumSchematicHarnessFonts)
