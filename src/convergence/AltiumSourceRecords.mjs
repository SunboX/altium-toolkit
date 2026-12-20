// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ToolkitError } from 'circuitjson-toolkit/parser'

import { AsciiRecordParser } from '../core/altium/AsciiRecordParser.mjs'
import { GitLfsPointer } from './GitLfsPointer.mjs'

/**
 * Tells whether the native parser read anything from a source. A file of
 * which not one Altium record can be read is no Altium document, whatever its
 * name says: parsed anyway, it shows an empty sheet, board, library, or
 * project. Every native model states what its reader took from the file, so
 * the decision follows the model and never the name or the bytes alone.
 */
export class AltiumSourceRecords {
    /**
     * Rejects a source of which the native parser read no record.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} buffer Source bytes as the native parser read them.
     * @param {Record<string, any>} native Native renderer model of the source.
     * @returns {void}
     * @throws {ToolkitError} `ERR_FORMAT_UNRECOGNIZED` when no record was read.
     */
    static assertRead(fileName, buffer, native) {
        if (AltiumSourceRecords.read(native, buffer)) return
        throw AltiumSourceRecords.#error(fileName, buffer)
    }

    /**
     * Returns whether the native parser read at least one record of a source.
     * @param {Record<string, any>} native Native renderer model of the source.
     * @param {ArrayBuffer} buffer Source bytes as the native parser read them.
     * @returns {boolean} Whether a record was read.
     */
    static read(native, buffer) {
        switch (native?.kind) {
            case 'schematic':
                return AltiumSourceRecords.#readSheet(native.schematic)
            case 'pcb':
                return AltiumSourceRecords.#readBoard(native.pcb, buffer)
            case 'schematic-library':
                return AltiumSourceRecords.#readLibrary(native.schematicLibrary)
            case 'pcb-library':
                return AltiumSourceRecords.#readLibrary(native.pcbLibrary)
            case 'integrated-library':
                return AltiumSourceRecords.#readIntegratedLibrary(
                    native.integratedLibrary
                )
            case 'project':
                return AltiumSourceRecords.#hasEntries(native.project?.sections)
            case 'project-script':
                return AltiumSourceRecords.#hasEntries(
                    native.projectScript?.sections
                )
            default:
                // The Draftsman digest reads text-backed drawings only and
                // reports any other container itself. It cannot tell a file
                // of another kind from a drawing it does not read.
                return true
        }
    }

    /**
     * Returns whether the schematic parser read a record. Its own count
     * covers the records of both storage forms, as does anything it put on
     * the sheet.
     * @param {Record<string, any> | undefined} sheet Native schematic section.
     * @returns {boolean} Whether a record was read.
     */
    static #readSheet(sheet) {
        return (
            AltiumSourceRecords.#count(sheet?.qa?.summary?.recordCount) > 0 ||
            AltiumSourceRecords.#hasContent(sheet)
        )
    }

    /**
     * Returns whether the board parser read a record. A board in a compound
     * document lists the streams that gave records or primitives, and that
     * list alone decides, since the printable bytes of any compound document
     * may read as text. A board in text form keeps no count of its records,
     * so they are counted again when the board shows nothing at all.
     * @param {Record<string, any> | undefined} board Native board section.
     * @param {ArrayBuffer} buffer Source bytes as the native parser read them.
     * @returns {boolean} Whether a record was read.
     */
    static #readBoard(board, buffer) {
        const streams = board?.nativeStreams?.summary
        if (streams) {
            return AltiumSourceRecords.#count(streams.consumedStreamCount) > 0
        }
        return (
            AltiumSourceRecords.#hasContent(board) ||
            AltiumSourceRecords.#readText(buffer)
        )
    }

    /**
     * Returns whether a library parser read a stream, its header, or an item.
     * @param {Record<string, any> | undefined} library Native library section.
     * @returns {boolean} Whether a record was read.
     */
    static #readLibrary(library) {
        if (!library) return false
        return (
            AltiumSourceRecords.#count(
                library.nativeStreams?.summary?.consumedStreamCount
            ) > 0 ||
            AltiumSourceRecords.#hasFields(library.libraryHeader) ||
            AltiumSourceRecords.#hasContent(library)
        )
    }

    /**
     * Returns whether the integrated-library parser recognized a stream or
     * read one of its sources, parameters, or cross references.
     * @param {Record<string, any> | undefined} library Native library section.
     * @returns {boolean} Whether a record was read.
     */
    static #readIntegratedLibrary(library) {
        if (!library) return false
        return [
            library.streamNames,
            library.sources,
            library.parameterRecords,
            library.crossReferences
        ].some((entries) => AltiumSourceRecords.#hasEntries(entries))
    }

    /**
     * Returns whether a native section holds anything its reader took from
     * records. Sheet, board, and library sections keep only such lists at
     * their top level, such as symbols, primitives, layers, and record
     * types, and every one of them is empty when nothing was read.
     * @param {Record<string, unknown> | undefined} section Native section.
     * @returns {boolean} Whether one of its lists holds an entry.
     */
    static #hasContent(section) {
        return Object.values(section || {}).some((value) =>
            AltiumSourceRecords.#hasEntries(value)
        )
    }

    /**
     * Returns whether the source holds a record in Altium text form, read
     * the way the native parser reads text before anything else.
     * @param {ArrayBuffer} buffer Source bytes as the native parser read them.
     * @returns {boolean} Whether a text record was found.
     */
    static #readText(buffer) {
        return AsciiRecordParser.parse(buffer).length > 0
    }

    /**
     * Returns whether a value is a list with entries.
     * @param {unknown} value List candidate.
     * @returns {boolean} Whether it holds an entry.
     */
    static #hasEntries(value) {
        return Array.isArray(value) && value.length > 0
    }

    /**
     * Returns whether a value is a record with fields.
     * @param {unknown} value Record candidate.
     * @returns {boolean} Whether it holds a field.
     */
    static #hasFields(value) {
        return (
            Boolean(value) &&
            typeof value === 'object' &&
            Object.keys(value).length > 0
        )
    }

    /**
     * Reads one count of a native model.
     * @param {unknown} value Count candidate.
     * @returns {number} The count, or zero when absent.
     */
    static #count(value) {
        return Number.isFinite(value) ? value : 0
    }

    /**
     * Creates the failure for a source without records. The message names a
     * Git LFS pointer or an empty file, because both have one remedy.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} buffer Source bytes.
     * @returns {ToolkitError} Typed failure.
     */
    static #error(fileName, buffer) {
        const byteLength = buffer?.byteLength || 0
        const pointer = GitLfsPointer.parse(buffer)
        const reason = pointer
            ? 'git-lfs-pointer'
            : byteLength
              ? 'no-records'
              : 'empty'
        const messages = {
            'git-lfs-pointer': () =>
                'This file is a Git LFS pointer, not an Altium document. ' +
                'It stands for ' +
                pointer.size +
                ' bytes kept by Git LFS; fetch them with "git lfs pull" ' +
                'and open the file again.',
            empty: () => 'This file is empty, so it holds no Altium document.',
            'no-records': () =>
                'No Altium record could be read from this file. ' +
                'It is not an Altium document, or it is damaged.'
        }

        return new ToolkitError(messages[reason](), {
            code: 'ERR_FORMAT_UNRECOGNIZED',
            category: 'unsupported',
            format: 'altium',
            source: fileName,
            details: {
                reason,
                byteLength,
                ...(pointer ? { gitLfs: pointer } : {})
            }
        })
    }
}

Object.freeze(AltiumSourceRecords.prototype)
Object.freeze(AltiumSourceRecords)
