// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicComponentTextResolver } from '../core/altium/SchematicComponentTextResolver.mjs'
import { AltiumSchematicComponentDesignators } from './AltiumSchematicComponentDesignators.mjs'
import { AltiumSchematicNetNaming } from './AltiumSchematicNetNaming.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

// Field name under which the historical resolver looks for a designator.
const DESIGNATOR_NAME = 'Designator'
// Designator the historical parser gives a component it finds none for.
const UNKNOWN_DESIGNATOR = 'U?'

/**
 * Names every component of a schematic after its own designator record. The
 * preserved historical parser takes the first text of a component that goes
 * by the name `Designator`. A component can carry a parameter of that name
 * as well, and the parameter then hid the designator of the component.
 */
export class AltiumSchematicComponentNameNormalizer {
    /**
     * Returns a structurally shared document view whose components carry the
     * designator their own record stores. The record alone decides, whatever
     * it is called: its text is the designator, a record without a text
     * leaves the component without one, and the historical resolver settles a
     * text that stands for another one. The nets name their pins and their
     * aliases after the same designators, and the parts list follows them. A
     * component whose record is not known keeps its designator. The text
     * rows of the sheet stay as they are; they alone carry the letter of a
     * part of a multi-part component.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic

        if (!Array.isArray(schematic?.components)) return documentModel

        const rows = AltiumSchematicComponentDesignators.rows(schematic)
        let isRenamed = false
        const components = schematic.components.map((component, index) => {
            const designator =
                AltiumSchematicComponentNameNormalizer.#designator(
                    component,
                    rows[index],
                    schematic.texts
                )
            if (designator === component.designator) return component

            isRenamed = true

            return { ...component, designator }
        })

        if (!isRenamed) return documentModel

        const renamed = { ...schematic, components }

        return {
            ...documentModel,
            schematic: {
                ...renamed,
                ...(Array.isArray(schematic.nets)
                    ? {
                          nets: AltiumSchematicComponentNameNormalizer.#nets(
                              schematic.nets,
                              AltiumSchematicComponentDesignators.byOwnerIndex(
                                  renamed
                              )
                          )
                      }
                    : {})
            },
            ...(Array.isArray(documentModel.bom)
                ? {
                      bom: AltiumSchematicComponentNameNormalizer.#bom(
                          components
                      )
                  }
                : {})
        }
    }

    /**
     * Resolves the designator of one component from its own record the way
     * the historical parser does.
     * @param {Record<string, any>} component Component row.
     * @param {Record<string, any> | undefined} row Ownership row of its designator record.
     * @param {Record<string, any>[] | undefined} texts Text rows of the sheet.
     * @returns {string}
     */
    static #designator(component, row, texts) {
        if (!row) return component.designator

        return (
            SchematicComponentTextResolver.resolveDesignator(
                [
                    {
                        fields: AltiumSchematicRecordFields.view(row.fields, {
                            Name: DESIGNATOR_NAME
                        })
                    }
                ],
                texts || [],
                component
            ) ?? UNKNOWN_DESIGNATOR
        )
    }

    /**
     * Names the pins of the nets after their components, and the aliases of
     * a net without a name after its pins.
     * @param {Record<string, any>[]} nets Nets of the schematic.
     * @param {Map<string, string>} designators Component designators by owner index.
     * @returns {Record<string, any>[]} Nets, unchanged where no pin changes.
     */
    static #nets(nets, designators) {
        return nets.map((net) => {
            let isRenamed = false
            const pins = (net?.pins || []).map((pin) => {
                const componentDesignator = designators.get(
                    String(pin?.ownerIndex || '').trim()
                )
                if (
                    !componentDesignator ||
                    componentDesignator === pin.componentDesignator
                ) {
                    return pin
                }

                isRenamed = true

                return { ...pin, componentDesignator }
            })

            return isRenamed
                ? {
                      ...net,
                      // Only a net without an explicit name has aliases.
                      ...(net.aliasCandidates
                          ? AltiumSchematicNetNaming.implicit(pins)
                          : {}),
                      pins
                  }
                : net
        })
    }

    /**
     * Groups the components into the rows of the parts list the way the
     * historical parser does: one row for each library component and value,
     * in the numeric order of the designators.
     * @param {Record<string, any>[]} components Component rows.
     * @returns {{ designators: string[], quantity: number, pattern: string, source: string, value: string }[]}
     */
    static #bom(components) {
        const rows = new Map()
        const compare = (left, right) =>
            left.localeCompare(right, undefined, { numeric: true })

        for (const component of components) {
            const source = component.libReference
            const value = component.value || source
            const key = source + '::' + value

            if (!rows.has(key)) {
                rows.set(key, {
                    designators: [],
                    quantity: 0,
                    pattern: '',
                    source,
                    value
                })
            }

            const row = rows.get(key)
            row.designators.push(component.designator)
            row.quantity += 1
        }

        for (const row of rows.values()) row.designators.sort(compare)

        return [...rows.values()].sort((left, right) =>
            compare(left.designators[0], right.designators[0])
        )
    }
}

Object.freeze(AltiumSchematicComponentNameNormalizer.prototype)
Object.freeze(AltiumSchematicComponentNameNormalizer)
