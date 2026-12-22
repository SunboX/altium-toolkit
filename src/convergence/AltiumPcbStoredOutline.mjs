// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumLayoutParser } from '../core/altium/AltiumLayoutParser.mjs'
import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { PcbGeometryFlipper } from '../core/altium/PcbGeometryFlipper.mjs'
import { AltiumPcbOutlinePath } from './AltiumPcbOutlinePath.mjs'

const BOARD_STREAM = 'Board6/Data'
const CORNER_FIELD = /^(?:KIND|VX|VY|CX|CY|R|SA|EA)\d+$/iu
// Square mil. Corners on one line enclose nothing but the rounding of the file.
const SMALLEST_AREA = 1
// The parser reports this for the stand-in, but nothing was recovered.
const RECOVERY_NOTE =
    'Recovered board outline from the authored board-route contour.'

/**
 * Keeps the outline that a board states. The historical parser traces outlines
 * of many corners or long arcs on a grid, and takes a frame on a mechanical
 * layer for the board when the parts lie well inside of it. Altium shows the
 * stated outline in all these cases.
 *
 * The parser turns the whole board over by the size of the outline, so the
 * right one cannot replace the traced one afterwards. It gets a stand-in of the
 * same size instead, a rectangle that states an arc: the parser takes simple
 * outlines with arcs as they are. The stated outline follows when it is done.
 */
export class AltiumPcbStoredOutline {
    /** @type {Record<string, any>} Stated outline of the native board. */
    #outline

    /** @type {object[]} Records with the stand-in. */
    #records

    /**
     * Holds an outline back.
     * @param {Record<string, any>} outline Stated outline of the native board.
     * @param {object[]} records Records with the stand-in.
     */
    constructor(outline, records) {
        this.#outline = outline
        this.#records = records
    }

    /**
     * Reads the outline of a board.
     * @param {{ fields: Record<string, string | string[]>, sourceStream?: string }[]} records Extracted records.
     * @returns {AltiumPcbStoredOutline | null} Null if the board states no outline that encloses an area. The parser has to find one then.
     */
    static read(records) {
        const board = records.find(
            ({ fields, sourceStream }) =>
                sourceStream === BOARD_STREAM &&
                ParserUtils.getField(fields, 'KIND0')
        )
        if (!board) return null

        const stated = AltiumLayoutParser.parseBoardOutline(board.fields)
        const { boardOutline } = PcbGeometryFlipper.flipGeometryVertically({
            boardOutline: stated
        })
        const { segments } = boardOutline
        if (
            !AltiumPcbOutlinePath.isJoined(segments) ||
            AltiumPcbOutlinePath.area(segments) < SMALLEST_AREA
        ) {
            return null
        }

        const fields = AltiumPcbStoredOutline.#standIn(
            board.fields,
            stated.segments
        )
        return new AltiumPcbStoredOutline(
            boardOutline,
            records.map((record) =>
                record === board ? { ...board, fields } : record
            )
        )
    }

    /**
     * Records for the historical parser.
     * @returns {object[]}
     */
    get records() {
        return this.#records
    }

    /**
     * Gives the parsed board its stated outline.
     * @param {Record<string, any>} document Native document that was parsed from the records with the stand-in.
     * @returns {void}
     */
    restore(document) {
        const count = this.#outline.segments.length
        document.pcb.boardOutline = this.#outline
        document.pcb.statistics.board.outlineSegmentCount = count
        document.summary.outlineSegmentCount = count
        document.diagnostics = document.diagnostics.filter(
            ({ message }) => message !== RECOVERY_NOTE
        )
    }

    /**
     * States a rectangle around an outline in place of its corners.
     * @param {Record<string, string | string[]>} fields Fields of the board record.
     * @param {Record<string, any>[]} segments Segments of the outline.
     * @returns {Record<string, string | string[]>}
     */
    static #standIn(fields, segments) {
        const xs = segments.map(({ x1 }) => x1)
        const ys = segments.map(({ y1 }) => y1)
        const [left, right] = [Math.min(...xs), Math.max(...xs)]
        const [low, high] = [Math.min(...ys), Math.max(...ys)]
        const corners = [
            { KIND: 1, VX: left, VY: low, R: 1, SA: 0, EA: 90 },
            { KIND: 0, VX: right, VY: low },
            { KIND: 0, VX: right, VY: high },
            { KIND: 0, VX: left, VY: high }
        ]

        return Object.fromEntries([
            ...Object.entries(fields).filter(
                ([name]) => !CORNER_FIELD.test(name)
            ),
            ...corners.flatMap((corner, index) =>
                Object.entries(corner).map(([name, value]) => [
                    name + index,
                    String(value)
                ])
            )
        ])
    }
}

Object.freeze(AltiumPcbStoredOutline.prototype)
Object.freeze(AltiumPcbStoredOutline)
