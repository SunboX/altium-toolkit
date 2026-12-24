// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

const LINKS = Object.freeze([
    'componentIndex',
    'netIndex',
    'polygonIndex',
    'ownerIndex'
])

/**
 * Leaves out the links of primitives that have no owner. The binary decoder
 * states them as null, which the historical parser would take for the first
 * net or part.
 *
 * The rows are written anew. Deleting a property switches an object to a form
 * that takes many times longer to read and to copy, and most rows of a board
 * miss at least one owner.
 */
export class AltiumPcbOwnerLinks {
    /**
     * Replaces the rows without an owner in all lists.
     * @param {Record<string, object[]>} collections Freshly decoded primitives by kind.
     * @returns {void}
     */
    static normalize(collections) {
        const lists = Object.values(collections)
        const total = lists.reduce((sum, list) => sum + list.length, 0)
        let completed = 0
        let stop = 0

        for (const list of lists) {
            for (const [index, row] of list.entries()) {
                list[index] = AltiumPcbOwnerLinks.#stated(row)
                completed += 1
                if (completed >= stop) {
                    stop = WorkProgress.count(completed, total)
                }
            }
        }
    }

    /**
     * Returns a row without its empty links.
     * @param {Record<string, any>} row Decoded primitive.
     * @returns {Record<string, any>} The same row when it states every link that it has.
     */
    static #stated(row) {
        if (!LINKS.some((name) => row[name] === null)) return row

        const stated = {}
        for (const name of Object.keys(row)) {
            const value = row[name]
            if (value !== null || !LINKS.includes(name)) stated[name] = value
        }

        return stated
    }
}

Object.freeze(AltiumPcbOwnerLinks.prototype)
Object.freeze(AltiumPcbOwnerLinks)
