// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'
import { AltiumStrokeLetters } from './AltiumStrokeLetters.mjs'
import { PcbInvertedTextArea } from './PcbInvertedTextArea.mjs'

const STROKE_FONT = 0

/** Distance of two lines, in heights of a letter with its pen on both ends. */
const LINE_DISTANCE = 1.2

/** Lines may be this much wider than their frame, since files round lengths. */
const ROUNDING_MIL = 0.01

/** Share of the room beside a text that lies on its near side. */
const SHARES = {
    left: 0,
    center: 0.5,
    right: 1,
    bottom: 0,
    top: 1
}

/**
 * Finds where Altium Designer starts the lines of a text in a stroke font, and
 * how wide they are. The middle of the first stroke of a plain text and the
 * feet of its letters lie on the place of the text. A text frame keeps its
 * letters one pen width away from its edges, and lines that are too wide for it
 * go on below.
 */
export class AltiumStrokeTextLines {
    /**
     * Tells whether a pen writes a text. Old records name no font at all.
     * @param {Record<string, any> | null | undefined} text Native text.
     * @returns {boolean}
     */
    static isStroke(text) {
        return (
            Number(text?.fontType ?? STROKE_FONT) === STROKE_FONT &&
            !PcbInvertedTextArea.isOutline(text)
        )
    }

    /**
     * Places the lines of a text. Places have `y` pointing down, and angles
     * count clockwise.
     * @param {Record<string, any>} text Native text.
     * @returns {{ text: string, x: number, y: number, width: number }[]} Characters, start of the feet, and width between the middles of the outer strokes, per line that shows something.
     */
    static resolve(text) {
        const height = Number(text.height) || 0
        const pen = Number(text.strokeWidth) || 0
        const step = LINE_DISTANCE * (height + 2 * pen)
        const frame = AltiumStrokeTextLines.#frame(text, pen)
        const lines = String(text.text ?? '')
            .split(/\r\n?|\n/u)
            .flatMap((line) =>
                frame
                    ? AltiumStrokeTextLines.#wrap(text, line, frame.width)
                    : [line]
            )
        const top = frame
            ? frame.up +
              (frame.height - height - step * (lines.length - 1)) *
                  SHARES[frame.row] +
              step * (lines.length - 1)
            : 0
        const angle = ((Number(text.rotation) || 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)

        return lines.flatMap((line, index) => {
            const shown = line.trim()
            if (!shown) return []

            // Spaces in front of the first letter move it to the right.
            const width = AltiumStrokeTextLines.#width(text, shown)
            const reach = AltiumStrokeTextLines.#width(text, line.trimEnd())
            const along = frame
                ? frame.right + (frame.width - reach) * SHARES[frame.column]
                : 0
            const start = along + reach - width
            const right = text.mirrored === true ? -start : start
            const down = step * index - top
            return [
                {
                    text: shown,
                    x: (Number(text.x) || 0) + right * cos - down * sin,
                    y: (Number(text.y) || 0) + right * sin + down * cos,
                    width
                }
            ]
        })
    }

    /**
     * Finds the room of a text frame for the middles of its strokes, counted
     * from its lower left corner to the right and up.
     * @param {Record<string, any>} text Native text.
     * @param {number} pen Width of the pen.
     * @returns {{ right: number, up: number, width: number, height: number, row: string, column: string } | null}
     */
    static #frame(text, pen) {
        const width = Number(text.textboxRectWidth) || 0
        const height = Number(text.textboxRectHeight) || 0
        if (text.isFrame !== true || !(width > 0 && height > 0)) return null

        const edge = pen + (Number(text.textBorderMil) || 0)
        const { row, column } = AltiumPcbTextAnchor.resolve(text)
        return {
            right: edge,
            up: edge,
            width: width - 2 * edge,
            height: height - 2 * edge,
            row,
            column
        }
    }

    /**
     * Breaks a line between its words where it is too wide for a frame.
     * @param {Record<string, any>} text Native text.
     * @param {string} line Characters of the line.
     * @param {number} room Room between the edges of the frame.
     * @returns {string[]}
     */
    static #wrap(text, line, room) {
        const fits = (part) =>
            AltiumStrokeTextLines.#width(text, part) <= room + ROUNDING_MIL
        if (fits(line)) return [line]

        const lines = []
        for (const word of line.trim().split(/ +/u)) {
            const longer = lines.length ? `${lines.at(-1)} ${word}` : word
            if (lines.length && fits(longer)) lines[lines.length - 1] = longer
            else lines.push(word)
        }
        return lines
    }

    /**
     * Measures one line. Files state the width of a text as well, but keep the
     * old one when the text changes, so it only counts for letters whose width
     * is not known.
     * @param {Record<string, any>} text Native text.
     * @param {string} line Characters of the line.
     * @returns {number}
     */
    static #width(text, line) {
        const font = text.strokeFontType
        const stated = AltiumStrokeLetters.knows(line, font)
            ? null
            : AltiumStrokeTextLines.#statedWidth(text, line)

        return (
            stated ??
            AltiumStrokeLetters.width(line, Number(text.height) || 0, font)
        )
    }

    /**
     * Reads the width that a file states for a plain text. It includes the
     * border and one pen width on both ends.
     * @param {Record<string, any>} text Native text.
     * @param {string} line Characters of the line.
     * @returns {number | null}
     */
    static #statedWidth(text, line) {
        const isStated =
            text.isFrame === false &&
            !text.isInverted &&
            !text.useInvertedRectangle &&
            !text.isPlaceholder &&
            text.textboxRectWidth > 0 &&
            text.strokeWidth > 0 &&
            text.textBorderMil >= 0 &&
            line === text.text
        const width =
            text.textboxRectWidth - 2 * (text.strokeWidth + text.textBorderMil)

        return isStated && width >= 0 ? width : null
    }
}

Object.freeze(AltiumStrokeTextLines.prototype)
Object.freeze(AltiumStrokeTextLines)
