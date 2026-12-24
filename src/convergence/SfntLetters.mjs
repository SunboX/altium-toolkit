// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SfntOutline } from './SfntOutline.mjs'

const HEAD_MAGIC = 0x5f0f3cf5
const SYMBOL_MAP = '3 0'
/** Fonts of symbols number their characters from here. */
const FIRST_SYMBOL = 0xf000
/** Character maps by platform and encoding, the most complete ones first. */
const CHARACTER_MAPS = [
    '3 10',
    '0 6',
    '0 4',
    '3 1',
    '0 3',
    '0 2',
    '0 1',
    '0 0',
    SYMBOL_MAP
]
/** Parts of letters can have parts, but damaged files can run in circles. */
const DEEPEST_PART = 8

/**
 * Reads the widths and edges of single letters from a TrueType or OpenType
 * font in Base64. Fonts have up to several megabytes, so only the bytes that
 * describe these letters are decoded.
 */
export class SfntLetters {
    #base64
    #tables = new Map()
    #unitsPerEm
    #hasLongPlaces
    #widthCount
    #glyphOf

    /**
     * Opens a font.
     * @param {unknown} base64 Font file.
     * @returns {SfntLetters | null} Nothing when the file cannot be read.
     */
    static open(base64) {
        try {
            return new SfntLetters(base64)
        } catch {
            return null
        }
    }

