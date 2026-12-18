// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const HEADER_BYTE_LENGTH = 512
const DIRECTORY_ENTRY_BYTE_LENGTH = 128
const END_OF_CHAIN = -2
const HEADER_DIFAT_ENTRY_COUNT = 109
const STREAM = 2
const STORAGE = 1
const ROOT = 5

/**
 * Finds the places in a file that hold the bytes of the streams of an OLE
 * compound document. A stream is a chain of sectors that may lie anywhere in
 * the file, and a short stream is a chain of small sectors inside the stream
 * of the root entry.
 */
export class AltiumOleStreamLocator {
    /**
     * Locates every stream that the directory tree reaches.
     * @param {ArrayBuffer} arrayBuffer Compound document bytes.
     * @returns {Map<string, number[]> | null} For every stream path the file ranges that hold its bytes in order, each as an offset followed by a length; null when the container does not describe its streams consistently.
     */
    static locate(arrayBuffer) {
        try {
            return AltiumOleStreamLocator.#locate(new DataView(arrayBuffer))
        } catch {
            return null
        }
    }

    /**
     * Reads the allocation tables and the directory of one container.
     * @param {DataView} view Compound document bytes.
     * @returns {Map<string, number[]>} File ranges by stream path.
     */
    static #locate(view) {
        const sectorLength = 2 ** view.getUint16(30, true)
        const miniLength = 2 ** view.getUint16(32, true)
        const sectorCount =
            (view.byteLength - HEADER_BYTE_LENGTH) / sectorLength
        if (
            !Number.isInteger(sectorCount) ||
            sectorLength % DIRECTORY_ENTRY_BYTE_LENGTH ||
            sectorLength % miniLength
        ) {
            throw new RangeError('The sector grid does not fit the file.')
        }

