// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { OleCompoundDocumentWriter } from '../../src/core/ole/OleCompoundDocumentWriter.mjs'
import { Parser } from '../../src/parser.mjs'

const NOTHING = 0xffff
const UNITS_PER_MIL = 10000

/**
 * Builds small fake boards out of native records.
 */
export class FakePcbBoard {
    /** Component index of records that belong to no part. */
    static get NOTHING() {
        return NOTHING
    }

    /**
     * Encodes a text record of the board or of a part.
     * @param {Record<string, string | number>} fields Fields of the record.
     * @returns {Buffer}
     */
    static fields(fields) {
        const text = Object.entries(fields)
            .map(([name, value]) => '|' + name + '=' + value)
            .join('')

        return FakePcbBoard.#framed(Buffer.from(text + '\0'))
    }

    /**
     * Encodes the record of one part.
     * @param {string | null} designator Stated designator, or null for none.
     * @param {Record<string, string | number>} [fields] Further fields.
     * @returns {Buffer}
     */
    static component(designator, fields = {}) {
        return FakePcbBoard.fields({
            // Marks the start of a record.
            SELECTION: 'FALSE',
            LAYER: 'TOP',
            X: '100mil',
            Y: '100mil',
            ROTATION: 0,
            PATTERN: 'BOX',
            SOURCELIBREFERENCE: 'BOX',
            ...(designator === null ? {} : { SOURCEDESIGNATOR: designator }),
            ...fields
        })
    }

    /**
     * Encodes a text of the board with its native role flags.
     * @param {number} owner Index of the part.
     * @param {string} label Content of the text.
     * @param {{ comment?: boolean, designator?: boolean, size?: number }} [options] Roles, and the size of the record.
     * @returns {Buffer}
     */
    static text(
        owner,
        label,
        { comment = false, designator = false, size = 136 } = {}
    ) {
        const main = Buffer.alloc(size)
        main[0] = 33
        main.writeUInt16LE(owner, 7)
        main.writeUInt16LE(1, 25)
        main[40] = Number(comment)
        main[41] = Number(designator)
        if (size >= 119) main.writeUInt32LE(0xffffffff, 115)

        return Buffer.concat([
            Buffer.from([5]),
            FakePcbBoard.#framed(main),
            FakePcbBoard.#label(label)
        ])
    }

    /**
     * Encodes one pad.
     * @param {string} name Name of the pad.
     * @param {{ owner?: number, x?: number, y?: number, layer?: number, width?: number, height?: number, shape?: number, rotation?: number, hole?: number, midWidth?: number, bottomWidth?: number, bottomShape?: number }} [options] Properties in mil and degrees. Shape 1 is round, 2 is rectangular.
     * @returns {Buffer}
     */
    static pad(
        name,
        {
            owner = 0,
            x = 100,
            y = 100,
            layer = 1,
            width = 40,
            height = 40,
            shape = 2,
            rotation = 0,
            hole = 0,
            midWidth = width,
            bottomWidth = width,
            bottomShape = shape
        } = {}
    ) {
        const main = Buffer.alloc(61)
        main[0] = layer
        main.fill(0xff, 3, 7)
        main.writeUInt16LE(owner, 7)
        const sizes = [width, height, midWidth, height, bottomWidth, height]
        for (const [index, value] of [x, y, ...sizes, hole].entries()) {
            main.writeInt32LE(value * UNITS_PER_MIL, 13 + index * 4)
        }
        main.fill(shape, 49, 51)
        main[51] = bottomShape
        main.writeDoubleLE(rotation, 52)
        main[60] = 1

        return Buffer.concat([
            Buffer.from([2]),
            FakePcbBoard.#label(name),
            FakePcbBoard.#label(''),
            FakePcbBoard.#label('|&|0'),
            FakePcbBoard.#label(''),
            FakePcbBoard.#framed(main),
            FakePcbBoard.#framed(Buffer.alloc(0))
        ])
    }

