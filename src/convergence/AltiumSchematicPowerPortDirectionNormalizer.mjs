// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'

const { getField, parseNumericField } = ParserUtils
const POWER_PORT = '17'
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
            (text) => String(text?.recordType) === POWER_PORT
        )

        if (!powerPorts.length) return documentModel

        const directions =
            AltiumSchematicPowerPortDirectionNormalizer.#directions(records)
        const turned = new Map()

        for (const powerPort of powerPorts) {
            const direction = directions.get(
                AltiumSchematicPowerPortDirectionNormalizer.#identity(powerPort)
            )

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
     * Reads the direction every power port record stores, under the identity
     * a text row keeps of its record. The orientation is part of it, so
     * records with one identity never disagree.
     * @param {Record<string, any>[]} records Ownership rows.
     * @returns {Map<string, 'right' | 'up' | 'left' | 'down'>} Directions by row identity.
     */
    static #directions(records) {
        const directions = new Map()

        for (const record of records) {
            if (
                AltiumSchematicNativeOwnership.recordType(record) !== POWER_PORT
            ) {
                continue
            }

            const fields = AltiumSchematicRecordFields.view(record.fields)
            const orientation = parseNumericField(fields, 'Orientation')
            // A record leaves out a field whose value is zero.
            const direction = getField(fields, 'Orientation')
                ? DIRECTIONS[orientation]
                : DIRECTIONS[0]

            if (!direction) continue

            directions.set(
                AltiumSchematicPowerPortDirectionNormalizer.#identity({
                    renderOrder: parseNumericField(fields, 'IndexInSheet'),
                    sourceOrientation: orientation,
                    x: parseNumericField(fields, 'Location.X'),
                    y: parseNumericField(fields, 'Location.Y')
                }),
                direction
            )
        }

        return directions
    }

    /**
     * Builds the identity a power port row and its record have in common:
     * what the historical parser copies from the record and never changes.
     * That parser reads the whole units of a coordinate without their
     * decimals, so only the whole units count.
     * @param {{ renderOrder?: number | null, sourceOrientation?: number | null, x?: number | null, y?: number | null }} row Text row or the same facts of a record.
     * @returns {string}
     */
    static #identity(row) {
        return JSON.stringify([
            Number(row.renderOrder ?? 0),
            row.sourceOrientation ?? null,
            Math.trunc(Number(row.x)),
            Math.trunc(Number(row.y))
        ])
    }
}

Object.freeze(AltiumSchematicPowerPortDirectionNormalizer.prototype)
Object.freeze(AltiumSchematicPowerPortDirectionNormalizer)
