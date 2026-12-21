// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * States the numbers of pins and pads in Circuit JSON, whose numbers are
 * numeric while those of Altium are texts such as `1`, `01`, or `A1`.
 */
export class AltiumPinNumber {
    /**
     * Returns the numeric field for a pin number. A number that would read
     * differently afterwards, such as `01`, has no such field.
     * @param {unknown} value Pin number as the source states it.
     * @returns {{ pin_number?: number }}
     */
    static field(value) {
        return /^(?:0|[1-9]\d{0,14})$/u.test(String(value ?? ''))
            ? { pin_number: Number(value) }
            : {}
    }

    /**
     * Returns the fields for the number of a schematic pin. A number that is
     * not numeric is a hint, as on the pads of a board. A pin without a number
     * states none.
     * @param {unknown} value Pin number as the source states it.
     * @returns {{ pin_number?: number, port_hints?: string[] }}
     */
    static fields(value) {
        const number = String(value ?? '').trim()
        const field = AltiumPinNumber.field(number)
        if (!number || 'pin_number' in field) return field

        return { port_hints: [number] }
    }
}

Object.freeze(AltiumPinNumber.prototype)
Object.freeze(AltiumPinNumber)
