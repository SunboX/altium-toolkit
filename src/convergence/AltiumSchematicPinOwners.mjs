// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicComponentDesignators } from './AltiumSchematicComponentDesignators.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'

const COMPONENT_RECORD = '1'
const PIN_RECORD = '2'

/**
 * Resolves the component that owns the pins of a schematic from the records
 * of the sheet, so the owner of a pin does not depend on a wire at the pin.
 */
export class AltiumSchematicPinOwners {
    /**
     * Maps the owner indexes that pins store to the component they address.
     * An owner index is read as a native object number where the pins of the
     * document bear that out, and through the historical owner lookup
     * otherwise. An owner index that leads to no component is not listed.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {Map<string, Record<string, any>>} Components by owner index.
     */
    static componentsByOwnerIndex(schematic) {
        const components = Array.isArray(schematic?.components)
            ? schematic.components
            : []

        return (
            AltiumSchematicPinOwners.#nativeOwners(schematic, components) ||
            AltiumSchematicPinOwners.#historicalOwners(schematic, components)
        )
    }

    /**
     * Resolves the owners of all pins as native object numbers. A number
     * that addresses no earlier object leaves its pin without an owner. A
     * pin whose number addresses anything but a component shows that the
     * numbers of the document carry another identity.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @param {Record<string, any>[]} components Normalized components.
     * @returns {Map<string, Record<string, any>> | null} Components by owner index, or null when the pins are not numbered natively.
     */
    static #nativeOwners(schematic, components) {
        const ownership = AltiumSchematicNativeOwnership.of(schematic)
        if (!ownership) return null

        // The component list holds one entry per component record, in the
        // order of the records.
        const positions = ownership.positionsOf(COMPONENT_RECORD)
        if (positions.length !== components.length) return null

        const componentsByPosition = new Map(
            positions.map((position, index) => [position, components[index]])
        )
        const owners = new Map()

        for (const pin of ownership.positionsOf(PIN_RECORD)) {
            const owner = ownership.ownerOf(pin)
            if (owner < 0) continue
            if (!componentsByPosition.has(owner)) return null

            owners.set(
                ownership.ownerIndexOf(pin).trim(),
                componentsByPosition.get(owner)
            )
        }

        return owners.size ? owners : null
    }

    /**
     * Resolves the owner indexes the way the historical net builder does,
     * for records whose object numbers are not known.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @param {Record<string, any>[]} components Normalized components.
     * @returns {Map<string, Record<string, any>>} Components by owner index.
     */
    static #historicalOwners(schematic, components) {
        const componentsByDesignator = new Map()

        for (const component of components) {
            const designator = String(component?.designator || '').trim()

            if (designator && !componentsByDesignator.has(designator)) {
                componentsByDesignator.set(designator, component)
            }
        }

        return new Map(
            [
                ...AltiumSchematicComponentDesignators.byOwnerIndex(schematic)
            ].map(([ownerIndex, designator]) => [
                ownerIndex,
                componentsByDesignator.get(designator)
            ])
        )
    }
}

Object.freeze(AltiumSchematicPinOwners.prototype)
Object.freeze(AltiumSchematicPinOwners)
