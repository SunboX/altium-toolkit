// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumLibraryNames } from './AltiumLibraryNames.mjs'
import { AltiumSymbolPins } from './AltiumSymbolPins.mjs'
import { AltiumSymbolSteps } from './AltiumSymbolSteps.mjs'

/**
 * Colors that Altium Designer gives new symbols, as blue, green and red. Lines,
 * shapes, and texts without a color of their own look like the outline.
 */
const COLORS = Object.freeze({
    outline: 0x000080,
    body: 0xb0ffff,
    text: 0x800000
})

/** Thinnest line in steps for the line widths from the second one on. */
const LINE_WIDTHS = [0.5, 2, 4]

/** Room in steps between the body and the texts of a part. */
const TEXT_ROOM = 10

/**
 * @typedef {object} SymbolLinks
 * @property {string} name Name of the symbol in the library.
 * @property {string} footprint Name of the footprint that belongs to it.
 */

/**
 * Builds the records of a symbol. Places count in steps of 10 mil around the
 * origin of the symbol, with `y` counting up.
 */
export class AltiumSymbolRecords {
    #writer = new AltiumByteWriter()
    #count = 0

    /**
     * Builds the records of one symbol.
     * @param {object} bundle Normalized component bundle.
     * @param {SymbolLinks} links Names in the libraries.
     * @returns {{ data: Uint8Array, fractions: Uint8Array | null, count: number }}
     */
    static build(bundle, links) {
        const records = new AltiumSymbolRecords()
        const { pins, body } = AltiumSymbolPins.arrange(bundle.symbol)
        const drawings = [...body, ...bundle.symbol.primitives]
            .filter(({ role }) => !role)
            .flatMap(
                (primitive) => AltiumSymbolRecords.#drawing(primitive) || []
            )
        records.#component(bundle, links, pins.length)
        drawings.forEach((fields, index) =>
            records.#add({
                RECORD: fields.RECORD,
                IsNotAccesible: true,
                IndexInSheet: index || undefined,
                OwnerPartId: 1,
                ...fields
            })
        )
        pins.forEach((pin) => records.#addPin(AltiumSymbolPins.record(pin)))
        records.#texts(bundle, links, pins)
        records.#footprintLink(links)
        return {
            data: records.#writer.toBytes(),
            fractions: AltiumSymbolPins.fractions(pins),
            count: records.#count
        }
    }

    /**
     * Appends a record of fields.
     * @param {Record<string, unknown>} fields Fields in their order.
     * @returns {number} Number of the record.
     */
    #add(fields) {
        this.#writer.recordBlock(fields)
        this.#count += 1
        return this.#count - 1
    }

    /**
     * Appends the record of a pin. The highest byte of its length marks it as
     * binary.
     * @param {Uint8Array} record Bytes of the pin.
     * @returns {void}
     */
    #addPin(record) {
        this.#writer.u32(record.length + 0x01000000).bytes(record)
        this.#count += 1
    }

    /**
     * Appends the record of the part itself.
     * @param {object} bundle Normalized component bundle.
     * @param {SymbolLinks} links Names in the libraries.
     * @param {number} pinCount Number of pins.
     * @returns {void}
     */
    #component({ metadata }, { name }, pinCount) {
        this.#add({
            RECORD: 1,
            LibReference: name,
            ComponentDescription: metadata.description,
            // Altium Designer counts one part more than a symbol has.
            PartCount: 2,
            DisplayModeCount: 1,
            IndexInSheet: -1,
            OwnerPartId: -1,
            CurrentPartId: 1,
            LibraryPath: '*',
            SourceLibraryName: '*',
            SheetPartFileName: '*',
            TargetFileName: '*',
            UniqueID: AltiumLibraryNames.uniqueId(name),
            AreaColor: COLORS.body,
            Color: COLORS.outline,
            PartIDLocked: false,
            DesignItemId: name,
            AllPinCount: pinCount || undefined
        })
    }

    /**
     * Appends the designator and the comment. They stay where the symbol shows
     * them, or go above and below it.
     * @param {object} bundle Normalized component bundle.
     * @param {SymbolLinks} links Names in the libraries.
     * @param {object[]} pins Pins of the symbol.
     * @returns {void}
     */
    #texts({ symbol, metadata }, { name }, pins) {
        const box = AltiumSymbolRecords.#box(symbol, pins)
        const common = { IndexInSheet: -1, OwnerPartId: -1 }
        const place = (role, fallback) =>
            AltiumSymbolRecords.#textPlace(
                symbol.primitives.find((item) => item.role === role) || fallback
            )
        const prefix = /^[^\d\s?]+/u.exec(String(metadata.designator || ''))
        this.#add({
            RECORD: 34,
            ...common,
            ...place('designator', { x: box.left, y: box.top }),
            Color: COLORS.text,
            FontID: 1,
            Text: (prefix?.[0] || 'U') + '?',
            Name: 'Designator',
            ReadOnlyState: 1,
            UniqueID: AltiumLibraryNames.uniqueId(name + '/designator')
        })
        this.#add({
            RECORD: 41,
            ...common,
            ...place('comment', { x: box.left, y: box.bottom - TEXT_ROOM }),
            Color: COLORS.text,
            FontID: 1,
            Text: metadata.partNumber || name,
            Name: 'Comment',
            UniqueID: AltiumLibraryNames.uniqueId(name + '/comment')
        })
    }

    /**
     * Appends the link to the footprint.
     * @param {SymbolLinks} links Names in the libraries.
     * @returns {void}
     */
    #footprintLink({ name, footprint }) {
        const list = this.#add({ RECORD: 44 })
        if (!footprint) return
        const link = this.#add({
            RECORD: 45,
            OwnerIndex: list,
            IndexInSheet: -1,
            ModelName: footprint,
            ModelType: 'PCBLIB',
            DatafileCount: 1,
            ModelDatafileEntity0: footprint,
            ModelDatafileKind0: 'PCBLib',
            IsCurrent: true,
            UniqueID: AltiumLibraryNames.uniqueId(name + '/footprint')
        })
        this.#add({ RECORD: 46, OwnerIndex: link })
        this.#add({ RECORD: 48, OwnerIndex: link })
    }

    /**
     * Builds the fields of a drawing, or nothing if it has no size.
     * @param {object} primitive Drawing of the symbol.
     * @returns {Record<string, unknown> | null}
     */
    static #drawing(primitive) {
        const type = String(primitive.type || primitive.recordType || '')
            .trim()
            .toLowerCase()
        if (type === 'line' || (!type && 'x1' in primitive)) {
            return AltiumSymbolRecords.#line(primitive)
        }
        if (type === 'polyline' || type === 'polygon') {
            return AltiumSymbolRecords.#polygon(primitive, type)
        }
        if (type === 'arc') return AltiumSymbolRecords.#arc(primitive)
        if (type === 'ellipse' || type === 'circle') {
            return AltiumSymbolRecords.#ellipse(primitive)
        }
        if (type === 'text') return AltiumSymbolRecords.#text(primitive)
        return AltiumSymbolRecords.#rectangle(primitive)
    }

    /**
     * Builds a rectangle. Altium Designer has a kind of its own for those with
     * round corners.
     * @param {object} box Rectangle with its lower left corner.
     * @returns {Record<string, unknown> | null}
     */
    static #rectangle(box) {
        const x = AltiumSymbolRecords.#number(box.x ?? box.x1)
        const y = AltiumSymbolRecords.#number(box.y ?? box.y1)
        const right = AltiumSymbolRecords.#number(
            box.cornerX ?? box.x2 ?? x + AltiumSymbolRecords.#number(box.width)
        )
        const top = AltiumSymbolRecords.#number(
            box.cornerY ?? box.y2 ?? y + AltiumSymbolRecords.#number(box.height)
        )
        if (x === right && y === top) return null
        const radius = Math.min(
            AltiumSymbolRecords.#number(box.cornerRadius),
            Math.abs(right - x) / 2,
            Math.abs(top - y) / 2
        )
        const corners =
            radius > 0
                ? {
                      ...AltiumSymbolRecords.#coordinate(
                          'CornerXRadius',
                          radius
                      ),
                      ...AltiumSymbolRecords.#coordinate(
                          'CornerYRadius',
                          radius
                      )
                  }
                : {}
        return {
            RECORD: radius > 0 ? 10 : 14,
            ...AltiumSymbolRecords.#place(
                'Location',
                Math.min(x, right),
                Math.min(y, top)
            ),
            ...AltiumSymbolRecords.#place(
                'Corner',
                Math.max(x, right),
                Math.max(y, top)
            ),
            ...corners,
            ...AltiumSymbolRecords.#stroke(box.lineWidth, COLORS.outline, box),
            ...AltiumSymbolRecords.#fill(
                box,
                box.filled !== false,
                COLORS.outline
            )
        }
    }

    /**
     * Builds a line.
     * @param {object} line Line with both ends.
     * @returns {Record<string, unknown>}
     */
    static #line(line) {
        return {
            RECORD: 13,
            ...AltiumSymbolRecords.#place('Location', line.x1, line.y1),
            ...AltiumSymbolRecords.#place('Corner', line.x2, line.y2),
            ...AltiumSymbolRecords.#stroke(line.width, COLORS.outline, line)
        }
    }

    /**
     * Builds a line with corners, or an area.
     * @param {object} shape Drawing with its corners.
     * @param {string} type Kind of the drawing.
     * @returns {Record<string, unknown> | null}
     */
    static #polygon(shape, type) {
        const points = Array.isArray(shape.points) ? shape.points : []
        const isArea = type === 'polygon' && points.length > 2
        if (points.length < 2) return null
        return {
            RECORD: isArea ? 7 : 6,
            ...AltiumSymbolRecords.#stroke(shape.width, COLORS.outline, shape),
            ...(isArea
                ? AltiumSymbolRecords.#fill(
                      { fillStyle: 'line', ...shape },
                      shape.filled === true,
                      COLORS.outline
                  )
                : {}),
            LocationCount: points.length,
            ...Object.assign(
                {},
                ...points.map((point, index) => ({
                    ...AltiumSymbolRecords.#coordinate(
                        'X' + (index + 1),
                        point.x
                    ),
                    ...AltiumSymbolRecords.#coordinate(
                        'Y' + (index + 1),
                        point.y
                    )
                }))
            )
        }
    }

    /**
     * Builds an arc that runs counter-clockwise.
     * @param {object} arc Arc with its center.
     * @returns {Record<string, unknown> | null}
     */
    static #arc(arc) {
        if (!(arc.radius > 0)) return null
        return {
            RECORD: 12,
            ...AltiumSymbolRecords.#place('Location', arc.x, arc.y),
            ...AltiumSymbolRecords.#coordinate('Radius', arc.radius),
            ...AltiumSymbolRecords.#stroke(arc.width, COLORS.outline, arc),
            StartAngle: AltiumSymbolRecords.#angle(arc.startAngle ?? 0),
            EndAngle: AltiumSymbolRecords.#angle(arc.endAngle ?? 360)
        }
    }

    /**
     * Builds an ellipse or a circle.
     * @param {object} ellipse Ellipse with its center.
     * @returns {Record<string, unknown> | null}
     */
    static #ellipse(ellipse) {
        const radius = ellipse.radius ?? ellipse.radiusX
        if (!(radius > 0)) return null
        return {
            RECORD: 8,
            ...AltiumSymbolRecords.#place('Location', ellipse.x, ellipse.y),
            ...AltiumSymbolRecords.#coordinate('Radius', radius),
            ...AltiumSymbolRecords.#coordinate(
                'SecondaryRadius',
                ellipse.secondaryRadius ?? ellipse.radiusY ?? radius
            ),
            ...AltiumSymbolRecords.#stroke(
                ellipse.lineWidth ?? ellipse.width,
                COLORS.outline,
                ellipse
            ),
            ...AltiumSymbolRecords.#fill(
                ellipse,
                ellipse.filled === true,
                COLORS.outline
            )
        }
    }

    /**
     * Builds a text.
     * @param {object} text Text with its place.
     * @returns {Record<string, unknown> | null}
     */
    static #text(text) {
        const shown = String(text.text ?? '').trim()
        if (!shown) return null
        return {
            RECORD: 4,
            ...AltiumSymbolRecords.#textPlace(text),
            Color: AltiumSymbolRecords.#color(text.color, COLORS.outline),
            FontID: 1,
            Text: shown
        }
    }

    /**
     * Builds the fields that tell where a text is, and how it lies there.
     * @param {{ x: number, y: number, rotation?: number, anchor?: { x: number, y: number } }} text Text. The anchor counts from its lower left corner, up to 1.
     * @returns {Record<string, unknown>}
     */
    static #textPlace(text) {
        const turns = Math.round(
            AltiumSymbolRecords.#number(text.rotation) / 90
        )
        const { x: right = 0, y: up = 0 } = text.anchor || {}
        return {
            ...AltiumSymbolRecords.#place('Location', text.x, text.y),
            Orientation: ((turns % 4) + 4) % 4 || undefined,
            // Counts the nine places from the lower left to the upper right.
            Justification:
                Math.round(right * 2) + 3 * Math.round(up * 2) || undefined
        }
    }

    /**
     * Builds the fields of a line.
     * @param {unknown} width Width in steps.
     * @param {number} color Color if the drawing states none.
     * @param {object} drawing Drawing with its color.
     * @returns {Record<string, unknown>}
     */
    static #stroke(width, color, drawing) {
        const thin = AltiumSymbolRecords.#number(width)
        return {
            LineWidth:
                width === undefined
                    ? 1
                    : LINE_WIDTHS.filter((limit) => thin > limit).length ||
                      undefined,
            Color: AltiumSymbolRecords.#color(drawing.color, color)
        }
    }

    /**
     * Builds the fields of an area. Without a color of its own it takes the one
     * of its line or of the body, as its `fillStyle` tells.
     * @param {object} drawing Drawing with its colors.
     * @param {boolean} isSolid Whether the drawing hides what is below it.
     * @param {number} lineColor Color of the line if the drawing states none.
     * @returns {Record<string, unknown>}
     */
    static #fill(drawing, isSolid, lineColor) {
        return {
            AreaColor: AltiumSymbolRecords.#color(
                drawing.fillColor,
                drawing.fillStyle === 'line'
                    ? AltiumSymbolRecords.#color(drawing.color, lineColor)
                    : COLORS.body
            ),
            IsSolid: isSolid || undefined
        }
    }

    /**
     * Reads a color, stated as a number of Altium Designer or as `#rrggbb`.
     * @param {unknown} color Stated color.
     * @param {number} fallback Color if none is stated.
     * @returns {number}
     */
    static #color(color, fallback) {
        const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/iu.exec(
            String(color ?? '')
        )
        if (hex) return parseInt(hex[3] + hex[2] + hex[1], 16)
        return Number.isInteger(color) && color >= 0 ? color : fallback
    }

    /**
     * Builds the fields of a place.
     * @param {string} field Name of the place.
     * @param {unknown} x Steps to the right.
     * @param {unknown} y Steps up.
     * @returns {Record<string, number>}
     */
    static #place(field, x, y) {
        return {
            ...AltiumSymbolRecords.#coordinate(field + '.X', x),
            ...AltiumSymbolRecords.#coordinate(field + '.Y', y)
        }
    }

    /**
     * Splits a number of steps into whole steps and the rest.
     * @param {string} field Name of the field.
     * @param {unknown} value Steps.
     * @returns {Record<string, number>}
     */
    static #coordinate(field, value) {
        const { whole, rest } = AltiumSymbolSteps.split(value)
        return {
            ...(whole ? { [field]: whole } : {}),
            ...(rest ? { [field + '_Frac']: rest } : {})
        }
    }

    /**
     * Writes an angle with three places, as Altium Designer does.
     * @param {unknown} value Degrees.
     * @returns {string | undefined}
     */
    static #angle(value) {
        const angle = AltiumSymbolRecords.#number(value)
        return angle ? angle.toFixed(3) : undefined
    }

    /**
     * Finds the box around the drawings and the pins.
     * @param {object} symbol Symbol of the part.
     * @param {object[]} pins Pins of the symbol.
     * @returns {{ left: number, top: number, bottom: number }}
     */
    static #box(symbol, pins) {
        const xs = []
        const ys = []
        const add = (x, y) => {
            if (Number.isFinite(x) && Number.isFinite(y)) {
                xs.push(x)
                ys.push(y)
            }
        }
        const drawn = symbol.primitives.filter(({ role }) => !role)
        for (const item of [...drawn, ...pins]) {
            const reach = Number(item.radius) || 0
            add(item.x - reach, item.y - reach)
            add(
                item.x + (reach || Number(item.width) || 0),
                item.y + (reach || Number(item.height) || 0)
            )
            add(item.x1, item.y1)
            add(item.x2, item.y2)
            for (const point of item.points || []) add(point.x, point.y)
        }
        if (!xs.length) return { left: 0, top: 0, bottom: 0 }
        return {
            left: Math.min(...xs),
            top: Math.max(...ys),
            bottom: Math.min(...ys)
        }
    }

    /**
     * Reads a number.
     * @param {unknown} value Candidate.
     * @returns {number}
     */
    static #number(value) {
        const number = Number(value)
        return Number.isFinite(number) ? number : 0
    }
}

Object.freeze(AltiumSymbolRecords.prototype)
Object.freeze(AltiumSymbolRecords)
