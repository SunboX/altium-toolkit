// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPcbElements as PcbElements } from '../core/circuit-json/CircuitJsonModelAdapterPcbElements.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbPartDrawing } from './AltiumPcbPartDrawing.mjs'

/**
 * The area that a pad covers, in millimeters. `turn` is below a quarter turn.
 * @typedef {{ shape: 'circle' | 'pill' | 'rect', center: { x: number, y: number }, width: number, height: number, turn: number }} PadArea
 */

/**
 * Projects the pads that lie on a layer without copper. Altium allows a pad on
 * every layer. On a paste layer it prints paste, and on the others it is a
 * filled area of the drawing. It connects nothing, so it is no pin of its part.
 */
export class AltiumPcbPadDrawing {
    /**
     * Returns whether a pad lies on a layer without copper. An unknown layer
     * does not tell this, so its pads stay pads.
     * @param {Record<string, any>} pad Native pad.
     * @returns {boolean}
     */
    static isDrawing(pad) {
        const layerId = AltiumPcbPadDrawing.#layerId(pad)

        return (
            PcbLayerGroups.groupForLayerId(layerId) !== 'unknown' &&
            !PcbLayerGroups.isCopper(layerId) &&
            !PcbLayerGroups.isInternalPlane(layerId) &&
            !PcbLayerGroups.isMultiLayer(layerId)
        )
    }

    /**
     * Builds the rows of one pad: its area, and its hole if it has one.
     * @param {Record<string, any>} pad Native pad on a layer without copper.
     * @param {number} padIndex Place of the pad in the file.
     * @param {string} idScope Document id scope.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart | undefined} part Part that owns the pad.
     * @param {import('./AltiumPcbDrawingLayers.mjs').AltiumPcbDrawingLayers} layers Drawing layers of the board.
     * @returns {object[]}
     */
    static rows(pad, padIndex, idScope, part, layers) {
        const area = AltiumPcbPadDrawing.#area(pad)
        const layerId = AltiumPcbPadDrawing.#layerId(pad)
        const side = layers.side(layerId) || part?.component.layer
        const { type, ...shape } = PcbLayerGroups.isPaste(layerId)
            ? AltiumPcbPadDrawing.#paste(area)
            : AltiumPcbPadDrawing.#artwork(
                  area,
                  PcbLayerGroups.isOverlay(layerId),
                  part
              )
        const sourceLayer = layers.kicadName(layerId)
        const owner = part ? { pcb_component_id: part.pcbComponentId } : {}
        const rows = [
            {
                type,
                [type + '_id']: Primitives.id(idScope, [type, 'pad', padIndex]),
                ...owner,
                // A drawing of the board can belong to neither side.
                ...(side ? { layer: Primitives.side(side) } : {}),
                ...(sourceLayer ? { source_layer: sourceLayer } : {}),
                ...shape
            }
        ]

        if (Primitives.isThroughHolePad(pad)) {
            const { pcb_component_id: ownerId, ...hole } = PcbElements.hole(
                idScope,
                // The adapter would cut the shape of the pad into the board.
                { holeDiameter: pad.holeDiameter, shape: 'round' },
                padIndex,
                part?.pcbComponentId,
                area.center
            )
            rows.push({ ...hole, ...owner })
        }

        return rows
    }

    /**
     * Describes printed paste.
     * @param {PadArea} area Area of the pad.
     * @returns {{ type: string, [field: string]: unknown }}
     */
    static #paste({ shape, center, width, height, turn }) {
        const isTurnedRect = shape === 'rect' && turn > 0

        return {
            type: 'pcb_solder_paste',
            shape: isTurnedRect ? 'rotated_rect' : shape,
            ...center,
            ...(shape === 'circle' ? {} : { width, height }),
            ...(shape === 'rect'
                ? {}
                : { radius: Primitives.round(Math.min(width, height) / 2) }),
            ...(turn > 0 ? { ccw_rotation: turn } : {})
        }
    }

    /**
     * Describes a filled area of the drawing. The types for silkscreen and
     * fabrication layers belong to a part, so an area of the board is a note.
     * Only silkscreen knows round areas, elsewhere a rounded rectangle does.
     * @param {PadArea} area Area of the pad.
     * @param {boolean} isSilkscreen Whether the area is printed on the board.
     * @param {object | undefined} part Part that owns the pad.
     * @returns {{ type: string, [field: string]: unknown }}
     */
    static #artwork(
        { shape, center, width, height, turn },
        isSilkscreen,
        part
    ) {
        const radius = Primitives.round(Math.min(width, height) / 2)
        const size = {
            width,
            height,
            ...(turn > 0 ? { ccw_rotation: turn } : {})
        }

        if (isSilkscreen && part && shape !== 'rect') {
            return shape === 'circle'
                ? {
                      type: 'pcb_silkscreen_circle',
                      center,
                      radius,
                      ...AltiumPcbPartDrawing.filled
                  }
                : { type: 'pcb_silkscreen_pill', center, ...size }
        }

        return {
            type: !part
                ? 'pcb_note_rect'
                : isSilkscreen
                  ? 'pcb_silkscreen_rect'
                  : 'pcb_fabrication_note_rect',
            center,
            ...size,
            ...(shape === 'rect' ? {} : { corner_radius: radius }),
            ...AltiumPcbPartDrawing.filled
        }
    }

    /**
     * Measures the area of a pad. A quarter turn swaps its sides, so that most
     * areas state no angle.
     * @param {Record<string, any>} pad Native pad.
     * @returns {PadArea}
     */
    static #area(pad) {
        const sizeX = Primitives.milNumber(
            pad.sizeTopX || pad.sizeX || pad.width,
            0
        )
        const sizeY = Primitives.milNumber(
            pad.sizeTopY || pad.sizeY || pad.height,
            0
        )
        const isRound = Primitives.padShape(pad) !== 'rect'
        const isCircle = isRound && sizeX === sizeY
        const angle = Primitives.number(pad.rotation, 0)
        const halfTurn = isCircle
            ? 0
            : Primitives.round(((angle % 180) + 180) % 180) % 180
        const isUpright = halfTurn >= 90

        return {
            shape: isCircle ? 'circle' : isRound ? 'pill' : 'rect',
            center: Primitives.milPoint(pad.x, pad.y),
            width: isUpright ? sizeY : sizeX,
            height: isUpright ? sizeX : sizeY,
            turn: Primitives.round(halfTurn % 90)
        }
    }

    /**
     * Reads the layer number of a pad.
     * @param {Record<string, any>} pad Native pad.
     * @returns {unknown}
     */
    static #layerId(pad) {
        return pad.layerId ?? pad.layerCode
    }
}

Object.freeze(AltiumPcbPadDrawing.prototype)
Object.freeze(AltiumPcbPadDrawing)
