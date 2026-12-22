// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbModelFiles } from './AltiumPcbModelFiles.mjs'

const STEP_NAME = /\.(?:step|stp)$/iu

/**
 * Projects the 3D models that a board file carries for its parts. The rows
 * name the model and tell how it lies in its footprint; the file itself stays
 * in the native document, where `AltiumPcbModelFiles` finds it. Extruded bodies
 * have no file and get no row.
 */
export class AltiumPcbModelProjection {
    /**
     * Builds one row for every placed model of a part.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     * @param {number} thickness Thickness of the board in millimeters.
     * @returns {object[]}
     */
    static rows(pcb, idScope, parts, thickness) {
        const names = AltiumPcbModelFiles.names(
            Primitives.array(pcb.embeddedModels)
        )

        return Primitives.array(pcb.componentBodies).flatMap((body, index) => {
            const part = parts.get(String(body.componentIndex))
            if (!body.embedded || !part) return []

            const key = AltiumPcbModelFiles.key(body.modelId, body.checksum)
            const name =
                names.get(key) || AltiumPcbModelFiles.fileName(body.name)
            if (!name) return []

            return [
                {
                    type: 'cad_component',
                    cad_component_id: Primitives.id(idScope, [
                        'cad_component',
                        index
                    ]),
                    pcb_component_id: part.pcbComponentId,
                    source_component_id: part.sourceComponentId,
                    ...AltiumPcbModelProjection.#place(
                        body,
                        part.component,
                        thickness
                    ),
                    ...AltiumPcbModelProjection.#file(name)
                }
            ]
        })
    }

    /**
     * Names the file of a model.
     * @param {string} name File name.
     * @returns {object} Model fields of a row.
     */
    static #file(name) {
        const isStep = STEP_NAME.test(name)

        return {
            ...(isStep ? { model_step_url: name } : {}),
            model_asset: {
                project_relative_path: name,
                url: name,
                mimetype: isStep ? 'model/step' : 'application/octet-stream'
            }
        }
    }

    /**
     * Tells where a model lies: the part on the board, and the model in the
     * footprint. The latter follows KiCad, whose footprints are seen from
     * their own side with `y` pointing up and count angles clockwise. The rows
     * of the KiCad toolkit state models in the same way.
     * @param {Record<string, any>} body Native body.
     * @param {Record<string, any>} component Native part.
     * @param {number} thickness Thickness of the board in millimeters.
     * @returns {object} Placement fields of a row.
     */
    static #place(body, component, thickness) {
        const layer = Primitives.side(component.layer)
        const side = layer === 'bottom' ? -1 : 1
        const turn = Primitives.number(component.rotation, 0)
        const angle = (turn * Math.PI) / 180
        const right =
            Primitives.number(body.positionMil?.x, 0) -
            Primitives.number(component.x, 0)
        const up =
            Primitives.number(component.y, 0) -
            Primitives.number(body.positionMil?.y, 0)
        const own = (axis) =>
            Primitives.number(body.modelRotationDeg?.[axis], 0)

        return {
            layer,
            position: {
                ...Primitives.milPoint(component.x, component.y),
                z: Primitives.round((side * thickness) / 2)
            },
            rotation: { x: 0, y: 0, z: turn },
            model_offset: {
                x: Primitives.milNumber(
                    right * Math.cos(angle) - up * Math.sin(angle),
                    0
                ),
                y: Primitives.milNumber(
                    side * (right * Math.sin(angle) + up * Math.cos(angle)),
                    0
                ),
                z: Primitives.milNumber(body.dzMil, 0)
            },
            model_rotation: {
                x: AltiumPcbModelProjection.#angle(-own('x')),
                y: AltiumPcbModelProjection.#angle(-own('y')),
                z: AltiumPcbModelProjection.#angle(
                    own('z') -
                        Primitives.number(body.rotationDeg, 0) -
                        side * turn
                )
            },
            model_scale: { x: 1, y: 1, z: 1 },
            model_unit_to_mm_scale_factor: 1
        }
    }

    /**
     * Brings an angle between minus and plus half a turn.
     * @param {number} value Angle in degrees.
     * @returns {number}
     */
    static #angle(value) {
        const angle = Primitives.round(((value % 360) + 360) % 360)

        return angle > 180 ? Primitives.round(angle - 360) : angle
    }
}

Object.freeze(AltiumPcbModelProjection.prototype)
Object.freeze(AltiumPcbModelProjection)
