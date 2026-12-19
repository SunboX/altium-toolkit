// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const FIRST_ORDINAL = 2

/**
 * Gives the elements of one type ids that name one element each.
 */
export class CircuitJsonDistinctIds {
    /**
     * Picks one id per element. The first element that asks for an id in the
     * first place keeps it, so an id that a single element asks for never
     * changes. A later element takes the first of its further ids that is
     * free, and otherwise its last one with an ordinal.
     * @param {string[][]} candidates Per element the ids it asks for, the preferred one first.
     * @param {Iterable<string>} [taken] Ids that other elements carry.
     * @returns {string[]} One distinct id per element.
     */
    static assign(candidates, taken = []) {
        const used = new Set(taken)
        const preferred = candidates.map(([id]) =>
            CircuitJsonDistinctIds.#claim(used, id)
        )
        const ordinals = new Map()

        return candidates.map(
            (ids, index) =>
                preferred[index] ??
                CircuitJsonDistinctIds.#furtherId(ids, used, ordinals)
        )
    }

    /**
     * Returns the rows of a model with one id per schematic element. Only
     * the later one of two rows that share an id is replaced. Elements that
     * others refer to need distinct ids before the references are written,
     * because a reference cannot tell afterwards which of them it meant.
     * @param {object[]} model Canonical rows.
     * @returns {object[]} Rows in the same order.
     */
    static project(model) {
        const positionsByType = new Map()

        for (const [position, element] of model.entries()) {
            const type = String(element?.type || '')

            if (!type.startsWith('schematic_') || !element[type + '_id']) {
                continue
            }

            if (!positionsByType.has(type)) positionsByType.set(type, [])
            positionsByType.get(type).push(position)
        }

        const result = [...model]

        for (const [type, positions] of positionsByType) {
            const field = type + '_id'
            const ids = CircuitJsonDistinctIds.assign(
                positions.map((position) => [model[position][field]])
            )

            for (const [index, position] of positions.entries()) {
                if (model[position][field] !== ids[index]) {
                    result[position] = {
                        ...model[position],
                        [field]: ids[index]
                    }
                }
            }
        }

        return result
    }

    /**
     * Takes one id unless another element carries it.
     * @param {Set<string>} used Ids in use.
     * @param {string} id Requested id.
     * @returns {string | null} The id, or null when it is in use.
     */
    static #claim(used, id) {
        if (used.has(id)) return null
        used.add(id)

        return id
    }

    /**
     * Finds the id of an element whose preferred id is in use.
     * @param {string[]} ids Ids the element asks for, the preferred one first.
     * @param {Set<string>} used Ids in use.
     * @param {Map<string, number>} ordinals Next ordinal by id.
     * @returns {string}
     */
    static #furtherId(ids, used, ordinals) {
        const free = ids.find((id) => !used.has(id))

        if (free !== undefined) {
            return CircuitJsonDistinctIds.#claim(used, free)
        }

        const base = ids.at(-1)
        let ordinal = ordinals.get(base) ?? FIRST_ORDINAL

        while (used.has(base + '_' + ordinal)) ordinal += 1
        ordinals.set(base, ordinal + 1)

        return CircuitJsonDistinctIds.#claim(used, base + '_' + ordinal)
    }
}

Object.freeze(CircuitJsonDistinctIds.prototype)
Object.freeze(CircuitJsonDistinctIds)
