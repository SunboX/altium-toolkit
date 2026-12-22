// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Parts of a step that a place can have. */
const FRACTIONS = 100000

/**
 * Splits lengths of symbols the way that Altium Designer stores them: whole
 * steps of 10 mil, and the rest in a field of its own.
 */
export class AltiumSymbolSteps {
    /**
     * Splits a length. Both numbers have the same sign.
     * @param {unknown} value Steps.
     * @returns {{ whole: number, rest: number }}
     */
    static split(value) {
        const steps = Number(value)
        const total = Number.isFinite(steps) ? Math.round(steps * FRACTIONS) : 0
        const whole = Math.trunc(total / FRACTIONS)
        return { whole: whole + 0, rest: total - whole * FRACTIONS }
    }
}

Object.freeze(AltiumSymbolSteps.prototype)
Object.freeze(AltiumSymbolSteps)
