// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSvgUtils } from './PcbSvgUtils.mjs'

const FULL_CIRCLE_EPSILON = 0.001

/**
 * Turns the center, the radius, and the angles of PCB arcs into SVG geometry.
 */
export class PcbArcPath {
    /**
     * Returns the radius that an arc is drawn with.
     * @param {{ radius?: number }} arc Arc primitive.
     * @returns {number}
     */
    static radius(arc) {
        return Math.max(Number(arc.radius || 0), 0.8)
    }

    /**
     * Returns the width that an arc is drawn with.
     * @param {{ width?: number }} arc Arc primitive.
     * @returns {number}
     */
    static width(arc) {
        return Math.max(Number(arc.width || 0), 1)
    }

    /**
     * Returns true when one arc spans a full circle, which no path can state
     * with a single command.
     * @param {{ startAngle: number, endAngle: number }} arc Arc primitive.
     * @returns {boolean}
     */
    static isFullCircle(arc) {
        const rawDelta = Number(arc.endAngle || 0) - Number(arc.startAngle || 0)

        return (
            Math.abs(rawDelta) <= FULL_CIRCLE_EPSILON ||
            Math.abs(rawDelta) >= 360 - FULL_CIRCLE_EPSILON
        )
    }

    /**
     * Builds the path commands of an arc that is no full circle.
     * @param {{ x: number, y: number, radius?: number, startAngle: number, endAngle: number }} arc Arc primitive.
     * @returns {string}
     */
    static build(arc) {
        const radius = PcbArcPath.radius(arc)
        const start = PcbArcPath.#projectPoint(arc, arc.startAngle, radius)
        const end = PcbArcPath.#projectPoint(arc, arc.endAngle, radius)
        const delta = PcbArcPath.sweepDelta(arc.startAngle, arc.endAngle)

        return (
            'M ' +
            PcbSvgUtils.formatNumber(start.x) +
            ' ' +
            PcbSvgUtils.formatNumber(start.y) +
            ' A ' +
            PcbSvgUtils.formatNumber(radius) +
            ' ' +
            PcbSvgUtils.formatNumber(radius) +
            ' 0 ' +
            (Math.abs(delta) > 180 ? 1 : 0) +
            ' ' +
            (delta >= 0 ? 1 : 0) +
            ' ' +
            PcbSvgUtils.formatNumber(end.x) +
            ' ' +
            PcbSvgUtils.formatNumber(end.y)
        )
    }

    /**
     * Normalizes one PCB arc delta to the intended short wrapped sweep.
     * @param {number} startAngle Start angle in degrees.
     * @param {number} endAngle End angle in degrees.
     * @returns {number}
     */
    static sweepDelta(startAngle, endAngle) {
        const rawDelta = Number(endAngle || 0) - Number(startAngle || 0)
        let normalizedDelta = ((rawDelta + 540) % 360) - 180

        if (
            Math.abs(normalizedDelta + 180) <= FULL_CIRCLE_EPSILON &&
            rawDelta > 0
        ) {
            normalizedDelta = 180
        }

        return normalizedDelta
    }

    /**
     * Projects one normalized PCB arc point into SVG coordinates.
     * @param {{ x: number, y: number }} arc Arc primitive.
     * @param {number} angle Angle in degrees.
     * @param {number} radius Drawn radius.
     * @returns {{ x: number, y: number }}
     */
    static #projectPoint(arc, angle, radius) {
        const radians = (Number(angle || 0) * Math.PI) / 180

        return {
            x: Number(arc.x || 0) + radius * Math.cos(radians),
            y: Number(arc.y || 0) + radius * Math.sin(radians)
        }
    }
}
