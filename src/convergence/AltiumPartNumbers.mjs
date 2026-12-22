// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbPartIds } from './AltiumPcbPartIds.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

const MANUFACTURER_WORD = /\b(?:manufacturer|manuf|mfr|mfg|mnf|maker)/u
// A name ends with what it states: `Manufacturer Part Number URL` is an address.
const PART_NUMBER_WORD = /(?:part|pn|number|num|no|nr)$/u
// A value such as `=Order Code` shows another parameter of the part.
const REFERENCE = /^=\s*(.+)$/u

/**
 * Tells the library entry of a part from the number of its manufacturer. The
 * historical adapter states the library entry as that number.
 */
export class AltiumPartNumbers {
    /**
     * Moves the library entry of every part to `library_reference` and takes
     * the number of the manufacturer from the parameters of the part.
     * @param {object[]} adapted Rows of the historical adapter.
     * @param {Record<string, any>} native Native document.
     * @returns {object[]} Rows with real part numbers only.
     */
    static project(adapted, native) {
        const numbers = AltiumPartNumbers.#boardNumbers(native)

        return adapted.map((element) => {
            if (element?.type !== 'source_component') return element

            const { manufacturer_part_number: library, ...row } = element
            const number = numbers.get(row.source_component_id)

            return {
                ...row,
                ...(library ? { library_reference: library } : {}),
                ...(number ? { manufacturer_part_number: number } : {})
            }
        })
    }

    /**
     * Reads the number of a manufacturer from the parameters of a part.
     * @param {Record<string, unknown> | undefined} parameters Parameters by name.
     * @returns {string} Empty for a part that states none.
     */
    static ofParameters(parameters) {
        for (const [name, value] of Object.entries(parameters || {})) {
            const number = AltiumPartNumbers.#shownText(value, parameters)
            // Signs alone, such as `*`, only mark an empty parameter.
            if (
                /[\p{L}\p{N}]/u.test(number) &&
                AltiumPartNumbers.#namesPartNumber(name)
            ) {
                return number
            }
        }

        return ''
    }

    /**
     * Follows a value to the parameter that it shows. A reference to a missing
     * parameter, or one that leads back to itself, shows nothing.
     * @param {unknown} value Value of a parameter.
     * @param {Record<string, unknown>} parameters Parameters of the same part.
     * @returns {string}
     */
    static #shownText(value, parameters) {
        const seen = new Set()
        let text = String(value ?? '').trim()

        for (;;) {
            const name = REFERENCE.exec(text)?.[1].trim().toLowerCase()
            if (!name) return text
            if (seen.has(name)) return ''

            seen.add(name)
            const shown = Object.entries(parameters).find(
                ([key]) => key.trim().toLowerCase() === name
            )
            text = String(shown?.[1] ?? '').trim()
        }
    }

    /**
     * Lists the numbers that the parts of a board state.
     * @param {Record<string, any>} native Native document.
     * @returns {Map<string, string>} Numbers by source component id.
     */
    static #boardNumbers(native) {
        const numbers = new Map()
        if (!native?.pcb) return numbers

        const idScope = Primitives.idScope(
            native,
            Primitives.sourceFormat(native)
        )
        for (const { component, sourceComponentId } of AltiumPcbPartIds.byKey(
            idScope,
            native.pcb
        ).values()) {
            const number = AltiumPartNumbers.ofParameters(component?.parameters)
            if (number && !numbers.has(sourceComponentId)) {
                numbers.set(sourceComponentId, number)
            }
        }

        return numbers
    }

    /**
     * Tells whether a parameter holds the number of a manufacturer. Its words
     * may be parted by spaces, underscores, or capital letters. A `#` stands
     * for the word number, but `#2` counts the manufacturers.
     * @param {string} name Name of the parameter.
     * @returns {boolean}
     */
    static #namesPartNumber(name) {
        const words = String(name || '')
            .replace(/([a-z])([A-Z])/gu, '$1 $2')
            .toLowerCase()
            .replace(/#(?!\s*\d)/gu, ' number ')
            .replace(/[^a-z]+/gu, ' ')
            .trim()

        return (
            /\bmpn$/u.test(words) ||
            (MANUFACTURER_WORD.test(words) && PART_NUMBER_WORD.test(words))
        )
    }
}

Object.freeze(AltiumPartNumbers.prototype)
Object.freeze(AltiumPartNumbers)
