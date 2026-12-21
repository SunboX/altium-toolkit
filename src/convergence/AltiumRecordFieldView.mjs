// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Bounds of what stays in memory between documents.
const MAX_SHARED_LISTS = 1_024
const MAX_SHARED_NAMES = 64
const MAX_ASKED_NAMES = 1_024
// Asks a view for the fields it stands for.
const STORED = Symbol('stored fields')

/**
 * Finds the stored spelling of the field names that one kind of record is
 * asked for, and serves as the proxy handler of its records. A document
 * holds thousands of records of the same kind, and those store the same
 * names. They share one handler, so every name is looked up once per kind
 * of record instead of once per record.
 */
class RecordKind {
    /** @type {Map<string, RecordKind>} */
    static #shared = new Map()
    #asked = new Map()
    #names
    #spellings = new Map()

    /**
     * Creates the handler of one kind of record.
     * @param {string[]} names Stored field names in their order.
     */
    constructor(names) {
        this.#names = names

        for (const name of names) {
            const folded = name.toLowerCase()
            // A stored name answers itself, and the first of several
            // spellings all others.
            this.#asked.set(name, name)
            if (!this.#spellings.has(folded)) this.#spellings.set(folded, name)
        }
    }

    /**
     * Returns the handler for the names of one record.
     * @param {string[]} names Stored field names in their order.
     * @returns {RecordKind} Handler shared by all records with these names.
     */
    static of(names) {
        if (names.length > MAX_SHARED_NAMES) return new RecordKind(names)

        const key = names.join('|')
        const known = RecordKind.#shared.get(key)
        if (known?.#stores(names)) return known

        if (RecordKind.#shared.size >= MAX_SHARED_LISTS) {
            RecordKind.#shared.clear()
        }

        const kind = new RecordKind(names)
        RecordKind.#shared.set(key, kind)

        return kind
    }

    /**
     * Proxy trap for property reads.
     * @param {Record<string, string | string[]>} fields Stored fields.
     * @param {string | symbol} property Requested property.
     * @returns {unknown} Property value.
     */
    get(fields, property) {
        const value = fields[property]
        if (value !== undefined) return value
        if (typeof property !== 'string') {
            return property === STORED ? fields : undefined
        }

        const spelling = this.#spelling(property)
        return spelling === null ? undefined : fields[spelling]
    }

    /**
     * Proxy trap for the `in` operator.
     * @param {Record<string, string | string[]>} fields Stored fields.
     * @param {string | symbol} property Requested property.
     * @returns {boolean} Whether the record answers the property.
     */
    has(fields, property) {
        return (
            property in fields ||
            (typeof property === 'string' && this.#spelling(property) !== null)
        )
    }

    /**
     * Finds the stored spelling of a name.
     * @param {string} name Requested field name.
     * @returns {string | null} Stored name, or null when there is none.
     */
    #spelling(name) {
        const known = this.#asked.get(name)
        if (known !== undefined) return known

        const spelling = this.#spellings.get(name.toLowerCase()) ?? null
        if (this.#asked.size < MAX_ASKED_NAMES) {
            this.#asked.set(name, spelling)
        }

        return spelling
    }

    /**
     * Compares the stored names with those of one record. Their joined text
     * alone would be ambiguous for a name with a separator in it.
     * @param {string[]} names Stored field names in their order.
     * @returns {boolean} Whether both are the same.
     */
    #stores(names) {
        return (
            this.#names.length === names.length &&
            this.#names.every((name, index) => name === names[index])
        )
    }
}

/**
 * Creates views of record fields that answer every spelling of a field
 * name, because native field names are not case sensitive.
 */
export class AltiumRecordFieldView {
    /**
     * Returns a view of the fields of one record.
     * @param {Record<string, string | string[]>} fields Stored fields.
     * @param {string[]} [names] Names of these fields in their order, where they are at hand.
     * @returns {Record<string, string | string[]>} Field view.
     */
    static of(fields, names = Object.keys(fields)) {
        return new Proxy(fields, RecordKind.of(names))
    }

    /**
     * Returns the fields of a record as they are stored, for reading all of
     * them.
     * @param {Record<string, string | string[]>} fields Field view or plain fields.
     * @returns {Record<string, string | string[]>} Stored fields.
     */
    static stored(fields) {
        return fields[STORED] ?? fields
    }
}

Object.freeze(AltiumRecordFieldView.prototype)
Object.freeze(AltiumRecordFieldView)
