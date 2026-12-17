// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicOwnerIndexResolver } from './AltiumSchematicOwnerIndexResolver.mjs'
import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicNetlistBuilder } from '../core/altium/SchematicNetlistBuilder.mjs'
import { SchematicSheetParser } from '../core/altium/SchematicSheetParser.mjs'

const { getField } = ParserUtils
const SHEET_SYMBOL_RECORD = '15'
const SHEET_ENTRY_RECORD = '16'
// Spelling under which the historical sheet parser reads the fractional part
// of an entry distance.
const DISTANCE_FRACTION_FIELD = 'DistanceFromTop_FRAC1'

/**
 * Places the sheet entries of natively numbered schematics on the sheet
 * symbol that owns them without changing the preserved historical parser.
 */
export class AltiumSchematicSheetEntryNormalizer {
    /**
     * Returns a structurally shared document view whose sheet entries sit on
     * the sheet symbol that their owner index addresses as a native object
     * number, and whose nets list the entries that end on their wires. A
     * document in which a sheet entry does not address an earlier sheet
     * symbol that way does not number its objects natively and keeps the
     * entries of the historical parser.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const links =
            AltiumSchematicSheetEntryNormalizer.#nativeLinks(schematic)
        if (!links) return documentModel

        const sheetEntries = links.flatMap((link) =>
            AltiumSchematicSheetEntryNormalizer.#sheetEntries(link)
        )

        return {
            ...documentModel,
            schematic: {
                ...schematic,
                sheetEntries,
                ...(Array.isArray(schematic.nets)
                    ? {
                          nets: schematic.nets.map((net) =>
                              AltiumSchematicSheetEntryNormalizer.#net(
                                  net,
                                  schematic.junctions,
                                  sheetEntries
                              )
                          )
                      }
                    : {})
            }
        }
    }

    /**
     * Links every owned sheet entry to its sheet symbol when the document
     * numbers its objects natively.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {{ entry: Record<string, any>, symbol: Record<string, any> }[] | null} Links in serialization order, or null when the owner indexes are no native object numbers.
     */
    static #nativeLinks(schematic) {
        const records = schematic?.ownership?.records
        if (!Array.isArray(records)) return null

        const entryPositions = records.flatMap((record, position) =>
            AltiumSchematicSheetEntryNormalizer.#recordType(record) ===
                SHEET_ENTRY_RECORD && getField(record.fields, 'OwnerIndex')
                ? [position]
                : []
        )
        if (!entryPositions.length) return null

        const owners =
            AltiumSchematicOwnerIndexResolver.resolveSchematicOwnerPositions(
                schematic
            )
        const links = []

        for (const position of entryPositions) {
            const symbol = records[owners[position]]

            // Only a sheet symbol owns sheet entries, so any other owner
            // shows that the owner indexes of this document carry another
            // identity than the native object number.
            if (
                AltiumSchematicSheetEntryNormalizer.#recordType(symbol) !==
                SHEET_SYMBOL_RECORD
            ) {
                return null
            }

            links.push({ entry: records[position], symbol })
        }

        return links
    }

    /**
     * Normalizes one sheet entry against the sheet symbol that owns it. The
     * historical sheet parser sees just that symbol, so no other symbol can
     * claim the entry.
     * @param {{ entry: Record<string, any>, symbol: Record<string, any> }} link Sheet entry row and the row of its sheet symbol.
     * @returns {Record<string, any>[]} The normalized entry, or nothing when the historical parser rejects the entry or its symbol.
     */
    static #sheetEntries({ entry, symbol }) {
        const { sheetEntries } = SchematicSheetParser.parse([
            symbol,
            {
                recordIndex: entry.recordIndex,
                fields: {
                    ...entry.fields,
                    ...AltiumSchematicSheetEntryNormalizer.#distanceFraction(
                        entry.fields
                    ),
                    // The historical symbol lookup resolves the record index
                    // of a sheet symbol to that symbol.
                    OwnerIndex: String(symbol.recordIndex)
                }
            }
        ])

        return sheetEntries.map((sheetEntry) => ({
            ...sheetEntry,
            ownerIndex: getField(entry.fields, 'OwnerIndex')
        }))
    }

    /**
     * Returns the fractional entry distance under the spelling the
     * historical sheet parser reads. Native field names are not case
     * sensitive, and native streams spell this one in mixed case.
     * @param {Record<string, string | string[]>} fields Sheet entry fields.
     * @returns {Record<string, string | string[]>} The fraction field, or nothing when the fields already carry that spelling or no fraction.
     */
    static #distanceFraction(fields) {
        if (DISTANCE_FRACTION_FIELD in fields) return {}

        const name = Object.keys(fields).find(
            (candidate) =>
                candidate.toLowerCase() ===
                DISTANCE_FRACTION_FIELD.toLowerCase()
        )

        return name === undefined
            ? {}
            : { [DISTANCE_FRACTION_FIELD]: fields[name] }
    }

    /**
     * Lists on one net the sheet entries that end on its wires. The
     * historical netlist builder regroups the wires of the net, so the
     * entries keep the membership rule and the order it gives them.
     * @param {Record<string, any>} net Normalized net.
     * @param {{ x: number, y: number }[] | undefined} junctions Sheet junctions.
     * @param {Record<string, any>[]} sheetEntries Normalized sheet entries.
     * @returns {Record<string, any>} Original net or a view with its sheet entries.
     */
    static #net(net, junctions, sheetEntries) {
        const members = SchematicNetlistBuilder.build({
            lines: net?.segments,
            junctions,
            sheetEntries
        }).nets.flatMap((group) => group.sheetEntries)

        return members.length || net?.sheetEntries?.length
            ? { ...net, sheetEntries: members }
            : net
    }

    /**
     * Reads the record type of one ownership row.
     * @param {Record<string, any> | undefined} record Ownership row.
     * @returns {string}
     */
    static #recordType(record) {
        return getField(record?.fields, 'RECORD')
    }
}

Object.freeze(AltiumSchematicSheetEntryNormalizer.prototype)
Object.freeze(AltiumSchematicSheetEntryNormalizer)
