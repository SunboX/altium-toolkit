// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbJoinedStrokes } from './PcbJoinedStrokes.mjs'
import { PcbSvgUtils } from './PcbSvgUtils.mjs'

/**
 * Writes straight tracks as SVG elements.
 */
export class PcbTrackMarkup {
    /**
     * Renders one line per track.
     * @param {object[]} tracks Track primitives.
     * @param {(track: object) => string} classNameOf Returns the class names of a track.
     * @param {(track: object, index: number) => string} attributesOf Returns the data attributes of a track with a leading space.
     * @returns {string}
     */
    static renderSingle(tracks, classNameOf, attributesOf) {
        return tracks
            .map(
                (track, index) =>
                    '<line class="' +
                    classNameOf(track) +
                    '" ' +
                    PcbTrackMarkup.#ends(track) +
                    ' stroke-width="' +
                    PcbTrackMarkup.#width(track) +
                    '"' +
                    attributesOf(track, index) +
                    ' />'
            )
            .join('')
    }

    /**
     * Renders neighboring tracks as one path when they share their look, layer,
     * net, and part. Everything stays above and below the same objects.
     * @param {object[]} tracks Track primitives.
     * @param {(track: object) => string} classNameOf Returns the class names of a track.
     * @param {(track: object) => string} attributesOf Returns the data attributes that tracks may share, with a leading space.
     * @returns {string}
     */
    static renderJoined(tracks, classNameOf, attributesOf) {
        return PcbJoinedStrokes.render(
            tracks,
            (track) =>
                ' class="' +
                classNameOf(track) +
                '" stroke-width="' +
                PcbTrackMarkup.#width(track) +
                '"' +
                attributesOf(track),
            {
                wayOf: PcbTrackMarkup.#way,
                renderSingle: (track, attributes) =>
                    '<line' +
                    attributes +
                    ' ' +
                    PcbTrackMarkup.#ends(track) +
                    ' />'
            }
        )
    }

    /**
     * Writes both ends of a line.
     * @param {{ x1: number, y1: number, x2: number, y2: number }} track Track primitive.
     * @returns {string}
     */
    static #ends(track) {
        return (
            'x1="' +
            PcbSvgUtils.formatNumber(track.x1) +
            '" y1="' +
            PcbSvgUtils.formatNumber(track.y1) +
            '" x2="' +
            PcbSvgUtils.formatNumber(track.x2) +
            '" y2="' +
            PcbSvgUtils.formatNumber(track.y2) +
            '"'
        )
    }

    /**
     * Writes the way of one track inside of a path.
     * @param {{ x1: number, y1: number, x2: number, y2: number }} track Track primitive.
     * @returns {string}
     */
    static #way(track) {
        return (
            'M' +
            PcbSvgUtils.formatNumber(track.x1) +
            ' ' +
            PcbSvgUtils.formatNumber(track.y1) +
            'L' +
            PcbSvgUtils.formatNumber(track.x2) +
            ' ' +
            PcbSvgUtils.formatNumber(track.y2)
        )
    }

    /**
     * Writes the width of a track, at least one mil.
     * @param {{ width?: number }} track Track primitive.
     * @returns {string}
     */
    static #width(track) {
        return PcbSvgUtils.formatNumber(Math.max(track.width || 0, 1))
    }
}
