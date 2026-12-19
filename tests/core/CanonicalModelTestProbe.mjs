// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumCircuitJsonProjection } from '../../src/convergence/AltiumCircuitJsonProjection.mjs'
import { CircuitJsonModelAdapter } from '../../src/core/circuit-json/CircuitJsonModelAdapter.mjs'

/**
 * Checks the identities of canonical documents: which ids several elements of
 * one type share, and which references do not name exactly one element.
 */
export class CanonicalModelTestProbe {
    /**
     * Projects a schematic without native records, as a caller may compose
     * it.
     * @param {Record<string, any>} schematic Composed native schematic.
     * @returns {object[]} Canonical rows.
     */
    static projectComposed(schematic) {
        const native = {
            fileName: 'composed.SchDoc',
            fileType: 'SchDoc',
            kind: 'schematic',
            schematic
        }

        return AltiumCircuitJsonProjection.project(
            CircuitJsonModelAdapter.fromRendererModel(native),
            native
        )
    }

    /**
     * Lists every id that more than one element of a type carries.
     * @param {object[]} model Canonical rows.
     * @returns {string[]} One `type id count` entry per shared id.
     */
    static sharedIds(model) {
        return [...CanonicalModelTestProbe.#elementCounts(model)]
            .filter(([, count]) => count > 1)
            .map(([key, count]) => key + ' ' + count)
    }

    /**
     * Lists every reference that names no element or several of them.
     * @param {{ model: object[], assets?: { id: string }[] }} document Canonical document.
     * @returns {string[]} One `type.field id count` entry per loose reference.
     */
    static looseReferences(document) {
        const counts = CanonicalModelTestProbe.#elementCounts(document.model)

        for (const asset of document.assets || []) {
            counts.set('asset ' + asset.id, 1)
        }

        return document.model.flatMap((element) =>
            CanonicalModelTestProbe.#references(element)
                .map(({ field, type, id }) => ({
                    name: element.type + '.' + field + ' ' + id,
                    count: counts.get(type + ' ' + id) || 0
                }))
                .filter(({ count }) => count !== 1)
                .map(({ name, count }) => name + ' ' + count)
        )
    }

    /**
     * Returns the rows of one element type.
     * @param {object[]} model Canonical rows.
     * @param {string} type Element type.
     * @returns {Record<string, any>[]}
     */
    static rows(model, type) {
        return model.filter((element) => element.type === type)
    }

    /**
     * Returns the ids of one element type without the document scope they
     * start with.
     * @param {object[]} model Canonical rows.
     * @param {string} type Element type.
     * @returns {string[]}
     */
    static ids(model, type) {
        return CanonicalModelTestProbe.rows(model, type).map((element) => {
            const id = element[type + '_id']

            return id.slice(id.indexOf('_' + type + '_') + type.length + 2)
        })
    }

    /**
     * Counts the elements by type and id.
     * @param {object[]} model Canonical rows.
     * @returns {Map<string, number>}
     */
    static #elementCounts(model) {
        const counts = new Map()

        for (const element of model) {
            const id = element[element.type + '_id']
            if (id === undefined) continue

            const key = element.type + ' ' + id
            counts.set(key, (counts.get(key) || 0) + 1)
        }

        return counts
    }

    /**
     * Lists the references of one element. A field names the type it refers
     * to, in the plural for a list and with a prefix for a connection.
     * @param {Record<string, any>} element Canonical row.
     * @returns {{ field: string, type: string, id: string }[]}
     */
    static #references(element) {
        return Object.entries(element)
            .filter(
                ([field]) =>
                    /_ids?$/u.test(field) && field !== element.type + '_id'
            )
            .flatMap(([field, value]) =>
                [value].flat().map((id) => ({
                    field,
                    type: field
                        .replace(/^connected_/u, '')
                        .replace(/_ids?$/u, ''),
                    id
                }))
            )
    }
}
