// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicSheetSymbolNormalizer } from './AltiumSchematicSheetSymbolNormalizer.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const SHEET_SYMBOL_ROW = 'schematic_sheet_symbol'
const SHEET_NAME_RECORD = '32'
const SHEET_FILE_NAME_RECORD = '33'
const LABEL_RECORDS = Object.freeze([SHEET_NAME_RECORD, SHEET_FILE_NAME_RECORD])
// Owner position of an owner index that the records of one type store for
// more than one owner.
const AMBIGUOUS_OWNER = -1

/**
 * Tells the shared renderer which sheet symbols present their label
 * themselves, so it does not generate a second one.
 */
export class AltiumSchematicSheetSymbolLabelProjection {
    /**
     * Marks the canonical sheet symbols whose label the document presents
     * itself. The shared renderer generates a centered label from the name
     * of a sheet symbol, which is the file name of the child sheet where the
     * symbol has no name. A native document stores both as records the sheet
     * symbol owns: drawn, such a record is a text of the model at its
     * authored position, and hidden, the source shows no label at all. Both
     * leave nothing to generate, so the row carries `show_label: false`.
     * A sheet symbol that owns no such record, or that belongs to a document
     * whose owner indexes are not native object numbers, keeps the generated
     * label.
     * @param {object[]} model Canonical rows.
     * @param {Record<string, any> | undefined} schematic Native schematic.
     * @param {string} idScope Document id scope.
     * @returns {object[]} Original rows, or rows with marked sheet symbols.
     */
    static project(model, schematic, idScope) {
        const presented = AltiumSchematicSheetSymbolLabelProjection.#presented(
            schematic,
            idScope
        )

        if (!presented.size) return model

        return model.map((element) =>
            element?.type === SHEET_SYMBOL_ROW &&
            presented.has(element.schematic_sheet_symbol_id)
                ? { ...element, show_label: false }
                : element
        )
    }

    /**
     * Collects the canonical ids of the sheet symbols that present their
     * label. Sheet symbols that share one canonical id cannot be told apart
     * in the canonical model, so their id only counts when all of them
     * present their label.
     * @param {Record<string, any> | undefined} schematic Native schematic.
     * @param {string} idScope Document id scope.
     * @returns {Set<string>} Canonical sheet symbol ids.
     */
    static #presented(schematic, idScope) {
        const sheetSymbols = Primitives.array(schematic?.sheetSymbols)
        const ownership = sheetSymbols.length
            ? AltiumSchematicNativeOwnership.of(schematic)
            : null
        const positions = ownership
            ? AltiumSchematicSheetSymbolNormalizer.recordPositions(
                  schematic,
                  ownership
              )
            : null
        const presented = new Set()

        if (!positions) return presented

        const drawn = AltiumSchematicSheetSymbolLabelProjection.#drawnOwners(
            schematic,
            ownership
        )
        const votes = new Map()

        for (const [index, sheetSymbol] of sheetSymbols.entries()) {
            const id = AltiumSchematicSheetSymbolLabelProjection.#id(
                sheetSymbol,
                index,
                idScope
            )

            votes.set(
                id,
                votes.get(id) !== false &&
                    AltiumSchematicSheetSymbolLabelProjection.#presentsLabel(
                        sheetSymbol,
                        ownership,
                        positions[index],
                        drawn
                    )
            )
        }

        for (const [id, presents] of votes) {
            if (presents) presented.add(id)
        }

        return presented
    }

    /**
     * Returns true when the document presents the label of one sheet symbol.
     * The label is the name of the symbol, or the file name of its child
     * sheet where it has no name, so the records of that one kind decide: a
     * drawn or a hidden one presents the label. A symbol without either has
     * only a stand-in name that no record presents.
     * @param {Record<string, any>} sheetSymbol Sheet symbol of the model.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the sheet symbol record.
     * @param {Map<string, Set<number>>} drawn Per record type, the sheet symbol records with a drawn text.
     * @returns {boolean}
     */
    static #presentsLabel(sheetSymbol, ownership, position, drawn) {
        if (
            !Primitives.string(sheetSymbol?.name || sheetSymbol?.fileName, '')
        ) {
            return false
        }

        const recordType = sheetSymbol.name
            ? SHEET_NAME_RECORD
            : SHEET_FILE_NAME_RECORD

        return (
            drawn.get(recordType).has(position) ||
            ownership
                .childrenOf(position, recordType)
                .some((child) =>
                    ParserUtils.parseBoolean(
                        ownership.record(child).fields.IsHidden
                    )
                )
        )
    }

    /**
     * Finds the sheet symbols whose name or file name is a text of the
     * model. A text keeps the record type and the owner index of its record,
     * and the records of that type tell which sheet symbol the owner index
     * addresses.
     * @param {Record<string, any>} schematic Native schematic.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Map<string, Set<number>>} Per record type, the array positions of the sheet symbol records with a drawn text.
     */
    static #drawnOwners(schematic, ownership) {
        const owners = new Map(
            LABEL_RECORDS.map((recordType) => [
                recordType,
                AltiumSchematicSheetSymbolLabelProjection.#ownersByIndex(
                    ownership,
                    recordType
                )
            ])
        )
        const drawn = new Map(
            LABEL_RECORDS.map((recordType) => [recordType, new Set()])
        )

        for (const text of Primitives.array(schematic.texts)) {
            const recordType = String(text?.recordType || '')
            const owner = owners
                .get(recordType)
                ?.get(String(text?.ownerIndex ?? ''))

            if (owner >= 0) drawn.get(recordType).add(owner)
        }

        return drawn
    }

    /**
     * Maps the owner indexes that the records of one type store to the
     * record they address. Streams count their objects on their own, so two
     * records can store one owner index for different owners; such an index
     * addresses no owner here.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {string} recordType Record type of the owned records.
     * @returns {Map<string, number>} Array position of the owner by stored owner index.
     */
    static #ownersByIndex(ownership, recordType) {
        const owners = new Map()

        for (const position of ownership.positionsOf(recordType)) {
            const ownerIndex = ownership.ownerIndexOf(position)
            const owner = ownership.ownerOf(position)

            if (!ownerIndex) continue

            owners.set(
                ownerIndex,
                owners.has(ownerIndex) && owners.get(ownerIndex) !== owner
                    ? AMBIGUOUS_OWNER
                    : owner
            )
        }

        return owners
    }

    /**
     * Rebuilds the canonical id that the graphic projection gives one sheet
     * symbol.
     * @param {Record<string, any>} sheetSymbol Sheet symbol of the model.
     * @param {number} index Position of the symbol among the sheet symbols.
     * @param {string} idScope Document id scope.
     * @returns {string} Canonical sheet symbol id.
     */
    static #id(sheetSymbol, index, idScope) {
        return Primitives.id(idScope, [
            SHEET_SYMBOL_ROW,
            sheetSymbol?.recordId ||
                sheetSymbol?.uniqueId ||
                sheetSymbol?.uuid ||
                sheetSymbol?.id ||
                sheetSymbol?.renderOrder ||
                index
        ])
    }
}

Object.freeze(AltiumSchematicSheetSymbolLabelProjection.prototype)
Object.freeze(AltiumSchematicSheetSymbolLabelProjection)
