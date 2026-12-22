// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Measures the arcs of SVG paths.
 */
export class SvgArcs {
    /**
     * Lists the drawn elements of some classes.
     * @param {string} markup SVG markup.
     * @param {RegExp} name Class names.
     * @returns {string[]}
     */
    static elements(markup, name) {
        return (markup.match(/<[a-z]+ [^>]*>/gu) || []).filter((element) =>
            (SvgArcs.attribute(element, 'class') || '')
                .split(' ')
                .some((one) => name.test(one))
        )
    }

    /**
     * Reads an attribute.
     * @param {string} element Element.
     * @param {string} name Attribute name.
     * @returns {string | undefined}
     */
    static attribute(element, name) {
        return new RegExp(` ${name}="([^"]*)"`, 'u').exec(element)?.[1]
    }

    /**
     * Finds the middles and the sizes of the arcs in an element.
     * @param {string} element Path element.
     * @returns {{ x: number, y: number, size: number }[]} Middles, and sizes in degrees.
     */
    static measure(element) {
        const arcs = []
        let place = [0, 0]
        for (const [, letter, text] of SvgArcs.attribute(element, 'd').matchAll(
            /([MLAZ])([^MLAZ]*)/gu
        )) {
            if (letter === 'Z') continue
            const numbers = text.trim().split(' ').map(Number)
            const next = numbers.slice(-2)
            if (letter === 'A') {
                arcs.push(SvgArcs.#middle(place, next, numbers))
            }
            place = next
        }

        return arcs
    }

    /**
     * Finds the middle of one arc.
     * @param {number[]} start First point.
     * @param {number[]} end Last point.
     * @param {number[]} numbers Numbers of the path command.
     * @returns {{ x: number, y: number, size: number }}
     */
    static #middle([x1, y1], [x2, y2], [radius, , , isLarge, isClockwise]) {
        const chord = Math.hypot(x2 - x1, y2 - y1)
        const height = Math.sqrt(Math.max(0, radius ** 2 - (chord / 2) ** 2))
        const bulge = isLarge ? radius + height : radius - height
        // Y counts down, so an arc with the clock lies left of its chord.
        const side = isClockwise ? 1 : -1
        const half = Math.asin(Math.min(1, chord / 2 / radius))

        return {
            x: (x1 + x2) / 2 + (side * bulge * (y2 - y1)) / chord,
            y: (y1 + y2) / 2 - (side * bulge * (x2 - x1)) / chord,
            size: ((isLarge ? Math.PI - half : half) * 360) / Math.PI
        }
    }
}
