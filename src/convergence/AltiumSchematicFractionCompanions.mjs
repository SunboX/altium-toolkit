// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Suffix of the field that stores the decimals of the field it is named after.
const SUFFIX = '_frac'
// A companion counts hundred-thousandths of the unit of its field.
const SCALE = 100000
const DIGITS = 5
const INTEGER = /^[+-]?\d+$/u
// Prefix under which a record keeps the recovered UTF-8 value of a field.
const RECOVERED = 'utf8:'
const UNDERSCORE = 0x5f
// Bounds of what stays in memory between documents.
const MAX_SHARED_LISTS = 1_024
const MAX_SHARED_NAMES = 64
// Fields that begin a record in its text form. They name the record and never
// count anything.
const MARKERS = new Set(['header', 'record', 'unicode', 'selection', 'kind'])

/**
 * Tells which fields of a record complete each other. That follows from the
 * names of the fields alone, and a document holds thousands of records with
 * the same names, so it is found out once for each list of names.
 */
class FieldPairs {
    /** @type {Map<string, FieldPairs>} */
    static #shared = new Map()

    /** @type {string[]} */
    #names

    /**
     * Pairs the fields of one list of names.
     * @param {string[]} names Field names in their order.
     */
    constructor(names) {
        const { wholeName } = AltiumSchematicFractionCompanions

        this.#names = names
        /** @type {{ whole: string | null, companion: string }[]} */
        this.pairs = []
        /** @type {{ key: string, target: string, pair: number }[]} */
        this.steps = []
        // Most records hold no companion at all.
        if (!names.some((name) => wholeName(name))) return

        const spellings = FieldPairs.#spellings(names)
        const places = new Map()

        for (const companion of names) {
            const name = wholeName(companion)
            if (!name || spellings.get(companion.toLowerCase()) !== companion) {
                continue
            }

            const whole = spellings.get(name.toLowerCase())
            if (whole === null) continue

            // The joined number takes the place of the whole field, or that
            // of the companion where the record leaves the whole field out.
            places.set(companion, {
                target: whole === undefined ? name : '',
                pair: this.pairs.length
            })
            if (whole !== undefined) {
                places.set(whole, { target: whole, pair: this.pairs.length })
            }
            this.pairs.push({ whole: whole ?? null, companion })
        }

        this.steps = names.map((key) => ({
            key,
            ...(places.get(key) || { target: key, pair: -1 })
        }))
    }

    /**
     * Returns the pairs for the names of one record.
     * @param {string[]} names Field names in their order.
     * @returns {FieldPairs} Pairs shared by all records with these names.
     */
    static of(names) {
        if (names.length > MAX_SHARED_NAMES) return new FieldPairs(names)

        const key = names.join('|')
        const known = FieldPairs.#shared.get(key)
        if (known?.#lists(names)) return known

        if (FieldPairs.#shared.size >= MAX_SHARED_LISTS) {
            FieldPairs.#shared.clear()
        }

        const pairs = new FieldPairs(names)
        FieldPairs.#shared.set(key, pairs)

        return pairs
    }

    /**
     * Finds the name under which a record keeps each field.
     * @param {string[]} names Field names in their order.
     * @returns {Map<string, string | null>} Names by their lower-case form, null where several of them carry a value.
     */
    static #spellings(names) {
        const spellings = new Map()

        for (const name of names) {
            const folded = name.toLowerCase()
            const recovered = folded.startsWith(RECOVERED)
            const plain = recovered ? folded.slice(RECOVERED.length) : folded

            spellings.set(
                plain,
                recovered || spellings.has(plain) ? null : name
            )
        }

        return spellings
    }

    /**
     * Compares the names with those of one record. Their joined text alone
     * would be ambiguous for a name with a separator in it.
     * @param {string[]} names Field names in their order.
     * @returns {boolean} Whether both are the same.
     */
    #lists(names) {
        return (
            this.#names.length === names.length &&
            this.#names.every((name, index) => name === names[index])
        )
    }
}

