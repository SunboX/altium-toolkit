// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicDirectiveParser } from '../core/altium/SchematicDirectiveParser.mjs'

const PARAMETER_SET_RECORD = '43'
const PARAMETER_RECORD = '41'
// The historical parser hands a parameter set the parameters that store the
// owner index of the set, so one shared value links exactly the records of
// one call.
const SHARED_OWNER_INDEX = '0'

/**
 * Hands the parameter sets of natively numbered schematics the parameters
 * they own without changing the preserved historical parser.
 */
export class AltiumSchematicDirectiveSemanticsNormalizer {
    /**
     * Returns a structurally shared schematic view whose parameter sets
     * carry the parameters that address them as a native object number, and
     * whose differential pairs follow from those parameters. A parameter can
     * belong to records of many kinds, so the sets only change in a record
     * sequence that numbers all of its objects natively.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const semantics = schematic.directiveSemantics
        const positions = ownership.positionsOf(PARAMETER_SET_RECORD)

        if (!semantics || !positions.length || !ownership.numbersNatively) {
            return schematic
        }

        const parameterSets = positions.flatMap((position) =>
            AltiumSchematicDirectiveSemanticsNormalizer.#parameterSets(
                ownership,
                position
            )
        )

        return {
            ...schematic,
            directiveSemantics: {
                ...semantics,
                parameterSets,
                differentialPairs: parameterSets.filter(
                    (parameterSet) => parameterSet.isDifferentialPair
                )
            }
        }
    }

    /**
     * Normalizes one parameter set against the parameters it owns. The
     * historical parser sees just that set, so no other set can claim them.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the parameter set row.
     * @returns {Record<string, any>[]} The normalized set, or nothing when the historical parser rejects it.
     */
    static #parameterSets(ownership, position) {
        const children = ownership.childrenOf(position, PARAMETER_RECORD)
        const link = { OwnerIndex: SHARED_OWNER_INDEX }
        const { parameterSets } =
            SchematicDirectiveParser.parseDirectiveSemantics([
                ownership.record(position, link),
                ...children.map((child) => ownership.record(child, link))
            ])

        return parameterSets.map((parameterSet) => ({
            ...parameterSet,
            parameters: parameterSet.parameters.map((parameter, index) => ({
                ...parameter,
                ownerIndex: ownership.ownerIndexOf(children[index])
            }))
        }))
    }
}

Object.freeze(AltiumSchematicDirectiveSemanticsNormalizer.prototype)
Object.freeze(AltiumSchematicDirectiveSemanticsNormalizer)
