// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicFractionCompanions } from './AltiumSchematicFractionCompanions.mjs'

const { join, joinCompact, wholeName } = AltiumSchematicFractionCompanions
// Marks a field whose value the record repeats as UTF-8 text.
const UTF8_PREFIX = '%UTF8%'
// The record parser drops line breaks and trims this space around a field,
// its name and its value.
const LINE_BREAKS = /[\r\n]/gu
const OUTER_SPACE = /^[\t ]+|[\t ]+$/gu
const TRAILING_SPACE = /[\t\r\n ]+$/u

/**
 * Rewrites the text of one schematic record so that every number stands in a
 * single field. The historical parser reads a number from one field and
 * accepts decimals there, so it reads the joined number without knowing its
 * companion.
 */
export class AltiumSchematicFractionRecordText {
    /**
     * Returns the record text with every fraction companion joined into the
     * field it completes. The text keeps its length and its number of field
     * separators, so the record keeps its place in the stream: the whole
     * field takes over the span of its companion, and the companion leaves
     * an empty field that the record parser skips. A companion without a
     * whole field becomes that field in place. Fields that a record names
     * more than once are ambiguous and stay as they are.
     * @param {string} text Fields of one record, separated by vertical bars.
     * @returns {string} Rewritten text of the same length, or the given text when no companion joins.
     */
    static join(text) {
        const segments = text.split('|')
        const fields = segments.map((segment) =>
            AltiumSchematicFractionRecordText.#field(segment)
        )
        const positions = new Map()

        for (const [index, field] of fields.entries()) {
            // The parser files a UTF-8 field under its plain name as well.
            // Minus one marks a name with more than one value.
            if (field?.name) {
                positions.set(
                    field.name,
                    field.encoded || positions.has(field.name) ? -1 : index
                )
            }
        }

        let changed = false

        for (const [index, field] of fields.entries()) {
            const whole = field ? wholeName(field.key) : ''
            if (!whole || positions.get(field.name) !== index) continue

            const wholeIndex = positions.get(whole.toLowerCase())
            if (wholeIndex === undefined) {
                const lone = AltiumSchematicFractionRecordText.#lone(
                    whole,
                    field.value,
                    segments[index]
                )
                if (lone === null) continue
                segments[index] = lone
            } else {
                const pair =
                    wholeIndex < 0
                        ? null
                        : AltiumSchematicFractionRecordText.#pair(
                              fields[wholeIndex],
                              field.value,
                              segments[wholeIndex],
                              segments[index]
                          )
                if (pair === null) continue
                segments[wholeIndex] = pair
                segments[index] = ''
            }

            changed = true
        }

        return changed ? segments.join('|') : text
    }

    /**
     * Reads one segment the way the record parser reads a field.
     * @param {string} segment Text between two separators.
     * @returns {{ key: string, name: string, encoded: boolean, value: string } | null} Field name as written, its lower-case plain name, whether it marks UTF-8 text, and its value; null for a segment without a field.
     */
    static #field(segment) {
        const text = segment.replace(LINE_BREAKS, '').replace(OUTER_SPACE, '')
        const separator = text.indexOf('=')
        if (separator < 0) return null

        const key = text.slice(0, separator).replace(OUTER_SPACE, '')
        const encoded = key.startsWith(UTF8_PREFIX)

        return {
            key,
            name: (encoded ? key.slice(UTF8_PREFIX.length) : key).toLowerCase(),
            encoded,
            value: text.slice(separator + 1).replace(OUTER_SPACE, '')
        }
    }

    /**
     * Joins a companion into the segment of its whole field.
     * @param {{ key: string, value: string }} whole Whole field.
     * @param {string} fraction Value of the companion field.
     * @param {string} wholeSegment Segment of the whole field.
     * @param {string} companionSegment Segment of the companion field.
     * @returns {string | null} Segment as long as both segments together, or null when the fields do not join.
     */
    static #pair(whole, fraction, wholeSegment, companionSegment) {
        const number = join(whole.value, fraction)

        return number === null
            ? null
            : AltiumSchematicFractionRecordText.#fit(
                  whole.key + '=' + number,
                  AltiumSchematicFractionRecordText.#tail(wholeSegment) +
                      AltiumSchematicFractionRecordText.#tail(companionSegment),
                  wholeSegment.length + companionSegment.length
              )
    }

    /**
     * Turns a companion without a whole field into that field.
     * @param {string} whole Name of the whole field.
     * @param {string} fraction Value of the companion field.
     * @param {string} segment Segment of the companion field.
     * @returns {string | null} Segment of the same length, or null when the companion stores no number.
     */
    static #lone(whole, fraction, segment) {
        const tail = AltiumSchematicFractionRecordText.#tail(segment)

        // The decimal text of fewer than ten hundred-thousandths is longer
        // than its companion; their count with its exponent always fits.
        for (const number of [
            join(undefined, fraction),
            joinCompact(fraction)
        ]) {
            const field =
                number === null
                    ? null
                    : AltiumSchematicFractionRecordText.#fit(
                          whole + '=' + number,
                          tail,
                          segment.length
                      )
            if (field !== null) return field
        }

        return null
    }

    /**
     * Returns the space that ends a segment. It holds the line breaks of a
     * record that is written as lines of text, so it stays where it is.
     * @param {string} segment Text between two separators.
     * @returns {string} Trailing space.
     */
    static #tail(segment) {
        return TRAILING_SPACE.exec(segment)?.[0] || ''
    }

    /**
     * Pads one rewritten field to the span it has to fill. The padding goes
     * in front of the name, where the record parser trims it, so the text
     * never ends in space it did not end in before.
     * @param {string} field Field name, separator and value.
     * @param {string} tail Trailing space of the span.
     * @param {number} length Length of the span.
     * @returns {string | null} Padded segment, or null when the field does not fit.
     */
    static #fit(field, tail, length) {
        const padding = length - field.length - tail.length

        return padding < 0 ? null : ' '.repeat(padding) + field + tail
    }
}

Object.freeze(AltiumSchematicFractionRecordText.prototype)
Object.freeze(AltiumSchematicFractionRecordText)
