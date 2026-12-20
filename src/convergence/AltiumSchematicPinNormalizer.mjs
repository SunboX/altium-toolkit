// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicPinParser } from '../core/altium/SchematicPinParser.mjs'
import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicPinLabelNormalizer } from './AltiumSchematicPinLabelNormalizer.mjs'
import { AltiumSchematicPinRecords } from './AltiumSchematicPinRecords.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { keysOf } = AltiumSchematicPinRecords
// Flags and length that the historical parser reads a pin with, by its side.
const READABLE_FLAGS = Object.freeze({
    right: '56',
    top: '57',
    left: '58',
    bottom: '59'
})
const READABLE_LENGTH = '1'

/**
 * Gives every pin that a schematic shows its row and its labels. The
 * preserved historical parser leaves out a pin whose flags it has not seen, a
 * pin that stores no length, and all pins of some symbols without pin names.
 * The native editor draws them, and they are on the nets of their wires.
 */
export class AltiumSchematicPinNormalizer {
    /**
     * Returns a structurally shared document view whose pin rows hold every
     * pin of the part and the display mode that a placed part shows, with the
     * labels that the records store. A row that is missing is built from its
     * record by the historical parser and stands behind the rows that are
     * there, so these keep their position. The connectivity report follows
     * the rows; the stage that connects objects by their place puts the pins
     * on their nets. A hidden pin gets a row when its part shows hidden pins.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic

        if (
            !Array.isArray(schematic?.pins) ||
            !Array.isArray(schematic.ownership?.records)
        ) {
            return documentModel
        }

        const pinRecords = AltiumSchematicPinRecords.of(schematic)
        const missing = AltiumSchematicPinNormalizer.#missingRows(
            schematic.pins,
            pinRecords
        )

        return AltiumSchematicPinLabelNormalizer.normalize(
            missing.length
                ? {
                      ...documentModel,
                      schematic: AltiumSchematicPinNormalizer.#completed(
                          schematic,
                          missing
                      )
                  }
                : documentModel,
            pinRecords
        )
    }

    /**
     * Adds pin rows to a schematic and brings the connectivity report in step
     * with them.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>[]} missing Rows to add.
     * @returns {Record<string, any>} Schematic view with all rows.
     */
    static #completed(schematic, missing) {
        const completed = {
            ...schematic,
            pins: [...schematic.pins, ...missing]
        }
        const connected = {
            ...completed,
            ...AltiumSchematicConnectivityReport.of(completed)
        }

        return {
            ...connected,
            ...AltiumSchematicConnectivityReport.ofPins(connected)
        }
    }

    /**
     * Builds the rows of the shown pins that have a record and no row. The
     * historical parser can take another part or display mode of a symbol
     * for the shown one. Its rows then belong to the body it draws, so such
     * a symbol keeps them and gets no others beside them.
     * @param {Record<string, any>[]} pins Pin rows.
     * @param {AltiumSchematicPinRecords} pinRecords Pin records.
     * @returns {Record<string, any>[]} Missing rows in the order of their records.
     */
    static #missingRows(pins, pinRecords) {
        const known = new Set(pins.flatMap(keysOf))
        const isMissing = (record) => !known.has(record.key)
        const owners = AltiumSchematicPinNormalizer.#incompleteOwners(
            pinRecords.list,
            isMissing
        )

        if (!owners.size) return []

        const shown = pinRecords.list.filter(
            (record) =>
                owners.has(record.ownerIndex) && pinRecords.isShown(record)
        )
        const shownKeys = new Set(shown.map((record) => record.key))

        for (const pin of pins) {
            if (!keysOf(pin).some((key) => shownKeys.has(key))) {
                owners.delete(String(pin.ownerIndex ?? ''))
            }
        }

        const rows = []

        for (const record of shown) {
            if (!owners.has(record.ownerIndex) || !isMissing(record)) continue

            // Records that lie on each other are one pin, as for the
            // historical parser.
            for (const key of keysOf(record)) known.add(key)
            rows.push(AltiumSchematicPinNormalizer.#row(record))
        }

        return rows
    }

    /**
     * Lists the symbols that can miss a row. Every symbol of several parts or
     * display modes has records without one, and looking up what a placed
     * part shows takes the ownership of the whole sheet. The rows of a symbol
     * come from the part and the display mode it is shown in, so a record
     * that fits none of them is not looked up.
     * @param {import('./AltiumSchematicPinRecords.mjs').PinRecord[]} records Pin records.
     * @param {(record: import('./AltiumSchematicPinRecords.mjs').PinRecord) => boolean} isMissing Returns true for a record without a row.
     * @returns {Set<string>} Owner indexes.
     */
    static #incompleteOwners(records, isMissing) {
        const rowsByOwner = new Map()

        for (const record of records) {
            if (isMissing(record)) continue

            const { ownerIndex, ownerPartId, ownerPartDisplayMode } = record
            if (!rowsByOwner.has(ownerIndex)) {
                rowsByOwner.set(ownerIndex, {
                    parts: new Set(),
                    displayModes: new Set()
                })
            }

            const rows = rowsByOwner.get(ownerIndex)
            // A pin that all parts have in common does not tell the part.
            rows.parts.add(ownerPartId > 0 ? ownerPartId : 0)
            rows.displayModes.add(ownerPartDisplayMode)
        }

        const fits = ({ ownerIndex, ownerPartId, ownerPartDisplayMode }) => {
            const rows = rowsByOwner.get(ownerIndex)

            return (
                !rows ||
                (rows.displayModes.has(ownerPartDisplayMode) &&
                    (ownerPartId <= 0 ||
                        rows.parts.has(0) ||
                        rows.parts.has(ownerPartId)))
            )
        }

        return new Set(
            records
                .filter((record) => isMissing(record) && fits(record))
                .map((record) => record.ownerIndex)
        )
    }

    /**
     * Builds the row of one pin the way the historical parser does. That
     * parser gets the record with flags and a length that it reads, and the
     * row gets its stored length back. The labels of a row are settled with
     * those of all others.
     * @param {import('./AltiumSchematicPinRecords.mjs').PinRecord} record Pin record.
     * @returns {Record<string, any>} Pin row.
     */
    static #row({ fields, x, y, length, orientation }) {
        const [row] = SchematicPinParser.parseSchematicPins([
            {
                fields: AltiumSchematicRecordFields.view(fields, {
                    'Location.X': String(x),
                    'Location.Y': String(y),
                    PinLength: READABLE_LENGTH,
                    PinConglomerate: READABLE_FLAGS[orientation]
                })
            }
        ])

        return { ...row, length }
    }
}

Object.freeze(AltiumSchematicPinNormalizer.prototype)
Object.freeze(AltiumSchematicPinNormalizer)
