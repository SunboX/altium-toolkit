// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumByteText } from './AltiumByteText.mjs'
import { AltiumPcbAsciiPrimitive as Primitive } from './AltiumPcbAsciiPrimitive.mjs'
import { AltiumPcbBinaryStreams } from './AltiumPcbBinaryStreams.mjs'

const REGION = 11
const COMPONENT_BODY = 12
const HEAD_SIZE = 18
const KEEPOUT = 0x0200
const HOLE_COUNT_OFFSET = 14
const MAX_HOLES = 0xffff
const SHAPE_VERTEX_SIZE = 37
const POINT_SIZE = 16
// Corners of the coarsest and the finest polygon that stand in for a full
// turn of an arc.
const MIN_CORNERS = 16
const MAX_CORNERS = 1024
// How far such a polygon may lie outside its arc when nobody has said so.
const DEFAULT_RESOLUTION = 5000
// Fields that the head or the contour of the binary record states. A text
// board names the models of its parts, but holds none of them, so nothing
// in it is an embedded model.
const OWN_PLACE =
    /^(?:RECORD|ID|INDEXFORSAVE|SELECTION|LAYER|LAYER_V\d+|V7_LAYER|LOCKED|POLYGONOUTLINE|USERROUTED|KEEPOUT|NET|POLYGON|COMPONENT|MODEL\.EMBED|(?:SOLDER|PASTE)MASKEXPANSION.*|MAINCONTOURVERTEXCOUNT|HOLECOUNT|HOLE\d+VERTEXCOUNT|(?:KIND|VX|VY|CX|CY|SA|EA|R|MVX|MVY)\d+|H\d+V[XY]\d+)$/u

/**
 * Turns regions and bodies of parts of the text format into the records of
 * a binary board.
 */
