// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicPartOwners } from './AltiumSchematicPartOwners.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { read, view } = AltiumSchematicRecordFields
const COMPONENT_RECORD = '1'
const DESIGNATOR_RECORD = '34'

/**
 * Finds the designator record of every component of a schematic, and the
 * component that its pins belong to, for pins the preserved historical net
 * builder has not put on a net.
 */
export class AltiumSchematicComponentDesignators {
    /**
     * Finds the record that stores the designator of every component. Where
     * the owner indexes of a schematic are native object numbers, it is the
     * designator record that addresses the component. In any other schematic
     * it is the one among the texts that the historical resolver finds for
     * the component.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {(Record<string, any> | undefined)[]} Ownership row by component position, none for a component whose record is not known.
     */
    static rows(schematic) {
        const ownership = AltiumSchematicPartOwners.nativeOwnershipOf(schematic)
        if (!ownership) {
            return AltiumSchematicComponentDesignators.#recoveredRows(schematic)
        }

        return ownership
            .positionsOf(COMPONENT_RECORD)
            .map((component) =>
                ownership.row(
                    ownership.childrenOf(component, DESIGNATOR_RECORD)[0]
                )
            )
    }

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
        const { records, components } =
            AltiumSchematicComponentDesignators.#records(schematic)

        for (const [index, component] of components.entries()) {
            const designator = String(
                schematic.components[index]?.designator || ''
            ).trim()

            if (!designator) continue

            for (const ownerIndex of SchematicComponentOwnerTextResolver.resolveOwnerIndexes(
                component,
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
     * Finds the designator records among the texts that the historical
     * resolver picks for every component.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {(Record<string, any> | undefined)[]} Ownership row by component position.
     */
    static #recoveredRows(schematic) {
        const { records, components } =
            AltiumSchematicComponentDesignators.#records(schematic)
        const recordsByOwner = new Map()

        for (const record of records) {
            const ownerIndex = read(record.row?.fields, 'OwnerIndex').trim()
            if (!ownerIndex) continue

            if (!recordsByOwner.has(ownerIndex)) {
                recordsByOwner.set(ownerIndex, [])
            }
            recordsByOwner.get(ownerIndex).push(record)
        }

        return components.map(
            (component) =>
                SchematicComponentOwnerTextResolver.resolveOwnerTexts(
                    component,
                    records,
                    recordsByOwner
                ).find(
                    ({ row }) =>
                        AltiumSchematicNativeOwnership.recordType(row) ===
                        DESIGNATOR_RECORD
                )?.row
        )
    }

    /**
     * Presents the ownership rows of a schematic as records of the
     * historical parser and picks the ones of the components.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {{ records: Record<string, any>[], components: Record<string, any>[] }} All records, and the component records in the order of the component list; both empty when the model lists no records or no components.
     */
    static #records(schematic) {
        const rows = schematic?.ownership?.records

        if (!Array.isArray(rows) || !Array.isArray(schematic.components)) {
            return { records: [], components: [] }
        }

        const records = rows.map((row) =>
            AltiumSchematicComponentDesignators.#record(row)
        )

        return {
            records,
            components: records.filter(
                ({ row }) => read(row?.fields, 'RECORD') === COMPONENT_RECORD
            )
        }
    }

    /**
     * Presents one ownership row as a record of the historical parser.
     * Native field names are not case sensitive, so the fields answer any
     * spelling; the view is built when the resolver first reads the record,
     * because it looks at few records of a sheet.
     * @param {Record<string, any>} row Ownership row.
     * @returns {{ row: Record<string, any>, recordIndex: number, fields: Record<string, string | string[]> }}
     */
    static #record(row) {
        let fields

        return {
            row,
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
