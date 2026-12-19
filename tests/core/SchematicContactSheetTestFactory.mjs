// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { Parser } from '../../src/convergence/Parser.mjs'
import { AltiumParser } from '../../src/core/altium/AltiumParser.mjs'
import { SchematicNativeStreamTestFactory } from './SchematicNativeStreamTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
// Rotation a pin record stores for the direction its electrical end points
// to, and the way from that end back to the location of the record.
const PIN_SIDES = Object.freeze({
    right: { rotation: 0, dx: -1, dy: 0 },
    top: { rotation: 1, dx: 0, dy: -1 },
    left: { rotation: 2, dx: 1, dy: 0 },
    bottom: { rotation: 3, dx: 0, dy: 1 }
})

/**
 * Builds fake schematic sheets out of single connection objects, placed by
 * the point at which each of them connects.
 */
export class SchematicContactSheetTestFactory {
    /** @type {string[]} */
    #records = [Streams.sheetRecord]

    /**
     * Writes one number as a native field: the whole units in the field and
     * the hundred-thousandths in its fraction companion.
     * @param {string} name Field name.
     * @param {number} value Number with at most five decimals.
     * @returns {string} Record text of the fields.
     */
    static #field(name, value) {
        const count = Math.round(value * 100000)
        const whole = Math.trunc(count / 100000)
        const fraction = count % 100000

