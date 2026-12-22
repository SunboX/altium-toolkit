// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const VRML_UNIT_MIL = 100

/**
 * States the unit of VRML models that lie beside an Altium board. Altium
 * Designer reads no VRML files, so they come from part libraries, which count
 * them in tenths of an inch. The scene takes their plain numbers as mils.
 */
export class AltiumScene3dVrmlUnits {
    /**
     * Scales every companion VRML model of one scene to mils.
     * @param {object} scene Scene description.
     * @returns {object}
     */
    static apply(scene) {
        const scaled = {}
        for (const key of ['components', 'externalPlacements']) {
            const rows = Array.isArray(scene?.[key]) ? scene[key] : []
            if (rows.some((row) => AltiumScene3dVrmlUnits.#isCompanion(row))) {
                scaled[key] = rows.map((row) =>
                    AltiumScene3dVrmlUnits.#isCompanion(row)
                        ? AltiumScene3dVrmlUnits.#scaled(row)
                        : row
                )
            }
        }
        // Scenes without such models stay the object they were.
        return Object.keys(scaled).length ? { ...scene, ...scaled } : scene
    }

    /**
     * Checks whether a scene row shows a VRML file of the session.
     * @param {object} row Scene component or external placement.
     * @returns {boolean}
     */
    static #isCompanion(row) {
        const model = row?.externalModel
        return (
            model?.origin === 'session' &&
            ['wrl', 'vrml'].includes(String(model.format || '').toLowerCase())
        )
    }

    /**
     * Adds the unit to the scale of one scene row.
     * @param {object} row Scene component or external placement.
     * @returns {object}
     */
    static #scaled(row) {
        const scale = row.modelTransform?.scale
        return {
            ...row,
            modelTransform: {
                ...row.modelTransform,
                scale: {
                    x: Number(scale?.x ?? 1) * VRML_UNIT_MIL,
                    y: Number(scale?.y ?? 1) * VRML_UNIT_MIL,
                    z: Number(scale?.z ?? 1) * VRML_UNIT_MIL
                }
            }
        }
    }
}

Object.freeze(AltiumScene3dVrmlUnits.prototype)
Object.freeze(AltiumScene3dVrmlUnits)
