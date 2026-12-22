// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Longest name that a storage of a compound file can have. */
const LONGEST_STORAGE_NAME = 31

/** Storages and streams that every library has besides its parts. */
const TAKEN_STORAGE_NAMES = [
    'FileHeader',
    'FileVersionInfo',
    'Library',
    'SectionKeys',
    'Storage'
]

/**
 * @typedef {object} LibraryName
 * @property {string} name Name of the part inside the library.
 * @property {string} storage Name of the storage with its records.
 */

/**
 * Gives the parts of a library names that differ, and finds the storages.
 */
export class AltiumLibraryNames {
    /**
     * Names the parts of a library.
     * @param {unknown[]} names Wanted names, in the order of the parts.
     * @returns {LibraryName[]}
     */
    static assign(names) {
        const usedNames = new Set()
        const usedStorages = new Set(
            TAKEN_STORAGE_NAMES.map((name) => name.toUpperCase())
        )
        return names.map((wanted) => {
            const name = AltiumLibraryNames.#free(
                AltiumLibraryNames.#partName(wanted),
                usedNames,
                Infinity
            )
            const storage = AltiumLibraryNames.#free(
                name
                    .replace(/[/\\:!]/gu, '_')
                    .slice(0, LONGEST_STORAGE_NAME)
                    .trimEnd(),
                usedStorages,
                LONGEST_STORAGE_NAME
            )
            return { name, storage }
        })
    }

    /**
     * Builds an identifier of eight capitals, as Altium Designer gives them.
     * @param {string} seed Text that tells the owner apart from others.
     * @returns {string}
     */
    static uniqueId(seed) {
        let [low, high] = AltiumLibraryNames.#hashes(seed, 2)
        let id = ''
        for (let index = 0; index < 8; index += 1) {
            const value = index % 2 ? high : low
            id += String.fromCharCode(65 + (value % 26))
            if (index % 2) high = Math.floor(high / 26)
            else low = Math.floor(low / 26)
        }
        return id
    }

    /**
     * Builds an identifier in the form of a GUID.
     * @param {string} seed Text that tells the owner apart from others.
     * @returns {string}
     */
    static guid(seed) {
        const hex = AltiumLibraryNames.#hashes(seed, 4)
            .map((value) => value.toString(16).padStart(8, '0'))
            .join('')
            .toUpperCase()
        return (
            '{' +
            [
                hex.slice(0, 8),
                hex.slice(8, 12),
                hex.slice(12, 16),
                hex.slice(16, 20),
                hex.slice(20)
            ].join('-') +
            '}'
        )
    }

    /**
     * Returns a name without characters that no name can have.
     * @param {unknown} value Wanted name.
     * @returns {string}
     */
    static #partName(value) {
        const name = String(value ?? '')
            .replace(/[\u0000-\u001f|]+/gu, ' ')
            .trim()
        return name || 'Component'
    }

    /**
     * Returns the name, or the name with a number if it is taken.
     * @param {string} name Wanted name.
     * @param {Set<string>} used Names in capitals that are taken. Gets the new one.
     * @param {number} longest Characters that fit.
     * @returns {string}
     */
    static #free(name, used, longest) {
        let candidate = name
        for (let count = 2; used.has(candidate.toUpperCase()); count += 1) {
            const suffix = '_' + count
            candidate = name.slice(0, longest - suffix.length) + suffix
        }
        used.add(candidate.toUpperCase())
        return candidate
    }

    /**
     * Turns a text into numbers of 32 bits that stay the same in every run.
     * @param {string} seed Text to read.
     * @param {number} count Numbers to build.
     * @returns {number[]}
     */
    static #hashes(seed, count) {
        return Array.from({ length: count }, (_, index) => {
            let hash = 0x811c9dc5 ^ (index * 0x9e3779b1)
            for (const character of index + ':' + seed) {
                hash ^= character.codePointAt(0)
                hash = Math.imul(hash, 0x01000193)
            }
            hash ^= hash >>> 15
            hash = Math.imul(hash, 0x85ebca6b)
            return (hash ^ (hash >>> 13)) >>> 0
        })
    }
}

Object.freeze(AltiumLibraryNames.prototype)
Object.freeze(AltiumLibraryNames)
