// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// A pointer file is at most this long, as the Git LFS specification states.
const MAX_POINTER_BYTES = 1024
// The specification versions a pointer may name in its first line.
const POINTER_VERSIONS = new Set([
    'https://git-lfs.github.com/spec/v1',
    'https://hawser.github.com/spec/v1'
])
const OID = /^sha256:([0-9a-f]{64})$/u
const SIZE = /^(0|[1-9][0-9]*)$/u

/**
 * Recognizes the pointer files that Git LFS keeps in a repository in place of
 * the content it stores elsewhere. A clone without Git LFS, or an archive of
 * the repository, holds such a pointer instead of the file.
 */
export class GitLfsPointer {
    /**
     * Reads one file as a Git LFS pointer.
     * @param {ArrayBuffer | Uint8Array} data File bytes.
     * @returns {{ oid: string, size: number } | null} Object id and size of the stored content, or null when the file is no pointer.
     */
    static parse(data) {
        const bytes =
            data instanceof Uint8Array
                ? data
                : data instanceof ArrayBuffer
                  ? new Uint8Array(data)
                  : null
        if (!bytes?.byteLength || bytes.byteLength > MAX_POINTER_BYTES) {
            return null
        }

        const fields = GitLfsPointer.#fields(bytes)
        if (!fields || !POINTER_VERSIONS.has(fields.get('version'))) {
            return null
        }

        const oid = OID.exec(fields.get('oid') || '')
        const size = SIZE.exec(fields.get('size') || '')
        if (!oid || !size) return null

        return { oid: 'sha256:' + oid[1], size: Number(size[1]) }
    }

    /**
     * Splits a pointer into its `key value` lines. The specification puts
     * `version` first and ends every line with a line feed; a checkout may
     * have turned the line ends into carriage return and line feed.
     * @param {Uint8Array} bytes File bytes.
     * @returns {Map<string, string> | null} Values by key, or null when the text has another shape.
     */
    static #fields(bytes) {
        let text
        try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        } catch {
            return null
        }
        if (!text.endsWith('\n')) return null

        const fields = new Map()
        const lines = text.slice(0, -1).split('\n')
        for (const [index, line] of lines.entries()) {
            const match = /^([a-z0-9.-]+) ([^\r\n]*?)\r?$/u.exec(line)
            if (!match || fields.has(match[1])) return null
            if (index === 0 && match[1] !== 'version') return null
            fields.set(match[1], match[2])
        }

        return fields
    }
}

Object.freeze(GitLfsPointer.prototype)
Object.freeze(GitLfsPointer)
