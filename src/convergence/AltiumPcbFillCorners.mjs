// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const UNITS_PER_MIL = 10000
// The type byte and the length of the block come first, then the layer, the
// flags, and the links. Two corners follow, and behind them the angle.
const CORNERS_OFFSET = 18
const ANGLE_OFFSET = 34
const HEAD_SIZE = ANGLE_OFFSET + 8
// Base64 states three bytes in four characters.
const HEAD_BASE64_LENGTH = Math.ceil(HEAD_SIZE / 3) * 4
const HALF_TURN = 180
const QUARTER_TURN = 90
// Angles closer to a quarter turn than this move no corner of any board.
const ANGLE_TOLERANCE = 1e-6
// Distance in mil below which corners belong to a rectangle.
const CORNER_TOLERANCE = 1e-3

/**
 * Turns fills. A fill states two opposite corners and an angle, by which it
 * turns counter-clockwise around its center. The historical reader skips the
 * angle.
 *
 * A turned fill states the box around it in `x1`, `y1`, `x2`, and `y2`, so a
 * reader that knows nothing but boxes finds the right place. The sides of a
 * fill that is turned by quarters are those of the box. Any other one also
 * lists its four corners in `points`.
 */
export class AltiumPcbFillCorners {
    /**
     * Turns the decoded fills of one board or footprint after their records.
     * The records are the retained source bytes of the fills in the same
     * order. Fills whose records are not all known keep their rows.
     * @param {Record<string, any>[] | undefined} fills Freshly decoded fills, with Y counting up.
     * @param {{ family?: string, parsed?: boolean, rawBase64?: string }[] | undefined} rawRecords Retained source records.
     * @returns {void}
     */
    static apply(fills, rawRecords) {
        if (!Array.isArray(fills) || !Array.isArray(rawRecords)) return

        const records = rawRecords.filter(
            (record) => record?.family === 'fills' && record.parsed
        )
        if (records.length !== fills.length) return

        for (const [index, fill] of fills.entries()) {
            Object.assign(
                fill,
                AltiumPcbFillCorners.#turned(records[index].rawBase64)
            )
        }
    }

    /**
     * Mirrors the corners of fills whose boxes the board parser has already
     * mirrored to let Y count down.
     * @param {Record<string, any>[] | undefined} fills Fills of a parsed board.
     * @returns {void}
     */
    static followMirroredBoxes(fills) {
        for (const { points, y1 } of fills || []) {
            if (!points) continue

            const top = Math.max(...points.map((point) => point.y))
            for (const point of points) point.y = y1 + top - point.y
        }
    }

    /**
     * Measures a fill that lists its corners.
     * @param {{ points?: { x: number, y: number }[] } | null | undefined} fill Fill primitive.
     * @returns {{ x: number, y: number, width: number, height: number, rotation: number } | null} Center, sides, and the angle of the first side from the X toward the Y axis, or null for a fill without the corners of a rectangle.
     */
    static measure(fill) {
        const points = fill?.points
        if (!Array.isArray(points) || points.length !== 4) return null

        const [first, second, third, fourth] = points
        const distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y)
        const x = (first.x + third.x) / 2
        const y = (first.y + third.y) / 2
        const width = distance(first, second)
        const height = distance(second, third)
        // The diagonals of a rectangle are equal and halve each other.
        const isRectangle =
            width > 0 &&
            height > 0 &&
            Math.abs(distance(first, third) - distance(second, fourth)) <=
                CORNER_TOLERANCE &&
            distance(
                { x, y },
                {
                    x: (second.x + fourth.x) / 2,
                    y: (second.y + fourth.y) / 2
                }
            ) <= CORNER_TOLERANCE

        return isRectangle
            ? {
                  x,
                  y,
                  width,
                  height,
                  rotation:
                      (Math.atan2(second.y - first.y, second.x - first.x) *
                          HALF_TURN) /
                      Math.PI
              }
            : null
    }

    /**
     * Turns the corners of a rectangle around its center.
     * @param {{ x: number, y: number, width: number, height: number, rotation: number }} rectangle Center, sides, and angle from the X toward the Y axis.
     * @returns {{ x: number, y: number }[]} Corners, one side after the other.
     */
    static corners({ x, y, width, height, rotation }) {
        const radians = (rotation * Math.PI) / HALF_TURN
        const [cos, sin] = [Math.cos(radians), Math.sin(radians)]

        return [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1]
        ].map(([right, up]) => {
            const along = (right * width) / 2
            const across = (up * height) / 2

            return {
                x: x + along * cos - across * sin,
                y: y + along * sin + across * cos
            }
        })
    }

    /**
     * Reads the place that one record gives a turned fill.
     * @param {string | undefined} rawBase64 Bytes of the record.
     * @returns {{ x1: number, y1: number, x2: number, y2: number, points?: { x: number, y: number }[] } | null} Fields of the fill, or null when the angle changes nothing.
     */
    static #turned(rawBase64) {
        const head = atob(String(rawBase64 || '').slice(0, HEAD_BASE64_LENGTH))
        if (head.length < HEAD_SIZE) return null

        const view = new DataView(
            Uint8Array.from(head, (character) => character.charCodeAt(0)).buffer
        )
        const rotation = view.getFloat64(ANGLE_OFFSET, true)
        // A rectangle looks the same after half a turn.
        const angle = ((rotation % HALF_TURN) + HALF_TURN) % HALF_TURN
        if (
            !Number.isFinite(angle) ||
            Math.min(angle, HALF_TURN - angle) <= ANGLE_TOLERANCE
        ) {
            return null
        }

        const [x1, y1, x2, y2] = [0, 4, 8, 12].map((offset) =>
            view.getInt32(CORNERS_OFFSET + offset, true)
        )
        const width = Math.abs(x2 - x1)
        const height = Math.abs(y2 - y1)
        if (Math.abs(angle - QUARTER_TURN) <= ANGLE_TOLERANCE) {
            return {
                x1: (x1 + x2 - height) / 2 / UNITS_PER_MIL,
                y1: (y1 + y2 - width) / 2 / UNITS_PER_MIL,
                x2: (x1 + x2 + height) / 2 / UNITS_PER_MIL,
                y2: (y1 + y2 + width) / 2 / UNITS_PER_MIL
            }
        }

        const points = AltiumPcbFillCorners.corners({
            x: (x1 + x2) / 2 / UNITS_PER_MIL,
            y: (y1 + y2) / 2 / UNITS_PER_MIL,
            width: width / UNITS_PER_MIL,
            height: height / UNITS_PER_MIL,
            rotation: angle
        })
        const xs = points.map((point) => point.x)
        const ys = points.map((point) => point.y)

        return {
            x1: Math.min(...xs),
            y1: Math.min(...ys),
            x2: Math.max(...xs),
            y2: Math.max(...ys),
            points
        }
    }
}

Object.freeze(AltiumPcbFillCorners.prototype)
Object.freeze(AltiumPcbFillCorners)
