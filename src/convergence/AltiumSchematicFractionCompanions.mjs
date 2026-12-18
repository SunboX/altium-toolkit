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
// Fields that begin a record in its text form. They name the record and never
// count anything.
const MARKERS = new Set(['header', 'record', 'unicode', 'selection', 'kind'])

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
        if (length < 1 || name.slice(length).toLowerCase() !== SUFFIX) {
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
     * Joins a companion without a whole field into the shortest text of its
     * number, a count of hundred-thousandths with its exponent. It is never
     * longer than the companion value it replaces.
     * @param {unknown} fraction Value of the companion field.
     * @returns {string | null} Number text, or null when the value is no integer or zero.
     */
    static joinCompact(fraction) {
        const total = AltiumSchematicFractionCompanions.#total(
            undefined,
            fraction
        )

        return total ? String(total) + 'E-' + String(DIGITS) : null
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
        const keys = Object.keys(fields)
        const spellings = new Map()

        for (const key of keys) {
            const folded = key.toLowerCase()
            const recovered = folded.startsWith(RECOVERED)
            const name = recovered ? folded.slice(RECOVERED.length) : folded

            // Null marks a name that several keys carry a value for.
            spellings.set(name, recovered || spellings.has(name) ? null : key)
        }

        const companions = new Map()
        const numbers = new Map()

        for (const key of keys) {
            const whole = AltiumSchematicFractionCompanions.wholeName(key)
            if (!whole || spellings.get(key.toLowerCase()) !== key) continue

            const wholeKey = spellings.get(whole.toLowerCase())
            if (wholeKey === null) continue

            const number = AltiumSchematicFractionCompanions.join(
                wholeKey === undefined ? undefined : fields[wholeKey],
                fields[key]
            )
            if (number === null) continue

            companions.set(key, wholeKey === undefined ? whole : '')
            numbers.set(wholeKey ?? whole, number)
        }

        if (!companions.size) return fields

        const merged = {}

        for (const key of keys) {
            const target = companions.has(key) ? companions.get(key) : key
            if (!target) continue

            merged[target] = numbers.has(target)
                ? numbers.get(target)
                : fields[key]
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
