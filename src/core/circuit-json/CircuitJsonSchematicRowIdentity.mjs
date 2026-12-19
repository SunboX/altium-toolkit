// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Names the drawn rows of a native schematic by what their records store.
 */
export class CircuitJsonSchematicRowIdentity {
    /**
     * Names one row within its sheet. A drawing order counts within the
     * owner of a record and starts again in every part, so it names a row
     * only together with that owner. A row that carries an identity of its
     * own needs neither.
     * @param {Record<string, unknown>} source Native row.
     * @param {number} index Position of the row within its family.
     * @returns {unknown[]} Id parts.
     */
    static withinSheet(source, index) {
        const owner = String(source?.ownerIndex ?? '').trim()

        return owner && !CircuitJsonSchematicRowIdentity.#stored(source)
            ? [
                  'owner',
                  owner,
                  ...CircuitJsonSchematicRowIdentity.withinOwner(source, index)
              ]
            : CircuitJsonSchematicRowIdentity.withinOwner(source, index)
    }

    /**
     * Names one row among the rows of its owner: by its own identity or else
     * by its drawing order. A negative order states that the record takes no
     * part in the drawing order, which is how native streams store the
     * designator and the parameters of a part. Such a row goes by its name,
     * and without one by its record type.
     * @param {Record<string, unknown>} source Native row.
     * @param {number} index Position of the row within its family.
     * @returns {unknown[]} Id parts.
     */
    static withinOwner(source, index) {
        const stored = CircuitJsonSchematicRowIdentity.#stored(source)
        if (stored) return [stored]

        const order = source?.renderOrder ?? index
        if (!(Number(order) < 0)) return [order]
        if (source.name) return [source.name]

        return source.recordType ? ['record', source.recordType] : [index]
    }

    /**
     * Returns the identity a native row carries itself.
     * @param {Record<string, unknown>} source Native row.
     * @returns {unknown}
     */
    static #stored(source) {
        return (
            source?.recordId || source?.uniqueId || source?.uuid || source?.id
        )
    }
}

Object.freeze(CircuitJsonSchematicRowIdentity.prototype)
Object.freeze(CircuitJsonSchematicRowIdentity)
