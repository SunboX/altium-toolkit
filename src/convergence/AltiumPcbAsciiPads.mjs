// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerIdCodec } from '../core/altium/PcbLayerIdCodec.mjs'
import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumPcbAsciiPadCache } from './AltiumPcbAsciiPadCache.mjs'
import { AltiumPcbAsciiPrimitive as Primitive } from './AltiumPcbAsciiPrimitive.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'
import { AltiumPcbLayerNumbers } from './AltiumPcbLayerNumbers.mjs'

const PAD = 2
const MULTI_LAYER = 74
const BOTTOM_LAYER = 32
const PHYSICAL_LAYERS = 32
const INNER_LAYERS = 29
const MAX_NAME_LENGTH = 255
// A hole tolerance that nobody has stated.
const NO_TOLERANCE = 0x7fffffff
const ROUND = 1
const ROUNDED_RECTANGLE = 9
const SHAPES = new Map([
    ['ROUND', ROUND],
    ['CIRCLE', ROUND],
    ['RECTANGLE', 2],
    ['OCTAGONAL', 3],
    ['ROUNDEDRECTANGLE', ROUNDED_RECTANGLE]
])
// The entry of the layer table that stands for all layers without their own.
const ALL_LAYERS = 0x01800004
const DEFAULT_CORNER_PERCENT = 50
const CUSTOM_CORNER_PERCENT = 100
const CUSTOM_SHAPE_LAYER = /^S(\d+)\.LAYER$/u
// The contour of a custom shape is stated by the regions of the pad.
const CUSTOM_SHAPE_FACT =
    /^S\d+\.(?!VERTEXCOUNT$|(?:KIND|VX|VY|CX|CY|SA|EA|R)\d+$)/u

/**
 * Turns pads of the text format into the records of a binary board.
 */
export class AltiumPcbAsciiPads {
    /**
     * Writes one pad.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static pad(record, places) {
        const stack = AltiumPcbAsciiPads.#stack(record)

        return AltiumPcbBinaryStreams.object(PAD, [
            AltiumPcbAsciiPads.#name(record),
            Uint8Array.of(0),
            AltiumByteText.bytes('\x04|&|0'),
            Uint8Array.of(0),
            AltiumPcbAsciiPads.#main(record, places, stack),
            AltiumPcbAsciiPads.#extension(record, stack)
        ])
    }

    /**
     * Writes the facts of the custom shapes of a pad.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {number} index Place of the pad among all pads.
     * @returns {Uint8Array | null} Framed record, or null for a pad without custom shapes.
     */
    static customShape(record, index) {
        if (!AltiumPcbAsciiPads.#customLayers(record).length) return null

        return AltiumPcbBinaryStreams.fields([
            'PRIMITIVEINDEX=' + index,
            ...record.parts((name) => CUSTOM_SHAPE_FACT.test(name))
        ])
    }

    /**
     * Writes the name of a pad with its length in front of it.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {Uint8Array}
     */
    static #name(record) {
        const name = AltiumByteText.bytes(
            record.text('NAME').slice(0, MAX_NAME_LENGTH)
        )

        return AltiumPcbBinaryStreams.join([Uint8Array.of(name.length), name])
    }

    /**
     * Reads sizes, shapes, and corners of the pad on all physical layers.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {{ widths: number[], heights: number[], shapes: number[], corners: number[], rounded: boolean, extended: boolean }}
     */
    static #stack(record) {
        const width = record.length('XSIZE')
        const height = record.length('YSIZE')
        const shape = record.text('SHAPE')
        const stack = { widths: [], heights: [], shapes: [], corners: [] }
        let previousCorner = DEFAULT_CORNER_PERCENT

        for (let index = 0; index < PHYSICAL_LAYERS; index += 1) {
            const last = index === PHYSICAL_LAYERS - 1
            const part = index === 0 ? 'TOP' : last ? 'BOT' : 'MID'
            const layer =
                index === 0
                    ? 'TOPLAYER'
                    : last
                      ? 'BOTTOMLAYER'
                      : 'MIDLAYER' + index
            const own =
                record.text(layer + 'SHAPE') ||
                record.text(part + 'SHAPE') ||
                shape
            previousCorner = record.number(layer + 'CRPCT', previousCorner)
            stack.widths.push(record.length(part + 'XSIZE', width))
            stack.heights.push(record.length(part + 'YSIZE', height))
            stack.shapes.push(SHAPES.get(own.toUpperCase()) ?? ROUND)
            stack.corners.push(Math.max(0, Math.min(100, previousCorner)))
        }

        const rounded =
            record.flag('OVERRIDEWITHV6_6SHAPES') ||
            stack.shapes.includes(ROUNDED_RECTANGLE)

