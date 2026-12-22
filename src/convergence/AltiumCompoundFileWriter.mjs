// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const SECTOR = 512
const MINI_SECTOR = 64
const MINI_STREAM_LIMIT = 4096
const ENTRY = 128
const IDS_PER_SECTOR = SECTOR / 4
const HEADER_FAT_IDS = 109

const FREE = 0xffffffff
const END = 0xfffffffe
const FAT = 0xfffffffd
const DIFAT = 0xfffffffc
const NONE = 0xffffffff

const TYPES = Object.freeze({ storage: 1, stream: 2, root: 5 })
const COLORS = Object.freeze({ red: 0, black: 1 })
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/**
 * @typedef {object} CompoundEntry
 * @property {string} name Name of the entry.
 * @property {number} type Kind of the entry.
 * @property {CompoundEntry[]} children Entries inside a storage.
 * @property {Uint8Array} bytes Content of a stream.
 * @property {number} start First sector.
 * @property {number} size Bytes of the content.
 * @property {number} color Color in the tree of siblings.
 * @property {number} left Sibling before this entry.
 * @property {number} right Sibling after this entry.
 * @property {number} child Root of the tree of children.
 */

/**
 * Writes compound files as [MS-CFB] version 3 asks for: small streams share the
 * mini stream, and the entries of a storage form a sorted search tree. Windows
 * refuses or misreads files that leave this out.
 */
export class AltiumCompoundFileWriter {
    /**
     * Writes a compound file.
     * @param {Map<string, Uint8Array>} streams Content by path. A slash separates storages.
     * @returns {Uint8Array}
     */
    static write(streams) {
        const root = AltiumCompoundFileWriter.#tree(streams)
        const entries = AltiumCompoundFileWriter.#linked(root)
        const { miniStream, miniFat } =
            AltiumCompoundFileWriter.#miniStream(entries)
        root.bytes = miniStream
        root.size = miniStream.length

        const chains = [
            ...entries.filter(
                (entry) =>
                    entry.type === TYPES.stream &&
                    entry.size >= MINI_STREAM_LIMIT
            ),
            ...(miniStream.length ? [root] : [])
        ]
        const directory = {
            bytes: new Uint8Array(
                AltiumCompoundFileWriter.#padded(entries.length * ENTRY)
            ),
            start: END
        }
        const miniTable = {
            bytes: AltiumCompoundFileWriter.#idBytes(miniFat),
            start: END
        }
        chains.push(directory, miniTable)

        const fat = []
        for (const chain of chains) {
            const count = Math.ceil(chain.bytes.length / SECTOR)
            if (!count) continue
            chain.start = fat.length
            AltiumCompoundFileWriter.#appendChain(fat, count)
        }
        const table = AltiumCompoundFileWriter.#appendTables(fat)
        const places = directory.bytes.length / ENTRY
        for (let index = 0; index < places; index += 1) {
            AltiumCompoundFileWriter.#writeEntry(
                directory.bytes,
                index,
                entries[index]
            )
        }

