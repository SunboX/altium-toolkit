// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbRegionPrimitiveParser } from '../core/altium/PcbRegionPrimitiveParser.mjs'

const REGION = 11
const ONE_RECORD = Uint8Array.of(1, 0, 0, 0)
// The kind of the object and the length of all that follows.
const FRAME_SIZE = 5
const HOLE_COUNT_OFFSET = FRAME_SIZE + 14
const TEXT_LENGTH_OFFSET = FRAME_SIZE + 18
const TEXT_OFFSET = TEXT_LENGTH_OFFSET + 4
const COUNT_SIZE = 4
const POINT_SIZE = 16
const ARC_VERTEX_SIZE = 37

/**
 * Finds where the contour of a region record begins and reads the record.
 *
 * The facts of a region are a text that ends with a zero byte. Its length
 * mostly counts this byte, but may also leave it out, and then the byte
 * stands in front of the contour. The first byte of the contour tells
 * nothing about it: a count of 256 corners starts with a zero byte too. The
 * counts and the length of the record do, since they have to match.
 */
export class AltiumPcbRegionRecord {
    /**
     * Splits a stream into its records. The length in front of a record
     * leads to the next one, whatever the record holds.
     * @param {Uint8Array | undefined} header Stream with the number of records.
     * @param {Uint8Array | undefined} data Stream with the records.
     * @returns {{ count: number, records: Uint8Array[] }} Stated number of records, and those whose frames are whole.
     */
    static split(header, data) {
        const count =
            header?.length >= COUNT_SIZE && data
                ? AltiumPcbRegionRecord.#view(header).getUint32(0, true)
                : 0
        const records = []
        let offset = 0
        while (records.length < count) {
            const record = data.subarray(offset)
            const size = AltiumPcbRegionRecord.#size(record)
            if (!size) break

            records.push(record.subarray(0, size))
            offset += size
        }

        return { count, records }
    }

    /**
     * Tells whether the historical reader finds the contour. It takes every
     * zero byte behind the facts for their end.
     * @param {Uint8Array} record Framed record.
     * @param {boolean} shapeBased Whether the contour may have arcs.
     * @returns {boolean}
     */
    static isPlain(record, shapeBased) {
        const start = AltiumPcbRegionRecord.#contourStart(record, shapeBased)

        return (
            start !== null &&
            (start > AltiumPcbRegionRecord.#textEnd(record) ||
                record[start] !== 0)
        )
    }

    /**
     * Reads a record.
     * @param {Uint8Array} record Framed record.
     * @param {boolean} shapeBased Whether the contour may have arcs.
     * @returns {Record<string, any> | null} Region, or null for a record whose counts exceed its length.
     */
    static read(record, shapeBased) {
        const start = AltiumPcbRegionRecord.#contourStart(record, shapeBased)
        if (start === null) return null

        const plain = AltiumPcbRegionRecord.isPlain(record, shapeBased)
            ? record
            : AltiumPcbRegionRecord.#withTextEnd(record, start)

        return (
            PcbRegionPrimitiveParser.parseRegionStream(ONE_RECORD, plain, {
                shapeBased
            })[0] || null
        )
    }

    /**
     * Finds the count of corners that the contour begins with.
     * @param {Uint8Array} record Framed record.
     * @param {boolean} shapeBased Whether the contour may have arcs.
     * @returns {number | null} Offset in the record, or null when no place fits.
     */
    static #contourStart(record, shapeBased) {
        const size = AltiumPcbRegionRecord.#size(record)
        const end = AltiumPcbRegionRecord.#textEnd(record)
        if (!size || end === null) return null

        // A text without its last byte leaves this byte to the record.
        const starts = end > TEXT_OFFSET && !record[end - 1] ? [0, 1] : [1, 0]
        const places = starts
            .filter((zeros) => !zeros || record[end] === 0)
            .map((zeros) => ({
                start: end + zeros,
                rest: AltiumPcbRegionRecord.#rest(
                    record.subarray(0, size),
                    end + zeros,
                    shapeBased
                )
            }))
            .filter(({ rest }) => rest >= 0)
        const place = places.find(({ rest }) => rest === 0) || places[0]

        return place ? place.start : null
    }

    /**
     * Follows the counts of the contour and the holes through a record.
     * @param {Uint8Array} record Framed record.
     * @param {number} start Assumed offset of the contour.
     * @param {boolean} shapeBased Whether the contour may have arcs.
     * @returns {number} Bytes behind the last hole, negative when the record is too short.
     */
    static #rest(record, start, shapeBased) {
        const view = AltiumPcbRegionRecord.#view(record)
        const holes = view.getUint16(HOLE_COUNT_OFFSET, true)
        let offset = start
        for (let list = 0; list <= holes; list += 1) {
            if (offset + COUNT_SIZE > record.length) return -1

            const count = view.getUint32(offset, true)
            // A contour with arcs repeats its first corner, which does not
            // count.
            offset +=
                COUNT_SIZE +
                (shapeBased && !list
                    ? (count + 1) * ARC_VERTEX_SIZE
                    : count * POINT_SIZE)
        }

        return record.length - offset
    }

    /**
     * Returns the offset behind the facts of a record.
     * @param {Uint8Array} record Framed record.
     * @returns {number | null} Offset, or null for facts that exceed the record.
     */
    static #textEnd(record) {
        if (record.length < TEXT_OFFSET) return null

        const end =
            TEXT_OFFSET +
            AltiumPcbRegionRecord.#view(record).getUint32(
                TEXT_LENGTH_OFFSET,
                true
            )

        return end <= record.length ? end : null
    }

    /**
     * Returns the length of the record that some bytes begin with.
     * @param {Uint8Array} bytes Bytes from the start of a record.
     * @returns {number} Length with the frame, or zero without a whole region.
     */
    static #size(bytes) {
        if (bytes.length < FRAME_SIZE || bytes[0] !== REGION) return 0

        const size =
            FRAME_SIZE + AltiumPcbRegionRecord.#view(bytes).getUint32(1, true)

        return size <= bytes.length ? size : 0
    }

    /**
     * Copies a record with a zero byte in front of its contour, the only
     * form that the historical reader takes for every count of corners.
     * @param {Uint8Array} record Framed record.
     * @param {number} start Offset of the contour.
     * @returns {Uint8Array}
     */
    static #withTextEnd(record, start) {
        const size = AltiumPcbRegionRecord.#size(record)
        const copy = new Uint8Array(size + 1)
        copy.set(record.subarray(0, start))
        copy.set(record.subarray(start, size), start + 1)
        AltiumPcbRegionRecord.#view(copy).setUint32(
            1,
            copy.length - FRAME_SIZE,
            true
        )

        return copy
    }

    /**
     * Opens bytes for reading and writing numbers.
     * @param {Uint8Array} bytes Bytes to open.
     * @returns {DataView}
     */
    static #view(bytes) {
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    }
}

Object.freeze(AltiumPcbRegionRecord.prototype)
Object.freeze(AltiumPcbRegionRecord)
