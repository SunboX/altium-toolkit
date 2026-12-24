// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { inflateSync } from 'fflate'
import { ToolkitError, WorkProgress } from 'circuitjson-toolkit/parser'
import {
    ArchiveEntryPath,
    ZipArchiveInspector
} from 'circuitjson-toolkit/project'

import { ParserInput } from './ParserInput.mjs'

/** Share of the time that a file takes to be unpacked. */
const UNPACK_SHARE = 0.08

const DEFLATED = 8
const ARCHIVE_NAME = /\.zip$/iu
// Altium keeps every older version of a document in an archive of its own,
// `<name>.~(<number>).<type>.Zip` in the History folder of the project.
const STORED_VERSION_NAME = /\.~\(\d+\)\.[a-z0-9]+\.zip$/iu

/**
 * Puts the files of ZIP archives in place of the archives of a project. The
 * directory of an archive is checked before anything is unpacked, and a file is
 * unpacked only when it is read. A support check therefore unpacks nothing, and
 * a damaged file does not cost the others.
 */
export class AltiumProjectArchive {
    /**
     * Replaces the archives among the entries of a project by their files. An
     * archive inside an archive stays closed, and so does an older version that
     * Altium stored beside its document.
     * @param {{ name: string, byteLength: number, archiveDepth: number, input: Record<string, any> }[]} entries Entries of the caller.
     * @param {Record<string, number>} limits Archive limits.
     * @param {number} totalBytes Bytes of these entries.
     * @returns {{ entries: Record<string, any>[], failures: ToolkitError[], expandedBytes: number }} Files, archives that stay closed, and the reasons of unreadable archives.
     */
    static expand(entries, limits, totalBytes) {
        const names = new Set(entries.map((entry) => entry.name))
        const holdsDocument = entries.some((entry) =>
            ParserInput.supportsFileType(ParserInput.suffix(entry.name))
        )
        const expanded = []
        const failures = []
        let entryCount = entries.length
        let expandedBytes = 0
        for (const entry of entries) {
            if (!AltiumProjectArchive.#opens(entry, holdsDocument)) {
                expanded.push(entry)
                continue
            }
            try {
                const files = AltiumProjectArchive.#files(entry, {
                    archiveName: entry.name,
                    archiveDepth: 1,
                    baseEntryCount: entryCount - 1,
                    baseTotalBytes: totalBytes + expandedBytes,
                    limits
                })
                entryCount += files.length - 1
                for (const file of files) {
                    expandedBytes += file.byteLength
                    // The unpacked copy beside its archive is the same file.
                    if (names.has(file.name)) continue
                    names.add(file.name)
                    expanded.push(file)
                }
            } catch (error) {
                failures.push(AltiumProjectArchive.#failure(error, entry.name))
                expanded.push(entry)
            }
        }
        return { entries: expanded, failures, expandedBytes }
    }

    /**
     * Returns the parser input of one project entry and unpacks a file that
     * still lies in its archive.
     * @param {Record<string, any>} entry Project entry.
     * @returns {Record<string, any>} Parser input with its payload.
     */
    static input(entry) {
        return entry.packed
            ? WorkProgress.part(UNPACK_SHARE, () =>
                  AltiumProjectArchive.#unpacked(entry)
              )
            : entry.input
    }

    /**
     * Unpacks a file.
     * @param {Record<string, any>} entry Project entry that still lies in its archive.
     * @returns {Record<string, any>} Parser input with its payload.
     */
    static #unpacked(entry) {
        const { bytes, member } = entry.packed
        const payload = bytes.subarray(
            member.payloadOffset,
            member.payloadOffset + member.compressedSize
        )
        try {
            const data =
                member.method === DEFLATED
                    ? inflateSync(payload, {
                          out: new Uint8Array(member.uncompressedSize)
                      })
                    : payload.slice()
            ZipArchiveInspector.verifyExtractedBytes(member, data)
            return { ...entry.input, data }
        } catch (cause) {
            throw new ToolkitError('This file is damaged in its ZIP archive.', {
                code: 'ERR_ARCHIVE_INVALID',
                category: 'validation',
                format: 'altium',
                source: entry.name,
                cause
            })
        }
    }

    /**
     * Returns whether an entry is an archive whose files belong to the project.
     * @param {{ name: string, archiveDepth: number }} entry Project entry.
     * @param {boolean} holdsDocument Whether the project holds a document outside of archives.
     * @returns {boolean} Whether the archive opens.
     */
    static #opens(entry, holdsDocument) {
        return (
            entry.archiveDepth === 0 &&
            ARCHIVE_NAME.test(entry.name) &&
            !(holdsDocument && STORED_VERSION_NAME.test(entry.name))
        )
    }

    /**
     * Lists the visible files of one archive after its directory was checked.
     * @param {{ name: string, input: Record<string, any> }} archive Archive entry.
     * @param {Record<string, any>} options Inspection options.
     * @returns {Record<string, any>[]} Packed files.
     */
    static #files(archive, options) {
        const { data } = archive.input
        const report = ZipArchiveInspector.inspect(data, options)
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
        const folder = archive.name.replace(ARCHIVE_NAME, '')
        return report.entries
            .filter(
                (member) =>
                    !member.directory &&
                    !AltiumProjectArchive.#hidden(member.name)
            )
            .map((member) => {
                const name = ArchiveEntryPath.normalize(
                    `./${folder}/${member.name}`
                )
                return {
                    name,
                    byteLength: member.uncompressedSize,
                    archiveDepth: 1,
                    input: { fileName: name, data: null },
                    packed: { bytes, member }
                }
            })
    }

    /**
     * Returns whether an operating system added a member for its own use.
     * @param {string} name Member path.
     * @returns {boolean} Whether the member stays out of the project.
     */
    static #hidden(name) {
        return name
            .split('/')
            .some((part) => part === '__MACOSX' || part.startsWith('.'))
    }

    /**
     * Names the archive in the reason why it could not be read.
     * @param {unknown} error Inspection failure.
     * @param {string} archiveName Archive name.
     * @returns {ToolkitError} Failure of this archive.
     */
    static #failure(error, archiveName) {
        const reason = ToolkitError.from(error, {
            code: 'ERR_ARCHIVE_INVALID',
            category: 'validation',
            format: 'archive'
        })
        return new ToolkitError(reason.message, {
            code: reason.code,
            category: reason.category,
            format: reason.format,
            source: archiveName,
            details: reason.source
                ? { ...reason.details, entryName: reason.source }
                : reason.details
        })
    }
}

Object.freeze(AltiumProjectArchive.prototype)
Object.freeze(AltiumProjectArchive)
