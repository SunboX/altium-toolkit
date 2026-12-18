// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicSheetParser } from '../core/altium/SchematicSheetParser.mjs'

const SHEET_SYMBOL_RECORD = '15'
const SHEET_NAME_RECORD = '32'
const SHEET_FILE_NAME_RECORD = '33'

/**
 * Names the sheet symbols of natively numbered schematics without changing
 * the preserved historical parser.
 */
export class AltiumSchematicSheetSymbolNormalizer {
    /**
     * Returns a structurally shared schematic view whose sheet symbols carry
     * their name and the file name of their child sheet. Native streams
     * store both as records that the sheet symbol owns, so a symbol takes
     * them from the records that address it as a native object number
     * unless it carries a name or file name of its own. The texts of these
     * records stay in the model as the labels that are drawn. A document in
     * which such a record does not address an earlier sheet symbol keeps the
     * historical sheet symbols.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const positions = AltiumSchematicSheetSymbolNormalizer.recordPositions(
            schematic,
            ownership
        )

        if (!positions) return schematic

        const sheetSymbols = schematic.sheetSymbols
        const named = sheetSymbols.map((sheetSymbol, index) =>
            AltiumSchematicSheetSymbolNormalizer.#named(
                sheetSymbol,
                ownership,
                positions[index]
            )
        )

        return named.some(
            (sheetSymbol, index) => sheetSymbol !== sheetSymbols[index]
        )
            ? { ...schematic, sheetSymbols: named }
            : schematic
    }

    /**
     * Finds the record of every sheet symbol of the model. The model lists
     * the sheet symbols that the historical parser accepts, in serialization
     * order, so their records pair with them one to one.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {number[] | null} Array position of the record of every sheet symbol, or null when a name or file name record does not address an earlier sheet symbol or the records do not pair with the model.
     */
    static recordPositions(schematic, ownership) {
        const sheetSymbols = schematic.sheetSymbols

        if (
            !Array.isArray(sheetSymbols) ||
            !ownership.ownsNatively(SHEET_NAME_RECORD, SHEET_FILE_NAME_RECORD)
        ) {
            return null
        }

        const positions = ownership
            .positionsOf(SHEET_SYMBOL_RECORD)
            .filter(
                (position) =>
                    SchematicSheetParser.parse([ownership.record(position)])
                        .sheetSymbols.length
            )

        return positions.length === sheetSymbols.length ? positions : null
    }

    /**
     * Completes one sheet symbol with the name and file name it owns.
     * @param {Record<string, any>} sheetSymbol Sheet symbol of the model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the sheet symbol row.
     * @returns {Record<string, any>} Original symbol or a named view.
     */
    static #named(sheetSymbol, ownership, position) {
        const name =
            sheetSymbol.name ||
            AltiumSchematicSheetSymbolNormalizer.#ownedText(
                ownership,
                position,
                SHEET_NAME_RECORD
            )
        const fileName =
            sheetSymbol.fileName ||
            AltiumSchematicSheetSymbolNormalizer.#ownedText(
                ownership,
                position,
                SHEET_FILE_NAME_RECORD
            )

        if (name === sheetSymbol.name && fileName === sheetSymbol.fileName) {
            return sheetSymbol
        }

        // The historical parser lists the name and the file name of a sheet
        // symbol behind its geometry.
        const {
            x,
            y,
            width,
            height,
            name: ownName,
            fileName: ownFileName,
            ...rest
        } = sheetSymbol

        return {
            x,
            y,
            width,
            height,
            ...(name ? { name } : {}),
            ...(fileName ? { fileName } : {}),
            ...rest
        }
    }

    /**
     * Reads the first text among the records of one type that a sheet symbol
     * owns.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the sheet symbol row.
     * @param {string} recordType Record type of the owned text records.
     * @returns {string | undefined} Text, or undefined when the symbol owns none.
     */
    static #ownedText(ownership, position, recordType) {
        for (const child of ownership.childrenOf(position, recordType)) {
            const text = ParserUtils.getDisplayText(
                ownership.record(child).fields
            )

            if (text) return text
        }

        return undefined
    }
}

Object.freeze(AltiumSchematicSheetSymbolNormalizer.prototype)
Object.freeze(AltiumSchematicSheetSymbolNormalizer)
