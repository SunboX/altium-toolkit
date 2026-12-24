// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ToolkitAsset, ToolkitError } from 'circuitjson-toolkit/parser'
import { ArchiveEntryPath } from 'circuitjson-toolkit/project'

import { AltiumProjectArchive } from './AltiumProjectArchive.mjs'
import { ParserInput } from './ParserInput.mjs'

const PROJECT_SUFFIXES = new Set(['prjpcb', 'prjscr'])

/**
 * Checks the entries of a project against the common limits and path rules and
 * tells its documents from their companions.
 */
export class AltiumProjectEntries {
    /**
     * Validates, measures, and classifies all project entries and the files of
     * their archives.
     * @param {unknown} entries Entry candidates.
     * @param {Record<string, number>} limits Archive limits.
     * @param {'none' | 'metadata' | 'full'} assetMode Asset preparation mode.
     * @returns {{ entries: object[], candidates: object[], sourceNames: string[], entryNames: string[], totalBytes: number, expandedBytes: number, failures: object[], projectEntry: object | null }} Classified entries.
     */
    static classify(entries, limits, assetMode) {
        const entryDescriptors = AltiumProjectEntries.#entryArray(entries)
        const entryCount = entryDescriptors.length.value
        if (!entryCount) {
            throw AltiumProjectEntries.inputError(
                new TypeError('Altium project entries must be nonempty.')
            )
        }
        AltiumProjectEntries.#assertLimit(
            'maxEntries',
            limits.maxEntries,
            entryCount
        )