export class AltiumPcbAsciiRegions {
    /**
     * Writes a region whose contour may have arcs.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static shapeRegion(record, places) {
        return AltiumPcbAsciiRegions.#object(
            REGION,
            record,
            AltiumPcbAsciiRegions.#head(record, places),
            AltiumPcbAsciiRegions.#shapeContour(
                AltiumPcbAsciiRegions.#contour(record)
            )
        )
    }

    /**
     * Writes a region whose contour has straight sides only.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static region(record, places) {
        return AltiumPcbAsciiRegions.#object(
            REGION,
            record,
            AltiumPcbAsciiRegions.#head(record, places),
            AltiumPcbAsciiRegions.#straightContour(record)
        )
    }

    /**
     * Writes a region of the board itself. Its layer and its keepout belong
     * to its facts, since it lies on no layer of the drawing.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static boardRegion(record, places) {
        const head = AltiumPcbAsciiRegions.#head(record, places)
        head.setUint16(1, head.getUint16(1, true) & ~KEEPOUT, true)

        return AltiumPcbAsciiRegions.#object(
            REGION,
            record,
            head,
            AltiumPcbAsciiRegions.#straightContour(record),
            record.parts((name) => name === 'LAYER' || name === 'KEEPOUT')
        )
    }

    /**
     * Writes the body of a part.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Places of the linked objects by their numbers.
     * @returns {Uint8Array} Framed record.
     */
    static componentBody(record, places) {
        return AltiumPcbAsciiRegions.#object(
            COMPONENT_BODY,
            record,
            AltiumPcbAsciiRegions.#head(record, places),
            AltiumPcbAsciiRegions.#shapeContour(
                AltiumPcbAsciiRegions.#contour(record)
            ),
            ['MODEL.EMBED=FALSE']
        )
    }

    /**
     * Writes the head of an object. The shape of a pad belongs to the part
     * and the net of its pad, which it names by its number.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {object} places Pads, and places of the linked objects by their numbers.
     * @returns {DataView}
     */
    static #head(record, places) {
        const pad = places.pads[record.number('PADINDEX') - 1]

        return Primitive.create(record, places, HEAD_SIZE, 0, pad)
    }

    /**
     * Writes the outer contour of a region with straight sides only.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {Uint8Array}
     */
    static #straightContour(record) {
        const contour = AltiumPcbAsciiRegions.#contour(record)
        const resolution = record.length('ARCRESOLUTION', DEFAULT_RESOLUTION)
        const points = contour.flatMap((vertex, index) => [
            { x: vertex.x, y: vertex.y },
            ...AltiumPcbAsciiRegions.#arcCorners(
                vertex,
                contour[(index + 1) % contour.length],
                resolution
            )
        ])
        // Only contours that had arcs end with their first point.
        if (contour.some((vertex) => vertex.arc)) points.push(points[0])

        return AltiumPcbAsciiRegions.#points(points)
    }

    /**
     * Frames an object with its facts, its contour, and its holes.
     * @param {number} objectId Number of the kind of object.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {DataView} head Head of the object.
     * @param {Uint8Array} contour Outer contour.
     * @param {string[]} [facts] Facts in place of those that the head states.
     * @returns {Uint8Array}
     */
    static #object(objectId, record, head, contour, facts = []) {
        const holes = AltiumPcbAsciiRegions.#holes(record)
        head.setUint16(HOLE_COUNT_OFFSET, holes.length, true)
        const layer =
            record.text('V7_LAYER') ||
            record.text('LAYER_V7') ||
            record.text('LAYER')
        const text = AltiumByteText.bytes(
            [
                'V7_LAYER=' + layer,
                ...facts,
                ...record.parts((name) => !OWN_PLACE.test(name))
            ].join('|') + '\0'
        )

        return AltiumPcbBinaryStreams.object(objectId, [
            AltiumPcbBinaryStreams.join([
                Primitive.bytes(head),
                AltiumPcbBinaryStreams.block(text),
                // The reader of regions leaves out one zero byte in front
                // of the contour. Without this byte it would take the first
                // one of a count like 256, and lose all further regions.
                new Uint8Array(objectId === REGION ? 1 : 0),
                contour,
                ...holes.map((hole) => AltiumPcbAsciiRegions.#points(hole))
            ])
        ])
    }

    /**
     * Reads the outer contour without the repeated first vertex at its end.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {{ x: number, y: number, arc: boolean, centerX: number, centerY: number, radius: number, start: number, end: number }[]} Vertices in ten-thousandths of a mil.
     */
    static #contour(record) {
        // The contour of a poured region has no arcs and no units. Its
        // numbers are ten-thousandths of a mil already.
        const poured = !record.has('VX0')
        const vertices = Array.from(
            { length: record.count(poured ? 'MVX' : 'VX') },
            (_, index) => ({
                x: poured
                    ? record.number('MVX' + index)
                    : record.length('VX' + index),
                y: poured
                    ? record.number('MVY' + index)
                    : record.length('VY' + index),
                arc: !poured && record.number('KIND' + index) === 1,
                centerX: record.length('CX' + index),
                centerY: record.length('CY' + index),
                radius: record.length('R' + index),
                start: record.number('SA' + index),
                end: record.number('EA' + index)
            })
        )
        const first = vertices[0]
        const last = vertices.at(-1)
        if (vertices.length > 1 && first.x === last.x && first.y === last.y) {
            vertices.pop()
        }

        return vertices
    }

    /**
     * Reads the holes. Their numbers are ten-thousandths of a mil.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {{ x: number, y: number }[][]}
     */
    static #holes(record) {
        const holes = []
        while (holes.length < MAX_HOLES && record.has(`H${holes.length}VX0`)) {
            const name = `H${holes.length}V`
            holes.push(
                Array.from(
                    { length: record.count(name + 'X') },
                    (_, index) => ({
                        x: record.number(name + 'X' + index),
                        y: record.number(name + 'Y' + index)
                    })
                )
            )
        }

        return holes
    }

    /**
     * Writes a contour with its arcs. The first vertex comes again at the
     * end, but does not count.
     * @param {object[]} vertices Vertices of the contour.
     * @returns {Uint8Array}
     */
    static #shapeContour(vertices) {
        const closed = vertices.length
            ? [...vertices, { ...vertices[0], arc: false }]
            : []
        const view = new DataView(
            new ArrayBuffer(4 + closed.length * SHAPE_VERTEX_SIZE)
        )
        view.setUint32(0, vertices.length, true)
        closed.forEach((vertex, index) => {
            const offset = 4 + index * SHAPE_VERTEX_SIZE
            view.setUint8(offset, vertex.arc ? 1 : 0)
            Primitive.setLengths(view, offset + 1, [
                vertex.x,
                vertex.y,
                vertex.centerX,
                vertex.centerY,
                vertex.radius
            ])
            view.setFloat64(offset + 21, vertex.start, true)
            view.setFloat64(offset + 29, vertex.end, true)
        })

        return Primitive.bytes(view)
    }

    /**
     * Writes a list of points.
     * @param {{ x: number, y: number }[]} points Points in ten-thousandths of a mil.
     * @returns {Uint8Array}
     */
    static #points(points) {
        const view = new DataView(
            new ArrayBuffer(4 + points.length * POINT_SIZE)
        )
        view.setUint32(0, points.length, true)
        points.forEach((point, index) => {
            view.setFloat64(4 + index * POINT_SIZE, point.x, true)
            view.setFloat64(12 + index * POINT_SIZE, point.y, true)
        })

        return Primitive.bytes(view)
    }

    /**
     * Returns the corners of the straight sides that stand in for an arc.
     * The sides touch the arc from outside.
     * @param {{ x: number, y: number, arc: boolean, centerX: number, centerY: number, radius: number, start: number, end: number }} vertex Vertex at which the arc begins.
     * @param {{ x: number, y: number }} next Vertex at which the arc ends.
     * @param {number} resolution Largest distance of a corner from the arc.
     * @returns {{ x: number, y: number }[]}
     */
    static #arcCorners(vertex, next, resolution) {
        if (!vertex.arc || !vertex.radius) return []

        const turn = 2 * Math.PI
        const from = Math.atan2(
            vertex.y - vertex.centerY,
            vertex.x - vertex.centerX
        )
        const to = Math.atan2(next.y - vertex.centerY, next.x - vertex.centerX)
        const start = (vertex.start * Math.PI) / 180
        // The angles are stated against the clock. A contour may follow the
        // arc the other way round and then begins at its last angle.
        const forward =
            Math.cos(from - start) >=
            Math.cos(from - (vertex.end * Math.PI) / 180)
        const sweep = (((forward ? to - from : from - to) % turn) + turn) % turn
        const corners = AltiumPcbAsciiRegions.#cornersPerTurn(
            vertex.radius,
            resolution
        )
        const count = Math.max(1, Math.round((sweep / turn) * corners))
        const step = sweep / count
        const radius = vertex.radius / Math.cos(step / 2)

        return Array.from({ length: count }, (_, index) => {
            const angle = from + (forward ? 1 : -1) * step * (index + 0.5)

            return {
                x: vertex.centerX + radius * Math.cos(angle),
                y: vertex.centerY + radius * Math.sin(angle)
            }
        })
    }

    /**
     * Doubles the corners of a polygon around a circle until it lies close
     * enough to the circle.
     * @param {number} radius Radius of the circle.
     * @param {number} resolution Largest distance of a corner from the circle.
     * @returns {number}
     */
    static #cornersPerTurn(radius, resolution) {
        let corners = MIN_CORNERS
        while (
            corners < MAX_CORNERS &&
            radius * (1 / Math.cos(Math.PI / corners) - 1) > resolution
        ) {
            corners *= 2
        }

        return corners
    }
}

Object.freeze(AltiumPcbAsciiRegions.prototype)
Object.freeze(AltiumPcbAsciiRegions)
