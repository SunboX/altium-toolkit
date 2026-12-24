// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const FILE_VERSION = 0x00010000
const HEAD_MAGIC = 0x5f0f3cf5
const CHECKSUM = 0xb1b0afba
const FIRST_SYMBOL = 0xf000
/** Instructions that change nothing: a number is put down and taken away. */
const INSTRUCTIONS = [0xb0, 0, 0x21]

/**
 * @typedef {{ letter: string, move?: [number, number], scale?: number[] }} FakePart
 * Another letter, its shift, and one number that scales it, two for both
 * directions, or four that turn it too. A part without a shift is joined to a
 * point.
 */

/**
 * @typedef {{ advance: number, box?: [number, number, number, number], corners?: [number, number][], parts?: FakePart[], start?: number }} FakeLetter
 * Width, box from left and bottom to right and top, corners or parts when the
 * letter does not fill its box, and the place where the box is drawn when it
 * differs from its left edge. A blank has no box.
 */

/**
 * Builds small fonts whose letters are plain blocks unless they state their
 * corners or parts, so that all widths and edges are known. Browsers accept
 * them.
 */
export class FakeTrueTypeFont {
    /**
     * Encodes a font with 1000 units.
     * @param {Record<string, FakeLetter>} letters Letters by their characters.
     * @param {{ map?: 'segments' | 'lists' | 'groups' | 'symbols', hasShortPlaces?: boolean, widthCount?: number, weight?: number, without?: string[] }} [options] Kind of the character map, form of the table of places, number of widths when the last glyphs share one, weight, and tables to leave out.
     * @returns {Uint8Array}
     */
    static create(
        letters,
        {
            map = 'segments',
            hasShortPlaces = false,
            widthCount,
            weight = 400,
            without = []
        } = {}
    ) {
        const glyphs = Object.entries(letters)
            .map(([letter, glyph]) => ({
                name: letter,
                code:
                    letter.codePointAt(0) +
                    (map === 'symbols' ? FIRST_SYMBOL : 0),
                ...glyph
            }))
            .sort((left, right) => left.code - right.code)
        // The first glyph stands for all missing letters.
        const drawn = [{ advance: 600, box: [50, 0, 550, 700] }, ...glyphs]
        const boxes = drawn.flatMap(({ box }) => (box ? [box] : []))
        const extent = [
            ...[0, 1].map((edge) => Math.min(...boxes.map((box) => box[edge]))),
            ...[2, 3].map((edge) => Math.max(...boxes.map((box) => box[edge])))
        ]
        const outlines = drawn.map((glyph) =>
            FakeTrueTypeFont.#outline(glyph, (letter) =>
                glyphs.findIndex(({ name }) => name === letter)
            )
        )
        const pack = FakeTrueTypeFont.#pack