/**
 * Joins the two fields a schematic record splits one number into. A native
 * coordinate is an integer count of hundred-thousandths of a sheet unit. Its
 * record stores the whole units in one field and the remainder in a companion
 * field named after it, both with the sign of the number, and leaves out a
 * field whose value is zero.
 */
export class AltiumSchematicFractionCompanions {
    /**
     * Returns the name of the field that one companion field completes.
     * @param {string} name Field name in any spelling.
     * @returns {string} Name of the completed field in the spelling of the companion, or an empty string for any other field.
     */
    static wholeName(name) {
        const length = name.length - SUFFIX.length
        if (
            length < 1 ||
            name.charCodeAt(length) !== UNDERSCORE ||
            name.slice(length).toLowerCase() !== SUFFIX
        ) {
            return ''
        }

        const whole = name.slice(0, length)
        const folded = whole.toLowerCase()

        // A companion is not completed by a companion of its own.
        return MARKERS.has(folded) || folded.endsWith(SUFFIX) ? '' : whole
    }

    /**
     * Joins a whole field and its companion into one decimal number. The
     * text is exact: it is built from the two integers without arithmetic on
     * fractions, so equal native numbers always read as the same number.
     * @param {unknown} whole Value of the whole field, or undefined when the record leaves it out.
     * @param {unknown} fraction Value of the companion field.
     * @returns {string | null} Decimal text, or null when the values are not two integers or add nothing to a field the record leaves out.
     */
    static join(whole, fraction) {
        const total = AltiumSchematicFractionCompanions.#total(whole, fraction)
        if (total === null || (whole === undefined && total === 0)) return null

        const magnitude = Math.abs(total)
        const decimals = magnitude % SCALE
        const units = String((magnitude - decimals) / SCALE)

        return (
            (total < 0 ? '-' : '') +
            (decimals
                ? units +
                  '.' +
                  String(decimals).padStart(DIGITS, '0').replace(/0+$/u, '')
                : units)
        )
    }

    /**
     * Returns the fields of one record with every companion joined into the
     * field it completes. The whole field keeps its place and its spelling; a
     * companion without a whole field becomes that field in place. A field
     * that the record names more than once is ambiguous and stays as it is,
     * together with its companion.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {Record<string, string | string[]>} The given fields when no companion joins, otherwise a plain copy with the joined numbers.
     */
    static merge(fields) {
        const { pairs, steps } = FieldPairs.of(Object.keys(fields))
        if (!pairs.length) return fields

        const numbers = pairs.map(({ whole, companion }) =>
            AltiumSchematicFractionCompanions.join(
                whole === null ? undefined : fields[whole],
                fields[companion]
            )
        )
        if (numbers.every((number) => number === null)) return fields

        const merged = {}

        for (const { key, target, pair } of steps) {
            const number = pair < 0 ? null : numbers[pair]

            if (number === null) merged[key] = fields[key]
            else if (target) merged[target] = number
        }

        return merged
    }

    /**
     * Counts the hundred-thousandths that a whole field and its companion
     * store together.
     * @param {unknown} whole Value of the whole field, or undefined.
     * @param {unknown} fraction Value of the companion field.
     * @returns {number | null} Exact count, or null when a value is no integer text or the count is too large to be exact.
     */
    static #total(whole, fraction) {
        if (typeof fraction !== 'string' || !INTEGER.test(fraction)) {
            return null
        }
        if (
            whole !== undefined &&
            (typeof whole !== 'string' || !INTEGER.test(whole))
        ) {
            return null
        }

        const units = whole === undefined ? 0 : Number(whole) * SCALE
        const total = units + Number(fraction)

        return Number.isSafeInteger(units) && Number.isSafeInteger(total)
            ? total
            : null
    }
}

Object.freeze(AltiumSchematicFractionCompanions.prototype)
Object.freeze(AltiumSchematicFractionCompanions)
