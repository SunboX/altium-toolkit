// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumSchematicPinConnectivity } from '../core/circuit-json/AltiumSchematicPinConnectivity.mjs'
import { CircuitJsonSchematicGraphicBuilder } from '../core/circuit-json/CircuitJsonSchematicGraphicBuilder.mjs'
import { AltiumPcbPadProjection } from './AltiumPcbPadProjection.mjs'
import { AltiumPcbRoutingProjection } from './AltiumPcbRoutingProjection.mjs'
import { AltiumSchematicCoordinateProjection } from './AltiumSchematicCoordinateProjection.mjs'
import { AltiumSchematicNetIdentity } from './AltiumSchematicNetIdentity.mjs'
import { AltiumSchematicPartIdentity } from './AltiumSchematicPartIdentity.mjs'
import { AltiumSchematicSheetSymbolLabelProjection } from './AltiumSchematicSheetSymbolLabelProjection.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const LEGACY_SCHEMATIC_DRAWING_TYPES = new Set([
    'schematic_line',
    'schematic_net_label',
    'schematic_text',
    'schematic_trace'
])

/**
 * Enriches the frozen native adapter output at the common API boundary.
 */
export class AltiumCircuitJsonProjection {
    /**
     * Replaces the legacy minimal drawing subset with the rich common model.
     * @param {object[]} adapted Historical adapter output.
     * @param {Record<string, any>} native Native renderer model.
     * @returns {object[]} Canonical CircuitJSON rows.
     */
    static project(adapted, native) {
        if (native?.pcb) {
            adapted = AltiumPcbPadProjection.project(
                AltiumPcbRoutingProjection.project(adapted, native),
                native
            )
        }
        const nativeSchematic = native?.schematic
        if (!nativeSchematic) {
            return AltiumCircuitJsonProjection.#projectPcbSmtPadShapes(
                adapted,
                native?.pcb
            )
        }
        const schematic =
            AltiumCircuitJsonProjection.#schematicWithSourceTypes(
                nativeSchematic
            )
        const elementsWithProjectedPadShapes =
            AltiumCircuitJsonProjection.#projectPcbSmtPadShapes(
                adapted,
                native?.pcb
            )

        const sourceFormat = Primitives.sourceFormat(native)
        const idScope = Primitives.idScope(native, sourceFormat)
        const partIdentity = new AltiumSchematicPartIdentity(
            elementsWithProjectedPadShapes,
            schematic,
            idScope
        )
        const netIdentity = new AltiumSchematicNetIdentity(schematic, idScope)
        const legacySchematicSourceTraceIds = new Set(
            elementsWithProjectedPadShapes
                .filter((element) => element?.type === 'schematic_trace')
                .map((element) => String(element.source_trace_id || ''))
                .filter(Boolean)
        )
        const protectedPcbSourceTraceIds = new Set(
            elementsWithProjectedPadShapes
                .filter((element) => element?.type === 'pcb_trace')
                .map((element) => String(element.source_trace_id || ''))
                .filter(Boolean)
        )
        const adaptedRows = AltiumCircuitJsonProjection.#placedParts(
            elementsWithProjectedPadShapes.filter((element) =>
                AltiumCircuitJsonProjection.#preservesAdaptedElement(
                    element,
                    legacySchematicSourceTraceIds,
                    protectedPcbSourceTraceIds
                )
            ),
            schematic
        )
        const model = netIdentity.project(partIdentity.project(adaptedRows))

        model.push(
            AltiumCircuitJsonProjection.#rootSheet(schematic, native, idScope)
        )

        const sheetSymbolIds = CircuitJsonSchematicGraphicBuilder.append(
            model,
            schematic,
            idScope,
            partIdentity.ownerIds,
            netIdentity
        )
        const labelled = AltiumSchematicSheetSymbolLabelProjection.project(
            model,
            schematic,
            sheetSymbolIds
        )
        const connected = AltiumSchematicPinConnectivity.project(
            labelled,
            schematic,
            idScope,
            partIdentity,
            netIdentity
        )

        return AltiumSchematicCoordinateProjection.project(
            CircuitJsonDistinctIds.project(connected),
            schematic?.sheet?.height
        )
    }

    /**
     * Restores native dimensions for unequal round SMT pads after the frozen
     * historical adapter has classified them as circles.
     * @param {object[]} adapted Historical adapter output.
     * @param {Record<string, any> | undefined} pcb Native PCB model.
     * @returns {object[]} Canonical rows with projected SMT pad shapes.
     */
    static #projectPcbSmtPadShapes(adapted, pcb) {
        const nativeSmtPads = Primitives.array(pcb?.pads).filter(
            (pad) => !Primitives.isThroughHolePad(pad)
        )
        let smtPadIndex = 0

        return adapted.map((element) => {
            if (element?.type !== 'pcb_smtpad') return element

            const nativePad = nativeSmtPads[smtPadIndex]
            smtPadIndex += 1
            if (
                !AltiumCircuitJsonProjection.#isAnisotropicRoundSmtPad(
                    nativePad
                )
            ) {
                return element
            }

            const width = Primitives.milNumber(
                nativePad.sizeTopX || nativePad.sizeX || nativePad.width,
                0
            )
            const height = Primitives.milNumber(
                nativePad.sizeTopY || nativePad.sizeY || nativePad.height,
                0
            )
            const rotation =
                Primitives.number(
                    nativePad.rotation || nativePad.holeRotation,
                    0
                ) || 0
            const hasRotation = Math.abs(rotation) > 0.000001

            return {
                ...element,
                shape: hasRotation ? 'rotated_pill' : 'pill',
                width,
                height,
                radius: Primitives.round(Math.min(width, height) / 2),
                ...(hasRotation ? { ccw_rotation: rotation } : {})
            }
        })
    }

    /**
     * Returns whether a native SMT pad requires a dimension-preserving pill.
     * @param {Record<string, any> | undefined} pad Native PCB pad.
     * @returns {boolean} Whether the native pad is an unequal round SMT pad.
     */
    static #isAnisotropicRoundSmtPad(pad) {
        const shape = String(
            pad?.shapeTopName || pad?.shapeName || pad?.shape || ''
        )
            .trim()
            .toLowerCase()
        if (shape !== 'round' && shape !== 'circle') return false

        const width =
            Primitives.number(pad?.sizeTopX ?? pad?.sizeX ?? pad?.width, 0) || 0
        const height =
            Primitives.number(pad?.sizeTopY ?? pad?.sizeY ?? pad?.height, 0) ||
            0
        return width > 0 && height > 0 && width !== height
    }

    /**
     * Classifies native Altium record-27 wire segments at the convergence
     * boundary while preserving explicit source-neutral classifications.
     * @param {Record<string, any>} schematic Historical native schematic.
     * @returns {Record<string, any>} Projection-owned schematic view.
     */
    static #schematicWithSourceTypes(schematic) {
        return {
            ...schematic,
            lines: Primitives.array(schematic.lines).map((line) =>
                Object.hasOwn(line || {}, 'sourceType')
                    ? line
                    : {
                          ...line,
                          sourceType:
                              String(line?.recordType || '') === '27'
                                  ? 'wire'
                                  : 'graphic'
                      }
            )
        }
    }

    /**
     * Keeps source traces unless they exclusively back the legacy schematic
     * projection. PCB and unrelated source relations remain byte-for-byte.
     * @param {Record<string, any>} element Adapted CircuitJSON row.
     * @param {Set<string>} legacySchematicSourceTraceIds Schematic trace ids.
     * @param {Set<string>} protectedPcbSourceTraceIds PCB trace ids.
     * @returns {boolean} Whether the adapted row belongs in the rich model.
     */
    static #preservesAdaptedElement(
        element,
        legacySchematicSourceTraceIds,
        protectedPcbSourceTraceIds
    ) {
        const type = String(element?.type || '')
        if (LEGACY_SCHEMATIC_DRAWING_TYPES.has(type)) return false
        if (type !== 'source_trace') return true

        const id = String(element.source_trace_id || '')
        return (
            !legacySchematicSourceTraceIds.has(id) ||
            protectedPcbSourceTraceIds.has(id)
        )
    }

    /**
     * Projects the source page as the root sheet, not a child-sheet symbol.
     * @param {Record<string, any>} schematic Native schematic.
     * @param {Record<string, any>} native Native document.
     * @param {string} idScope Document id scope.
     * @returns {object} Canonical root-sheet row.
     */
    static #rootSheet(schematic, native, idScope) {
        return {
            type: 'schematic_sheet',
            schematic_sheet_id: Primitives.id(idScope, [
                'schematic_sheet',
                'root'
            ]),
            name: Primitives.string(
                native?.summary?.title || native?.fileName,
                'Main'
            ),
            sheet_index: 0,
            width: Math.max(
                Primitives.number(schematic?.sheet?.width, 0) || 0,
                0
            ),
            height: Math.max(
                Primitives.number(schematic?.sheet?.height, 0) || 0,
                0
            )
        }
    }

    /**
     * Adds the placement of every part to its drawn component. The adapter
     * lists the drawn components in part order.
     * @param {object[]} adapted Historical adapter rows.
     * @param {Record<string, any>} schematic Native schematic.
     * @returns {object[]} Rows with the rotation and label state of every part.
     */
    static #placedParts(adapted, schematic) {
        const parts = Primitives.array(schematic.components)
        let index = 0

        return adapted.map((element) => {
            if (element?.type !== 'schematic_component') return element

            const part = parts[index]
            index += 1

            return {
                ...element,
                rotation: -(
                    Primitives.number(part?.rotation, element.rotation) || 0
                ),
                ...(part?.schematicDesignatorVisible === false
                    ? { show_label: false }
                    : {})
            }
        })
    }
}

Object.freeze(AltiumCircuitJsonProjection.prototype)
Object.freeze(AltiumCircuitJsonProjection)
