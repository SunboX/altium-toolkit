// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbArcPath } from './PcbArcPath.mjs'
import { PcbSvgUtils } from './PcbSvgUtils.mjs'

/**
 * Builds PCB arc markup and geometry helpers for renderer layout decisions.
 */
export class PcbArcUtils {
    static #CROSS_PRODUCT_EPSILON = 1e-9

    /**
     * Builds one PCB arc or authored circle as SVG markup.
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number }} arc
     * @param {string} className
     * @returns {string}
     */
    static buildMarkup(arc, className) {
        const strokeWidth = PcbArcPath.width(arc)

        if (PcbArcPath.isFullCircle(arc)) {
            return (
                '<circle class="' +
                PcbSvgUtils.escapeHtml(className) +
                '" cx="' +
                PcbSvgUtils.formatNumber(Number(arc.x || 0)) +
                '" cy="' +
                PcbSvgUtils.formatNumber(Number(arc.y || 0)) +
                '" r="' +
                PcbSvgUtils.formatNumber(PcbArcPath.radius(arc)) +
                '" stroke-width="' +
                PcbSvgUtils.formatNumber(strokeWidth) +
                '" fill="none" />'
            )
        }

        return (
            '<path class="' +
            PcbSvgUtils.escapeHtml(className) +
            '" d="' +
            PcbSvgUtils.escapeHtml(PcbArcPath.build(arc)) +
            '" stroke-width="' +
            PcbSvgUtils.formatNumber(strokeWidth) +
            '" fill="none" />'
        )
    }

    /**
     * Pushes one conservative arc bounding box into running axis lists.
     * @param {number[]} xs
     * @param {number[]} ys
     * @param {{ x: number, y: number, radius: number, width?: number }} arc
     * @returns {void}
     */
    static pushExtents(xs, ys, arc) {
        const radius =
            Math.max(Number(arc.radius || 0), 0) +
            Math.max(Number(arc.width || 0), 1) / 2
        const centerX = Number(arc.x || 0)
        const centerY = Number(arc.y || 0)

        xs.push(centerX - radius, centerX + radius)
        ys.push(centerY - radius, centerY + radius)
    }

    /**
     * Returns true when one arc overlaps a local component search box.
     * @param {{ x: number, y: number, radius: number, width?: number }} arc
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds
     * @returns {boolean}
     */
    static intersectsBounds(arc, bounds) {
        const radius =
            Math.max(Number(arc.radius || 0), 0) +
            Math.max(Number(arc.width || 0), 1) / 2
        const centerX = Number(arc.x || 0)
        const centerY = Number(arc.y || 0)

        return !(
            centerX + radius < bounds.minX ||
            centerX - radius > bounds.maxX ||
            centerY + radius < bounds.minY ||
            centerY - radius > bounds.maxY
        )
    }

    /**
     * Normalizes one PCB arc delta to the intended short wrapped sweep.
     * @param {number} startAngle
     * @param {number} endAngle
     * @returns {number}
     */
    static resolveSweepDelta(startAngle, endAngle) {
        return PcbArcPath.sweepDelta(startAngle, endAngle)
    }

    /**
     * Resolves the short SVG sweep direction for one arc from its authored
     * center and endpoint geometry.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number, cx?: number, cy?: number, startAngle?: number, endAngle?: number }} segment
     * @returns {0 | 1}
     */
    static resolveShortSweepFromCenter(segment) {
        const startDeltaX = Number(segment.x1 || 0) - Number(segment.cx || 0)
        const startDeltaY = Number(segment.y1 || 0) - Number(segment.cy || 0)
        const endDeltaX = Number(segment.x2 || 0) - Number(segment.cx || 0)
        const endDeltaY = Number(segment.y2 || 0) - Number(segment.cy || 0)
        const crossProduct = startDeltaX * endDeltaY - startDeltaY * endDeltaX

        if (Math.abs(crossProduct) > PcbArcUtils.#CROSS_PRODUCT_EPSILON) {
            return crossProduct > 0 ? 1 : 0
        }

        const startAngle = Number(segment.startAngle)
        const endAngle = Number(segment.endAngle)
        if (Number.isFinite(startAngle) && Number.isFinite(endAngle)) {
            // Board-outline segment angles come from board-space arc records;
            // after the endpoints are in SVG space, exact half-circles need
            // the opposite SVG sweep to select the authored side.
            return PcbArcUtils.resolveSweepDelta(startAngle, endAngle) >= 0
                ? 0
                : 1
        }

        return 1
    }
}
