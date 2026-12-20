// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Label mode under which a pin shows its number and no name.
const NUMBER_ONLY = 'number-only'
const HIDDEN = 'hidden'
const POWER_PORT = '17'

/**
 * Hides the name of a part's only pin where a power object names its net the
 * same, the way the historical parser does once it has built the nets. Such a
 * part is a power symbol drawn as a component, and its pin would repeat the
 * name of the power port beside it.
 */
export class AltiumSchematicSinglePinPowerNames {
    /**
     * Sets the label mode of every such pin, in the net and in the pin rows.
     * @param {Record<string, any>[]} pins Pin rows, changed in place.
     * @param {Record<string, any>[]} nets Nets with their pins, changed in place.
     * @param {Record<string, any>[]} texts Text rows of the sheet.
     * @returns {void}
     */
    static suppress(pins, nets, texts = []) {
        const ownerPinCounts = new Map()

        for (const pin of pins || []) {
            const ownerIndex = String(pin.ownerIndex || '').trim()
            if (!ownerIndex) continue

            ownerPinCounts.set(
                ownerIndex,
                (ownerPinCounts.get(ownerIndex) || 0) + 1
            )
        }

        for (const net of nets || []) {
            const powerPortNames = new Set(
                (net.powerPorts || [])
                    .map((powerPort) =>
                        AltiumSchematicSinglePinPowerNames.#label(
                            powerPort.text
                        )
                    )
                    .filter(Boolean)
            )
            if (!powerPortNames.size) continue

            for (const pin of net.pins || []) {
                if (
                    AltiumSchematicSinglePinPowerNames.#isSinglePin(
                        pin,
                        ownerPinCounts
                    ) &&
                    powerPortNames.has(
                        AltiumSchematicSinglePinPowerNames.#label(pin.name)
                    )
                ) {
                    AltiumSchematicSinglePinPowerNames.#numberOnly(pin, pins)
                }
            }
        }

        const powerPorts = (texts || []).filter(
            (text) => text?.recordType === POWER_PORT
        )

        for (const pin of pins || []) {
            if (
                !AltiumSchematicSinglePinPowerNames.#isSinglePin(
                    pin,
                    ownerPinCounts
                )
            ) {
                continue
            }

            const name = AltiumSchematicSinglePinPowerNames.#label(pin.name)
            const end = AltiumSchematicSinglePinPowerNames.#end(pin)

            if (
                powerPorts.some(
                    (powerPort) =>
                        name ===
                            AltiumSchematicSinglePinPowerNames.#label(
                                powerPort.text
                            ) &&
                        AltiumSchematicSinglePinPowerNames.#near(
                            end,
                            powerPort,
                            2
                        )
                )
            ) {
                AltiumSchematicSinglePinPowerNames.#numberOnly(pin, pins)
            }
        }
    }

    /**
     * Shows only the number of a pin, and of the pin row it was copied from.
     * @param {Record<string, any>} pin Pin of a net or pin row.
     * @param {Record<string, any>[]} pins Pin rows.
     * @returns {void}
     */
    static #numberOnly(pin, pins) {
        pin.labelMode = NUMBER_ONLY

        const source = (pins || []).find((candidate) =>
            AltiumSchematicSinglePinPowerNames.#isSameSource(candidate, pin)
        )

        if (source) source.labelMode = NUMBER_ONLY
    }

    /**
     * Tells whether two pins stand for the same record.
     * @param {Record<string, any>} left Pin.
     * @param {Record<string, any>} right Pin.
     * @returns {boolean}
     */
    static #isSameSource(left, right) {
        return (
            left === right ||
            (String(left?.ownerIndex || '') ===
                String(right?.ownerIndex || '') &&
                String(left?.designator || '') ===
                    String(right?.designator || '') &&
                String(left?.name || '') === String(right?.name || '') &&
                AltiumSchematicSinglePinPowerNames.#near(left, right, 0.01))
        )
    }

    /**
     * Tells whether a pin is the only pin of its part and still shows its
     * name.
     * @param {Record<string, any>} pin Pin.
     * @param {Map<string, number>} ownerPinCounts Number of pins by owner.
     * @returns {boolean}
     */
    static #isSinglePin(pin, ownerPinCounts) {
        const ownerIndex = String(pin?.ownerIndex || '').trim()
        const labelMode = pin?.labelMode || 'name-and-number'

        return Boolean(
            ownerIndex &&
            ownerPinCounts.get(ownerIndex) === 1 &&
            labelMode !== HIDDEN &&
            labelMode !== NUMBER_ONLY
        )
    }

    /**
     * Finds the end of a pin where a wire connects.
     * @param {{ x: number, y: number, length: number, orientation: string }} pin Pin.
     * @returns {{ x: number, y: number }}
     */
    static #end(pin) {
        switch (pin.orientation) {
            case 'right':
                return { x: pin.x + pin.length, y: pin.y }
            case 'top':
                return { x: pin.x, y: pin.y + pin.length }
            case 'bottom':
                return { x: pin.x, y: pin.y - pin.length }
            default:
                return { x: pin.x - pin.length, y: pin.y }
        }
    }

    /**
     * Tells whether two points lie within a distance on both axes.
     * @param {{ x: number, y: number }} left Point.
     * @param {{ x: number, y: number }} right Point.
     * @param {number} tolerance Largest distance on each axis.
     * @returns {boolean}
     */
    static #near(left, right, tolerance) {
        return (
            Math.abs(Number(left.x) - Number(right.x)) <= tolerance &&
            Math.abs(Number(left.y) - Number(right.y)) <= tolerance
        )
    }

    /**
     * Compares net names regardless of case and surrounding space.
     * @param {unknown} label Name.
     * @returns {string}
     */
    static #label(label) {
        return String(label || '')
            .trim()
            .toUpperCase()
    }
}

Object.freeze(AltiumSchematicSinglePinPowerNames.prototype)
Object.freeze(AltiumSchematicSinglePinPowerNames)
