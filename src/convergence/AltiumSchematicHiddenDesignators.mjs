// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumRecordReader } from './AltiumRecordReader.mjs'
import { AltiumRecordTexts } from './AltiumRecordTexts.mjs'

const LINE_BREAKS = /[\r\n]/gu
const PART_RECORD = '1'
const DESIGNATOR = 'designator'
// Texts that can hold a placed part or a designator. No other record says
// anything here, so all others stay unread.
const RELEVANT_TEXT = /RECORD[\t ]*=[\t ]*1[\t ]*(?:\||$)|designator/iu

/**
 * Marks the placed parts of a schematic whose designators are hidden, the
 * way the historical resolver finds them: in the printable text of the whole
 * file, by the designators that stand between one part and the next.
 */
export class AltiumSchematicHiddenDesignators {
    /**
     * Marks the parts of a schematic in place.
     * @param {{ uniqueId?: string, schematicDesignatorVisible?: boolean }[]} components Placed parts of the model.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {void}
     */
    static mark(components, arrayBuffer) {
        if (!components.length) return

        const hidden = AltiumSchematicHiddenDesignators.#uniqueIds(arrayBuffer)

        for (const component of components) {
            if (hidden.has(String(component.uniqueId || ''))) {
                component.schematicDesignatorVisible = false
            }
        }
    }

    /**
     * Collects the parts of which every designator is hidden.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {Set<string>} Unique ids.
     */
    static #uniqueIds(arrayBuffer) {
        const field = AltiumSchematicHiddenDesignators.#field
        const parts = []

        for (const text of AltiumRecordTexts.read(arrayBuffer)) {
            if (!RELEVANT_TEXT.test(text.replace(LINE_BREAKS, ''))) continue

            const { fields } = AltiumRecordReader.readRecord(text)

            if (field(fields, 'RECORD') === PART_RECORD) {
                parts.push({
                    uniqueId:
                        field(fields, 'UniqueID') || field(fields, 'UniqueId'),
                    designators: []
                })
            } else if (
                field(fields, 'Name').trim().toLowerCase() === DESIGNATOR
            ) {
                parts
                    .at(-1)
                    ?.designators.push(
                        field(fields, 'IsHidden').trim().toUpperCase() === 'T'
                    )
            }
        }

        return new Set(
            parts
                .filter(
                    ({ uniqueId, designators }) =>
                        uniqueId &&
                        designators.length &&
                        designators.every((isHidden) => isHidden)
                )
                .map(({ uniqueId }) => uniqueId)
        )
    }

    /**
     * Reads the first value of one field.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @param {string} name Field name.
     * @returns {string} Value, or an empty string.
     */
    static #field(fields, name) {
        const value = fields[name]

        return String((Array.isArray(value) ? value[0] : value) || '')
    }
}

Object.freeze(AltiumSchematicHiddenDesignators.prototype)
Object.freeze(AltiumSchematicHiddenDesignators)
