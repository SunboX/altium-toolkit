// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { zlibSync } from 'fflate'
import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumSymbolSteps } from './AltiumSymbolSteps.mjs'

/** Number of the record that states a pin. */
const PIN_RECORD = 2

/** Bits of the byte that tells how a pin lies and what it shows. */
const FLAGS = Object.freeze({ hidden: 4, name: 8, number: 16, usual: 32 })

/** Steps that a pin is long if it states no length. */
const DEFAULT_LENGTH = 20

/** Sizes of the box around pins without a place, in steps. */
const LAYOUT = Object.freeze({ pitch: 10, halfWidth: 30 })

const ORIENTATIONS = Object.freeze({ right: 0, up: 1, left: 2, down: 3 })

const ELECTRICAL_TYPES = Object.freeze({
    input: 0,
    io: 1,
    bidirectional: 1,
    output: 2,
    'open-collector': 3,
    passive: 4,
    'hi-z': 5,
    'open-emitter': 6,
    power: 7
})

/**
 * Builds the records of the pins of a symbol. A pin starts at the body of the
 * symbol and leaves it in the direction of its orientation.
 */
export class AltiumSymbolPins {
    /**
     * Gives pins without any place one at both sides of a box.
     * @param {{ pins: object[], primitives: object[] }} symbol Symbol of the part.
     * @returns {{ pins: object[], body: object[] }}
     */
    static arrange({ pins, primitives }) {
        const isPlaced = pins.some(
            (pin) => Number.isFinite(pin.x) || Number.isFinite(pin.y)
        )
        if (isPlaced || !pins.length) {
            const middle =
                pins.reduce((sum, pin) => sum + (Number(pin.x) || 0), 0) /
                (pins.length || 1)
            return {
                pins: pins.map((pin) => ({
                    orientation: pin.x < middle ? 'left' : 'right',
                    ...pin
                })),
                body: []
            }
        }

        const { pitch, halfWidth } = LAYOUT
        const perSide = Math.ceil(pins.length / 2)
        const height = (perSide + 1) * pitch
        const top = Math.floor((perSide + 1) / 2) * pitch
        const hasBody = primitives.some(
            (primitive) => primitive.width > 0 || primitive.points?.length > 2
        )
        return {
            pins: pins.map((pin, index) => {
                const isLeft = index < perSide
                return {
                    ...pin,
                    x: isLeft ? -halfWidth : halfWidth,
                    y: top - ((index % perSide) + 1) * pitch,
                    orientation: isLeft ? 'left' : 'right'
                }
            }),
            body: hasBody
                ? []
                : [
                      {
                          type: 'rectangle',
                          x: -halfWidth,
                          y: top - height,
                          width: 2 * halfWidth,
                          height
                      }
                  ]
        }
    }

    /**
     * Builds the record of a pin.
     * @param {object} pin Pin with its place in steps.
     * @returns {Uint8Array}
     */
    static record(pin) {
        const number = String(
            pin.number || pin.pinNumber || pin.designator || pin.name || ''
        )
        const name = String(pin.name || pin.pinName || '')
        const [x, y, length] = AltiumSymbolPins.#sizes(pin)
        const flags =
            AltiumSymbolPins.#orientation(pin.orientation) |
            (pin.hidden ? FLAGS.hidden : 0) |
            (name && pin.showName !== false ? FLAGS.name : 0) |
            (number && pin.showNumber !== false ? FLAGS.number : 0) |
            FLAGS.usual
        return new AltiumByteWriter()
            .i32(PIN_RECORD)
            .u8(0)
            .i16(Number(pin.part) || 1)
            .u8(0)
            .fill(4)
            .shortText(pin.description)
            .u8(1, AltiumSymbolPins.#electricalType(pin), flags)
            .i16(length.whole)
            .i16(x.whole)
            .i16(y.whole)
            .i32(0)
            .shortText(name)
            .shortText(number)
            .fill(3)
            .toBytes()
    }

    /**
     * Builds the stream with the parts of a step that the pins have no room for.
     * @param {object[]} pins Pins in the order of their records.
     * @returns {Uint8Array | null}
     */
    static fractions(pins) {
        const rows = pins
            .map((pin, index) => ({
                index,
                rests: AltiumSymbolPins.#sizes(pin).map(({ rest }) => rest)
            }))
            .filter(({ rests }) => rests.some(Boolean))
        if (!rows.length) return null
        const writer = new AltiumByteWriter().recordBlock({
            HEADER: 'PinFrac',
            Weight: rows.length
        })
        for (const { index, rests } of rows) {
            const content = new AltiumByteWriter()
            rests.forEach((rest) => content.i32(rest))
            const entry = new AltiumByteWriter()
                .u8(0xd0)
                .shortText(index)
                .block(zlibSync(content.toBytes()))
                .toBytes()
            writer.u32(entry.length + 0x01000000).bytes(entry)
        }
        return writer.toBytes()
    }

    /**
     * Splits the place and the length of a pin into whole steps and the rest.
     * @param {object} pin Pin with its place in steps.
     * @returns {{ whole: number, rest: number }[]}
     */
    static #sizes(pin) {
        return [pin.x, pin.y, pin.length ?? DEFAULT_LENGTH].map((value) =>
            AltiumSymbolSteps.split(value)
        )
    }

    /**
     * Returns the number of an orientation.
     * @param {unknown} orientation Name or number of the orientation.
     * @returns {number}
     */
    static #orientation(orientation) {
        return ORIENTATIONS[orientation] ?? (Number(orientation) || 0) & 3
    }

    /**
     * Returns the number of an electrical type.
     * @param {object} pin Pin of the symbol.
     * @returns {number}
     */
    static #electricalType(pin) {
        const type = pin.electrical ?? pin.electricalType
        const named = ELECTRICAL_TYPES[String(type ?? '').toLowerCase()]
        if (named !== undefined) return named
        const number = Number(type ?? NaN)
        return Number.isInteger(number) && number >= 0 && number <= 7
            ? number
            : ELECTRICAL_TYPES.passive
    }
}

Object.freeze(AltiumSymbolPins.prototype)
Object.freeze(AltiumSymbolPins)