        const layout = { view, sectorLength, sectorCount }
        const table = AltiumOleStreamLocator.#integers(
            layout,
            AltiumOleStreamLocator.#tableSectors(layout)
        )
        const entries = AltiumOleStreamLocator.#entries(
            layout,
            AltiumOleStreamLocator.#chain(view.getInt32(48, true), table)
        )
        const root = entries.find((entry) => entry.type === ROOT)
        const miniTable =
            view.getInt32(60, true) < 0 || !view.getUint32(64, true)
                ? []
                : AltiumOleStreamLocator.#integers(
                      layout,
                      AltiumOleStreamLocator.#chain(
                          view.getInt32(60, true),
                          table
                      )
                  )
        // Short streams live in the stream of the root entry.
        const container =
            !root || root.start < 0 || !root.size
                ? []
                : AltiumOleStreamLocator.#ranges(
                      layout,
                      AltiumOleStreamLocator.#chain(root.start, table),
                      root.size
                  )
        const cutoff = view.getUint32(56, true)
        const located = new Map()

        for (const [path, entry] of AltiumOleStreamLocator.#paths(
            entries,
            root
        )) {
            located.set(
                path,
                entry.size < cutoff
                    ? AltiumOleStreamLocator.#miniRanges(
                          container,
                          AltiumOleStreamLocator.#chain(entry.start, miniTable),
                          miniLength,
                          entry.size
                      )
                    : AltiumOleStreamLocator.#ranges(
                          layout,
                          AltiumOleStreamLocator.#chain(entry.start, table),
                          entry.size
                      )
            )
        }

        return located
    }

    /**
     * Collects the sectors that hold the sector allocation table.
     * @param {{ view: DataView, sectorLength: number, sectorCount: number }} layout Sector grid of the file.
     * @returns {number[]} Sector numbers in table order.
     */
    static #tableSectors({ view, sectorLength }) {
        const sectors = []

        for (let index = 0; index < HEADER_DIFAT_ENTRY_COUNT; index += 1) {
            const sector = view.getInt32(76 + index * 4, true)
            if (sector >= 0) sectors.push(sector)
        }

        // A large file continues the list in a chain of its own sectors,
        // each ending in the number of the next one.
        const listSectorCount = view.getUint32(72, true)
        const perSector = sectorLength / 4 - 1
        let current = view.getInt32(68, true)

        for (
            let index = 0;
            index < listSectorCount && current >= 0;
            index += 1
        ) {
            const offset = HEADER_BYTE_LENGTH + current * sectorLength

            for (let entry = 0; entry < perSector; entry += 1) {
                const sector = view.getInt32(offset + entry * 4, true)
                if (sector >= 0) sectors.push(sector)
            }

            current = view.getInt32(offset + perSector * 4, true)
        }

        return sectors.slice(0, view.getUint32(44, true))
    }

    /**
     * Reads the signed integers that fill a list of sectors.
     * @param {{ view: DataView, sectorLength: number, sectorCount: number }} layout Sector grid of the file.
     * @param {number[]} sectors Sector numbers.
     * @returns {number[]} Integers in sector order.
     */
    static #integers({ view, sectorLength, sectorCount }, sectors) {
        const integers = []

        for (const sector of sectors) {
            if (sector >= sectorCount) {
                throw new RangeError('A table sector lies outside the file.')
            }

            const offset = HEADER_BYTE_LENGTH + sector * sectorLength

            for (let index = 0; index < sectorLength; index += 4) {
                integers.push(view.getInt32(offset + index, true))
            }
        }

        return integers
    }

    /**
     * Follows one chain of sectors through an allocation table. A chain
     * ends at its end mark, and also where the table names no further
     * sector.
     * @param {number} start First sector number.
     * @param {number[]} table Allocation table.
     * @returns {number[]} Sector numbers in chain order.
     */
    static #chain(start, table) {
        const sectors = []
        const visited = new Set()
        let current = start

        while (current >= 0) {
            if (visited.has(current)) {
                throw new RangeError('A sector chain runs in a circle.')
            }

            visited.add(current)
            sectors.push(current)

            const next = table[current]
            if (next === END_OF_CHAIN) break
            current = next
        }

        return sectors
    }

    /**
     * Reads the directory entries of one container.
     * @param {{ view: DataView, sectorLength: number, sectorCount: number }} layout Sector grid of the file.
     * @param {number[]} sectors Sector numbers of the directory.
     * @returns {{ name: string, type: number, left: number, right: number, child: number, start: number, size: number }[]} Directory entries in stored order.
     */
    static #entries({ view, sectorLength, sectorCount }, sectors) {
        const entries = []
        const decoder = new TextDecoder('utf-16le')

        for (const sector of sectors) {
            if (sector >= sectorCount) {
                throw new RangeError(
                    'A directory sector lies outside the file.'
                )
            }

            const sectorOffset = HEADER_BYTE_LENGTH + sector * sectorLength

            for (
                let offset = sectorOffset;
                offset < sectorOffset + sectorLength;
                offset += DIRECTORY_ENTRY_BYTE_LENGTH
            ) {
                const nameLength = Math.max(
                    Math.min(view.getUint16(offset + 64, true), 64) - 2,
                    0
                )
                const size =
                    view.getUint32(offset + 124, true) * 0x100000000 +
                    view.getUint32(offset + 120, true)
                if (!Number.isSafeInteger(size)) {
                    throw new RangeError('A stream size is not exact.')
                }

                entries.push({
                    name: decoder
                        .decode(
                            new Uint8Array(
                                view.buffer,
                                view.byteOffset + offset,
                                nameLength
                            )
                        )
                        .replace(/\u0000+$/gu, ''),
                    type: view.getUint8(offset + 66),
                    left: view.getInt32(offset + 68, true),
                    right: view.getInt32(offset + 72, true),
                    child: view.getInt32(offset + 76, true),
                    start: view.getInt32(offset + 116, true),
                    size
                })
            }
        }

        return entries
    }

    /**
     * Walks the directory tree and names every stream by its path.
     * @param {{ name: string, type: number, left: number, right: number, child: number }[]} entries Directory entries.
     * @param {{ child: number } | undefined} root Root entry.
     * @returns {Map<string, { start: number, size: number }>} Stream entries by path.
     */
    static #paths(entries, root) {
        const paths = new Map()
        const visited = new Set()

        /**
         * Visits one entry with its siblings and children in tree order.
         * @param {number} id Entry number.
         * @param {string} base Path of the storage that holds the entry.
         * @returns {void}
         */
        const walk = (id, base) => {
            const entry = id < 0 ? undefined : entries[id]
            if (!entry) return
            if (visited.has(id)) {
                throw new RangeError('The directory tree runs in a circle.')
            }

            visited.add(id)
            walk(entry.left, base)

            const path = base ? base + '/' + entry.name : entry.name

            if (entry.type === STREAM) paths.set(path, entry)
            if (entry.type === STORAGE && entry.child >= 0) {
                walk(entry.child, path)
            }

            walk(entry.right, base)
        }

        if (root && root.child >= 0) walk(root.child, '')

        return paths
    }

    /**
     * Maps the first bytes of a chain of sectors to their file ranges.
     * @param {{ view: DataView, sectorLength: number, sectorCount: number }} layout Sector grid of the file.
     * @param {number[]} sectors Sector numbers in chain order.
     * @param {number} size Number of bytes the stream declares.
     * @returns {number[]} File ranges as offsets followed by lengths.
     */
    static #ranges({ sectorLength, sectorCount }, sectors, size) {
        const ranges = []
        let remaining = size

        for (const sector of sectors) {
            if (remaining <= 0) break
            if (sector >= sectorCount) {
                throw new RangeError('A stream sector lies outside the file.')
            }

            AltiumOleStreamLocator.#append(
                ranges,
                HEADER_BYTE_LENGTH + sector * sectorLength,
                Math.min(sectorLength, remaining)
            )
            remaining -= sectorLength
        }

        return ranges
    }

    /**
     * Maps the first bytes of a chain of small sectors to their file
     * ranges.
     * @param {number[]} container File ranges of the stream that holds the small sectors.
     * @param {number[]} sectors Small sector numbers in chain order.
     * @param {number} miniLength Length of a small sector.
     * @param {number} size Number of bytes the stream declares.
     * @returns {number[]} File ranges as offsets followed by lengths.
     */
    static #miniRanges(container, sectors, miniLength, size) {
        const ranges = []
        let remaining = size

        for (const sector of sectors) {
            if (remaining <= 0) break

            const length = Math.min(miniLength, remaining)
            const offset = AltiumOleStreamLocator.#containerOffset(
                container,
                sector * miniLength,
                length
            )

            AltiumOleStreamLocator.#append(ranges, offset, length)
            remaining -= miniLength
        }

        return ranges
    }

    /**
     * Finds the file offset of a span inside the small-sector container. A
     * small sector never crosses a sector boundary, so its span lies in one
     * range.
     * @param {number[]} container File ranges of the container.
     * @param {number} position Offset of the span inside the container.
     * @param {number} length Length of the span.
     * @returns {number} File offset of the span.
     */
    static #containerOffset(container, position, length) {
        let start = 0

        for (let index = 0; index < container.length; index += 2) {
            const end = start + container[index + 1]

            if (position >= start && position + length <= end) {
                return container[index] + position - start
            }

            start = end
        }

        throw new RangeError('A small sector lies outside its container.')
    }

    /**
     * Appends one file range and joins it to the range it continues.
     * @param {number[]} ranges File ranges as offsets followed by lengths.
     * @param {number} offset File offset.
     * @param {number} length Number of bytes.
     * @returns {void}
     */
    static #append(ranges, offset, length) {
        const last = ranges.length - 2

        if (last >= 0 && ranges[last] + ranges[last + 1] === offset) {
            ranges[last + 1] += length
        } else {
            ranges.push(offset, length)
        }
    }
}

Object.freeze(AltiumOleStreamLocator.prototype)
Object.freeze(AltiumOleStreamLocator)
