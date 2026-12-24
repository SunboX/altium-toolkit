// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ProjectProgress } from 'circuitjson-toolkit/project'

import { ParserInput } from './ParserInput.mjs'

/** Milliseconds that every file takes. */
const FILE_DURATION = 1

/**
 * How long the files of a kind usually take: milliseconds for each byte, and
 * the shares of this time that their steps take. The final check gets the rest.
 */
const KINDS = new Map([
    [
        'pcbdoc',
        { byteDuration: 75e-6, read: 0.78, normalize: 0, convert: 0.13 }
    ],
    [
        'schdoc',
        { byteDuration: 220e-6, read: 0.68, normalize: 0.22, convert: 0.05 }
    ]
])
const OTHER_KIND = {
    byteDuration: 60e-6,
    read: 0.8,
    normalize: 0.02,
    convert: 0.1
}

/**
 * Estimates how the loading time of a project is spread over its files and
 * over the steps of a file. Only the proportions matter. They were measured
 * with boards and sheets of up to 14 MB.
 */
export class AltiumLoadEstimate {
    /**
     * Prepares the progress of a project.
     * @param {{ name: string, byteLength: number }[]} entries Entries in the order in which they are read.
     * @param {{ documentProgress?: boolean, onProgress?: Function }} options Loader options.
     * @returns {ProjectProgress}
     */
    static progress(entries, { documentProgress, onProgress }) {
        return new ProjectProgress(
            entries.map(({ name, byteLength }) => ({
                name,
                duration:
                    FILE_DURATION +
                    byteLength * AltiumLoadEstimate.steps(name).byteDuration
            })),
            documentProgress ? onProgress : undefined
        )
    }

    /**
     * Returns the shares of the time that the steps of a file take.
     * @param {string} fileName File name.
     * @returns {{ byteDuration: number, read: number, normalize: number, convert: number }} Milliseconds for each byte, and the shares until the file is read, its model is settled, and its CircuitJSON elements are made.
     */
    static steps(fileName) {
        return KINDS.get(ParserInput.suffix(fileName)) ?? OTHER_KIND
    }
}

Object.freeze(AltiumLoadEstimate.prototype)
Object.freeze(AltiumLoadEstimate)
