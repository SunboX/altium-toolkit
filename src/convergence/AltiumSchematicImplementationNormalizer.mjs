// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicBindingProvenanceParser } from '../core/altium/SchematicBindingProvenanceParser.mjs'
import { SchematicImplementationParser } from '../core/altium/SchematicImplementationParser.mjs'

const { parseNumericField } = ParserUtils
const PART_RECORD = '1'
const PARAMETER_RECORD = '41'
const MODEL_LIST_RECORD = '44'
const MODEL_RECORD = '45'
const MAP_LIST_RECORD = '46'
const MAP_DEFINER_RECORD = '47'
const PARAMETER_LIST_RECORD = '48'

/**
 * Links the model implementations of natively numbered schematics to the
 * part that owns them and to the records they own without changing the
 * preserved historical parsers.
 */
export class AltiumSchematicImplementationNormalizer {
    /**
     * Returns a structurally shared schematic view whose implementations
     * follow the nesting of native streams: a part owns a model list, the
     * list owns the models, and a model owns a map list with its map
     * definers and a parameter list with its parameters. The component
     * bindings follow the linked implementations. A document in which one of
     * these records does not address an earlier record of the kind that owns
     * it as a native object number keeps the historical read models.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const historical = schematic.implementations
        const positions = ownership.positionsOf(MODEL_RECORD)

        if (
            !historical ||
            !positions.length ||
            !ownership.ownsNatively(
                MODEL_LIST_RECORD,
                MODEL_RECORD,
                MAP_LIST_RECORD,
                MAP_DEFINER_RECORD,
                PARAMETER_LIST_RECORD
            )
        ) {
            return schematic
        }

        const partPositions = ownership.positionsOf(PART_RECORD)
        const partRecords = partPositions.map((position) =>
            ownership.record(position)
        )
        const partKeys = AltiumSchematicImplementationNormalizer.#partKeys(
            partPositions,
            partRecords
        )
        const implementations = positions.flatMap((position) =>
            AltiumSchematicImplementationNormalizer.#implementations(
                ownership,
                position,
                partKeys
            )
        )
        const bindings = SchematicBindingProvenanceParser.parse(partRecords, {
            implementations
        })

        return {
            ...schematic,
            implementations: {
                ...historical,
                components:
                    AltiumSchematicImplementationNormalizer.#componentLinks(
                        bindings
                    ),
                implementations
            },
            ...(bindings ? { bindings } : {})
        }
    }

    /**
     * Resolves the component key of every part through the historical
     * binding parser, which names the parts the same way the implementation
     * parser does.
     * @param {number[]} partPositions Array positions of the part rows.
     * @param {{ recordIndex: number, fields: Record<string, string | string[]> }[]} partRecords Part records in the same order.
     * @returns {Map<number, string>} Component key by array position of the part row.
     */
    static #partKeys(partPositions, partRecords) {
        const components =
            SchematicBindingProvenanceParser.parse(partRecords, null)
                ?.components || []

        return new Map(
            partPositions.map((position, index) => [
                position,
                components[index]?.componentKey || ''
            ])
        )
    }

    /**
     * Normalizes one model implementation against the records it owns and
     * names the part that owns it. The historical parser sees just that
     * model, so no other model can claim its records.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the model row.
     * @param {Map<number, string>} partKeys Component key by array position of the part row.
     * @returns {Record<string, any>[]} The normalized implementation.
     */
    static #implementations(ownership, position, partKeys) {
        const model = ownership.record(position)
        const list = ownership.ownerOf(position)
        // The historical parser keys a model list by its drawing order, and
        // the records of a model by the drawing order or else the record
        // index of that model.
        const listIndex =
            list < 0
                ? null
                : parseNumericField(
                      ownership.record(list).fields,
                      'IndexInSheet'
                  )
        const link = {
            OwnerIndex: String(
                parseNumericField(model.fields, 'IndexInSheet') ??
                    model.recordIndex ??
                    0
            )
        }
        const parsed = SchematicImplementationParser.parse([
            ...(listIndex === null ? [] : [ownership.record(list)]),
            listIndex === null
                ? model
                : ownership.record(position, { OwnerIndex: String(listIndex) }),
            ...AltiumSchematicImplementationNormalizer.#ownedPositions(
                ownership,
                position
            ).map((child) => ownership.record(child, link))
        ])
        const ownerComponentKey =
            (list < 0 ? '' : partKeys.get(ownership.ownerOf(list))) || ''

        return parsed.implementations.map(
            ({ key, recordKey, ...implementation }) => ({
                key,
                recordKey,
                ...(ownerComponentKey ? { ownerComponentKey } : {}),
                ...implementation
            })
        )
    }

    /**
     * Lists the map definers and parameters of one model in serialization
     * order: the ones the model owns itself and the ones its map lists and
     * parameter lists own.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the model row.
     * @returns {number[]} Array positions of the owned rows.
     */
    static #ownedPositions(ownership, position) {
        return [
            ...ownership.childrenOf(
                position,
                MAP_DEFINER_RECORD,
                PARAMETER_RECORD
            ),
            ...ownership
                .childrenOf(position, MAP_LIST_RECORD)
                .flatMap((list) =>
                    ownership.childrenOf(list, MAP_DEFINER_RECORD)
                ),
            ...ownership
                .childrenOf(position, PARAMETER_LIST_RECORD)
                .flatMap((list) => ownership.childrenOf(list, PARAMETER_RECORD))
        ].sort((left, right) => left - right)
    }

    /**
     * Lists the parts that carry implementations with the keys of those
     * implementations, as the historical implementation parser does.
     * @param {Record<string, any> | null} bindings Component bindings of the linked implementations.
     * @returns {Record<string, any>[]}
     */
    static #componentLinks(bindings) {
        return (bindings?.components || [])
            .filter((component) => component.implementationKeys.length)
            .map((component) => ({
                componentKey: component.componentKey,
                recordKey: component.recordKey,
                ...(component.uniqueId ? { uniqueId: component.uniqueId } : {}),
                ...(component.libReference
                    ? { libReference: component.libReference }
                    : {}),
                implementationKeys: component.implementationKeys
            }))
    }
}

Object.freeze(AltiumSchematicImplementationNormalizer.prototype)
Object.freeze(AltiumSchematicImplementationNormalizer)
