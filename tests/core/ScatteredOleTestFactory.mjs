// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const SECTOR = 512
const SMALL_SECTOR = 64
const SMALL_STREAM_LIMIT = 4096
const ENTRY = 128
const END_OF_CHAIN = -2
const FREE = -1
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/**
 * Writes fake compound documents with the layout of an authoring
 * application: short streams share small sectors inside the root stream,
 * and no chain of sectors lies in file order.
 */
export class ScatteredOleTestFactory {
    /**
     * Writes one compound document.
     * @param {[string, Uint8Array][]} streams Stream paths and their bytes.
     * @returns {ArrayBuffer}
     */
    static write(streams) {
        const entries = ScatteredOleTestFactory.#entries(streams)
        const short = entries.filter(
            (entry) => entry.bytes && entry.bytes.length < SMALL_STREAM_LIMIT
        )
        const long = entries.filter(
            (entry) => entry.bytes && entry.bytes.length >= SMALL_STREAM_LIMIT
        )
        const smallTable = []
        const container = ScatteredOleTestFactory.#interleave(
            short,
            SMALL_SECTOR,
            smallTable
        )
        const root = entries[0]

        root.bytes = container
        root.size = container.length

        const smallTableBytes = ScatteredOleTestFactory.#integers(smallTable)
        const directory = {
            bytes: new Uint8Array(
                Math.ceil((entries.length * ENTRY) / SECTOR) * SECTOR
            )
        }
        const table = []
        const chains = [
            directory,
            { bytes: smallTableBytes },
            ...(container.length ? [root] : []),
            ...long
        ]
        const data = ScatteredOleTestFactory.#interleave(chains, SECTOR, table)

