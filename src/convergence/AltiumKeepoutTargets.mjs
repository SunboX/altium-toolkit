// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Bit of the flags that marks an object as a keepout. */
const FLAG = 0x02

/** Bits for what a keepout keeps away. Altium tells pads with and without a hole apart. */
const KEPT = Object.freeze({
    vias: 0x01,
    tracks: 0x02,
    copperpour: 0x04,
    pads: 0x18
})

/** A keepout keeps everything away unless its record says otherwise. */
const EVERYTHING = 0x1f

/**
 * Knows what a keepout keeps away from its place. Altium states it as a
 * number, the rows of all toolkits as a list of targets.
 */
export class AltiumKeepoutTargets {
    /**
     * Returns the bit that marks an object as a keepout.
     * @param {boolean | undefined} isKeepout Whether the object is one.
     * @returns {number}
     */
    static flag(isKeepout) {
        return isKeepout ? FLAG : 0
    }

    /**
     * Returns the number that states what an object keeps away. Regions state
     * it in the text of their record, and the rows of all toolkits as targets.
     * @param {{ isKeepout?: boolean, keepoutRestrictions?: number, keepoutTargets?: Record<string, boolean>, properties?: Record<string, string> }} object Track, arc, fill, or region.
     * @returns {number} Zero for an object that is no keepout.
     */
    static restrictions({
        isKeepout,
        keepoutRestrictions,
        keepoutTargets,
        properties
    }) {
        if (!isKeepout) return 0
        if (keepoutTargets) {
            return Object.entries(KEPT).reduce(
                (sum, [name, bits]) =>
                    keepoutTargets[name] === false ? sum : sum | bits,
                0
            )
        }
        const stated = Number.parseInt(
            String(keepoutRestrictions ?? properties?.KEEPOUTRESTRIC),
            10
        )

        return Number.isNaN(stated) ? EVERYTHING : stated & EVERYTHING
    }

    /**
     * Returns whether a number leaves some objects in place.
     * @param {number} restrictions Stated number.
     * @returns {boolean}
     */
    static allowsSome(restrictions) {
        return (restrictions & EVERYTHING) !== EVERYTHING
    }

    /**
     * Lists what a keepout keeps away. The rows know one target for all pads,
     * so it counts only when neither kind of pad may stay. Altium has no
     * keepouts for whole footprints.
     * @param {number} restrictions Stated number.
     * @returns {{ tracks: boolean, vias: boolean, pads: boolean, copperpour: boolean, footprints: boolean }}
     */
    static targets(restrictions) {
        const isKept = (bits) => (restrictions & bits) === bits

        return {
            tracks: isKept(KEPT.tracks),
            vias: isKept(KEPT.vias),
            pads: isKept(KEPT.pads),
            copperpour: isKept(KEPT.copperpour),
            footprints: false
        }
    }
}

Object.freeze(AltiumKeepoutTargets.prototype)
Object.freeze(AltiumKeepoutTargets)
