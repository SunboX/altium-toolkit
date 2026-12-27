// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Native numbers of the hole shapes that have a direction: square and slot. */
const DIRECTED_SHAPES = new Set([1, 2])

/**
 * States the angles of drill holes in board axes. Altium counts the angle of a
 * slot or a square hole from its pad, but viewers count it from the board, like
 * the angle of the pad.
 */
export class AltiumScene3dHoleAngles {
    /**
     * Turns the holes of turned pads with their pads. A hole that states no
     * angle follows its pad already.
     * @param {object[]} pads Pads of a scene, with their own angles in board axes.
     * @returns {object[]} The same rows, and copies of those that change.
     */
    static state(pads) {
        return pads.map((pad) => {
            const rotation = Number(pad?.rotation) || 0
            if (
                !DIRECTED_SHAPES.has(Number(pad?.holeShape)) ||
                (pad.holeRotation ?? null) === null ||
                rotation % 360 === 0
            ) {
                return pad
            }

            const angle = (rotation + (Number(pad.holeRotation) || 0)) % 360
            return { ...pad, holeRotation: angle < 0 ? angle + 360 : angle }
        })
    }
}

Object.freeze(AltiumScene3dHoleAngles.prototype)
Object.freeze(AltiumScene3dHoleAngles)