        // The directory names the first sector of every chain, so it is
        // filled in after the sectors have their numbers.
        entries.forEach((entry, index) => {
            ScatteredOleTestFactory.#writeEntry(
                data,
                directory.sectors[Math.floor((index * ENTRY) / SECTOR)] *
                    SECTOR +
                    ((index * ENTRY) % SECTOR),
                entry
            )
        })

        return ScatteredOleTestFactory.#assemble(data, table, {
            directory: directory.sectors[0],
            smallTable: smallTableBytes.length
                ? chains[1].sectors[0]
                : END_OF_CHAIN,
            smallTableSectors: smallTableBytes.length / SECTOR
        })
    }

    /**
     * Builds the directory entries of the root, the storages and the
     * streams, and links the children of each storage into one chain.
     * @param {[string, Uint8Array][]} streams Stream paths and their bytes.
     * @returns {{ name: string, type: number, bytes?: Uint8Array, size: number, child: number, right: number, start: number }[]}
     */
    static #entries(streams) {
        const entries = [ScatteredOleTestFactory.#entry('Root Entry', 5)]
        const storages = new Map([['', 0]])
        const lastChild = new Map()

        /**
         * Adds one entry below its storage.
         * @param {number} parent Entry number of the storage.
         * @param {object} entry Directory entry.
         * @returns {number} Entry number.
         */
        const add = (parent, entry) => {
            const id = entries.push(entry) - 1

            if (lastChild.has(parent)) {
                entries[lastChild.get(parent)].right = id
            } else {
                entries[parent].child = id
            }
            lastChild.set(parent, id)

            return id
        }

        for (const [path, bytes] of streams) {
            const names = path.split('/')
            let parent = 0
            let base = ''

            for (const name of names.slice(0, -1)) {
                base = base ? base + '/' + name : name
                if (!storages.has(base)) {
                    storages.set(
                        base,
                        add(parent, ScatteredOleTestFactory.#entry(name, 1))
                    )
                }
                parent = storages.get(base)
            }

            add(parent, {
                ...ScatteredOleTestFactory.#entry(names.at(-1), 2),
                bytes,
                size: bytes.length
            })
        }

        return entries
    }

    /**
     * Returns one directory entry without content.
     * @param {string} name Entry name.
     * @param {number} type Entry type.
     * @returns {{ name: string, type: number, size: number, child: number, right: number, start: number }}
     */
    static #entry(name, type) {
        return {
            name,
            type,
            size: 0,
            child: FREE,
            right: FREE,
            start: END_OF_CHAIN
        }
    }

    /**
     * Lays chains out in turns, one sector of each chain after another, so
     * that no chain with company lies in one piece. Records the sector
     * numbers on each chain and the links in the allocation table.
     * @param {{ bytes: Uint8Array, sectors?: number[], start?: number }[]} chains Chains to lay out.
     * @param {number} length Sector length.
     * @param {number[]} table Allocation table to fill.
     * @returns {Uint8Array} Bytes of all sectors.
     */
    static #interleave(chains, length, table) {
        const counts = chains.map((chain) =>
            Math.ceil(chain.bytes.length / length)
        )
        const total = counts.reduce((sum, count) => sum + count, 0)
        const bytes = new Uint8Array(total * length)
        let sector = 0

        for (const chain of chains) chain.sectors = []

        for (let turn = 0; sector < total; turn += 1) {
            for (const [index, chain] of chains.entries()) {
                if (turn >= counts[index]) continue

                bytes.set(
                    chain.bytes.subarray(turn * length, (turn + 1) * length),
                    sector * length
                )
                if (turn) table[chain.sectors.at(-1)] = sector
                table[sector] = END_OF_CHAIN
                chain.sectors.push(sector)
                sector += 1
            }
        }

        for (const chain of chains) {
            chain.start = chain.sectors.length ? chain.sectors[0] : END_OF_CHAIN
        }

        return bytes
    }

    /**
     * Writes signed integers into whole sectors.
     * @param {number[]} values Integers.
     * @returns {Uint8Array} Sector bytes, padded with free marks.
     */
    static #integers(values) {
        const bytes = new Uint8Array(
            Math.ceil((values.length * 4) / SECTOR) * SECTOR
        )
        const view = new DataView(bytes.buffer)

        for (let index = 0; index < bytes.length / 4; index += 1) {
            view.setInt32(index * 4, values[index] ?? FREE, true)
        }

        return bytes
    }

    /**
     * Writes one directory entry.
     * @param {Uint8Array} data Bytes of all sectors.
     * @param {number} offset Offset of the entry.
     * @param {{ name: string, type: number, size: number, child: number, right: number, start: number }} entry Directory entry.
     * @returns {void}
     */
    static #writeEntry(data, offset, entry) {
        const view = new DataView(data.buffer, offset, ENTRY)

        for (let index = 0; index < entry.name.length; index += 1) {
            view.setUint16(index * 2, entry.name.charCodeAt(index), true)
        }

        view.setUint16(64, entry.name.length * 2 + 2, true)
        view.setUint8(66, entry.type)
        view.setUint8(67, 1)
        view.setInt32(68, FREE, true)
        view.setInt32(72, entry.right, true)
        view.setInt32(76, entry.child, true)
        view.setInt32(116, entry.size ? entry.start : END_OF_CHAIN, true)
        view.setUint32(120, entry.size, true)
    }

    /**
     * Puts the header, the sectors and the allocation table together.
     * @param {Uint8Array} data Bytes of all sectors.
     * @param {number[]} table Allocation table of the sectors.
     * @param {{ directory: number, smallTable: number, smallTableSectors: number }} starts First sectors of the directory and of the table of small sectors.
     * @returns {ArrayBuffer}
     */
    static #assemble(data, table, starts) {
        const dataSectors = data.length / SECTOR
        let tableSectors = 1

        while (dataSectors + tableSectors > (tableSectors * SECTOR) / 4) {
            tableSectors += 1
        }

        // The table lists its own sectors with a mark of their own.
        const tableBytes = ScatteredOleTestFactory.#integers([
            ...table,
            ...new Array(tableSectors).fill(-3)
        ])
        const bytes = new Uint8Array(SECTOR + data.length + tableBytes.length)
        const view = new DataView(bytes.buffer)

        bytes.set(SIGNATURE, 0)
        bytes.set(data, SECTOR)
        bytes.set(tableBytes, SECTOR + data.length)
        view.setUint16(24, 0x003e, true)
        view.setUint16(26, 0x0003, true)
        view.setUint16(28, 0xfffe, true)
        view.setUint16(30, 9, true)
        view.setUint16(32, 6, true)
        view.setUint32(44, tableSectors, true)
        view.setInt32(48, starts.directory, true)
        view.setUint32(56, SMALL_STREAM_LIMIT, true)
        view.setInt32(60, starts.smallTable, true)
        view.setUint32(64, starts.smallTableSectors, true)
        view.setInt32(68, END_OF_CHAIN, true)

        for (let index = 0; index < 109; index += 1) {
            view.setInt32(
                76 + index * 4,
                index < tableSectors ? dataSectors + index : FREE,
                true
            )
        }

        return bytes.buffer
    }
}