    /**
     * Encodes one via.
     * @param {number} x Place in mil.
     * @param {number} start Number of the layer at one end.
     * @param {number} end Number of the layer at the other end.
     * @returns {Buffer}
     */
    static via(x, start, end) {
        const main = Buffer.alloc(321)
        main[0] = 74
        main.fill(0xff, 3, 13)
        for (const [index, value] of [x, 100, 24, 12].entries()) {
            main.writeInt32LE(value * UNITS_PER_MIL, 13 + index * 4)
        }
        main[29] = start
        main[30] = end

        return Buffer.concat([Buffer.from([3]), FakePcbBoard.#framed(main)])
    }

    /**
     * Encodes one fill.
     * @param {[number, number, number, number]} corners Two opposite corners in mil.
     * @param {{ rotation?: number, layer?: number, owner?: number, size?: number }} [options] Angle in degrees, layer number, index of the part, and the number of bytes that the version of the format holds.
     * @returns {Buffer}
     */
    static fill(
        corners,
        { rotation = 0, layer = 1, owner = NOTHING, size = 50 } = {}
    ) {
        const main = Buffer.alloc(50)
        main[0] = layer
        main.fill(0xff, 3, 13)
        main.writeUInt16LE(owner, 7)
        for (const [index, value] of corners.entries()) {
            main.writeInt32LE(value * UNITS_PER_MIL, 13 + index * 4)
        }
        main.writeDoubleLE(rotation, 29)

        return Buffer.concat([
            Buffer.from([6]),
            FakePcbBoard.#framed(main.subarray(0, size))
        ])
    }

    /**
     * Encodes one track.
     * @param {[number, number, number, number]} ends Places of both ends in mil.
     * @param {{ layer?: number, owner?: number, width?: number, keepout?: boolean }} [options] Layer number, index of the part, and width in mil.
     * @returns {Buffer}
     */
    static track(
        ends,
        { layer = 1, owner = NOTHING, width = 10, keepout = false } = {}
    ) {
        const main = Buffer.alloc(33)
        main[0] = layer
        main[2] = keepout ? 2 : 0
        main.fill(0xff, 3, 13)
        main.writeUInt16LE(owner, 7)
        for (const [place, value] of [...ends, width].entries()) {
            main.writeInt32LE(value * UNITS_PER_MIL, 13 + place * 4)
        }

        return Buffer.concat([Buffer.from([4]), FakePcbBoard.#framed(main)])
    }

    /**
     * Encodes one arc, which runs counter-clockwise.
     * @param {[number, number, number]} circle Center and radius in mil.
     * @param {[number, number]} angles First and last angle in degrees.
     * @param {{ layer?: number, owner?: number, width?: number }} [options] Layer number, index of the part, and width in mil.
     * @returns {Buffer}
     */
    static arc(
        circle,
        angles,
        { layer = 1, owner = NOTHING, width = 10 } = {}
    ) {
        const main = Buffer.alloc(45)
        main[0] = layer
        main.fill(0xff, 3, 13)
        main.writeUInt16LE(owner, 7)
        for (const [place, value] of circle.entries()) {
            main.writeInt32LE(value * UNITS_PER_MIL, 13 + place * 4)
        }
        main.writeDoubleLE(angles[0], 25)
        main.writeDoubleLE(angles[1], 33)
        main.writeInt32LE(width * UNITS_PER_MIL, 41)

        return Buffer.concat([Buffer.from([1]), FakePcbBoard.#framed(main)])
    }

    /**
     * Marks a track, an arc, a fill, or a region as a keepout.
     * @param {Buffer} record Encoded record.
     * @returns {Buffer} Marked copy.
     */
    static keepout(record) {
        const marked = Buffer.from(record)
        // Behind the kind and the length come the layer and two bytes of flags.
        marked[7] |= 2
        // Longer records also state what a keepout keeps away.
        const place = 5 + { 1: 56, 4: 45, 6: 46 }[marked[0]]
        if (place < marked.length) marked[place] = 0x1f

        return marked
    }

    /**
     * Encodes the lines of a closed drawing.
     * @param {number} layer Layer number.
     * @param {[number, number][]} corners Corners in mil.
     * @returns {Buffer[]}
     */
    static frame(layer, corners) {
        return corners.map((corner, index) =>
            FakePcbBoard.track(
                [...corner, ...corners[(index + 1) % corners.length]],
                { layer }
            )
        )
    }

    /**
     * Describes the authored contour of a board.
     * @param {[number, number][]} corners Corners in mil.
     * @returns {Record<string, string | number>} Fields of the board record.
     */
    static contour(corners) {
        return Object.fromEntries(
            [...corners, corners[0]].flatMap(([x, y], index) =>
                Object.entries({
                    KIND: 0,
                    VX: x + 'mil',
                    VY: y + 'mil',
                    CX: '0mil',
                    CY: '0mil',
                    SA: 0,
                    EA: 0,
                    R: '0mil'
                }).map(([name, value]) => [name + index, value])
            )
        )
    }

    /**
     * Writes the file of a board made of fake records.
     * @param {{ board?: Record<string, string | number>, components?: Buffer[], texts?: Buffer[], pads?: Buffer[], tracks?: Buffer[], arcs?: Buffer[], vias?: Buffer[], fills?: Buffer[], streams?: [string, Buffer][] }} records Records by kind, and further streams of the file.
     * @returns {ArrayBuffer} Bytes of the file.
     */
    static file({
        board,
        components = [],
        texts,
        pads,
        tracks,
        arcs,
        vias,
        fills,
        streams = []
    }) {
        const counted = (name, records) => {
            if (!records) return []
            const count = Buffer.alloc(4)
            count.writeUInt32LE(records.length)

            return [
                [name + '/Header', count],
                [name + '/Data', Buffer.concat(records)]
            ]
        }
        const file = OleCompoundDocumentWriter.write({
            streams: [
                ...(board ? [['Board6/Data', FakePcbBoard.fields(board)]] : []),
                ['Components6/Data', Buffer.concat(components)],
                ...counted('Texts6', texts),
                ...counted('Pads6', pads),
                ...counted('Tracks6', tracks),
                ...counted('Arcs6', arcs),
                ...counted('Vias6', vias),
                ...counted('Fills6', fills),
                ...streams
            ]
        })

        return file.buffer.slice(
            file.byteOffset,
            file.byteOffset + file.byteLength
        )
    }

    /**
     * Parses a board made of fake records.
     * @param {Parameters<typeof FakePcbBoard.file>[0]} records Records by kind, and further streams of the file.
     * @returns {{ native: Record<string, any>, rows: (type: string) => Record<string, any>[], model: Record<string, any>[] }} Native document and canonical rows.
     */
    static parse(records) {
        const { extensions, model } = Parser.parse(
            {
                fileName: 'neutral-board.PcbDoc',
                data: FakePcbBoard.file(records)
            },
            { extensions: 'full' }
        )

        return {
            native: extensions.altium.native,
            rows: (type) => model.filter((row) => row.type === type),
            model
        }
    }

    /**
     * Encodes a text that starts with its own length as a block.
     * @param {string} text Text.
     * @returns {Buffer}
     */
    static #label(text) {
        const bytes = Buffer.from(text)

        return FakePcbBoard.#framed(
            Buffer.concat([Buffer.from([bytes.length]), bytes])
        )
    }

    /**
     * Puts the length of a block in front of it.
     * @param {Buffer} block Bytes of the block.
     * @returns {Buffer}
     */
    static #framed(block) {
        const length = Buffer.alloc(4)
        length.writeUInt32LE(block.length)

        return Buffer.concat([length, block])
    }
}
