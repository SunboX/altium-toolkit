// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerIdCodec } from '../core/altium/PcbLayerIdCodec.mjs'
import { AltiumPcbLayerNumbers } from './AltiumPcbLayerNumbers.mjs'

const SAVED_MECHANICAL_LAYER = 0x01020000
const LAYER_FIELDS = ['LAYER_V8', 'LAYER_V7', 'V7_LAYER', 'LAYER']
const FLAGS = [
    ['SELECTION', 0x0001],
    ['POLYGONOUTLINE', 0x0002],
    ['USERROUTED', 0x0008],
    ['TENTINGTOP', 0x0020],
    ['TENTINGBOTTOM', 0x0040],
    ['KEEPOUT', 0x0200]
]
const UNLOCKED = 0x0004

/**
 * Writes the head that all drawn objects of a board share: layer, flags,
 * and the links to net, polygon, and part.
 */
export class AltiumPcbAsciiPrimitive {
    /**
     * Creates the block of an object with its head.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {{ components: Map<number, number>, nets: Map<number, number>, polygons: Map<number, number> }} places Places of the linked objects by their numbers.
     * @param {number} size Number of bytes of the block.
     * @param {number} [layer] Layer of a record without a layer.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} [owner] Record that states the part and the net.
     * @returns {DataView} Block filled with zeros behind the head.
     */
    static create(record, places, size, layer = 0, owner = record) {
        const view = new DataView(new ArrayBuffer(size))
        let flags = record.flag('LOCKED') ? 0 : UNLOCKED
        for (const [name, flag] of FLAGS) {
            if (record.flag(name)) flags |= flag
        }

        view.setUint8(
            0,
            AltiumPcbLayerNumbers.of(record.text('LAYER')) || layer
        )
        view.setUint16(1, flags, true)
        view.setUint16(3, owner.link('NET', places.nets), true)
        view.setUint16(5, record.link('POLYGON', places.polygons), true)
        view.setUint16(7, owner.link('COMPONENT', places.components), true)

        return view
    }

    /**
     * Returns the number under which newer versions save the layer of a
     * record. Only these numbers reach the mechanical layers above 16.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {number} Saved layer number, or zero for an unknown name.
     */
    static savedLayer(record) {
        const name = LAYER_FIELDS.map((field) => record.text(field)).find(
            Boolean
        )
        const layer = AltiumPcbLayerNumbers.of(name)
        if (layer) return PcbLayerIdCodec.v7SaveIdFromLegacyLayerId(layer) ?? 0

        const [family, number] = AltiumPcbLayerNumbers.split(name || '')

        return family === 'MECHANICAL' && number <= 0xffff
            ? SAVED_MECHANICAL_LAYER + number
            : 0
    }

    /**
     * Writes consecutive lengths.
     * @param {DataView} view Block of the object.
     * @param {number} offset Place of the first length.
     * @param {number[]} values Lengths in ten-thousandths of a mil.
     * @returns {void}
     */
    static setLengths(view, offset, values) {
        values.forEach((value, index) =>
            view.setInt32(offset + index * 4, value, true)
        )
    }

    /**
     * Returns the bytes of a block.
     * @param {DataView} view Block of the object.
     * @returns {Uint8Array}
     */
    static bytes(view) {
        return new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    }
}

Object.freeze(AltiumPcbAsciiPrimitive.prototype)
Object.freeze(AltiumPcbAsciiPrimitive)