        const file = new Uint8Array(SECTOR * (1 + fat.length))
        const place = (sector) => SECTOR * (1 + sector)
        for (const chain of chains) {
            if (chain.bytes.length) file.set(chain.bytes, place(chain.start))
        }
        const fatBytes = AltiumCompoundFileWriter.#idBytes(fat)
        table.fatSectors.forEach((sector, index) =>
            file.set(
                fatBytes.subarray(index * SECTOR, (index + 1) * SECTOR),
                place(sector)
            )
        )
        AltiumCompoundFileWriter.#writeFurtherFatIds(file, table)
        AltiumCompoundFileWriter.#writeHeader(file, {
            table,
            directoryStart: directory.start,
            miniTableStart: miniTable.start,
            miniTableSectors: miniTable.bytes.length / SECTOR
        })
        return file
    }

    /**
     * Collects the streams in their storages.
     * @param {Map<string, Uint8Array>} streams Content by path.
     * @returns {CompoundEntry}
     */
    static #tree(streams) {
        const root = AltiumCompoundFileWriter.#entry('Root Entry', TYPES.root)
        for (const [path, bytes] of streams) {
            const names = path.split('/')
            let parent = root
            for (const name of names.slice(0, -1)) {
                let storage = parent.children.find(
                    (entry) =>
                        entry.name === name && entry.type === TYPES.storage
                )
                if (!storage) {
                    storage = AltiumCompoundFileWriter.#entry(
                        name,
                        TYPES.storage
                    )
                    parent.children.push(storage)
                }
                parent = storage
            }
            const stream = AltiumCompoundFileWriter.#entry(
                names.at(-1),
                TYPES.stream
            )
            stream.bytes = bytes
            stream.size = bytes.length
            stream.start = END
            parent.children.push(stream)
        }
        return root
    }

    /**
     * Creates an entry of the directory.
     * @param {string} name Name of the entry.
     * @param {number} type Kind of the entry.
     * @returns {CompoundEntry}
     */
    static #entry(name, type) {
        if (!name || name.length > 31 || /[/\\:!]/u.test(name)) {
            throw new RangeError(
                'A compound file cannot hold the name "' + name + '".'
            )
        }
        return {
            name,
            type,
            children: [],
            bytes: new Uint8Array(0),
            start: type === TYPES.storage ? 0 : END,
            size: 0,
            color: COLORS.black,
            left: NONE,
            right: NONE,
            child: NONE
        }
    }

    /**
     * Numbers all entries and links the children of every storage.
     * @param {CompoundEntry} root Root entry.
     * @returns {CompoundEntry[]}
     */
    static #linked(root) {
        const entries = [root]
        for (let index = 0; index < entries.length; index += 1) {
            const parent = entries[index]
            if (!parent.children.length) continue
            const sorted = [...parent.children].sort(
                AltiumCompoundFileWriter.#compare
            )
            const first = entries.length
            entries.push(...sorted)
            // Only the last, incomplete level of the tree is red.
            const fullLevels = Math.floor(Math.log2(sorted.length + 1))
            const link = (from, to, level) => {
                if (from > to) return NONE
                const middle = Math.floor((from + to) / 2)
                const entry = sorted[middle]
                entry.color = level < fullLevels ? COLORS.black : COLORS.red
                entry.left = link(from, middle - 1, level + 1)
                entry.right = link(middle + 1, to, level + 1)
                return first + middle
            }
            parent.child = link(0, sorted.length - 1, 0)
        }
        return entries
    }

    /**
     * Orders names as compound files do: shorter ones first, then by capitals.
     * @param {CompoundEntry} left First entry.
     * @param {CompoundEntry} right Second entry.
     * @returns {number}
     */
    static #compare(left, right) {
        if (left.name.length !== right.name.length) {
            return left.name.length - right.name.length
        }
        const [first, second] = [left, right].map(({ name }) =>
            name.toUpperCase()
        )
        if (first === second) {
            throw new RangeError(
                'A storage cannot hold the name "' + left.name + '" twice.'
            )
        }
        return first < second ? -1 : 1
    }

    /**
     * Joins the small streams.
     * @param {CompoundEntry[]} entries All entries.
     * @returns {{ miniStream: Uint8Array, miniFat: number[] }}
     */
    static #miniStream(entries) {
        const small = entries.filter(
            (entry) =>
                entry.type === TYPES.stream &&
                entry.size > 0 &&
                entry.size < MINI_STREAM_LIMIT
        )
        const miniFat = []
        for (const entry of small) {
            entry.start = miniFat.length
            AltiumCompoundFileWriter.#appendChain(
                miniFat,
                Math.ceil(entry.size / MINI_SECTOR)
            )
        }
        const miniStream = new Uint8Array(miniFat.length * MINI_SECTOR)
        for (const entry of small) {
            miniStream.set(entry.bytes, entry.start * MINI_SECTOR)
        }
        return { miniStream, miniFat }
    }

    /**
     * Appends a chain of sectors that follow each other.
     * @param {number[]} table Next sector of every sector.
     * @param {number} count Number of sectors.
     * @returns {void}
     */
    static #appendChain(table, count) {
        for (let index = 1; index < count; index += 1) {
            table.push(table.length + 1)
        }
        table.push(END)
    }

    /**
     * Appends the sectors that hold the allocation table itself.
     * @param {number[]} fat Next sector of every sector.
     * @returns {{ fatSectors: number[], difatSectors: number[] }}
     */
    static #appendTables(fat) {
        const used = fat.length
        let fatCount = 0
        let difatCount = 0
        for (;;) {
            const needed = Math.ceil(
                (used + fatCount + difatCount) / IDS_PER_SECTOR
            )
            const further = Math.ceil(
                Math.max(needed - HEADER_FAT_IDS, 0) / (IDS_PER_SECTOR - 1)
            )
            if (needed === fatCount && further === difatCount) break
            fatCount = needed
            difatCount = further
        }
        const fatSectors = Array.from(
            { length: fatCount },
            (_, index) => used + index
        )
        const difatSectors = Array.from(
            { length: difatCount },
            (_, index) => used + fatCount + index
        )
        for (let index = 0; index < fatCount; index += 1) fat.push(FAT)
        for (let index = 0; index < difatCount; index += 1) fat.push(DIFAT)
        return { fatSectors, difatSectors }
    }

    /**
     * Writes the places of the allocation table that the header has no room for.
     * @param {Uint8Array} file Bytes of the file.
     * @param {{ fatSectors: number[], difatSectors: number[] }} table Sectors of the table.
     * @returns {void}
     */
    static #writeFurtherFatIds(file, { fatSectors, difatSectors }) {
        const ids = fatSectors.slice(HEADER_FAT_IDS)
        const perSector = IDS_PER_SECTOR - 1
        difatSectors.forEach((sector, index) => {
            const part = ids.slice(index * perSector, (index + 1) * perSector)
            while (part.length < perSector) part.push(FREE)
            part.push(difatSectors[index + 1] ?? END)
            file.set(
                AltiumCompoundFileWriter.#idBytes(part),
                SECTOR * (1 + sector)
            )
        })
    }

    /**
     * Writes the header.
     * @param {Uint8Array} file Bytes of the file.
     * @param {{ table: { fatSectors: number[], difatSectors: number[] }, directoryStart: number, miniTableStart: number, miniTableSectors: number }} parts Places of the parts.
     * @returns {void}
     */
    static #writeHeader(file, parts) {
        const { fatSectors, difatSectors } = parts.table
        const view = new DataView(file.buffer)
        file.set(SIGNATURE)
        view.setUint16(24, 0x3e, true)
        view.setUint16(26, 3, true)
        view.setUint16(28, 0xfffe, true)
        view.setUint16(30, Math.log2(SECTOR), true)
        view.setUint16(32, Math.log2(MINI_SECTOR), true)
        view.setUint32(44, fatSectors.length, true)
        view.setUint32(48, parts.directoryStart, true)
        view.setUint32(56, MINI_STREAM_LIMIT, true)
        view.setUint32(60, parts.miniTableStart, true)
        view.setUint32(64, parts.miniTableSectors, true)
        view.setUint32(68, difatSectors[0] ?? END, true)
        view.setUint32(72, difatSectors.length, true)
        for (let index = 0; index < HEADER_FAT_IDS; index += 1) {
            view.setUint32(76 + index * 4, fatSectors[index] ?? FREE, true)
        }
    }

    /**
     * Writes an entry of the directory.
     * @param {Uint8Array} bytes Bytes of the directory.
     * @param {number} index Number of the entry.
     * @param {CompoundEntry | undefined} entry Entry to write, or nothing for an unused place.
     * @returns {void}
     */
    static #writeEntry(bytes, index, entry) {
        const view = new DataView(bytes.buffer, index * ENTRY, ENTRY)
        if (!entry) {
            for (const place of [68, 72, 76]) view.setUint32(place, NONE, true)
            return
        }
        for (let place = 0; place < entry.name.length; place += 1) {
            view.setUint16(place * 2, entry.name.charCodeAt(place), true)
        }
        view.setUint16(64, (entry.name.length + 1) * 2, true)
        view.setUint8(66, entry.type)
        view.setUint8(67, entry.color)
        view.setUint32(68, entry.left, true)
        view.setUint32(72, entry.right, true)
        view.setUint32(76, entry.child, true)
        view.setUint32(116, entry.start, true)
        view.setUint32(120, entry.size, true)
    }

    /**
     * Turns sector numbers into bytes that fill whole sectors.
     * @param {number[]} ids Sector numbers.
     * @returns {Uint8Array}
     */
    static #idBytes(ids) {
        const bytes = new Uint8Array(
            AltiumCompoundFileWriter.#padded(ids.length * 4)
        ).fill(0xff)
        const view = new DataView(bytes.buffer)
        ids.forEach((id, index) => view.setUint32(index * 4, id, true))
        return bytes
    }

    /**
     * Rounds a size up to whole sectors.
     * @param {number} size Bytes.
     * @returns {number}
     */
    static #padded(size) {
        return Math.ceil(size / SECTOR) * SECTOR
    }
}

Object.freeze(AltiumCompoundFileWriter.prototype)
Object.freeze(AltiumCompoundFileWriter)
