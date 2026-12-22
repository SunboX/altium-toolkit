// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

/**
 * Restores the shape of round pads without a hole. Altium calls a pad round
 * whose width and height differ as well, which the historical adapter takes
 * for a circle.
 */
export class AltiumPcbPadShape {
    /**
     * Gives the row of an oval pad its width and height back.
     * @param {Record<string, any>} row Adapter row of a pad without a hole.
     * @param {Record<string, any> | undefined} pad Native pad, with the shape of the layer as the one on the top.
     * @returns {Record<string, any>} Row, unchanged for every other pad.
     */
    static restore(row, pad) {
        if (!AltiumPcbPadShape.#isOval(pad)) return row

        const width = Primitives.milNumber(
            pad.sizeTopX || pad.sizeX || pad.width,
            0
        )
        const height = Primitives.milNumber(
            pad.sizeTopY || pad.sizeY || pad.height,
            0
        )
        const rotation =
            Primitives.number(pad.rotation || pad.holeRotation, 0) || 0
        const hasRotation = Math.abs(rotation) > 0.000001

        return {
            ...row,
            shape: hasRotation ? 'rotated_pill' : 'pill',
            width,
            height,
            radius: Primitives.round(Math.min(width, height) / 2),
            ...(hasRotation ? { ccw_rotation: rotation } : {})
        }
    }

    /**
     * Returns whether a pad is round with different width and height.
     * @param {Record<string, any> | undefined} pad Native pad.
     * @returns {boolean}
     */
    static #isOval(pad) {
        const shape = String(
            pad?.shapeTopName || pad?.shapeName || pad?.shape || ''
        )
            .trim()
            .toLowerCase()
        if (shape !== 'round' && shape !== 'circle') return false

        const width =
            Primitives.number(pad?.sizeTopX ?? pad?.sizeX ?? pad?.width, 0) || 0
        const height =
            Primitives.number(pad?.sizeTopY ?? pad?.sizeY ?? pad?.height, 0) ||
            0
        return width > 0 && height > 0 && width !== height
    }
}

Object.freeze(AltiumPcbPadShape.prototype)
Object.freeze(AltiumPcbPadShape)
