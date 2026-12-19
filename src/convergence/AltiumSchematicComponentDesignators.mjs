// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { read, view } = AltiumSchematicRecordFields
const COMPONENT_RECORD = '1'

/**
 * Resolves which component the pins of a schematic belong to, for pins the
 * preserved historical net builder has not put on a net.
 */
export class AltiumSchematicComponentDesignators {
    /**
     * Maps the owner indexes that the records of a component carry to the
     * designator of that component. The historical parser builds this map
     * for the pins of its nets and does not keep it, so it is rebuilt here
     * the same way: the component records stand in the order of the
     * component list, the historical resolver names the owner indexes of
     * each one, and the first component to claim an owner index keeps it.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {Map<string, string>} Designators by owner index; empty when the model lists no records.
     */
    static byOwnerIndex(schematic) {
        const designators = new Map()
        const rows = schematic?.ownership?.records
        const components = schematic?.components

        if (!Array.isArray(rows) || !Array.isArray(components)) {
            return designators
        }

        const records = rows.map((row) =>
            AltiumSchematicComponentDesignators.#record(row)
        )
        const componentRecords = records.filter(
            (_, position) =>
                read(rows[position]?.fields, 'RECORD') === COMPONENT_RECORD
        )

        for (const [index, componentRecord] of componentRecords.entries()) {
            const designator = String(
                components[index]?.designator || ''
            ).trim()

            if (!designator) continue

            for (const ownerIndex of SchematicComponentOwnerTextResolver.resolveOwnerIndexes(
                componentRecord,
                records
            )) {
                const key = String(ownerIndex || '').trim()

                if (key && !designators.has(key)) {
                    designators.set(key, designator)
                }
            }
        }

        return designators
    }

    /**
     * Presents one ownership row as a record of the historical parser.
     * Native field names are not case sensitive, so the fields answer any
     * spelling; the view is built when the resolver first reads the record,
     * because it looks at few records of a sheet.
     * @param {Record<string, any>} row Ownership row.
     * @returns {{ recordIndex: number, fields: Record<string, string | string[]> }}
     */
    static #record(row) {
        let fields

        return {
            recordIndex: row?.recordIndex,
            get fields() {
                fields ??= view(row?.fields)

                return fields
            }
        }
    }
}

Object.freeze(AltiumSchematicComponentDesignators.prototype)
Object.freeze(AltiumSchematicComponentDesignators)