        return (
            `|${name}=${whole}` + (fraction ? `|${name}_Frac=${fraction}` : '')
        )
    }

    /**
     * Writes the location fields of one record.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {string}
     */
    static #location(x, y) {
        return (
            SchematicContactSheetTestFactory.#field('Location.X', x) +
            SchematicContactSheetTestFactory.#field('Location.Y', y)
        )
    }

    /**
     * Adds one part with a designator and pins. A pin is given by the point
     * of its electrical end and the side that end points to.
     * @param {string} label Fake designator text.
     * @param {{ number: string, name: string, at: [number, number], towards?: 'left' | 'right' | 'top' | 'bottom', length?: number }[]} pins Pins of the part.
     * @returns {this}
     */
    part(label, pins) {
        const objectNumber = this.#records.length
        const [x, y] = pins[0].at

        this.#records.push(
            `|RECORD=1|LibReference=BOX_${label}|PartCount=2` +
                '|DisplayModeCount=1|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x, y) +
                `|CurrentPartId=1|UniqueID=UID${label}`,
            ...pins.map((pin) => {
                const side = PIN_SIDES[pin.towards || 'right']
                const length = pin.length || 20

                return (
                    `|RECORD=2|OwnerIndex=${objectNumber}|OwnerPartId=1` +
                    `|PinConglomerate=${56 + side.rotation}` +
                    `|PinLength=${length}` +
                    SchematicContactSheetTestFactory.#location(
                        pin.at[0] + side.dx * length,
                        pin.at[1] + side.dy * length
                    ) +
                    `|Name=${pin.name}|Designator=${pin.number}`
                )
            }),
            `|RECORD=34|OwnerIndex=${objectNumber}|IndexInSheet=-1` +
                '|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x, y + 30) +
                `|Color=8388608|FontID=1|Text=${label}|Name=Designator`
        )

        return this
    }

    /**
     * Adds one part whose pins point to the right and end at the given
     * points.
     * @param {string} label Fake designator text.
     * @param {...[number, number]} ends Electrical ends, for pins numbered from one.
     * @returns {this}
     */
    pins(label, ...ends) {
        return this.part(
            label,
            ends.map((at, index) => ({
                number: String(index + 1),
                name: 'SIG_' + (index + 1),
                at
            }))
        )
    }

    /**
     * Adds one power port.
     * @param {string} name Net name of the port.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {this}
     */
    powerPort(name, x, y) {
        return this.#add(
            '|RECORD=17|OwnerPartId=-1|Style=2|ShowNetName=T' +
                SchematicContactSheetTestFactory.#location(x, y) +
                `|Orientation=1|Color=128|FontID=1|Text=${name}`
        )
    }

    /**
     * Adds one off-sheet connector.
     * @param {string} name Net name of the connector.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {this}
     */
    offSheetConnector(name, x, y) {
        return this.#add(
            '|RECORD=17|OwnerPartId=-1|Style=2|IsCrossSheetConnector=T' +
                '|ShowNetName=T' +
                SchematicContactSheetTestFactory.#location(x, y) +
                `|Orientation=1|Color=128|FontID=1|Text=${name}`
        )
    }

    /**
     * Adds one net label.
     * @param {string} name Net name of the label.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {this}
     */
    netLabel(name, x, y) {
        return this.#add(
            '|RECORD=25|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x, y) +
                `|Color=128|FontID=1|Text=${name}`
        )
    }

    /**
     * Adds one port that runs 40 units from its location, to the right or
     * upwards.
     * @param {string} name Port name.
     * @param {number} x Horizontal position of the first end.
     * @param {number} y Vertical position of the first end.
     * @param {{ vertical?: boolean, alignment?: number }} [options] Whether the port stands upright, and the text alignment that turns its arrow.
     * @returns {this}
     */
    port(name, x, y, options = {}) {
        return this.#add(
            `|RECORD=18|OwnerPartId=-1|Style=${options.vertical ? 4 : 3}` +
                `|Alignment=${options.alignment || 1}|Width=40` +
                SchematicContactSheetTestFactory.#location(x, y) +
                '|Color=128|AreaColor=8454143|TextColor=128' +
                `|Name=${name}|Height=10`
        )
    }

    /**
     * Adds one wire.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {this}
     */
    wire(x1, y1, x2, y2) {
        return this.#add(
            SchematicContactSheetTestFactory.#line(27, x1, y1, x2, y2)
        )
    }

    /**
     * Adds one line that is drawn on the sheet and connects nothing.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {this}
     */
    drawnLine(x1, y1, x2, y2) {
        return this.#add(
            SchematicContactSheetTestFactory.#line(6, x1, y1, x2, y2)
        )
    }

    /**
     * Adds one bus.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {this}
     */
    bus(x1, y1, x2, y2) {
        return this.#add(
            SchematicContactSheetTestFactory.#line(26, x1, y1, x2, y2)
        )
    }

    /**
     * Adds one bus entry.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {this}
     */
    busEntry(x1, y1, x2, y2) {
        return this.#add(
            '|RECORD=37|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x1, y1) +
                SchematicContactSheetTestFactory.#field('Corner.X', x2) +
                SchematicContactSheetTestFactory.#field('Corner.Y', y2) +
                '|Color=128|LineWidth=1'
        )
    }

    /**
     * Adds one junction.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {this}
     */
    junction(x, y) {
        return this.#add(
            '|RECORD=29|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x, y) +
                '|Color=128'
        )
    }

    /**
     * Adds one marker that tells the rule check to skip a point.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {this}
     */
    checkMarker(x, y) {
        return this.#add(
            '|RECORD=22|OwnerPartId=-1' +
                SchematicContactSheetTestFactory.#location(x, y) +
                '|Color=128'
        )
    }

    /**
     * Adds one sheet symbol of 80 by 60 units with entries on its right or
     * left edge. An entry sits ten units below the top of the symbol for
     * every step.
     * @param {number} x Left edge.
     * @param {number} y Top edge.
     * @param {{ name: string, step: number, side?: 'left' | 'right' }[]} entries Entries of the symbol.
     * @returns {this}
     */
    sheetSymbol(x, y, entries) {
        const objectNumber = this.#records.length

        this.#records.push(
            `|RECORD=15|IndexInSheet=${objectNumber}|OwnerPartId=-1` +
                SchematicContactSheetTestFactory.#location(x, y) +
                '|XSize=80|YSize=60|Color=128|AreaColor=8454016|IsSolid=T' +
                `|UniqueID=BOX${objectNumber}|SymbolType=Normal`,
            ...entries.map(
                (entry) =>
                    `|RECORD=16|OwnerIndex=${objectNumber}|OwnerPartId=-1` +
                    `|Side=${entry.side === 'left' ? 0 : 1}` +
                    `|DistanceFromTop=${entry.step}|Color=128` +
                    '|AreaColor=8454143|TextColor=128|TextFontID=1' +
                    `|TextStyle=Full|Name=${entry.name}|IOType=1` +
                    '|ArrowKind=Block & Triangle'
            )
        )

        return this
    }

    /**
     * Encodes the sheet as a native schematic container.
     * @returns {ArrayBuffer}
     */
    bytes() {
        return Streams.document({
            FileHeader: [Streams.streamHeader, ...this.#records]
        })
    }

    /**
     * Parses the sheet through the canonical parser.
     * @returns {Record<string, any>} Canonical document with its native model.
     */
    parse() {
        return Parser.parse(
            { fileName: 'contact-sheet.SchDoc', data: this.bytes() },
            { extensions: ['altium.native-model'] }
        )
    }

    /**
     * Parses the sheet and returns its native schematic model.
     * @returns {Record<string, any>}
     */
    schematic() {
        return this.parse().extensions.altium.native.schematic
    }

    /**
     * Parses the sheet with the preserved historical parser alone.
     * @returns {Record<string, any>} Native document before the stages of the canonical parser.
     */
    historicalDocument() {
        return AltiumParser.parseArrayBuffer(
            'contact-sheet.SchDoc',
            this.bytes()
        )
    }

    /**
     * Appends one record to the sheet.
     * @param {string} record Record text.
     * @returns {this}
     */
    #add(record) {
        this.#records.push(record)

        return this
    }

    /**
     * Writes one line record of two points.
     * @param {number} recordType Record type of the line.
     * @param {number} x1 Start x.
     * @param {number} y1 Start y.
     * @param {number} x2 End x.
     * @param {number} y2 End y.
     * @returns {string}
     */
    static #line(recordType, x1, y1, x2, y2) {
        return (
            `|RECORD=${recordType}|OwnerPartId=-1|LineWidth=1|Color=8388608` +
            '|LocationCount=2' +
            SchematicContactSheetTestFactory.#field('X1', x1) +
            SchematicContactSheetTestFactory.#field('Y1', y1) +
            SchematicContactSheetTestFactory.#field('X2', x2) +
            SchematicContactSheetTestFactory.#field('Y2', y2)
        )
    }
}