        const prepared = []
        let totalBytes = 0
        for (let index = 0; index < entryCount; index += 1) {
            const entry = entryDescriptors[String(index)].value
            const fields = AltiumProjectEntries.#entryFields(entry)
            const name = ArchiveEntryPath.normalize(fields.name)
            const byteLength = AltiumProjectEntries.#byteLength(fields.data)
            let entryBytes = byteLength
            AltiumProjectEntries.#assertLimit(
                'maxEntryBytes',
                limits.maxEntryBytes,
                entryBytes,
                name
            )
            totalBytes += byteLength
            AltiumProjectEntries.#assertLimit(
                'maxTotalBytes',
                limits.maxTotalBytes,
                totalBytes
            )
            const archiveDepth = AltiumProjectEntries.#metadataInteger(
                fields.archiveDepth,
                'archiveDepth',
                0
            )
            AltiumProjectEntries.#assertLimit(
                'maxArchiveDepth',
                limits.maxArchiveDepth,
                archiveDepth,
                name
            )
            AltiumProjectEntries.#assertCompressionRatio(
                byteLength,
                fields.compressedByteLength,
                limits.maxCompressionRatio,
                name
            )
            const input = { fileName: name, data: fields.data }
            if (fields.assets !== undefined) {
                try {
                    input.assets = ToolkitAsset.prepareAll(fields.assets, {
                        mode: assetMode,
                        acceptPayload: (assetBytes) => {
                            entryBytes += assetBytes
                            AltiumProjectEntries.#assertLimit(
                                'maxEntryBytes',
                                limits.maxEntryBytes,
                                entryBytes,
                                name
                            )
                            totalBytes += assetBytes
                            AltiumProjectEntries.#assertLimit(
                                'maxTotalBytes',
                                limits.maxTotalBytes,
                                totalBytes,
                                name
                            )
                        }
                    })
                } catch (error) {
                    if (error instanceof ToolkitError) throw error
                    throw AltiumProjectEntries.inputError(error)
                }
            }
            prepared.push({ name, byteLength, archiveDepth, input })
        }

        const sourceNames = ArchiveEntryPath.unique(
            prepared.map((entry) => entry.name)
        )
        const expansion = AltiumProjectArchive.expand(
            prepared,
            limits,
            totalBytes
        )
        const files = expansion.entries.map((entry) => {
            const fileType = ParserInput.suffix(entry.name)
            return {
                ...entry,
                fileType,
                supported: ParserInput.supportsFileType(fileType),
                isProject: PROJECT_SUFFIXES.has(fileType)
            }
        })
        const candidates = files
            .filter((entry) => entry.supported)
            .sort((left, right) =>
                left.name < right.name ? -1 : left.name > right.name ? 1 : 0
            )
        const projectEntry = candidates.find((entry) => entry.isProject)
        return {
            entries: files,
            candidates,
            sourceNames,
            entryNames: files.map((entry) => entry.name),
            totalBytes,
            expandedBytes: expansion.expandedBytes,
            failures: expansion.failures,
            projectEntry: projectEntry || null
        }
    }

    /**
     * Validates one project entry through data properties only.
     * @param {unknown} entry Entry candidate.
     * @returns {Record<string, any>} Entry fields.
     */
    static #entryFields(entry) {
        const fields = AltiumProjectEntries.plainFields(
            entry,
            'Each Altium project entry must be a plain object.'
        )
        if (!Object.hasOwn(fields, 'name') || !Object.hasOwn(fields, 'data')) {
            throw AltiumProjectEntries.inputError(
                new TypeError('Each project entry requires name and data.')
            )
        }
        if (fields.assets !== undefined && !Array.isArray(fields.assets)) {
            throw AltiumProjectEntries.inputError(
                new TypeError('Project entry assets must be an array.')
            )
        }
        return fields
    }

    /**
     * Reads an exact dense project-entry array without caller iteration.
     * @param {unknown} entries Project entry collection.
     * @returns {Record<string, PropertyDescriptor>} Own array descriptors.
     */
    static #entryArray(entries) {
        if (!Array.isArray(entries)) {
            throw AltiumProjectEntries.inputError(
                new TypeError('Altium project entries must be nonempty.')
            )
        }
        let prototype
        let descriptors
        try {
            prototype = Object.getPrototypeOf(entries)
            descriptors = Object.getOwnPropertyDescriptors(entries)
        } catch {
            throw AltiumProjectEntries.inputError(
                new TypeError(
                    'Altium project entries must be a dense plain array.'
                )
            )
        }
        const length = descriptors.length?.value
        if (
            prototype !== Array.prototype ||
            !Number.isSafeInteger(length) ||
            length < 0 ||
            Reflect.ownKeys(descriptors).length !== length + 1
        ) {
            throw AltiumProjectEntries.inputError(
                new TypeError(
                    'Altium project entries must be a dense plain array.'
                )
            )
        }
        for (let index = 0; index < length; index += 1) {
            const descriptor = descriptors[String(index)]
            if (
                !descriptor ||
                !Object.hasOwn(descriptor, 'value') ||
                descriptor.enumerable !== true
            ) {
                throw AltiumProjectEntries.inputError(
                    new TypeError(
                        'Altium project entries must contain enumerable data properties.'
                    )
                )
            }
        }
        return descriptors
    }

    /**
     * Reads an accessor-free plain record.
     * @param {unknown} value Record candidate.
     * @param {string} message Failure message.
     * @returns {Record<string, any>} Own field values.
     */
    static plainFields(value, message) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new TypeError(message)
        }
        const prototype = Object.getPrototypeOf(value)
        if (prototype !== Object.prototype && prototype !== null) {
            throw new TypeError(message)
        }
        const descriptors = Object.getOwnPropertyDescriptors(value)
        const fields = Object.create(null)
        for (const [name, descriptor] of Object.entries(descriptors)) {
            if (!Object.hasOwn(descriptor, 'value')) {
                throw new TypeError(
                    'Accessor-backed project fields are invalid.'
                )
            }
            fields[name] = descriptor.value
        }
        return fields
    }

    /**
     * Measures a common parser payload without copying binary data.
     * @param {unknown} data Payload candidate.
     * @returns {number} Byte length.
     */
    static #byteLength(data) {
        if (typeof data === 'string') {
            return AltiumProjectEntries.#stringByteLength(data)
        }
        if (data instanceof ArrayBuffer || data instanceof Uint8Array) {
            return data.byteLength
        }
        throw AltiumProjectEntries.inputError(
            new TypeError('Project entry data uses an unsupported type.')
        )
    }

    /**
     * Measures UTF-8 text without allocating an encoded copy.
     * @param {string} value Text value.
     * @returns {number} UTF-8 byte length.
     */
    static #stringByteLength(value) {
        let byteLength = 0
        for (let index = 0; index < value.length; index += 1) {
            const codeUnit = value.charCodeAt(index)
            if (codeUnit <= 0x7f) byteLength += 1
            else if (codeUnit <= 0x7ff) byteLength += 2
            else if (
                codeUnit >= 0xd800 &&
                codeUnit <= 0xdbff &&
                index + 1 < value.length &&
                value.charCodeAt(index + 1) >= 0xdc00 &&
                value.charCodeAt(index + 1) <= 0xdfff
            ) {
                byteLength += 4
                index += 1
            } else byteLength += 3
        }
        return byteLength
    }

    /**
     * Normalizes optional nonnegative integer metadata.
     * @param {unknown} value Metadata value.
     * @param {string} key Field name.
     * @param {number} fallback Missing fallback.
     * @returns {number} Normalized value.
     */
    static #metadataInteger(value, key, fallback) {
        if (value === undefined) return fallback
        if (!Number.isSafeInteger(value) || value < 0) {
            throw AltiumProjectEntries.inputError(
                new TypeError(`${key} must be a nonnegative safe integer.`)
            )
        }
        return value
    }

    /**
     * Enforces compressed-size metadata.
     * @param {number} byteLength Uncompressed bytes.
     * @param {unknown} compressedValue Compressed bytes.
     * @param {number} maximum Maximum ratio.
     * @param {string} entryName Entry name.
     * @returns {void}
     */
    static #assertCompressionRatio(
        byteLength,
        compressedValue,
        maximum,
        entryName
    ) {
        if (compressedValue === undefined) return
        const compressed = AltiumProjectEntries.#metadataInteger(
            compressedValue,
            'compressedByteLength',
            0
        )
        const ratio =
            compressed === 0
                ? byteLength === 0
                    ? 1
                    : Number.POSITIVE_INFINITY
                : byteLength / compressed
        AltiumProjectEntries.#assertLimit(
            'maxCompressionRatio',
            maximum,
            ratio,
            entryName
        )
    }

    /**
     * Enforces one archive limit.
     * @param {string} limit Limit name.
     * @param {number} maximum Maximum value.
     * @param {number} actual Actual value.
     * @param {string} [entryName] Entry name.
     * @returns {void}
     */
    static #assertLimit(limit, maximum, actual, entryName = '') {
        if (actual <= maximum) return
        throw new ToolkitError(`Archive limit exceeded: ${limit}.`, {
            code: 'ERR_ARCHIVE_LIMIT_EXCEEDED',
            category: 'validation',
            format: 'archive',
            source: entryName,
            details: { limit, maximum, actual, entryName }
        })
    }

    /** @param {unknown} error Failure. @returns {ToolkitError} Input error. */
    static inputError(error) {
        return ToolkitError.from(error, {
            code: 'ERR_PROJECT_INPUT',
            category: 'validation',
            format: 'altium'
        })
    }
}

Object.freeze(AltiumProjectEntries.prototype)
Object.freeze(AltiumProjectEntries)