    /**
     * Reads the tables that all letters share.
     * @param {unknown} base64 Font file.
     * @throws {Error} The file is no font with a readable character map.
     */
    constructor(base64) {
        this.#base64 = String(base64)
        const size = this.#read(4, 2).getUint16(0) * 16
        const directory = this.#read(12, size)
        for (let entry = 0; entry < size; entry += 16) {
            const tag = String.fromCharCode(
                ...[0, 1, 2, 3].map((place) =>
                    directory.getUint8(entry + place)
                )
            )
            this.#tables.set(tag, directory.getUint32(entry + 8))
        }

        const head = this.#read(this.#tables.get('head'), 54)
        this.#unitsPerEm = head.getUint16(18)
        this.#hasLongPlaces = head.getInt16(50) !== 0
        this.#widthCount = this.#read(
            this.#tables.get('hhea') + 34,
            2
        ).getUint16(0)
        if (
            head.getUint32(12) !== HEAD_MAGIC ||
            !this.#unitsPerEm ||
            !this.#widthCount
        ) {
            throw new TypeError('The font has no readable header.')
        }
        this.#glyphOf = this.#characterMap()
    }

    /**
     * Reads one letter. Its edges count from its start on the baseline, to the
     * right and up. A font without TrueType outlines states no heights.
     * @param {number} code Unicode code point.
     * @returns {{ advance: number, left: number, right: number, top?: number, bottom?: number } | null} Parts of the font size, or nothing when the font does not have the letter.
     */
    letter(code) {
        try {
            const glyph = this.#glyphOf(code)
            return glyph ? this.#measure(glyph) : null
        } catch {
            return null
        }
    }

    /**
     * Reads the outer edges of a letter that leans to the right.
     * @param {number} code Unicode code point.
     * @param {number} slant Shift to the right in parts of the height.
     * @returns {{ left: number, right: number } | null} Parts of the font size, or nothing when the font does not have the letter or its outline cannot be read.
     */
    slanted(code, slant) {
        try {
            const glyph = this.#glyphOf(code)
            const places = glyph
                ? this.#points(glyph).map(([x, y]) => x + y * slant)
                : []
            if (!places.length) return null

            const shift = this.#widths(glyph).left - this.#box(glyph)[0]
            return {
                left: Math.min(...places) / this.#unitsPerEm + shift,
                right: Math.max(...places) / this.#unitsPerEm + shift
            }
        } catch {
            return null
        }
    }

    /**
     * Measures one glyph.
     * @param {number} glyph Number of the glyph.
     * @returns {{ advance: number, left: number, right: number, top?: number, bottom?: number }}
     */
    #measure(glyph) {
        const { advance, left } = this.#widths(glyph)
        if (!this.#tables.has('glyf')) {
            return { advance, left, right: advance - left }
        }

        const [from, to] = this.#outline(glyph)
        if (from === to) {
            return { advance, left: 0, right: 0, top: 0, bottom: 0 }
        }
        const [x1, y1, x2, y2] = this.#box(glyph)

        return { advance, left, right: left + x2 - x1, top: y2, bottom: y1 }
    }

    /**
     * Reads the width of a glyph and the room before its outline. The last
     * glyphs share the width of the last entry and list only this room.
     * @param {number} glyph Number of the glyph.
     * @returns {{ advance: number, left: number }}
     */
    #widths(glyph) {
        const widths = this.#tables.get('hmtx')
        const rest = glyph - this.#widthCount
        const last = widths + Math.min(glyph, this.#widthCount - 1) * 4
        const start = rest < 0 ? last + 2 : last + 4 + rest * 2

        return {
            advance: this.#read(last, 2).getUint16(0) / this.#unitsPerEm,
            left: this.#read(start, 2).getInt16(0) / this.#unitsPerEm
        }
    }

    /**
     * Reads the edges of an outline.
     * @param {number} glyph Number of the glyph.
     * @returns {number[]} Left, lower, right, and upper edge.
     */
    #box(glyph) {
        const [from] = this.#outline(glyph)
        const box = this.#read(this.#tables.get('glyf') + from + 2, 8)

        return [0, 2, 4, 6].map(
            (place) => box.getInt16(place) / this.#unitsPerEm
        )
    }

    /**
     * Lists the points of a glyph and of its parts.
     * @param {number} glyph Number of the glyph.
     * @param {number} [depth] Number of glyphs that this one is a part of.
     * @returns {[number, number][]} Places in units of the font.
     */
    #points(glyph, depth = 0) {
        const [from, to] = this.#outline(glyph)
        if (from === to || depth > DEEPEST_PART) return []

        return SfntOutline.points(
            this.#read(this.#tables.get('glyf') + from, to - from),
            (part) => this.#points(part, depth + 1)
        )
    }

    /**
     * Finds the outline of a glyph. That of a blank ends where it starts.
     * @param {number} glyph Number of the glyph.
     * @returns {[number, number]} Start and end in the table of outlines.
     */
    #outline(glyph) {
        const places = this.#tables.get('loca')
        if (this.#hasLongPlaces) {
            const place = this.#read(places + glyph * 4, 8)
            return [place.getUint32(0), place.getUint32(4)]
        }
        const place = this.#read(places + glyph * 2, 4)
        return [place.getUint16(0) * 2, place.getUint16(2) * 2]
    }

    /**
     * Opens the most complete character map that can be read.
     * @returns {(code: number) => number} Finds the glyph of a character, or 0.
     */
    #characterMap() {
        const start = this.#tables.get('cmap')
        const size = this.#read(start + 2, 2).getUint16(0) * 8
        const entries = this.#read(start + 4, size)
        const places = new Map()
        for (let entry = 0; entry < size; entry += 8) {
            const platform = entries.getUint16(entry)
            const encoding = entries.getUint16(entry + 2)
            places.set(
                `${platform} ${encoding}`,
                start + entries.getUint32(entry + 4)
            )
        }
        for (const name of CHARACTER_MAPS) {
            const place = places.get(name)
            const format =
                place === undefined ? 0 : this.#read(place, 2).getUint16(0)
            if (format === 12) return this.#groupedMap(place)
            if (format === 4) {
                const find = this.#segmentedMap(place)
                return name === SYMBOL_MAP
                    ? (code) => find(code) || find(FIRST_SYMBOL + code)
                    : find
            }
        }
        throw new TypeError('The font has no readable character map.')
    }

    /**
     * Opens a map of groups, which can hold every Unicode character.
     * @param {number} place Start of the map.
     * @returns {(code: number) => number}
     */
    #groupedMap(place) {
        const size = this.#read(place + 12, 4).getUint32(0) * 12
        const groups = this.#read(place + 16, size)

        return (code) => {
            for (let group = 0; group < size; group += 12) {
                if (code > groups.getUint32(group + 4)) continue
                const first = groups.getUint32(group)
                return code < first
                    ? 0
                    : groups.getUint32(group + 8) + code - first
            }
            return 0
        }
    }

    /**
     * Opens a map of segments, which holds the characters below U+10000.
     * @param {number} place Start of the map.
     * @returns {(code: number) => number}
     */
    #segmentedMap(place) {
        // Four lists follow each other: ends, starts, shifts, and offsets.
        const size = this.#read(place + 6, 2).getUint16(0)
        const lists = this.#read(place + 14, size * 4 + 2)
        const starts = size + 2
        const shifts = starts + size
        const offsets = shifts + size

        return (code) => {
            for (let segment = 0; segment < size; segment += 2) {
                if (code > lists.getUint16(segment)) continue
                const first = lists.getUint16(starts + segment)
                if (code < first) return 0

                const shift = lists.getUint16(shifts + segment)
                const offset = lists.getUint16(offsets + segment)
                if (!offset) return (code + shift) & 0xffff
                // An offset counts from its own place in the list.
                const entry = offsets + segment + offset + (code - first) * 2
                const glyph = this.#read(place + 14 + entry, 2).getUint16(0)
                return glyph && (glyph + shift) & 0xffff
            }
            return 0
        }
    }

    /**
     * Decodes a few bytes of the file.
     * @param {number} offset Place of the first byte.
     * @param {number} length Number of bytes.
     * @returns {DataView}
     * @throws {RangeError} The file ends before.
     */
    #read(offset, length) {
        // Four characters stand for three bytes.
        const first = Math.floor(offset / 3)
        const binary = globalThis.atob(
            this.#base64.slice(first * 4, Math.ceil((offset + length) / 3) * 4)
        )
        const bytes = new Uint8Array(binary.length)
        for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index)
        }

        return new DataView(bytes.buffer, offset - first * 3, length)
    }
}

Object.freeze(SfntLetters.prototype)
Object.freeze(SfntLetters)
