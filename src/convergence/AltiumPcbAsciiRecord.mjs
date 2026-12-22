// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const NUMBER = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)/iu
// Other blanks may be a part of a character that takes several bytes.
const OUTER_BLANKS = /^[\t\n\r ]+|(?<![\t\n\r ])[\t\n\r ]+$/gu
const MILS_PER_UNIT = new Map([
    ['', 1],
    ['mil', 1],
    ['mils', 1],
    ['in', 1000],
    ['inch', 1000],
    ['mm', 1000 / 25.4],
    ['um', 1 / 25.4]
])
// Lengths are stored in ten-thousandths of a mil.
const UNITS_PER_MIL = 10000
const MAX_INT32 = 0x7fffffff
const NO_LINK = 0xffff

/**
 * One record of a board in the text format. Its values keep one character
 * per byte until a reader asks for them.
 */
export class AltiumPcbAsciiRecord {
    #values = new Map()
    #fields = []

    /**
     * Splits a record into its fields.
     * @param {string} raw Fields separated by vertical bars, with one character per byte.
     */
    constructor(raw) {
        for (const part of raw.split('|')) {
            const separator = part.indexOf('=')
            if (separator < 1) continue

            const name = part.slice(0, separator).trim().toUpperCase()
            const value = part.slice(separator + 1)
            this.#fields.push([name, value, part])
            // A repeated name describes a nested object. The first value
            // belongs to the record itself.
            if (!this.#values.has(name)) this.#values.set(name, value)
        }
    }

    /**
     * Returns the kind of the object that the record describes.
     * @returns {string}
     */
    get kind() {
        return this.text('RECORD').toUpperCase()
    }

    /**
     * Tells whether the record states a field.
     * @param {string} name Field name in capitals.
     * @returns {boolean}
     */
    has(name) {
        return this.#values.has(name)
    }

    /**
     * Returns a value without the spaces around it.
     * @param {string} name Field name in capitals.
     * @returns {string} Value with one character per byte, or an empty text.
     */
    text(name) {
        return this.raw(name).replace(OUTER_BLANKS, '')
    }

    /**
     * Returns a value as it stands in the file.
     * @param {string} name Field name in capitals.
     * @returns {string} Value with one character per byte, or an empty text.
     */
    raw(name) {
        return this.#values.get(name) ?? ''
    }

    /**
     * Reads a plain number.
     * @param {string} name Field name in capitals.
     * @param {number} [fallback] Value of a missing or unreadable field.
     * @returns {number}
     */
    number(name, fallback = 0) {
        const match = NUMBER.exec(this.raw(name))
        const value = match ? Number(match[1]) : NaN

        return Number.isFinite(value) ? value : fallback
    }

    /**
     * Reads a length in ten-thousandths of a mil. A length without a unit
     * is stated in mils.
     * @param {string} name Field name in capitals.
     * @param {number} [fallback] Value of a missing or unreadable field.
     * @returns {number} Whole number that fits into four bytes.
     */
    length(name, fallback = 0) {
        const match = NUMBER.exec(this.raw(name))
        if (!match) return fallback

        const scale = MILS_PER_UNIT.get(match[2].toLowerCase()) ?? 1
        const value = Math.round(Number(match[1]) * scale * UNITS_PER_MIL)

        return Number.isFinite(value)
            ? Math.max(-MAX_INT32, Math.min(MAX_INT32, value))
            : fallback
    }

    /**
     * Reads a yes or no value.
     * @param {string} name Field name in capitals.
     * @param {boolean} [fallback] Value of a missing field.
     * @returns {boolean}
     */
    flag(name, fallback = false) {
        return this.has(name)
            ? /^(?:t|true|1|yes)$/iu.test(this.text(name))
            : fallback
    }

    /**
     * Reads the link to another object by its number in the file.
     * @param {string} name Field name in capitals.
     * @param {Map<number, number>} places Places of the objects by their numbers.
     * @returns {number} Place of the object in its table, or the value for no link.
     */
    link(name, places) {
        const place = this.has(name)
            ? places.get(this.number(name, -1))
            : undefined

        return place === undefined || place >= NO_LINK ? NO_LINK : place
    }

    /**
     * Returns the fields that a filter accepts as they stand in the file.
     * @param {(name: string) => boolean} accepts Filter by the field name.
     * @returns {string[]} Texts of the form name=value.
     */
    parts(accepts) {
        return this.#fields
            .filter(([name]) => accepts(name))
            .map(([, , part]) => part)
    }

    /**
     * Returns the record of the object that this record wraps. Its fields
     * repeat the names of the outer record, so the last value of a name
     * counts.
     * @returns {AltiumPcbAsciiRecord}
     */
    inner() {
        const parts = new Map(
            this.#fields.map(([name, , part]) => [name, part])
        )

        return new AltiumPcbAsciiRecord([...parts.values()].join('|'))
    }

    /**
     * Counts the numbered fields of a list that starts at zero.
     * @param {string} prefix Field name in front of the number.
     * @returns {number}
     */
    count(prefix) {
        let count = 0
        while (this.has(prefix + count)) count += 1

        return count
    }
}

Object.freeze(AltiumPcbAsciiRecord.prototype)
Object.freeze(AltiumPcbAsciiRecord)
