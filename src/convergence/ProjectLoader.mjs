// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import {
    ToolkitDiagnostic,
    ToolkitError,
    ToolkitProgress
} from 'circuitjson-toolkit/parser'
import { ArchiveLimits, ProjectResult } from 'circuitjson-toolkit/project'

import { AltiumWorkerClient } from './AltiumWorkerClient.mjs'
import { AltiumDocumentBuilder } from './AltiumDocumentBuilder.mjs'
import { AltiumProjectArchive } from './AltiumProjectArchive.mjs'
import { AltiumProjectDocumentResolver } from './AltiumProjectDocumentResolver.mjs'
import { AltiumProjectEntries } from './AltiumProjectEntries.mjs'
import { AltiumProjectReading } from './AltiumProjectReading.mjs'
import { AltiumViewModel } from './AltiumViewModel.mjs'
import { Parser } from './Parser.mjs'
import { ParserInput } from './ParserInput.mjs'

const ABORTED_GETTER = Object.getOwnPropertyDescriptor(
    AbortSignal.prototype,
    'aborted'
)?.get
const PARSER_OPTION_KEYS = [
    'preserveRaw',
    'decodeAssets',
    'extensions',
    'reports',
    'retainSource',
    'worker',
    'transferInput',
    'transferResult',
    'signal',
    'onProgress'
]
const PARSER_EXTENSION_IDS = new Set([
    'altium.native-model',
    AltiumViewModel.EXTENSION_ID,
    'altium.project-context'
])
const PROJECT_EXTENSION_IDS = new Set(['altium.entry-order'])

/**
 * Loads bounded Altium entry collections into canonical project envelopes.
 */
