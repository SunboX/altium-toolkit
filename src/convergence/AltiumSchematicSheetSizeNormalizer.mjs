// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicSheetFormat } from './AltiumSchematicSheetFormat.mjs'

/**
 * Gives a schematic the sheet that its sheet record describes, a standard
 * format or a custom size. The historical parser estimates the size from the
 * stored custom size and from the extent of the content, and the renderer
 * then scales the content to the estimate or leaves out what lies beyond it.
 * The record decides instead, so content and frame keep the places they have
 * in the document.
 */
export class AltiumSchematicSheetSizeNormalizer {
    /**
     * Normalizes the sheet of one native document.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or a view with the sheet of its record.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const sheet = AltiumSchematicSheetSizeNormalizer.sheet(schematic)

        return sheet === schematic?.sheet
            ? documentModel
            : { ...documentModel, schematic: { ...schematic, sheet } }
    }

    /**
     * Returns the sheet metadata of one schematic. Equal rendered and source
     * lengths and the name of the paper tell the renderer to draw the sheet
     * as it is.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {Record<string, any> | undefined} Original sheet, or a copy in the size the record describes.
     */
    static sheet(schematic) {
        const sheet = schematic?.sheet
        const format = sheet
            ? AltiumSchematicSheetFormat.ofSchematic(schematic)
            : null
        if (!format) return sheet

        const normalized = {
            ...format,
            sourceWidth: format.width,
            sourceHeight: format.height
        }

        return Object.entries(normalized).every(
            ([name, value]) => sheet[name] === value
        )
            ? sheet
            : { ...sheet, ...normalized }
    }
}

Object.freeze(AltiumSchematicSheetSizeNormalizer.prototype)
Object.freeze(AltiumSchematicSheetSizeNormalizer)
