// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const FULL_TURN = 360
const HALF_TURN = FULL_TURN / 2
const ANGLE_TOLERANCE = 0.001

/**
 * Tells the way of arcs on Altium boards. Altium draws an arc against the
 * clock from its start angle to its end angle. The native model counts Y down,
 * so its angles shrink along that way. In a view from below they grow.
 */
export class AltiumPcbArcSweep {
    /**
     * Measures the way of an arc.
     * @param {{ startAngle?: number, endAngle?: number }} arc Arc of the native model or of a view of it.
     * @param {boolean} [isMirrored] Whether the board is seen from below.
     * @returns {number} Degrees from the start angle, below zero for shrinking angles. A circle has a full turn.
     */
    static measure({ startAngle, endAngle }, isMirrored = false) {
        const start = Number(startAngle) || 0
        const end = Number(endAngle) || 0
        const way = isMirrored ? end - start : start - end
        const turn = ((way % FULL_TURN) + FULL_TURN) % FULL_TURN
        const size =
            Math.min(turn, FULL_TURN - turn) <= ANGLE_TOLERANCE
                ? FULL_TURN
                : turn

        return isMirrored ? size : -size
    }

    /**
     * Returns whether a measured way is a full circle.
     * @param {number} sweep Measured way.
     * @returns {boolean}
     */
    static isCircle(sweep) {
        return Math.abs(sweep) === FULL_TURN
    }

    /**
     * Returns whether a measured way is longer than half a circle.
     * @param {number} sweep Measured way.
     * @returns {boolean}
     */
    static isLarge(sweep) {
        return Math.abs(sweep) > HALF_TURN + ANGLE_TOLERANCE
    }

    /**
     * Returns whether the ends of an arc do not tell its way, because the way
     * back is as long or shorter.
     * @param {number} sweep Measured way.
     * @returns {boolean}
     */
    static isAmbiguous(sweep) {
        return (
            !AltiumPcbArcSweep.isCircle(sweep) &&
            Math.abs(sweep) >= HALF_TURN - ANGLE_TOLERANCE
        )
    }

    /**
     * States the way of arcs for readers that would take the shorter one or
     * the plain difference of the angles.
     * @template {Record<string, any>} T
     * @param {T[]} arcs Arcs of the native model.
     * @returns {T[]} The arcs. Those whose angles tell their way stay as they are.
     */
    static state(arcs) {
        return arcs.map((arc) => {
            const sweep = AltiumPcbArcSweep.measure(arc)
            if (AltiumPcbArcSweep.isCircle(sweep)) return arc

            const difference =
                (Number(arc.endAngle) || 0) - (Number(arc.startAngle) || 0)
            const isTold =
                !AltiumPcbArcSweep.isAmbiguous(sweep) &&
                Math.abs(difference - sweep) <= ANGLE_TOLERANCE

            return isTold ? arc : { ...arc, sweepAngle: sweep }
        })
    }
}

Object.freeze(AltiumPcbArcSweep.prototype)
Object.freeze(AltiumPcbArcSweep)
