// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicPowerPortRecords } from './AltiumSchematicPowerPortRecords.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'

const { getField, parseNumericField } = ParserUtils
// The stored orientation counts quarter turns against the clock, starting
// with a symbol that points to the right.
const DIRECTIONS = Object.freeze(['right', 'up', 'left', 'down'])

/**
 * Points power ports the way their record stores. The preserved historical
 * parser reads the orientation differently for different symbol styles and
 * gives no direction when a record leaves the field out, and the historical
 * renderer then guesses one from the wires and pins around the symbol. The
 * native editor draws every style in its stored orientation, whatever lies
 * around it.
 */
export class AltiumSchematicPowerPortDirectionNormalizer {
    /**
     * Returns a structurally shared document view whose power ports point the
     * way the native editor draws them. A power port whose record the model
     * does not carry keeps its direction.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const records = schematic?.ownership?.records

        if (!Array.isArray(schematic?.texts) || !Array.isArray(records)) {
            return documentModel
        }

        const powerPorts = schematic.texts.filter(
            AltiumSchematicPowerPortRecords.isPowerPort
        )

        if (!powerPorts.length) return documentModel

        const stored = new AltiumSchematicPowerPortRecords(records)
        const turned = new Map()

        for (const powerPort of powerPorts) {
            // The orientation is part of what a row and its record have in
            // common, so the records of one row never disagree.
            const direction = stored
                .of(powerPort)
                .map(AltiumSchematicPowerPortDirectionNormalizer.#direction)
                .find(Boolean)

            if (direction && direction !== powerPort.powerPortDirection) {
                turned.set(powerPort, {
                    ...powerPort,
                    powerPortDirection: direction
                })
            }
        }

        if (!turned.size) return documentModel

        return {
            ...documentModel,
            schematic: AltiumSchematicTextPlacementNormalizer.withTexts(
                schematic,
                turned
            )
        }
    }

    /**
     * Reads the direction one power port record stores. A record leaves out
     * a field whose value is zero.
     * @param {Record<string, string | string[]>} fields Record fields.
     * @returns {'right' | 'up' | 'left' | 'down' | undefined} Direction, or undefined for an orientation that names no quarter turn.
     */
    static #direction(fields) {
        return getField(fields, 'Orientation')
            ? DIRECTIONS[parseNumericField(fields, 'Orientation')]
            : DIRECTIONS[0]
    }
}

Object.freeze(AltiumSchematicPowerPortDirectionNormalizer.prototype)
Object.freeze(AltiumSchematicPowerPortDirectionNormalizer)
