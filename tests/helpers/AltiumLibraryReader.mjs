import { OleCompoundDocument } from '../../src/core/ole/OleCompoundDocument.mjs'

/** Steps of a board file in a mil. */
const STEPS_PER_MIL = 10000

/**
 * Reads the bytes of exported libraries without the code that writes them.
 */
export class AltiumLibraryReader {
    /**
     * Opens a library as a map of its streams.
     * @param {Uint8Array} bytes Library file.
     * @returns {Map<string, Uint8Array>}
     */
    static streams(bytes) {
        const document = OleCompoundDocument.fromArrayBuffer(
            Uint8Array.from(bytes).buffer
        )
        return new Map(
            document
                .listStreams()
                .map((name) => [name, document.getStream(name)])
        )
    }

    /**
     * Splits a stream into blocks with their length in front.
     * @param {Uint8Array} bytes Stream of a library.
     * @returns {{ kind: number, bytes: Uint8Array }[]} The kind is the highest byte of the length.
     */
    static blocks(bytes) {
        const view = AltiumLibraryReader.view(bytes)
        const blocks = []
        let offset = 0
        while (offset < bytes.length) {
            const length = view.getUint32(offset, true)
            const start = offset + 4
            offset = start + (length & 0xffffff)
            if (offset > bytes.length) throw new Error('A block is cut off.')
            blocks.push({
                kind: length >>> 24,
                bytes: bytes.subarray(start, offset)
            })
        }
        return blocks
    }

    /**
     * Reads a record of the form `|KEY=value`.
     * @param {Uint8Array} bytes Content of a block.
     * @returns {Record<string, string>}
     */
    static fields(bytes) {
        return Object.fromEntries(
            AltiumLibraryReader.text(bytes)
                .replace(/\0$/u, '')
                .split('|')
                .filter((part) => part.includes('='))
                .map((part) => {
                    const split = part.indexOf('=')
                    return [part.slice(0, split), part.slice(split + 1)]
                })
        )
    }

    /**
     * Reads the pin of a symbol.
     * @param {Uint8Array} bytes Content of a pin record.
     * @returns {{ type: number, flags: number, length: number, x: number, y: number, name: string, number: string }}
     */
    static pin(bytes) {
        const view = AltiumLibraryReader.view(bytes)
        const start = 13 + bytes[12]
        const nameAt = start + 13
        const numberAt = nameAt + 1 + bytes[nameAt]
        const text = (at) =>
            AltiumLibraryReader.text(bytes.subarray(at + 1, at + 1 + bytes[at]))
        return {
            type: bytes[start + 1],
            flags: bytes[start + 2],
            length: view.getInt16(start + 3, true),
            x: view.getInt16(start + 5, true),
            y: view.getInt16(start + 7, true),
            name: text(nameAt),
            number: text(numberAt)
        }
    }

    /**
     * Splits the data of a footprint into its records.
     * @param {Uint8Array} bytes Stream with the data of a footprint.
     * @returns {{ name: string, records: { kind: number, parts: Uint8Array[] }[] }}
     */
    static footprint(bytes) {
        const view = AltiumLibraryReader.view(bytes)
        const records = []
        let offset = 0
        const part = () => {
            const start = offset + 4
            offset = start + view.getUint32(offset, true)
            if (offset > bytes.length) throw new Error('A record is cut off.')
            return bytes.subarray(start, offset)
        }
        const name = AltiumLibraryReader.text(part().subarray(1))
        // Pads have six parts, texts have two, and all others have one.
        const counts = { 2: 6, 5: 2 }
        while (offset < bytes.length) {
            const kind = bytes[offset]
            offset += 1
            const parts = Array.from({ length: counts[kind] ?? 1 }, part)
            records.push({ kind, parts })
        }
        return { name, records }
    }

    /**
     * Reads lengths of a footprint.
     * @param {Uint8Array} bytes Part of a record.
     * @param {number} offset Place of the first length.
     * @param {number} [count] Lengths to read.
     * @returns {number[]} Lengths in mil.
     */
    static mils(bytes, offset, count = 1) {
        const view = AltiumLibraryReader.view(bytes)
        return Array.from(
            { length: count },
            (_, index) =>
                view.getInt32(offset + 4 * index, true) / STEPS_PER_MIL
        )
    }

    /**
     * Reads bytes as text with one character per byte.
     * @param {Uint8Array} bytes Source bytes.
     * @returns {string}
     */
    static text(bytes) {
        return new TextDecoder('windows-1252').decode(bytes)
    }

    /**
     * Returns a view of bytes.
     * @param {Uint8Array} bytes Source bytes.
     * @returns {DataView}
     */
    static view(bytes) {
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    }
}
