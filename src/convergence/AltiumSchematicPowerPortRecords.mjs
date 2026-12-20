// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { parseNumericField } = ParserUtils
const POWER_PORT = '17'

/**
 * Finds the records behind the power port rows of a schematic model. A row
 * keeps only some of the facts its record stores.
 */
export class AltiumSchematicPowerPortRecords {
    #fieldsByIdentity = new Map()

    /**
     * Collects the power port records of one schematic.
     * @param {Record<string, any>[] | undefined} records Ownership rows in serialization order.
     */
    constructor(records) {
        for (const record of Array.isArray(records) ? records : []) {
            if (
                AltiumSchematicNativeOwnership.recordType(record) !== POWER_PORT
            ) {
                continue
            }

            const fields = AltiumSchematicRecordFields.view(record.fields)
            const identity = AltiumSchematicPowerPortRecords.#identity({
                renderOrder: parseNumericField(fields, 'IndexInSheet'),
                sourceOrientation: parseNumericField(fields, 'Orientation'),
                style: parseNumericField(fields, 'Style'),
                x: parseNumericField(fields, 'Location.X'),
                y: parseNumericField(fields, 'Location.Y')
            })

            if (!this.#fieldsByIdentity.has(identity)) {
                this.#fieldsByIdentity.set(identity, [])
            }
            this.#fieldsByIdentity.get(identity).push(fields)
        }
    }

    /**
     * Returns true for the text row of a power port. Off-sheet connectors
     * are stored as power ports as well.
     * @param {Record<string, any> | undefined} row Text row.
     * @returns {boolean}
     */
    static isPowerPort(row) {
        return String(row?.recordType) === POWER_PORT
    }

    /**
     * Returns the fields of every record one row can stand for, which is
     * more than one only for records that agree in all the row keeps.
     * @param {Record<string, any>} row Power port row.
     * @returns {Record<string, string | string[]>[]} Field views in serialization order.
     */
    of(row) {
        return (
            this.#fieldsByIdentity.get(
                AltiumSchematicPowerPortRecords.#identity(row)
            ) || []
        )
    }

    /**
     * Builds the identity a power port row and its record have in common:
     * what the historical parser copies from the record and never changes.
     * That parser reads the whole units of a coordinate without their
     * decimals, so only the whole units count.
     * @param {{ renderOrder?: number | null, sourceOrientation?: number | null, style?: number | null, x?: number | null, y?: number | null }} row Text row or the same facts of a record.
     * @returns {string}
     */
    static #identity(row) {
        return JSON.stringify([
            Number(row.renderOrder ?? 0),
            row.sourceOrientation ?? null,
            Number(row.style ?? 0),
            Math.trunc(Number(row.x)),
            Math.trunc(Number(row.y))
        ])
    }
}

Object.freeze(AltiumSchematicPowerPortRecords.prototype)
Object.freeze(AltiumSchematicPowerPortRecords)
