// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'

/** Distance of two baselines in parts of the height of the letters. */
const LINE_DISTANCE = 1.16
const BOTTOM_LEFT = 3

/**
 * Places the letters and the filled area of an inverted text as Altium does.
 * Only what is visible of the letters counts, not the room beside them or
 * below a sign that stands above the baseline. Places count from the place of
 * the text, to the right and down.
 */
export class PcbInvertedTextLayout {
    /**
     * Places one text.
     * @param {Record<string, any>} text Native text.
     * @param {import('./PcbTextLetters.mjs').Edges[]} lines Visible edges of the lines in mils.
     * @param {number} margin Room around the letters of an area without a size of its own.
     * @returns {{ x: number, y: number, width: number, height: number, baseline: number, step: number, starts: number[] }} Filled area, first baseline, distance of the baselines, and start of each line.
     */
    static place(text, lines, margin) {
        const step =
            LINE_DISTANCE *
            (Math.max(...lines.map(({ top }) => top)) -
                Math.min(...lines.map(({ bottom }) => bottom), 0))
        const widths = lines.map(({ left, right }) => right - left)
        const block = {
            width: Math.max(...widths),
            above: Math.max(
                ...lines.map(({ top }, index) => top - index * step)
            ),
            below: Math.max(
                ...lines.map(({ bottom }, index) => index * step - bottom)
            )
        }
        const size = AltiumPcbTextAnchor.filledFrame(text)
        if (size) {
            return PcbInvertedTextLayout.#sized(
                text,
                size,
                block,
                step,
                lines.map(({ left }, index) => ({ left, width: widths[index] }))
            )
        }

        return {
            x: -margin,
            y: -block.above - margin,
            width: block.width + 2 * margin,
            height: block.above + block.below + 2 * margin,
            baseline: 0,
            step,
            starts: lines.map(({ left }) => -left)
        }
    }

    /**
     * Places a text in an area with a size of its own. The place of the text
     * is the lower left corner of the area, which grows from there when the
     * letters need more room. They stand at one of nine points.
     * @param {Record<string, any>} text Native text.
     * @param {{ width: number, height: number }} size Stated size of the area.
     * @param {{ width: number, above: number, below: number }} block Size of all lines, counted from the first baseline.
     * @param {number} step Distance of the baselines.
     * @param {{ left: number, width: number }[]} lines Start of the visible letters, and their width.
     * @returns {{ x: number, y: number, width: number, height: number, baseline: number, step: number, starts: number[] }}
     */
    static #sized(text, size, block, step, lines) {
        const width = Math.max(size.width, block.width)
        const height = Math.max(size.height, block.above + block.below)
        const stated = Number(text.textboxRectJustification)
        const point = stated >= 1 && stated <= 9 ? stated : BOTTOM_LEFT
        const inset = PcbInvertedTextLayout.#inset(text)
        const shift = (part, room) =>
            part === 1
                ? room / 2
                : part === 0
                  ? Math.min(inset, room)
                  : room - Math.min(inset, room)
        const column = Math.floor((point - 1) / 3)
        const row = (point - 1) % 3

        return {
            x: 0,
            y: -height,
            width,
            height,
            baseline:
                -height +
                shift(row, height - block.above - block.below) +
                block.above,
            step,
            starts: lines.map(
                (line) => shift(column, width - line.width) - line.left
            )
        }
    }

    /**
     * Resolves how far the letters keep away from an edge that they are
     * aligned to. Text frames use the width of their border for it.
     * @param {Record<string, any>} text Native text.
     * @returns {number}
     */
    static #inset(text) {
        const inset = Number(
            text.isFrame === true ? text.textBorderMil : text.textOffsetMil
        )

        return inset > 0 ? inset : 0
    }
}

Object.freeze(PcbInvertedTextLayout.prototype)
Object.freeze(PcbInvertedTextLayout)
