// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { AltiumProjectDocumentResolver } from './AltiumProjectDocumentResolver.mjs'
import { AltiumProjectEntries } from './AltiumProjectEntries.mjs'

/**
 * Keeps the documents of a project while they are read. A viewer can choose
 * one that is read before all others and get its native model while the rest is
 * still missing. The result has the order of the files all the same.
 */
export class AltiumProjectReading {
    /** @type {{ candidates: object[], projectEntry: object | null }} */
    #classified

    /** @type {{ select: Function, onNativeModel: Function } | null} */
    #viewer

    /** @type {object | null} */
    #first = null

    /** @type {Map<object, object>} */
    #documents = new Map()

    /** @type {Map<object, object>} */
    #failures = new Map()

    /** @type {{ cause: unknown } | null} */
    #viewerFailure = null

    /**
     * @param {{ candidates: object[], projectEntry: object | null }} classified Classified project entries.
     * @param {{ select: (fileNames: string[]) => unknown, onNativeModel: (native: object, fileName: string) => void } | null} [viewer] Normalized `firstDocument` option.
     */
    constructor(classified, viewer = null) {
        this.#classified = classified
        this.#viewer = viewer
        if (!viewer) return

        const name = viewer.select(
            classified.candidates.map((entry) => entry.name)
        )
        this.#first =
            classified.candidates.find((entry) => entry.name === name) || null
    }

    /**
     * Validates the `firstDocument` option.
     * @param {unknown} value Option candidate.
     * @returns {{ select: Function, onNativeModel: Function } | null} Both functions, or `null` without the option.
     */
    static viewer(value) {
        if (value === undefined || value === null) return null

        const { select, onNativeModel } = AltiumProjectEntries.plainFields(
            value,
            'Altium firstDocument must be a plain object.'
        )
        if (
            typeof select !== 'function' ||
            typeof onNativeModel !== 'function'
        ) {
            throw new TypeError(
                'Altium firstDocument needs the functions select and onNativeModel.'
            )
        }
        return { select, onNativeModel }
    }

    /**
     * Returns the entries in the order in which they are read. The project file
     * comes before a chosen sheet, because the sheet shows its values.
     * @returns {object[]}
     */
    get entries() {
        const { candidates, projectEntry } = this.#classified
        if (!this.#first) return candidates

        const isSheet = this.#first.fileType === 'schdoc'
        return [
            ...new Set([
                ...(isSheet && projectEntry ? [projectEntry] : []),
                this.#first,
                ...candidates
            ])
        ]
    }

    /**
     * Returns the documents read so far in the order of the files.
     * @returns {object[]}
     */
    get documents() {
        return this.#inOrder(this.#documents)
    }

    /**
     * Returns the reasons of unreadable files in the order of the files.
     * @returns {object[]}
     */
    get failures() {
        return this.#inOrder(this.#failures)
    }

    /**
     * Returns the function that takes the native model of an entry on its way.
     * @param {object} entry Entry that is read next.
     * @returns {((native: object) => void) | undefined} Nothing for all entries but the chosen one.
     */
    observer(entry) {
        if (entry !== this.#first) return undefined

        return (native) => {
            try {
                // The work of the viewer is no part of the loading.
                WorkProgress.during(null, () =>
                    this.#viewer.onNativeModel(
                        AltiumProjectDocumentResolver.resolveNative(
                            this.#classified,
                            this.documents,
                            entry.name,
                            native
                        ),
                        entry.name
                    )
                )
            } catch (cause) {
                // The file itself is fine, so it must not count as unreadable.
                this.#viewerFailure = { cause }
            }
        }
    }

    /**
     * Adds the document of an entry.
     * @param {object} entry Entry.
     * @param {object} document Canonical document.
     * @returns {void}
     */
    add(entry, document) {
        this.#documents.set(entry, document)
    }

    /**
     * Adds the reason why an entry could not be read.
     * @param {object} entry Entry.
     * @param {object} diagnostic Diagnostic row.
     * @returns {void}
     */
    fail(entry, diagnostic) {
        this.#failures.set(entry, diagnostic)
    }

    /**
     * Passes on what a function of the viewer has thrown.
     * @returns {void}
     */
    assertViewer() {
        if (this.#viewerFailure) throw this.#viewerFailure.cause
    }

    /**
     * Lists rows in the order of the files.
     * @param {Map<object, object>} rows Rows by entry.
     * @returns {object[]}
     */
    #inOrder(rows) {
        return this.#classified.candidates
            .filter((entry) => rows.has(entry))
            .map((entry) => rows.get(entry))
    }
}

Object.freeze(AltiumProjectReading.prototype)
Object.freeze(AltiumProjectReading)
