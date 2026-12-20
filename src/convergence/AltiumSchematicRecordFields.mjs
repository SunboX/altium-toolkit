// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicFractionCompanions } from './AltiumSchematicFractionCompanions.mjs'

const { getField } = ParserUtils
// Prefix under which a record keeps the recovered UTF-8 value of a field.
const UTF8_PREFIX = 'utf8:'

/**
 * Reads the fields of schematic ownership rows under any spelling of their
 * names. Native field names are not case sensitive, and an ownership row
 * keeps the spelling of its stream in a plain field object.
 */
export class AltiumSchematicRecordFields {
    /**
     * Reads one field value under any spelling of the field name.
     * @param {Record<string, string | string[]> | undefined} fields Record fields.
     * @param {string} name Field name.
     * @returns {string} Field value, or an empty string.
     */
    static read(fields, name) {
        const direct = getField(fields, name)
        if (direct || !fields || typeof fields !== 'object') return direct

        const spelling = AltiumSchematicRecordFields.#spelling(fields, name)

        return spelling === undefined ? '' : getField(fields, spelling)
    }

    /**
     * Returns a view of the fields that answers every spelling of a field
     * name, the way the historical parser reads the records of a stream.
     * Every number stands in one field there: a fraction companion is
     * joined into the field it completes.
     * @param {Record<string, string | string[]> | undefined} fields Record fields.
     * @param {Record<string, string | undefined>} [replacements] Fields to set in place of every spelling they have; an undefined value removes the field.
     * @returns {Record<string, string | string[]>} Field view.
     */
    static view(fields, replacements = {}) {
        const replaced = new Set(
            Object.keys(replacements).map((name) => name.toLowerCase())
        )
        const target = {}

        for (const [key, value] of Object.entries(
            AltiumSchematicFractionCompanions.merge(fields || {})
        )) {
            if (!replaced.has(AltiumSchematicRecordFields.#plainName(key))) {
                target[key] = value
            }
        }

        for (const [name, value] of Object.entries(replacements)) {
            if (value !== undefined) target[name] = value
        }

        return AltiumSchematicRecordFields.caseless(target)
    }

    /**
     * Returns a view of the fields as they are stored that answers every
     * spelling of a field name, the way the historical parser reads a record
     * that no input stage has rewritten.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {Record<string, string | string[]>} Field view.
     */
    static caseless(fields) {
        const spellings = new Map()

        for (const key of Object.keys(fields)) {
            const folded = key.toLowerCase()
            if (!spellings.has(folded)) spellings.set(folded, key)
        }

        return new Proxy(fields, {
            get(source, property, receiver) {
                if (typeof property !== 'string' || property in source) {
                    return Reflect.get(source, property, receiver)
                }

                const spelling = spellings.get(property.toLowerCase())

                return spelling === undefined
                    ? undefined
                    : Reflect.get(source, spelling, receiver)
            },
            has(source, property) {
                return typeof property !== 'string' || property in source
                    ? Reflect.has(source, property)
                    : spellings.has(property.toLowerCase())
            }
        })
    }

    /**
     * Finds the spelling under which the fields carry one field name.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @param {string} name Field name.
     * @returns {string | undefined} Stored field name, or undefined.
     */
    static #spelling(fields, name) {
        const folded = name.toLowerCase()

        return Object.keys(fields).find(
            (key) =>
                key.length === name.length &&
                key !== name &&
                key.toLowerCase() === folded
        )
    }

    /**
     * Folds one stored field name to the name it carries a value for, so a
     * recovered UTF-8 value follows the field it belongs to.
     * @param {string} key Stored field name.
     * @returns {string} Lower-case field name without the UTF-8 prefix.
     */
    static #plainName(key) {
        const folded = key.toLowerCase()

        return folded.startsWith(UTF8_PREFIX)
            ? folded.slice(UTF8_PREFIX.length)
            : folded
    }
}

Object.freeze(AltiumSchematicRecordFields.prototype)
Object.freeze(AltiumSchematicRecordFields)
