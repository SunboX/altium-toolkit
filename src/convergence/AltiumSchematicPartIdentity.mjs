// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumSchematicPartOwners } from './AltiumSchematicPartOwners.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const SOURCE_ROW = 'source_component'
const DRAWN_ROW = 'schematic_component'
// Character that stands for the missing number of a designator until the
// document is annotated.
const UNANNOTATED = '?'
// A part record states one part more than its component has, so a component
// of a single part states two.
const SINGLE_PART_COUNT = 2

/**
 * Names the placed parts of a schematic and the components they belong to.
 * Every part is drawn on its own, so it has its own `schematic_component`.
 * The parts of one multi-part component share their `source_component`.
 */
export class AltiumSchematicPartIdentity {
    /** @type {AltiumSchematicPartOwners} */
    #owners

    /** @type {number[]} */
    #firstParts

    /** @type {string[]} */
    #drawnIds

    /** @type {string[]} */
    #sourceIds

    /** @type {Map<string, number[]>} */
    #partsByDesignator

    /**
     * Names the parts of one schematic.
     * @param {object[]} model Rows of the historical adapter.
     * @param {Record<string, any>} schematic Native schematic.
     * @param {string} idScope Document id scope.
     */
    constructor(model, schematic, idScope) {
        const parts = Primitives.array(schematic?.components)

        this.#owners = AltiumSchematicPartOwners.of(schematic)
        this.#firstParts = AltiumSchematicPartIdentity.#groupParts(
            parts,
            this.#owners
        )
        this.#drawnIds = CircuitJsonDistinctIds.assign(
            parts.map((part, index) =>
                AltiumSchematicPartIdentity.#ids(
                    idScope,
                    DRAWN_ROW,
                    part,
                    index
                )
            )
        )
        this.#sourceIds = AltiumSchematicPartIdentity.#sourceIdsOf(
            model,
            parts,
            this.#firstParts,
            idScope
        )
        this.#partsByDesignator = new Map()

        for (const [index, part] of parts.entries()) {
            const designator = part?.designator
            if (!this.#partsByDesignator.has(designator)) {
                this.#partsByDesignator.set(designator, [])
            }
            this.#partsByDesignator.get(designator).push(index)
        }
    }

    /**
     * Returns the lookup of the drawn component that owns a native row.
     * @returns {{ of: (row: object) => string | undefined }} Canonical `schematic_component` id by owned row.
     */
    get ownerIds() {
        return {
            of: (row) =>
                this.#drawnIds[
                    this.#owners.partOf(row?.ownerIndex, row?.recordType)
                ]
        }
    }

    /**
     * Returns the canonical ids of all components the parts belong to.
     * @returns {Set<string>}
     */
    get sourceIds() {
        return new Set(this.#sourceIds)
    }

    /**
     * Returns the component that owns one pin.
     * @param {unknown} ownerIndex Owner index of the pin.
     * @param {unknown} designator Recovered designator of the owner.
     * @returns {string | undefined} Canonical source component id.
     */
    sourceIdOfPin(ownerIndex, designator) {
        return this.#sourceIds[this.#partOfPin(ownerIndex, designator)]
    }

    /**
     * Returns the part that one pin is drawn with.
     * @param {unknown} ownerIndex Owner index of the pin.
     * @param {unknown} designator Recovered designator of the owner.
     * @returns {string | undefined} Canonical drawn component id.
     */
    drawnIdOfPin(ownerIndex, designator) {
        return this.#drawnIds[this.#partOfPin(ownerIndex, designator)]
    }

    /**
     * Writes the ids into the rows of the historical adapter, which lists
     * every part as its source component followed by its drawn component. The
     * first part of a component keeps the source row for all of them.
     * @param {object[]} model Canonical rows.
     * @returns {object[]} Rows with distinct component ids.
     */
    project(model) {
        const result = []
        let part = 0

        for (const [position, element] of model.entries()) {
            const isDrawn = element?.type === DRAWN_ROW

            if (part >= this.#drawnIds.length) {
                result.push(element)
            } else if (isDrawn) {
                result.push({
                    ...element,
                    schematic_component_id: this.#drawnIds[part],
                    source_component_id: this.#sourceIds[part]
                })
            } else if (
                element?.type !== SOURCE_ROW ||
                model[position + 1]?.type !== DRAWN_ROW
            ) {
                result.push(element)
            } else if (this.#firstParts[part] === part) {
                result.push({
                    ...element,
                    source_component_id: this.#sourceIds[part]
                })
            }

            if (isDrawn) part += 1
        }

        return result
    }

    /**
     * Finds the part that owns one pin. Native object numbers state it.
     * Otherwise the designator that the native nets recovered for the pin
     * decides, and the owner index tells the parts apart that share it.
     * @param {unknown} ownerIndex Owner index of the pin.
     * @param {unknown} designator Recovered designator of the owner.
     * @returns {number | undefined} Part position.
     */
    #partOfPin(ownerIndex, designator) {
        const owner = this.#owners.partOf(ownerIndex)
        const named = this.#owners.isNative
            ? []
            : this.#partsByDesignator.get(designator) || []

        return named.length && !named.includes(owner) ? named[0] : owner
    }

    /**
     * Finds the component of every part. The parts of one component carry
     * the same designator, come from the same library component and differ in
     * their part number. A part number that a component holds already starts
     * the next component of that designator. A designator that is not
     * annotated yet names no component, so its parts stay on their own.
     * @param {Record<string, any>[]} parts Placed parts.
     * @param {AltiumSchematicPartOwners} owners Records of the parts.
     * @returns {number[]} Per part the position of the first part of its component.
     */
    static #groupParts(parts, owners) {
        const components = new Map()

        return parts.map((part, index) => {
            const designator = String(part?.designator || '').trim()
            const partCount = Number(owners.field(index, 'PartCount'))

            if (
                !designator ||
                designator.includes(UNANNOTATED) ||
                !(partCount > SINGLE_PART_COUNT)
            ) {
                return index
            }

            const key = JSON.stringify([
                designator,
                String(part?.libReference || ''),
                partCount
            ])
            const partNumber = owners.field(index, 'CurrentPartId')

            if (!components.has(key)) components.set(key, [])

            let component = components
                .get(key)
                .find((candidate) => !candidate.partNumbers.has(partNumber))

            if (!component) {
                component = { first: index, partNumbers: new Set() }
                components.get(key).push(component)
            }

            component.partNumbers.add(partNumber)

            return component.first
        })
    }

    /**
     * Names the component of every part. Rows that the adapter added for
     * owners outside the schematic keep their ids.
     * @param {object[]} model Rows of the historical adapter.
     * @param {Record<string, any>[]} parts Placed parts.
     * @param {number[]} firstParts First part of the component of every part.
     * @param {string} idScope Document id scope.
     * @returns {string[]} Canonical source component id by part position.
     */
    static #sourceIdsOf(model, parts, firstParts, idScope) {
        const components = [...new Set(firstParts)]
        const candidates = components.map((index) =>
            AltiumSchematicPartIdentity.#ids(
                idScope,
                SOURCE_ROW,
                parts[index],
                index
            )
        )
        const preferred = new Set(candidates.map(([id]) => id))
        const ids = CircuitJsonDistinctIds.assign(
            candidates,
            model
                .filter((element) => element?.type === SOURCE_ROW)
                .map((element) => element.source_component_id)
                .filter((id) => !preferred.has(id))
        )
        const idsByComponent = new Map(
            components.map((index, position) => [index, ids[position]])
        )

        return firstParts.map((index) => idsByComponent.get(index))
    }

    /**
     * Lists the ids one part asks for: the one its designator gives it, as
     * the historical adapter forms it, and one with its unique id for a part
     * whose designator names an earlier one.
     * @param {string} idScope Document id scope.
     * @param {string} type Element type.
     * @param {Record<string, any>} part Placed part.
     * @param {number} index Part position.
     * @returns {string[]}
     */
    static #ids(idScope, type, part, index) {
        const name = part?.designator || part?.name || index
        const ids = [Primitives.id(idScope, [type, name])]

        if (part?.uniqueId) {
            ids.push(Primitives.id(idScope, [type, name, part.uniqueId]))
        }

        return ids
    }
}

Object.freeze(AltiumSchematicPartIdentity.prototype)
Object.freeze(AltiumSchematicPartIdentity)
