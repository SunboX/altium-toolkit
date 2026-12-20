// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicTextRunParser } from '../core/altium/SchematicTextRunParser.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicPartOwners } from './AltiumSchematicPartOwners.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { getField, parseNumericField } = ParserUtils
const PIN_RECORD = '2'
// `PinConglomerate` packs the side of a pin and what the native editor shows
// of it into one number. The lowest two bits count the quarter turns of the
// pin, the next one hides it, and the two above show its name and its number.
// What the next bit (32) means is not known. It is set in the records of most
// files and changes neither the pin nor its labels.
const SIDES = Object.freeze(['right', 'top', 'left', 'bottom'])
const HIDES_PIN = 4
const LABEL_MODES = Object.freeze([
    'hidden',
    'name-only',
    'number-only',
    'name-and-number'
])

/**
 * One pin record in the terms of a pin row. `ownerPartId` and
 * `ownerPartDisplayMode` tell the part and the display mode of the symbol
 * that the pin belongs to. `labels` holds the two label bits as they are
 * stored, for a hidden pin as well. `key` leads from the row of the pin to the
 * record.
 * @typedef {{ key: string, ownerIndex: string, ownerPartId: number, ownerPartDisplayMode: number, x: number, y: number, length: number, orientation: string, name: string, designator: string, isHidden: boolean, labels: number, fields: Record<string, string | string[]> }} PinRecord
 */

/**
 * Reads the pin records of a schematic and tells which of them the native
 * editor shows. A record leaves out every field whose value is zero, so a
 * missing number is zero: a pin without a stored length has none, and one
 * without flags points to the right and shows no label.
 */
export class AltiumSchematicPinRecords {
    /** @type {Record<string, any>} */
    #schematic

    /** @type {PinRecord[]} */
    #list

    /** @type {AltiumSchematicPartOwners | null} */
    #owners = null

    /**
     * Creates the pin records of one schematic.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {PinRecord[]} list Pin records in serialization order.
     */
    constructor(schematic, list) {
        this.#schematic = schematic
        this.#list = list
    }

    /**
     * Reads all pin records of one schematic. A record that stores no place
     * is incomplete and is left out.
     * @param {Record<string, any>} schematic Native schematic model with its ownership rows.
     * @returns {AltiumSchematicPinRecords}
     */
    static of(schematic) {
        const list = []

        for (const record of schematic.ownership.records) {
            if (
                AltiumSchematicNativeOwnership.recordType(record) !== PIN_RECORD
            ) {
                continue
            }

            const fields = AltiumSchematicRecordFields.view(record.fields)
            const x = parseNumericField(fields, 'Location.X')
            const y = parseNumericField(fields, 'Location.Y')

            if (x === null && y === null) continue

            const flags = parseNumericField(fields, 'PinConglomerate') ?? 0
            const pin = {
                ownerIndex: getField(fields, 'OwnerIndex'),
                x: x ?? 0,
                y: y ?? 0,
                length: parseNumericField(fields, 'PinLength') ?? 0,
                orientation: SIDES[flags & 3],
                name: SchematicTextRunParser.parseOptionalOverlineRuns(
                    getField(fields, 'Name')
                ).text,
                designator: getField(fields, 'Designator')
            }

            list.push({
                ...pin,
                key: AltiumSchematicPinRecords.keysOf(pin)[0],
                ownerPartId: parseNumericField(fields, 'OwnerPartId') ?? 0,
                ownerPartDisplayMode:
                    parseNumericField(fields, 'OwnerPartDisplayMode') ?? 0,
                isHidden: Boolean(flags & HIDES_PIN),
                labels: (flags >> 3) & 3,
                fields
            })
        }

        return new AltiumSchematicPinRecords(schematic, list)
    }

    /**
     * Names the labels that a pin with the given label bits shows.
     * @param {number} labels Label bits of a pin record.
     * @returns {string} Label mode of a pin row.
     */
    static labelMode(labels) {
        return LABEL_MODES[labels]
    }

    /**
     * Builds the keys of the records that a pin row can have been read from.
     * They hold what the historical parser copies from a record and never
     * changes. That parser fills in a number that a record leaves out, so a
     * row whose number no record has belongs to a record without one. A model
     * can hold coordinates and lengths without their decimals, so only the
     * whole units count.
     * @param {{ ownerIndex?: string, x?: number, y?: number, length?: number, orientation?: string, name?: string, designator?: string }} pin Pin row or pin record.
     * @returns {[string, string]} Key of a record with the number of the pin, and key of one without a number.
     */
    static keysOf(pin) {
        const unnumbered = JSON.stringify([
            String(pin.ownerIndex ?? ''),
            Math.trunc(pin.x),
            Math.trunc(pin.y),
            Math.trunc(pin.length),
            pin.orientation,
            String(pin.name ?? '')
        ])

        return [unnumbered + String(pin.designator ?? ''), unnumbered]
    }

    /**
     * Returns the pins of all parts and display modes in the order of their
     * records.
     * @returns {PinRecord[]}
     */
    get list() {
        return this.#list
    }

    /**
     * Returns true when the native editor shows a pin: it belongs to the part
     * and the display mode that its placed part is set to, and it is not
     * hidden, or its part shows its hidden pins as well.
     * @param {PinRecord} record Pin record.
     * @returns {boolean}
     */
    isShown(record) {
        this.#owners ??= AltiumSchematicPartOwners.of(this.#schematic)
        const part = this.#owners.partOf(record.ownerIndex, PIN_RECORD)

        return (
            this.#owners.shows(part, record) &&
            (!record.isHidden || this.#owners.showsHiddenPins(part))
        )
    }
}

Object.freeze(AltiumSchematicPinRecords.prototype)
Object.freeze(AltiumSchematicPinRecords)
