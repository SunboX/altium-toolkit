// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

const ROWS = ['top', 'center', 'bottom']
const COLUMNS = ['left', 'center', 'right']

/**
 * Resolves the point that holds a text of a board.
 */
export class AltiumPcbTextAnchor {
    /**
     * Resolves the anchor of a text. A plain text starts at its place. A text
     * frame has its place in the lower left corner and holds its text at one
     * of nine points. Places have `y` pointing down, angles count clockwise.
     * @param {Record<string, any>} text Native text.
     * @returns {{ x: number, y: number, row: 'top' | 'center' | 'bottom', column: 'left' | 'center' | 'right' }} Place in mils.
     */
    static resolve(text) {
        const x = Primitives.number(text.x, 0)
        const y = Primitives.number(text.y, 0)
        const point = Number(text.textboxRectJustification) - 1
        if (text.isFrame !== true || !(point >= 0 && point < 9)) {
            return { x, y, row: 'bottom', column: 'left' }
        }

        const column = Math.floor(point / 3)
        const row = point % 3
        const right =
            ((Primitives.number(text.textboxRectWidth, 0) * column) / 2) *
            (text.mirrored === true ? -1 : 1)
        const down =
            (Primitives.number(text.textboxRectHeight, 0) * (row - 2)) / 2
        const angle = (Primitives.number(text.rotation, 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)

        return {
            x: x + right * cos - down * sin,
            y: y + right * sin + down * cos,
            row: ROWS[row],
            column: COLUMNS[column]
        }
    }
}

Object.freeze(AltiumPcbTextAnchor.prototype)
Object.freeze(AltiumPcbTextAnchor)
