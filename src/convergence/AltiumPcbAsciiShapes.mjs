// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumKeepoutTargets } from './AltiumKeepoutTargets.mjs'
import { AltiumPcbAsciiPrimitive as Primitive } from './AltiumPcbAsciiPrimitive.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'
import { AltiumPcbAsciiPadCache } from './AltiumPcbAsciiPadCache.mjs'
import { AltiumPcbLayerNumbers } from './AltiumPcbLayerNumbers.mjs'

const ARC = 1
const VIA = 3
const TRACK = 4
const FILL = 6
const TOP_LAYER = 1
const BOTTOM_LAYER = 32
const MULTI_LAYER = 74
const PHYSICAL_LAYERS = 32
// A hole tolerance that nobody has stated.
const NO_TOLERANCE = 0x7fffffff

/**
 * Turns tracks, arcs, vias, and fills of the text format into the records
 * of a binary board.
 */
export class AltiumPcbAsciiShapes {
    /**
     * Writes one track.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static track(record, places) {
        const view = Primitive.create(record, places, 49)
        Primitive.setLengths(view, 13, [
            record.length('X1'),
            record.length('Y1'),
            record.length('X2'),
            record.length('Y2'),
            record.length('WIDTH')
        ])
        view.setInt32(36, record.number('UNIONINDEX'), true)
        view.setUint32(41, Primitive.savedLayer(record), true)
        view.setUint8(45, AltiumPcbAsciiShapes.#restrictions(record))

        return AltiumPcbAsciiShapes.#framed(TRACK, view)
    }

    /**
     * Writes one arc.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static arc(record, places) {
        const view = Primitive.create(record, places, 60)
        Primitive.setLengths(view, 13, [
            record.length('LOCATION.X'),
            record.length('LOCATION.Y'),
            record.length('RADIUS')
        ])
        view.setFloat64(25, record.number('STARTANGLE'), true)
        view.setFloat64(33, record.number('ENDANGLE'), true)
        view.setInt32(41, record.length('WIDTH'), true)
        view.setInt32(48, record.number('UNIONINDEX'), true)
        view.setUint32(52, Primitive.savedLayer(record), true)
        view.setUint8(56, AltiumPcbAsciiShapes.#restrictions(record))

        return AltiumPcbAsciiShapes.#framed(ARC, view)
    }

    /**
     * Writes one fill.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static fill(record, places) {
        const view = Primitive.create(record, places, 50)
        Primitive.setLengths(view, 13, [
            record.length('X1'),
            record.length('Y1'),
            record.length('X2'),
            record.length('Y2')
        ])
        view.setFloat64(29, record.number('ROTATION'), true)
        view.setUint32(42, Primitive.savedLayer(record), true)
        view.setUint8(46, AltiumPcbAsciiShapes.#restrictions(record))

        return AltiumPcbAsciiShapes.#framed(FILL, view)
    }

    /**
     * Writes one via.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static via(record, places) {
        const view = Primitive.create(record, places, 321, MULTI_LAYER)
        const diameter = record.length(
            'DIAMETER',
            record.length('TOPLAYERSIZE')
        )
        const cache = AltiumPcbAsciiPadCache.read(record)
        Primitive.setLengths(view, 13, [
            record.length('X'),
            record.length('Y'),
            diameter,
            record.length('HOLESIZE')
        ])
        view.setUint8(
            29,
            AltiumPcbLayerNumbers.of(record.text('STARTLAYER')) || TOP_LAYER
        )
        view.setUint8(
            30,
            AltiumPcbLayerNumbers.of(record.text('ENDLAYER')) || BOTTOM_LAYER
        )
        view.setUint8(31, cache.connectStyle)
        view.setInt32(32, cache.conductorWidth, true)
        view.setUint16(36, cache.conductors, true)
        Primitive.setLengths(view, 38, [
            cache.airGap,
            cache.reliefExpansion,
            cache.planeClearance,
            cache.pasteExpansion,
            cache.solderExpansion
        ])
        view.setUint8(59, cache.pasteMode)
        view.setUint8(66, cache.solderMode)
        view.setUint8(74, record.number('PADMODE'))
        Primitive.setLengths(
            view,
            75,
            AltiumPcbAsciiShapes.#diameters(record, diameter)
        )
        view.setInt32(242, cache.solderExpansion, true)
        Primitive.setLengths(view, 291, [
            record.length('HOLEPOSITIVETOLERANCE', NO_TOLERANCE),
            record.length('HOLENEGATIVETOLERANCE', NO_TOLERANCE)
        ])

        return AltiumPcbAsciiShapes.#framed(VIA, view)
    }

    /**
     * Returns what an object keeps away, which is everything for a keepout
     * that states nothing.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {number} Zero for an object that is no keepout.
     */
    static #restrictions(record) {
        return AltiumKeepoutTargets.restrictions({
            isKeepout: record.flag('KEEPOUT'),
            properties: { KEEPOUTRESTRIC: record.text('KEEPOUTRESTRIC') }
        })
    }

    /**
     * Returns the diameters of a via on all physical layers.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {number} diameter Diameter of the layers without a size of their own.
     * @returns {number[]}
     */
    static #diameters(record, diameter) {
        return Array.from({ length: PHYSICAL_LAYERS }, (_, index) => {
            const layer =
                index === 0
                    ? 'TOPLAYER'
                    : index === PHYSICAL_LAYERS - 1
                      ? 'BOTTOMLAYER'
                      : 'MIDLAYER' + index

            return record.length(layer + 'SIZE', diameter)
        })
    }

    /**
     * Frames an object of one block.
     * @param {number} objectId Number of the kind of object.
     * @param {DataView} view Block of the object.
     * @returns {Uint8Array}
     */
    static #framed(objectId, view) {
        return AltiumPcbBinaryStreams.object(objectId, [Primitive.bytes(view)])
    }
}

Object.freeze(AltiumPcbAsciiShapes.prototype)
Object.freeze(AltiumPcbAsciiShapes)
