// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from './ParserUtils.mjs'

const { parseNumericFieldWithFraction: number } = ParserUtils

/**
 * Reads the two axes of the corner ellipses of a record-10 rectangle.
 */
export class SchematicRectangleCorners {
    /**
     * Keeps the single radius used by existing readers for circular corners.
     * An explicit zero stands for a square corner even on a rounded rectangle.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @param {number} width Width in schematic units.
     * @param {number} height Height in schematic units.
     * @returns {{ radius: number, radiusY?: number }} Horizontal radius and a distinct vertical radius when present.
     */
    static read(fields, width, height) {
        const x =
            number(fields, 'CornerXRadius') ?? number(fields, 'CornerRadius.X')
        const y =
            number(fields, 'CornerYRadius') ?? number(fields, 'CornerRadius.Y')
        const common =
            number(fields, 'CornerRadius') ?? number(fields, 'Radius')

        // A single stored radius describes a circle. Only an absent radius
        // needs the historical estimate.
        if (x === null || y === null) {
            const size = Math.min(width, height)
            const radius = x ?? y ?? common ?? size / 5
            return { radius: Math.max(0, Math.min(radius, size / 2)) }
        }

        const radius = Math.max(0, Math.min(x, width / 2))
        const radiusY = Math.max(0, Math.min(y, height / 2))
        return radius === radiusY ? { radius } : { radius, radiusY }
    }
}