export class ProjectLoader {
    /**
     * Loads one project synchronously.
     * @param {Record<string, any>[]} entries Named source entries.
     * @param {Record<string, any>} [options] Common loader options.
     * @returns {Record<string, any>} Canonical project.
     */
    static load(entries, options = {}) {
        try {
            const normalized = ProjectLoader.#normalizeOptions(options)
            if (normalized.worker === true) {
                throw ProjectLoader.#error(
                    'Synchronous Altium project loading cannot use a worker.',
                    'ERR_WORKER_SYNC_UNAVAILABLE',
                    'unsupported'
                )
            }
            const classified = AltiumProjectEntries.classify(
                entries,
                normalized.archiveLimits,
                normalized.decodeAssets
            )
            ProjectLoader.#assertCandidates(classified)
            const reading = new AltiumProjectReading(
                classified,
                normalized.firstDocument
            )
            const parserOptions = ProjectLoader.#parserOptions(normalized)
            for (const entry of reading.entries) {
                ProjectLoader.#parseEntry(entry, parserOptions, reading)
            }
            return ProjectLoader.#result(classified, reading, normalized)
        } catch (error) {
            throw ProjectLoader.#loadError(error)
        }
    }

    /**
     * Returns a discriminated loader result.
     * @param {Record<string, any>[]} entries Named source entries.
     * @param {Record<string, any>} [options] Common loader options.
     * @returns {{ ok: true, value: Record<string, any> } | { ok: false, error: ToolkitError, diagnostics: object[] }} Loader result.
     */
    static tryLoad(entries, options = {}) {
        try {
            return { ok: true, value: ProjectLoader.load(entries, options) }
        } catch (error) {
            const normalized = ProjectLoader.#loadError(error)
            const provided = Array.isArray(normalized.details?.diagnostics)
                ? normalized.details.diagnostics.map((diagnostic) =>
                      ToolkitDiagnostic.create(diagnostic)
                  )
                : []
            const diagnostics = provided.length
                ? provided
                : [
                      ToolkitDiagnostic.create({
                          code: normalized.code,
                          severity: 'error',
                          message: normalized.message,
                          source: normalized.source,
                          location: normalized.location,
                          details: normalized.details
                      })
                  ]
            return { ok: false, error: normalized, diagnostics }
        }
    }

    /**
     * Loads one project asynchronously through direct or worker execution.
     * @param {Record<string, any>[]} entries Named source entries.
     * @param {Record<string, any>} [options] Common loader options.
     * @returns {Promise<Record<string, any>>} Canonical project.
     */
    static async loadAsync(entries, options = {}) {
        const normalized = ProjectLoader.#normalizeOptions(options)
        ProjectLoader.#assertNotCancelled(normalized.signal)
        const useWorker =
            normalized.worker === true ||
            (normalized.worker === 'auto' &&
                normalized.retainSource !== 'reference' &&
                AltiumWorkerClient.isAvailable())
        if (useWorker) {
            const attempt = await AltiumWorkerClient.loadProjectAttempt(
                entries,
                // Functions of a viewer cannot be sent to a worker.
                { ...normalized, firstDocument: undefined }
            )
            if (attempt.ok) return attempt.value
            if (normalized.worker !== 'auto' || !attempt.unavailable) {
                throw attempt.error
            }
            AltiumWorkerClient.dispose()
        }

        let progress = ProjectLoader.#progress(
            normalized,
            { stage: 'detect', message: 'Classifying project entries.' },
            null
        )
        await ProjectLoader.#yieldToHost(Boolean(normalized.signal))
        ProjectLoader.#assertNotCancelled(normalized.signal)
        const classified = AltiumProjectEntries.classify(
            entries,
            normalized.archiveLimits,
            normalized.decodeAssets
        )
        ProjectLoader.#assertCandidates(classified)
        progress = ProjectLoader.#progress(
            normalized,
            {
                stage: 'project',
                completed: 0,
                total: classified.candidates.length,
                message: 'Loading Altium project entries.'
            },
            progress
        )

        const reading = new AltiumProjectReading(
            classified,
            normalized.firstDocument
        )
        const parserOptions = ProjectLoader.#parserOptions(normalized)
        for (const [index, entry] of reading.entries.entries()) {
            await ProjectLoader.#yieldToHost(Boolean(normalized.signal))
            ProjectLoader.#assertNotCancelled(normalized.signal)
            const report =
                normalized.documentProgress && normalized.onProgress
                    ? (phase, completed, total) =>
                          normalized.onProgress({
                              stage: 'project',
                              completed: index,
                              total: classified.candidates.length,
                              detail: entry.name,
                              document: { phase, completed, total }
                          })
                    : undefined
            ProjectLoader.#parseEntry(entry, parserOptions, reading, report)
            progress = ProjectLoader.#progress(
                normalized,
                {
                    stage: 'project',
                    completed: index + 1,
                    total: classified.candidates.length,
                    detail: entry.name,
                    message: 'Loaded Altium project entry.'
                },
                progress
            )
            ProjectLoader.#assertNotCancelled(normalized.signal)
        }

        const result = ProjectLoader.#result(classified, reading, normalized)
        ProjectLoader.#progress(
            normalized,
            {
                stage: 'complete',
                completed: classified.candidates.length,
                total: classified.candidates.length,
                message: 'Altium project loading complete.'
            },
            progress
        )
        ProjectLoader.#assertNotCancelled(normalized.signal)
        return result
    }

    /**
     * Detects a supported nonempty Altium entry collection.
     * @param {unknown} entries Entry collection candidate.
     * @returns {boolean} Whether at least one entry is supported.
     */
    static supports(entries) {
        try {
            const classified = AltiumProjectEntries.classify(
                entries,
                ArchiveLimits.defaults,
                'none'
            )
            return classified.candidates.length > 0
        } catch {
            return false
        }
    }

    /**
     * Normalizes common parser and archive options once.
     * @param {unknown} options Options candidate.
     * @returns {Record<string, any>} Normalized options.
     */
    static #normalizeOptions(options) {
        try {
            const fields = AltiumProjectEntries.plainFields(
                options,
                'Altium project options must be a plain object.'
            )
            const parserOptions = {}
            for (const key of PARSER_OPTION_KEYS) {
                if (Object.hasOwn(fields, key)) {
                    parserOptions[key] = fields[key]
                }
            }
            const normalized = ParserInput.normalize(
                { fileName: 'project.PrjPcb', data: '' },
                parserOptions
            ).options
            if (normalized.signal !== undefined && normalized.signal !== null) {
                ProjectLoader.#signalState(normalized.signal)
            }
            ProjectLoader.#assertExtensions(normalized.extensions)
            return {
                ...normalized,
                documentProgress: fields.documentProgress === true,
                firstDocument: AltiumProjectReading.viewer(
                    fields.firstDocument
                ),
                archiveLimits: ArchiveLimits.normalize(fields.archiveLimits)
            }
        } catch (error) {
            throw AltiumProjectEntries.inputError(error)
        }
    }

    /**
     * Parses one candidate and records deterministic partial failures.
     * @param {Record<string, any>} entry Prepared entry.
     * @param {Record<string, any>} parserOptions Normalized parser options.
     * @param {AltiumProjectReading} reading Documents of the project so far.
     * @param {Function} [report] Active document phase observer.
     * @returns {void}
     */
    static #parseEntry(entry, parserOptions, reading, report) {
        try {
            const selectedOptions = ProjectLoader.#entryParserOptions(
                entry,
                parserOptions
            )
            const input = AltiumProjectArchive.input(entry)
            reading.add(
                entry,
                selectedOptions.reports.length
                    ? Parser.parse(input, selectedOptions)
                    : AltiumDocumentBuilder.build(
                          {
                              input: {
                                  fileName: entry.name,
                                  data: input.data,
                                  assets: input.assets || []
                              },
                              sourceReference: input,
                              options: selectedOptions
                          },
                          null,
                          report,
                          reading.observer(entry)
                      )
            )
        } catch (error) {
            const normalized = ProjectLoader.#loadError(error)
            if (normalized.code === 'ERR_CAPABILITY_UNAVAILABLE') {
                throw normalized
            }
            reading.fail(entry, ProjectLoader.#failure(normalized, entry.name))
        }
        reading.assertViewer()
    }

    /**
     * Describes why one file of the project could not be read.
     * @param {ToolkitError} error Typed failure.
     * @param {string} source File name.
     * @param {'error' | 'warning'} [severity] Diagnostic severity.
     * @returns {Record<string, any>} Diagnostic row.
     */
    static #failure(error, source, severity = 'error') {
        return ToolkitDiagnostic.create({
            code: error.code,
            severity,
            message: error.message,
            source,
            location: error.location,
            details: {
                category: error.category,
                format: error.format,
                cause: error.cause
            }
        })
    }

    /** @param {Record<string, any>} classified Classification. @returns {object[]} Diagnostic rows of unreadable archives. */
    static #archiveFailures(classified) {
        return classified.failures.map((error) =>
            ProjectLoader.#failure(error, error.source)
        )
    }

    /**
     * Selects options consumed by the standalone parser.
     * @param {Record<string, any>} options Normalized parser options.
     * @returns {Record<string, any>} Parser options.
     */
    static #parserOptions(options) {
        const selected = {}
        for (const key of PARSER_OPTION_KEYS) {
            if (key === 'signal' || key === 'onProgress') continue
            if (key === 'worker') selected[key] = false
            else if (key === 'extensions' && Array.isArray(options[key])) {
                selected[key] = options[key].filter((id) =>
                    PARSER_EXTENSION_IDS.has(id)
                )
            } else selected[key] = options[key]
        }
        return selected
    }

    /**
     * Retains compact project context internally until cross-document
     * resolution completes, even when callers omit source extensions.
     * @param {Record<string, any>} entry Prepared entry.
     * @param {Record<string, any>} options Normalized options.
     * @returns {Record<string, any>} Parser options for one entry.
     */
    static #entryParserOptions(entry, options) {
        const omitsParserExtensions =
            options.extensions === 'none' ||
            (Array.isArray(options.extensions) && !options.extensions.length)
        if (entry.isProject && omitsParserExtensions) {
            return { ...options, extensions: 'canonical' }
        }
        return options
    }

    /**
     * Rejects unknown explicitly selected project or parser extension ids.
     * @param {string | string[]} extensions Extension selection.
     * @returns {void}
     */
    static #assertExtensions(extensions) {
        if (!Array.isArray(extensions)) return
        const unknown = extensions.find(
            (id) =>
                !PARSER_EXTENSION_IDS.has(id) && !PROJECT_EXTENSION_IDS.has(id)
        )
        if (!unknown) return
        throw ProjectLoader.#error(
            `Altium project extension is unavailable: ${unknown}.`,
            'ERR_CAPABILITY_UNAVAILABLE',
            'unsupported',
            { extensions }
        )
    }

    /**
     * Builds the canonical project envelope.
     * @param {Record<string, any>} classified Classified entries.
     * @param {AltiumProjectReading} reading Documents of the project.
     * @param {Record<string, any>} options Normalized options.
     * @returns {Record<string, any>} Canonical project.
     */
    static #result(classified, reading, options) {
        const documents = AltiumProjectDocumentResolver.resolve(
            classified,
            reading.documents,
            options.extensions,
            options
        )
        const diagnostics = [
            ...ProjectLoader.#archiveFailures(classified),
            ...reading.failures
        ]
        if (!documents.length) {
            throw ProjectLoader.#error(
                'No requested Altium project document could be loaded.',
                'ERR_PROJECT_NO_DOCUMENTS',
                'parse',
                { diagnostics }
            )
        }
        const assets = ProjectLoader.#companionAssets(
            classified.entries,
            options.decodeAssets,
            diagnostics
        )
        return ProjectResult.create({
            source: { format: 'altium', entryNames: classified.sourceNames },
            documents,
            project: classified.projectEntry
                ? {
                      name: classified.projectEntry.name,
                      format: 'altium',
                      relationships: []
                  }
                : null,
            extensions: ProjectLoader.#projectExtension(
                options.extensions,
                classified.entryNames
            ),
            assets,
            diagnostics,
            statistics: {
                entryCount: classified.sourceNames.length,
                expandedEntryCount: classified.entries.length,
                candidateCount: classified.candidates.length,
                documentCount: documents.length,
                failureCount: diagnostics.length,
                totalBytes: classified.totalBytes,
                expandedBytes: classified.expandedBytes
            }
        })
    }

    /**
     * Applies common extension selection semantics to project-level facts.
     * @param {string | string[]} selection Extension selection.
     * @param {string[]} entryNames Normalized project entry order.
     * @returns {Record<string, any>} Source extension map.
     */
    static #projectExtension(selection, entryNames) {
        const selected = Array.isArray(selection)
            ? selection.includes('altium.entry-order')
            : selection !== 'none'
        if (!selected) return {}
        return {
            altium: {
                $meta: {
                    schema: 'ecad-toolkit.extension.v1',
                    completeness: Array.isArray(selection)
                        ? 'canonical'
                        : selection,
                    included: ['altium.entry-order'],
                    omitted: []
                },
                entryNames
            }
        }
    }

    /**
     * Creates project-level assets for non-Altium entries. A damaged one costs
     * no document, so it is only warned about.
     * @param {object[]} entries Prepared entries.
     * @param {'none' | 'metadata' | 'full'} mode Decode mode.
     * @param {object[]} diagnostics Project diagnostics.
     * @returns {object[]} Companion assets.
     */
    static #companionAssets(entries, mode, diagnostics) {
        if (mode === 'none') return []
        return entries
            .filter((entry) => !entry.supported)
            .map((entry) => {
                let data = null
                try {
                    if (mode === 'full') {
                        data = AltiumProjectArchive.input(entry).data
                    }
                } catch (error) {
                    diagnostics.push(
                        ProjectLoader.#failure(error, entry.name, 'warning')
                    )
                }
                return {
                    kind: 'companion',
                    name: entry.name,
                    mediaType: 'application/octet-stream',
                    byteLength: entry.byteLength,
                    data,
                    source: { entryName: entry.name }
                }
            })
    }

    /** @param {Record<string, any>} classified Classification. @returns {void} */
    static #assertCandidates(classified) {
        if (classified.candidates.length) return
        const [failure] = classified.failures
        if (failure) {
            const { message, ...fields } = failure.toJSON()
            const diagnostics = ProjectLoader.#archiveFailures(classified)
            throw new ToolkitError(message, {
                ...fields,
                details: { ...fields.details, diagnostics }
            })
        }
        throw ProjectLoader.#error(
            'No supported Altium project entry was found.',
            'ERR_PROJECT_UNSUPPORTED',
            'unsupported'
        )
    }

    /**
     * Emits one ordered project progress row.
     * @param {Record<string, any>} options Normalized options.
     * @param {Record<string, any>} fields Progress fields.
     * @param {Record<string, any> | null} previous Previous row.
     * @returns {Record<string, any> | null} Current row.
     */
    static #progress(options, fields, previous) {
        if (!options.onProgress) return previous
        const row = ToolkitProgress.create(fields, previous)
        options.onProgress(row)
        return row
    }

    /** @param {boolean} cancellationResponsive Timer-yield mode. @returns {Promise<void>} Yield. */
    static async #yieldToHost(cancellationResponsive) {
        if (cancellationResponsive) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            return
        }
        if (typeof globalThis.scheduler?.yield === 'function') {
            await globalThis.scheduler.yield()
            return
        }
        if (typeof setImmediate === 'function') {
            await new Promise((resolve) => setImmediate(resolve))
            return
        }
        if (typeof globalThis.MessageChannel === 'function') {
            await new Promise((resolve) => {
                const channel = new globalThis.MessageChannel()
                channel.port1.onmessage = () => {
                    channel.port1.close()
                    channel.port2.close()
                    resolve()
                }
                channel.port2.postMessage(null)
            })
            return
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
    }

    /** @param {unknown} signal Abort signal. @returns {void} */
    static #assertNotCancelled(signal) {
        if (signal === undefined || signal === null) return
        if (!ProjectLoader.#signalState(signal)) return
        throw ProjectLoader.#error(
            'Altium project loading was cancelled.',
            'ERR_CANCELLED',
            'cancelled'
        )
    }

    /** @param {unknown} signal Abort signal. @returns {boolean} Aborted state. */
    static #signalState(signal) {
        if (!ABORTED_GETTER) {
            throw new TypeError('AbortSignal state is unavailable.')
        }
        try {
            return Boolean(Reflect.apply(ABORTED_GETTER, signal, []))
        } catch {
            throw new TypeError('Project signal must be an AbortSignal.')
        }
    }

    /** @param {unknown} error Failure. @returns {ToolkitError} Typed error. */
    static #loadError(error) {
        return ToolkitError.from(error, {
            code: 'ERR_PROJECT_LOAD',
            category: 'runtime',
            format: 'altium'
        })
    }

    /**
     * Creates one typed project failure.
     * @param {string} message Message.
     * @param {string} code Stable code.
     * @param {string} category Error category.
     * @param {Record<string, any>} [details] Error details.
     * @returns {ToolkitError} Typed failure.
     */
    static #error(message, code, category, details = {}) {
        return new ToolkitError(message, {
            code,
            category,
            format: 'altium',
            details
        })
    }
}

Object.freeze(ProjectLoader.prototype)
Object.freeze(ProjectLoader)