        return FakeTrueTypeFont.#file(
            Object.entries({
                'OS/2': pack(
                    '22222 2222222222 2 1111111111 4444 4 22222222 44 22222',
                    [2, 500, weight, 5, 0, ...Array(21).fill(0), 1, 0, 0, 0],
                    [0, weight >= 600 ? 0x20 : 0x40, 32, 0xffff, 900, -250, 0],
                    [900, 250, 1, 0, 490, 700, 0, 32, 0]
                ),
                cmap: FakeTrueTypeFont.#characterMap(glyphs, map),
                glyf: FakeTrueTypeFont.#join(outlines),
                head: pack(
                    '4444 22 4444 2222 22222',
                    [FILE_VERSION, FILE_VERSION, 0, HEAD_MAGIC, 3, 1000],
                    [0, 0, 0, 0, ...extent, 0, 8, 2, hasShortPlaces ? 0 : 1, 0]
                ),
                hhea: pack(
                    '4 22222222 22222222',
                    [FILE_VERSION, 900, -250, 0],
                    [Math.max(...drawn.map(({ advance }) => advance))],
                    [extent[0], 0, extent[2], 1, 0, 0, 0, 0, 0, 0, 0],
                    [widthCount ?? drawn.length]
                ),
                hmtx: FakeTrueTypeFont.#join(
                    drawn.map(({ advance, box, start }, index) => {
                        const place = start ?? box?.[0] ?? 0
                        return index < (widthCount ?? drawn.length)
                            ? pack('22', [advance, place])
                            : pack('2', [place])
                    })
                ),
                loca: FakeTrueTypeFont.#places(outlines, hasShortPlaces),
                maxp: pack('4 2 22222 2222 2222', [
                    ...[FILE_VERSION, drawn.length, 99, 1, 99, 9, 2],
                    ...[0, 0, 0, 0, 1, INSTRUCTIONS.length, 9, 9]
                ]),
                name: FakeTrueTypeFont.#names('Fake Font'),
                post: pack(
                    '44 22 44444',
                    [0x00030000, 0, -100, 50],
                    [...Array(5).fill(0)]
                )
            }).filter(([tag]) => !without.includes(tag))
        )
    }

    /**
     * Writes the tables behind their directory.
     * @param {[string, Uint8Array][]} tables Tables by their tags, in order.
     * @returns {Uint8Array}
     */
    static #file(tables) {
        const power = Math.floor(Math.log2(tables.length))
        const range = 16 * 2 ** power
        let place = 12 + tables.length * 16
        const directory = tables.map(([tag, table]) => {
            const entry = [
                ...[0, 1, 2, 3].map((index) => tag.charCodeAt(index)),
                FakeTrueTypeFont.#checksum(table),
                place,
                table.length
            ]
            place += FakeTrueTypeFont.#padded(table).length
            return FakeTrueTypeFont.#pack('1111 444', entry)
        })
        const file = FakeTrueTypeFont.#join([
            FakeTrueTypeFont.#pack('4 2222', [
                FILE_VERSION,
                tables.length,
                range,
                power,
                tables.length * 16 - range
            ]),
            ...directory,
            ...tables.map(([, table]) => FakeTrueTypeFont.#padded(table))
        ])
        const head = tables.findIndex(([tag]) => tag === 'head')
        if (head >= 0) {
            const view = new DataView(file.buffer)
            view.setUint32(
                view.getUint32(12 + head * 16 + 8) + 8,
                CHECKSUM - FakeTrueTypeFont.#checksum(file)
            )
        }

        return file
    }

    /**
     * Writes the outline of a letter.
     * @param {FakeLetter} letter Letter.
     * @param {(letter: string) => number} indexOf Finds another letter in their order.
     * @returns {Uint8Array} Nothing for a blank.
     */
    static #outline({ box, corners, parts }, indexOf) {
        if (!box) return new Uint8Array(0)
        const [left, bottom, right, top] = box
        const outline = parts
            ? FakeTrueTypeFont.#parts(parts, indexOf)
            : FakeTrueTypeFont.#contour(
                  corners ?? [
                      [left, bottom],
                      [left, top],
                      [right, top],
                      [right, bottom]
                  ]
              )

        return FakeTrueTypeFont.#padded(
            FakeTrueTypeFont.#join([
                FakeTrueTypeFont.#pack('2 2222', [parts ? -1 : 1], box),
                outline
            ])
        )
    }

    /**
     * Writes a contour as briefly as the format allows, like real fonts.
     * @param {[number, number][]} corners Corners.
     * @returns {Uint8Array}
     */
    static #contour(corners) {
        const pack = FakeTrueTypeFont.#pack
        const steps = corners.map((corner, index) =>
            corner.map(
                (place, axis) => place - (corners[index - 1]?.[axis] ?? 0)
            )
        )
        // Short steps state their direction, others only that they are missing.
        const mark = (step, axis) =>
            (step ? (Math.abs(step) < 256 ? 0x02 : 0) : 0x10) << axis
        const sign = (step, axis) => (step > 0 && step < 256 ? 0x10 << axis : 0)
        const runs = []
        for (const step of steps) {
            const marks = step.reduce(
                (sum, part, axis) => sum | mark(part, axis) | sign(part, axis),
                0x01
            )
            const last = runs.at(-1)
            if (last?.marks === marks) last.repeats += 1
            else runs.push({ marks, repeats: 0 })
        }

        return FakeTrueTypeFont.#join([
            pack('22', [corners.length - 1, INSTRUCTIONS.length]),
            pack('1'.repeat(INSTRUCTIONS.length), INSTRUCTIONS),
            ...runs.map(({ marks, repeats }) =>
                repeats
                    ? pack('11', [marks | 0x08, repeats])
                    : pack('1', [marks])
            ),
            ...[0, 1].flatMap((axis) =>
                steps
                    .map((step) => step[axis])
                    .filter(Boolean)
                    .map((step) =>
                        Math.abs(step) < 256
                            ? pack('1', [Math.abs(step)])
                            : pack('2', [step])
                    )
            )
        ])
    }

    /**
     * Writes the parts of a letter that consists of others.
     * @param {FakePart[]} parts Parts.
     * @param {(letter: string) => number} indexOf Finds another letter in their order.
     * @returns {Uint8Array}
     */
    static #parts(parts, indexOf) {
        const pack = FakeTrueTypeFont.#pack

        return FakeTrueTypeFont.#join(
            parts.flatMap(({ letter, move, scale = [] }, index) => {
                const places = move ?? [0, 0]
                const isWide = places.some((step) => Math.abs(step) > 127)
                const marks =
                    (isWide ? 0x01 : 0) |
                    (move ? 0x02 : 0) |
                    [0, 0x08, 0x40, 0, 0x80][scale.length] |
                    (index < parts.length - 1 ? 0x20 : 0)
                return [
                    pack('22', [marks, indexOf(letter) + 1]),
                    pack(isWide ? '22' : '11', places),
                    pack(
                        '2'.repeat(scale.length),
                        scale.map((part) => Math.round(part * 2 ** 14))
                    )
                ]
            })
        )
    }

    /**
     * Writes where every outline starts, and where the last one ends.
     * @param {Uint8Array[]} outlines Outlines.
     * @param {boolean} isShort Whether half of the place is stated in two bytes.
     * @returns {Uint8Array}
     */
    static #places(outlines, isShort) {
        let place = 0
        const places = [0].concat(
            outlines.map((outline) => (place += outline.length))
        )

        return FakeTrueTypeFont.#pack(
            (isShort ? '2' : '4').repeat(places.length),
            places.map((start) => (isShort ? start / 2 : start))
        )
    }

    /**
     * Writes a character map, in which the glyphs follow the first one.
     * @param {{ code: number }[]} glyphs Glyphs by rising characters.
     * @param {'segments' | 'lists' | 'groups' | 'symbols'} kind Segments that shift numbers or list them, groups for all of Unicode, or segments of symbols.
     * @returns {Uint8Array}
     */
    static #characterMap(glyphs, kind) {
        const pack = FakeTrueTypeFont.#pack
        const count = glyphs.length + 1
        if (kind === 'groups') {
            return pack('22 224 22 444' + '444'.repeat(glyphs.length), [
                ...[0, 1, 3, 10, 12, 12, 0],
                ...[16 + glyphs.length * 12, 0, glyphs.length],
                ...glyphs.flatMap(({ code }, index) => [code, code, index + 1])
            ])
        }

        const power = Math.floor(Math.log2(count))
        const listed = kind === 'lists' ? glyphs : []
        const codes = [...glyphs.map(({ code }) => code), 0xffff]
        const words = [
            ...[4, 16 + count * 8 + listed.length * 2, 0, count * 2],
            ...[2 * 2 ** power, power, count * 2 - 2 * 2 ** power],
            ...codes,
            0,
            ...codes,
            // The last shift leads to the glyph of missing letters.
            ...glyphs.map(({ code }, index) =>
                listed.length ? 0 : index + 1 - code
            ),
            1,
            // Each offset leads from its own place to its entry in the list.
            ...glyphs.map(() => (listed.length ? count * 2 : 0)),
            0,
            ...listed.map((glyph, index) => index + 1)
        ]

        return pack(
            '2222 4' + '2'.repeat(words.length),
            [0, 1, 3, kind === 'symbols' ? 0 : 1, 12],
            words
        )
    }

    /**
     * Writes the names of the font.
     * @param {string} family Name of the family.
     * @returns {Uint8Array}
     */
    static #names(family) {
        const names = [family, 'Regular', family, family, 'Version 1.0']
        names.push(family.replaceAll(' ', ''))
        let place = 0

        return FakeTrueTypeFont.#pack(
            '222' +
                '222222'.repeat(names.length) +
                '2'.repeat(names.join('').length),
            [0, names.length, 6 + names.length * 12],
            names.flatMap((name, index) => {
                const start = place
                place += name.length * 2
                return [3, 1, 0x409, index + 1, name.length * 2, start]
            }),
            Array.from(names.join(''), (letter) => letter.charCodeAt(0))
        )
    }

    /**
     * Writes numbers one after the other.
     * @param {string} sizes Bytes of each number; blanks do not count.
     * @param {number[][]} numbers Numbers.
     * @returns {Uint8Array}
     */
    static #pack(sizes, ...numbers) {
        const widths = Array.from(sizes.replaceAll(' ', ''), Number)
        const values = numbers.flat()
        if (widths.length !== values.length) {
            throw new RangeError(`${values.length} for ${widths.length} fields`)
        }
        const bytes = new Uint8Array(
            widths.reduce((sum, size) => sum + size, 0)
        )
        const view = new DataView(bytes.buffer)
        let place = 0
        widths.forEach((size, index) => {
            view[`setUint${size * 8}`](place, values[index])
            place += size
        })

        return bytes
    }

    /**
     * Fills a table up to a multiple of four bytes.
     * @param {Uint8Array} table Table.
     * @returns {Uint8Array}
     */
    static #padded(table) {
        const bytes = new Uint8Array(Math.ceil(table.length / 4) * 4)
        bytes.set(table)
        return bytes
    }

    /**
     * Adds up a table as the format demands.
     * @param {Uint8Array} table Table.
     * @returns {number}
     */
    static #checksum(table) {
        const view = new DataView(FakeTrueTypeFont.#padded(table).buffer)
        let sum = 0
        for (let place = 0; place < view.byteLength; place += 4) {
            sum = (sum + view.getUint32(place)) >>> 0
        }
        return sum
    }

    /**
     * Joins pieces of a file.
     * @param {Uint8Array[]} pieces Pieces.
     * @returns {Uint8Array}
     */
    static #join(pieces) {
        return new Uint8Array(pieces.flatMap((piece) => [...piece]))
    }
}
