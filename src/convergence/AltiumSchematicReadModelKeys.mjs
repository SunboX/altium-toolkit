// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'
import { AltiumSchematicRowIdentity } from './AltiumSchematicRowIdentity.mjs'

/**
 * Names the rows of the schematic read models of one document.
 *
 * Every key prefix is a namespace of its own: the records whose rows carry a
 * key with that prefix are numbered among themselves, and the key of a row is
 * the prefix followed by the number that identifies its record. A record is
 * addressed by its record key, which no other record of the document shares.
 */
export class AltiumSchematicReadModelKeys {
    /** @type {Record<string, any>} */
    #schematic

    /** @type {Map<string, Record<string, any>>} */
    #rows

    /** @type {Map<string, { members: Set<string>, carriers: Map<string, Set<string>>, numbers: Map<number, number> | null, changes: boolean | null }>} */
    #namespaces = new Map()

    /** @type {((recordKey: string) => string | undefined) | null} */
    #ownerOf = null

    /**
     * Creates the key index of one schematic model.
     * @param {Record<string, any>} schematic Native schematic model with its ownership rows.
     */
    constructor(schematic) {
        this.#schematic = schematic
        this.#rows = new Map(
            schematic.ownership.records
                .filter(
                    (row) =>
                        typeof row?.key === 'string' &&
                        Number.isInteger(row.recordIndex)
                )
                .map((row) => [row.key, row])
        )
    }

    /**
     * Opens the key index of one native schematic model.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {AltiumSchematicReadModelKeys | null} Key index, or null when the model lists no records.
     */
    static of(schematic) {
        const records = schematic?.ownership?.records

        return Array.isArray(records) && records.length
            ? new AltiumSchematicReadModelKeys(schematic)
            : null
    }

    /**
     * Lists the ownership rows of one record type in serialization order.
     * @param {string} recordType Record type.
     * @returns {Record<string, any>[]}
     */
    rowsOf(recordType) {
        return [...this.#rows.values()].filter(
            (row) =>
                AltiumSchematicNativeOwnership.recordType(row) === recordType
        )
    }

    /**
     * Enters one record into a namespace under the key a row carries for it
     * so far. A row without such a key, or of a record the document does not
     * list, takes no part in the namespace.
     * @param {string} prefix Key prefix of the namespace.
     * @param {string} recordKey Record key of the record behind the row.
     * @param {unknown} storedKey Key the row carries so far.
     * @returns {void}
     */
    register(prefix, recordKey, storedKey) {
        if (
            typeof storedKey !== 'string' ||
            !storedKey ||
            !this.#rows.has(recordKey)
        ) {
            return
        }

        if (!this.#namespaces.has(prefix)) {
            this.#namespaces.set(prefix, {
                members: new Set(),
                carriers: new Map(),
                numbers: null,
                changes: null
            })
        }

        const namespace = this.#namespaces.get(prefix)

        if (!namespace.carriers.has(storedKey)) {
            namespace.carriers.set(storedKey, new Set())
        }

        namespace.members.add(recordKey)
        namespace.carriers.get(storedKey).add(recordKey)
        namespace.numbers = null
        namespace.changes = null
    }

    /**
     * Returns the key of one record in a namespace.
     * @param {string} prefix Key prefix of the namespace.
     * @param {string} recordKey Record key of the record.
     * @returns {string | undefined} Key, or undefined when the record takes no part in the namespace.
     */
    keyOf(prefix, recordKey) {
        const number = this.#numberOf(prefix, recordKey)

        return number === undefined ? undefined : prefix + String(number)
    }

    /**
     * Returns true when a record of one of the given namespaces is named by
     * another key than a row carries for it so far.
     * @param {...string} prefixes Key prefixes; none asks for all namespaces.
     * @returns {boolean}
     */
    changesIn(...prefixes) {
        return (prefixes.length ? prefixes : [...this.#namespaces.keys()]).some(
            (prefix) => this.#changes(prefix)
        )
    }

    /**
     * Resolves the key a row stores for the record that owns it. A stored
     * key that only one record carried names that record. Where several
     * records carried it, the row belongs to, in this order of evidence: the
     * one of them that lists the row among the rows it owns, the one that
     * owns the record of the row by native object number, the one that keeps
     * the key, or else the first one that carried it.
     * @param {string} prefix Key prefix of the namespace of the owner.
     * @param {string} storedKey Key of the owner the row stores so far.
     * @param {string} recordKey Record key of the record behind the row.
     * @param {Set<string>} [listing] Record keys of the records whose rows list the row among the rows they own.
     * @returns {string} Key of the owner.
     */
    ownerKey(prefix, storedKey, recordKey, listing = new Set()) {
        const carriers = [
            ...(this.#namespaces.get(prefix)?.carriers.get(storedKey) || [])
        ].sort(
            (left, right) =>
                this.#rows.get(left).recordIndex -
                this.#rows.get(right).recordIndex
        )

        if (!carriers.length) return storedKey
        if (carriers.length === 1) return this.keyOf(prefix, carriers[0])

        const listed = carriers.filter((carrier) => listing.has(carrier))
        const owner =
            listed.length === 1
                ? listed[0]
                : (this.#nativeOwner(carriers, recordKey) ??
                  carriers.find(
                      (carrier) => this.keyOf(prefix, carrier) === storedKey
                  ) ??
                  carriers[0])

        return this.keyOf(prefix, owner)
    }

    /**
     * Builds the record the historical parsers read for one row, so a key
     * they derive from it is the key of the record in the namespace: the
     * record carries its drawing order only where that order identifies it.
     * @param {string} prefix Key prefix of the namespace.
     * @param {string} recordKey Record key of the record.
     * @returns {{ recordIndex: number, fields: Record<string, string | string[]> } | null} Record, or null when the document does not list it.
     */
    record(prefix, recordKey) {
        const row = this.#rows.get(recordKey)

        if (!row) return null

        const number = this.#numberOf(prefix, recordKey)

        return {
            recordIndex: row.recordIndex,
            fields: AltiumSchematicRecordFields.view(
                row.fields,
                number === undefined ||
                    number === AltiumSchematicRowIdentity.storedOrder(row)
                    ? {}
                    : { IndexInSheet: undefined }
            )
        }
    }

    /**
     * Returns the number that identifies one record in a namespace.
     * @param {string} prefix Key prefix of the namespace.
     * @param {string} recordKey Record key of the record.
     * @returns {number | undefined} Number, or undefined when the record takes no part in the namespace.
     */
    #numberOf(prefix, recordKey) {
        const namespace = this.#namespaces.get(prefix)

        if (!namespace?.members.has(recordKey)) return undefined

        namespace.numbers ??= AltiumSchematicRowIdentity.numbers(
            [...namespace.members].map((member) => this.#rows.get(member))
        )

        return namespace.numbers.get(this.#rows.get(recordKey).recordIndex)
    }

    /**
     * Returns true when a record of one namespace is named by another key
     * than a row carries for it so far.
     * @param {string} prefix Key prefix of the namespace.
     * @returns {boolean}
     */
    #changes(prefix) {
        const namespace = this.#namespaces.get(prefix)

        if (!namespace) return false

        namespace.changes ??= [...namespace.carriers].some(
            ([storedKey, recordKeys]) =>
                [...recordKeys].some(
                    (recordKey) => this.keyOf(prefix, recordKey) !== storedKey
                )
        )

        return namespace.changes
    }

    /**
     * Finds the record among the given ones that owns one record by native
     * object number, directly or through the records between them.
     * @param {string[]} carriers Record keys of the candidate owners.
     * @param {string} recordKey Record key of the owned record.
     * @returns {string | undefined} Record key of the owner, or undefined when none of the candidates owns the record.
     */
    #nativeOwner(carriers, recordKey) {
        const candidates = new Set(carriers)
        const visited = new Set([recordKey])

        this.#ownerOf ??= this.#ownerLookup()

        for (
            let owner = this.#ownerOf(recordKey);
            owner !== undefined && !visited.has(owner);
            owner = this.#ownerOf(owner)
        ) {
            if (candidates.has(owner)) return owner

            visited.add(owner)
        }

        return undefined
    }

    /**
     * Builds the lookup of the record that owns a record by native object
     * number. A model whose object numbers are not complete names no owner,
     * and neither does a record of a type whose records do not all address
     * the kind of record that owns them: their owner indexes carry another
     * identity than the native object number.
     * @returns {(recordKey: string) => string | undefined} Record key of the owner by record key.
     */
    #ownerLookup() {
        const ownership = AltiumSchematicNativeOwnership.of(this.#schematic)

        if (!ownership) return () => undefined

        const records = this.#schematic.ownership.records
        const positions = new Map(
            records.map((row, position) => [row?.key, position])
        )
        const ownedNatively = new Map()

        return (recordKey) => {
            const position = positions.get(recordKey) ?? -1
            const recordType = ownership.typeOf(position)

            if (!ownedNatively.has(recordType)) {
                ownedNatively.set(
                    recordType,
                    ownership.ownsNatively(recordType)
                )
            }

            return ownedNatively.get(recordType)
                ? records[ownership.ownerOf(position)]?.key
                : undefined
        }
    }
}

Object.freeze(AltiumSchematicReadModelKeys.prototype)
Object.freeze(AltiumSchematicReadModelKeys)
