// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { zlibSync } from 'fflate'
import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumLibraryLayers } from './AltiumLibraryLayers.mjs'
import { AltiumLibraryNames } from './AltiumLibraryNames.mjs'
import { AltiumLibraryText } from './AltiumLibraryText.mjs'

/** Number of a 3D body among the primitives of a footprint. */
const BODY = 12

/** Mechanical layer 13, which Altium Designer uses for 3D bodies. */
const BODY_LAYER = 69

/** Steps in one mil of the height of a model. */
const STEPS_PER_MIL = 10000

/** Half side of the outline around a footprint without any drawing, in mil. */
const SMALLEST_OUTLINE = 10

/**
 * @typedef {object} FootprintModel
 * @property {string} id Identifier that joins the model and its body.
 * @property {string} name File name of the model.
 * @property {number} checksum Checksum of the model.
 * @property {Uint8Array} bytes Content of the STEP file.
 * @property {{ x: number, y: number, z: number }} offset Place in mil.
 * @property {{ x: number, y: number, z: number }} rotation Degrees.
 */

/**
 * Builds the streams and the records of the 3D models of footprints.
 */
export class AltiumFootprintModels {
    /**
     * Collects the models that a footprint library can embed. Those are STEP
     * files. Altium Designer cannot read VRML.
     * @param {object} bundle Normalized component bundle.
     * @returns {FootprintModel[]}
     */
    static collect({ models, footprint }) {
        return models
            .filter(
                (model) =>
                    /^(?:step|stp)$/u.test(model.format) && model.bytes.length
            )
            .map((model) => ({
                ...AltiumFootprintModels.#file(model),
                offset: AltiumFootprintModels.#offset(model),
                rotation: AltiumFootprintModels.#rotation(
                    model,
                    footprint.component
                )
            }))
    }

    /**
     * Returns the number of the layer with the 3D bodies.
     * @returns {number}
     */
    static get layer() {
        return BODY_LAYER
    }

    /**
     * Returns the streams of all models of a library. A file that several
     * bodies show is embedded once.
     * @param {FootprintModel[]} bodies Models in their order.
     * @returns {[string, Uint8Array][]}
     */
    static streams(bodies) {
        const files = new Map()
        for (const model of bodies) {
            if (!files.has(model.id)) files.set(model.id, model)
        }
        const models = [...files.values()]
        const data = new AltiumByteWriter()
        for (const model of models) {
            // Without a bar before the first field, unlike other records.
            const fields = AltiumLibraryText.record({
                EMBED: 'TRUE',
                MODELSOURCE: 'Undefined',
                ID: model.id,
                ROTX: model.rotation.x.toFixed(3),
                ROTY: model.rotation.y.toFixed(3),
                ROTZ: model.rotation.z.toFixed(3),
                DZ: Math.round(model.offset.z * STEPS_PER_MIL),
                CHECKSUM: model.checksum,
                NAME: model.name
            }).subarray(1)
            data.block(new AltiumByteWriter().bytes(fields).u8(0).toBytes())
        }
        return [
            [
                'Library/Models/Header',
                new AltiumByteWriter().i32(models.length).toBytes()
            ],
            ['Library/Models/Data', data.toBytes()],
            ...models.map((model, index) => [
                'Library/Models/' + index,
                zlibSync(model.bytes)
            ])
        ]
    }

    /**
     * Builds the record of the 3D body that shows a model.
     * @param {FootprintModel} model Model of the footprint.
     * @param {{ left: number, bottom: number, right: number, top: number } | null} box Outline of the footprint in mil.
     * @returns {Uint8Array}
     */
    static body(model, box) {
        const mil = AltiumFootprintModels.#mil
        const parameters = AltiumLibraryText.record({
            V7_LAYER: AltiumLibraryLayers.mechanicalName(BODY_LAYER),
            NAME: ' ',
            KIND: 0,
            SUBPOLYINDEX: -1,
            UNIONINDEX: 0,
            ARCRESOLUTION: '0.5mil',
            ISSHAPEBASED: 'FALSE',
            CAVITYHEIGHT: '0mil',
            STANDOFFHEIGHT: '0mil',
            OVERALLHEIGHT: '0mil',
            BODYPROJECTION: 0,
            BODYCOLOR3D: 0x808080,
            BODYOPACITY3D: '1.000',
            MODELID: model.id,
            'MODEL.CHECKSUM': model.checksum,
            'MODEL.EMBED': 'TRUE',
            'MODEL.NAME': model.name,
            'MODEL.2D.X': mil(model.offset.x),
            'MODEL.2D.Y': mil(model.offset.y),
            'MODEL.2D.ROTATION': '0.000',
            'MODEL.3D.ROTX': model.rotation.x.toFixed(3),
            'MODEL.3D.ROTY': model.rotation.y.toFixed(3),
            'MODEL.3D.ROTZ': model.rotation.z.toFixed(3),
            'MODEL.3D.DZ': mil(model.offset.z),
            'MODEL.MODELTYPE': 1,
            'MODEL.MODELSOURCE': 'Undefined'
        }).subarray(1)
        const { left, bottom, right, top } = box || {
            left: -SMALLEST_OUTLINE,
            bottom: -SMALLEST_OUTLINE,
            right: SMALLEST_OUTLINE,
            top: SMALLEST_OUTLINE
        }
        const corners = [
            [left, bottom],
            [right, bottom],
            [right, top],
            [left, top]
        ]
        const content = new AltiumByteWriter()
            .u8(BODY_LAYER, 0x0c, 0)
            .fill(10, 0xff)
            .fill(5)
            .block(new AltiumByteWriter().bytes(parameters).u8(0).toBytes())
            .u32(corners.length)
        for (const corner of corners) {
            for (const value of corner) {
                content.f64(Math.round(value * STEPS_PER_MIL))
            }
        }
        return new AltiumByteWriter()
            .u8(BODY)
            .block(content.toBytes())
            .toBytes()
    }

    /**
     * Describes the file of a model. Equal files get the same identifier.
     * @param {object} model Normalized model.
     * @returns {{ id: string, name: string, checksum: number, bytes: Uint8Array }}
     */
    static #file({ name: path, bytes }) {
        const name = String(path).split(/[/\\]/u).at(-1)
        const checksum = AltiumFootprintModels.checksum(bytes)
        return {
            id: AltiumLibraryNames.guid(
                [name, bytes.length, checksum].join('/')
            ),
            name,
            checksum,
            bytes
        }
    }

    /**
     * Computes the checksum that Altium Designer compares: the sum of all bytes,
     * each times its place, where the first byte counts once.
     * @param {Uint8Array} bytes Content of the STEP file.
     * @returns {number} Signed number of 32 bits.
     */
    static checksum(bytes) {
        let sum = bytes[0] || 0
        for (let index = 1; index < bytes.length; index += 1) {
            sum = (sum + Math.imul(index, bytes[index])) | 0
        }
        return sum
    }

    /**
     * Reads the place of a model in mil.
     * @param {object} model Normalized model.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #offset(model) {
        const transform = AltiumFootprintModels.#transform(model)
        const stated = transform.offsetMil || {}
        return {
            x: AltiumFootprintModels.#number(stated.x ?? transform.dxMil),
            y: AltiumFootprintModels.#number(stated.y ?? transform.dyMil),
            z: AltiumFootprintModels.#number(stated.z ?? transform.dzMil)
        }
    }

    /**
     * Reads the rotation of a model, counter-clockwise around `x`, then `y`,
     * then `z`. Generated models have their height in `y` and lie as the part
     * does on its board, so they are put upright and turned back.
     * @param {object} model Normalized model.
     * @param {object} component Placed component of the footprint.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotation(model, component) {
        const stated = AltiumFootprintModels.#transform(model).rotationDeg || {}
        const isGenerated =
            model.generated === true || model.raw?.generated === true
        const turn = isGenerated
            ? {
                  x: 90,
                  z: -AltiumFootprintModels.#number(component?.rotation)
              }
            : { x: 0, z: 0 }
        const angle = (value, extra = 0) =>
            (((AltiumFootprintModels.#number(value) + extra) % 360) + 360) % 360
        return {
            x: angle(stated.x, turn.x),
            y: angle(stated.y),
            z: angle(stated.z, turn.z)
        }
    }

    /**
     * Returns the placement of a model.
     * @param {object} model Normalized model.
     * @returns {object}
     */
    static #transform(model) {
        return model.transform || model.raw?.modelTransform || {}
    }

    /**
     * Writes a length in mil.
     * @param {number} value Length in mil.
     * @returns {string}
     */
    static #mil(value) {
        return Number(value.toFixed(4)) + 'mil'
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

Object.freeze(AltiumFootprintModels.prototype)
Object.freeze(AltiumFootprintModels)
