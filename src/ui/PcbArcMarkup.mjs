// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbArcPath } from './PcbArcPath.mjs'
import { PcbJoinedStrokes } from './PcbJoinedStrokes.mjs'
import { PcbSvgUtils } from './PcbSvgUtils.mjs'

/**
 * Writes arcs that share their elements with their neighbors.
 */
export class PcbArcMarkup {
    /**
     * Renders neighboring arcs as one path when they share their look, layer,
     * net, and part. Full circles keep an element of their own.
     * @param {object[]} arcs Arc primitives.
     * @param {(arc: object) => string} classNameOf Returns the class names of an arc.
     * @param {(arc: object) => string} attributesOf Returns the data attributes that arcs may share, with a leading space.
     * @returns {string}
     */
    static renderJoined(arcs, classNameOf, attributesOf) {
        return PcbJoinedStrokes.render(
            arcs,
            (arc) =>
                ' class="' +
                classNameOf(arc) +
                '" stroke-width="' +
                PcbSvgUtils.formatNumber(PcbArcPath.width(arc)) +
                '"' +
                attributesOf(arc),
            {
                wayOf: PcbArcPath.build,
                renderSingle: PcbArcMarkup.#renderSingle,
                isSeparate: PcbArcPath.isFullCircle
            }
        )
    }

    /**
     * Renders one arc or full circle.
     * @param {object} arc Arc primitive.
     * @param {string} attributes Attributes with a leading space.
     * @returns {string}
     */
    static #renderSingle(arc, attributes) {
        if (!PcbArcPath.isFullCircle(arc)) {
            return (
                '<path' +
                attributes +
                ' fill="none" d="' +
                PcbArcPath.build(arc) +
                '" />'
            )
        }

        return (
            '<circle' +
            attributes +
            ' fill="none" cx="' +
            PcbSvgUtils.formatNumber(Number(arc.x || 0)) +
            '" cy="' +
            PcbSvgUtils.formatNumber(Number(arc.y || 0)) +
            '" r="' +
            PcbSvgUtils.formatNumber(PcbArcPath.radius(arc)) +
            '" />'
        )
    }
}