        return {
            ...stack,
            rounded,
            extended:
                rounded ||
                record.number('PADMODE') > 1 ||
                record.number('HOLETYPE') !== 0 ||
                AltiumPcbAsciiPads.#offsets(record).some((value) => value) ||
                AltiumPcbAsciiPads.#customLayers(record).length > 0
        }
    }

    /**
     * Writes the main block of a pad.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @param {{ widths: number[], heights: number[], shapes: number[] }} stack Sizes and shapes by layer.
     * @returns {Uint8Array}
     */
    static #main(record, places, stack) {
        const view = Primitive.create(record, places, 202, MULTI_LAYER)
        const cache = AltiumPcbAsciiPadCache.read(record)
        const sides = [0, 1, PHYSICAL_LAYERS - 1]
        view.setInt32(9, record.number('UNIONINDEX'), true)
        Primitive.setLengths(view, 13, [
            record.length('X'),
            record.length('Y'),
            ...sides.flatMap((side) => [
                stack.widths[side],
                stack.heights[side]
            ]),
            record.length('HOLESIZE')
        ])
        sides.forEach((side, index) =>
            view.setUint8(
                49 + index,
                AltiumPcbAsciiPads.#plainShape(stack.shapes[side])
            )
        )
        view.setFloat64(52, record.number('ROTATION'), true)
        view.setUint8(60, Number(record.flag('PLATED', true)))
        view.setUint8(62, record.number('PADMODE'))
        view.setUint8(67, cache.connectStyle)
        view.setInt32(68, cache.conductorWidth, true)
        view.setUint16(72, cache.conductors, true)
        Primitive.setLengths(view, 74, [
            cache.airGap,
            cache.reliefExpansion,
            cache.planeClearance,
            cache.pasteExpansion,
            cache.solderExpansion
        ])
        cache.valid.forEach((value, index) => view.setUint8(96 + index, value))
        view.setUint8(101, cache.pasteMode)
        view.setUint8(102, cache.solderMode)
        view.setUint8(103, record.number('CPCV'))
        view.setUint8(104, record.number('CPLV'))
        view.setUint32(
            114,
            Primitive.savedLayer(record) ||
                PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(MULTI_LAYER),
            true
        )
        Primitive.setLengths(view, 162, [
            record.length('HOLEPOSITIVETOLERANCE', NO_TOLERANCE),
            record.length('HOLENEGATIVETOLERANCE', NO_TOLERANCE)
        ])

        return Primitive.bytes(view)
    }

    /**
     * Writes the block for everything beyond a plain round hole and a plain
     * shape.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {{ widths: number[], heights: number[], shapes: number[], corners: number[], rounded: boolean, extended: boolean }} stack Sizes, shapes, and corners by layer.
     * @returns {Uint8Array} Block, or no bytes for a plain pad.
     */
    static #extension(record, stack) {
        if (!stack.extended) return new Uint8Array(0)

        const entries = AltiumPcbAsciiPads.#layerTable(record, stack)
        const view = new DataView(new ArrayBuffer(636 + entries.length * 15))
        const inner = (values) => values.slice(1, 1 + INNER_LAYERS)
        Primitive.setLengths(view, 0, inner(stack.widths))
        Primitive.setLengths(view, 116, inner(stack.heights))
        inner(stack.shapes).forEach((shape, index) =>
            view.setUint8(232 + index, AltiumPcbAsciiPads.#plainShape(shape))
        )
        view.setUint8(262, record.number('HOLETYPE'))
        view.setInt32(263, record.length('HOLEWIDTH'), true)
        view.setFloat64(267, record.number('HOLEROTATION'), true)
        Primitive.setLengths(view, 275, AltiumPcbAsciiPads.#offsets(record))
        view.setUint8(531, stack.rounded ? 1 : 0)
        stack.shapes.forEach((shape, index) => {
            view.setUint8(532 + index, shape)
            if (stack.rounded) {
                view.setUint8(564 + index, stack.corners[index])
            }
        })
        view.setUint32(628, entries.length, true)
        view.setUint32(632, 15, true)
        entries.forEach((entry, index) => {
            const offset = 636 + index * 15
            view.setUint32(offset, entry.layer, true)
            view.setUint8(offset + 4, stack.shapes[entry.side])
            view.setInt32(offset + 5, stack.widths[entry.side], true)
            view.setInt32(offset + 9, stack.heights[entry.side], true)
            view.setUint16(offset + 13, entry.corner, true)
        })

        return Primitive.bytes(view)
    }

    /**
     * Lists the layers that a pad states on their own. The first entry
     * stands for all other layers.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {{ corners: number[], rounded: boolean }} stack Corners by layer.
     * @returns {{ layer: number, side: number, corner: number }[]}
     */
    static #layerTable(record, stack) {
        const custom = AltiumPcbAsciiPads.#customLayers(record)
        const layered = record.number('PADMODE') > 0
        const sides = layered ? [0, PHYSICAL_LAYERS - 1] : []
        const corner = (side) =>
            custom.length
                ? CUSTOM_CORNER_PERCENT
                : stack.rounded
                  ? stack.corners[side]
                  : 0
        const common = layered ? 1 : 0

        return [
            { layer: ALL_LAYERS, side: common, corner: corner(common) },
            ...sides.map((side) => ({
                layer: PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(side + 1),
                side,
                corner: corner(side)
            })),
            ...custom.map((layer) => ({
                layer: PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(layer),
                side: layer <= BOTTOM_LAYER ? layer - 1 : common,
                corner: CUSTOM_CORNER_PERCENT
            }))
        ]
    }

    /**
     * Returns the layers on which a pad has a shape of its own drawing.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {number[]} Layer numbers.
     */
    static #customLayers(record) {
        if (!record.has('S0.LAYER')) return []

        return record
            .parts((name) => CUSTOM_SHAPE_LAYER.test(name))
            .map((part) =>
                AltiumPcbLayerNumbers.of(
                    part.slice(part.indexOf('=') + 1).trim()
                )
            )
            .filter(Boolean)
    }

    /**
     * Returns how far the copper lies beside the hole on each layer: first
     * all horizontal, then all vertical distances.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {number[]}
     */
    static #offsets(record) {
        return ['PADXOFFSET', 'PADYOFFSET'].flatMap((name) =>
            Array.from({ length: PHYSICAL_LAYERS }, (_, index) =>
                record.length(name + index)
            )
        )
    }

    /**
     * Returns the shape that stands in for a rounded rectangle where only
     * the plain shapes exist.
     * @param {number} shape Shape number.
     * @returns {number}
     */
    static #plainShape(shape) {
        return shape === ROUNDED_RECTANGLE ? ROUND : shape
    }
}

Object.freeze(AltiumPcbAsciiPads.prototype)
Object.freeze(AltiumPcbAsciiPads)
