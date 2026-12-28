// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Identifies the owner of a body independently of the visible reference. */
export class PcbScene3dPartKey {
    /**
     * Reads the key of one source part, scene part or placement.
     * @param {object} row Component or placement.
     * @returns {string} Key used in lookups of owners.
     */
    static of(row) {
        return String(row?.componentKey || row?.designator || '')
    }

    /**
     * Copies a key when assigning a body to a part. A reassignment to a
     * uniquely named owner must also replace a key from an earlier match.
     * @param {object | null} owner Resolved component.
     * @param {object} [previous] Placement before the change of owner.
     * @returns {{ componentKey?: string }} Additional placement fields.
     */
    static fields(owner, previous) {
        return owner && (owner.componentKey || previous?.componentKey)
            ? { componentKey: PcbScene3dPartKey.of(owner) }
            : {}
    }

    /**
     * Whether an authored owner disambiguates a repeated reference.
     * @param {object} body Source body.
     * @param {object | null} owner Resolved component.
     * @returns {boolean} Whether a geometric match may no longer replace it.
     */
    static hasOwner(body, owner) {
        return (
            Boolean(owner?.componentKey) &&
            Number.isInteger(body.componentIndex) &&
            body.componentIndex === owner.componentIndex
        )
    }

    /**
     * Some older bodies state the owning part but lack the projection side
     * required for native placement. Retain the index when that part shares
     * its reference, even if another instance is closer to the body origin.
     * @param {object[]} bodies Source bodies in placement order.
     * @param {object[]} parts Source board components.
     * @param {(object | null)[]} matches Inferred component per source body.
     * @returns {void}
     */
    static retainOwners(bodies, parts, matches) {
        if (!bodies.length || !parts.some((part) => part.componentKey)) return
        const byIndex = new Map()
        for (const part of parts) {
            const index = part.componentIndex
            if (!Number.isInteger(index) || index < 0) continue
            byIndex.set(index, byIndex.has(index) ? null : part)
        }
        bodies.forEach((body, index) => {
            const owner = byIndex.get(body.componentIndex)
            if (owner?.componentKey) matches[index] = owner
        })
    }
}
