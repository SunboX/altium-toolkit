// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { PcbObjectMarks } from '../ui/PcbObjectMarks.mjs'
import { PcbSideResolvedRenderModel as HistoricalPcbSideResolvedRenderModel } from '../ui/PcbSideResolvedRenderModel.mjs'
import { AltiumPcbLayerNumbers } from './AltiumPcbLayerNumbers.mjs'

/**
 * Adds side-correct fabrication detail filtering and the identity of layers
 * around the preserved native Altium side projection.
 */
export class PcbSideResolvedRenderModel {
    /**
     * Resolves a normalized PCB model for the requested board side.
     * @param {object | null} board
     * @param {'front' | 'back' | { side?: 'front' | 'back', includeOppositeCopper?: boolean }} [options]
     * @returns {object | null}
     */
    static resolve(board, options = {}) {
        const side = PcbSideResolvedRenderModel.#normalizeSide(options)
        const includeOppositeCopper =
            PcbSideResolvedRenderModel.#includeOppositeCopper(options)
        const resolved = HistoricalPcbSideResolvedRenderModel.resolve(
            board,
            options
        )
        if (!resolved?.pcb) return resolved

        const pcb = resolved.pcb
        const visibleLayers = new Map()
        const onSide = (primitives) =>
            PcbSideResolvedRenderModel.#filterPrimitives(
                primitives,
                side,
                visibleLayers
            )
        return {
            ...resolved,
            pcb: {
                ...pcb,
                // Pads of the other side are drawn without their part.
                componentSides: PcbObjectMarks.componentSides(board.pcb),
                primitiveLayers: PcbSideResolvedRenderModel.#withOwnNames(
                    pcb.primitiveLayers,
                    board.pcb.primitiveLayers
                ),
                polygons: PcbSideResolvedRenderModel.#withLayerNumbers(
                    pcb.polygons,
                    board.pcb.polygons
                ),
                fills: onSide(pcb.fills),
                tracks: onSide(pcb.tracks),
                arcs: onSide(pcb.arcs),
                regions: onSide(pcb.regions),
                shapeBasedRegions: onSide(pcb.shapeBasedRegions),
                boardRegions: onSide(pcb.boardRegions),
                pads: includeOppositeCopper
                    ? PcbSideResolvedRenderModel.#prepareContextPads(
                          board?.pcb?.pads,
                          side
                      )
                    : pcb.pads
            }
        }
    }

    /**
     * Checks whether a primitive belongs to an Altium copper signal layer.
     * @param {object | null} primitive
     * @returns {boolean}
     */
    static isCopperPrimitive(primitive) {
        return HistoricalPcbSideResolvedRenderModel.isCopperPrimitive(primitive)
    }

    /**
     * Normalizes the caller side option.
     * @param {'front' | 'back' | { side?: 'front' | 'back', includeOppositeCopper?: boolean }} options
     * @returns {'front' | 'back'}
     */
    static #normalizeSide(options) {
        if (options === 'back') return 'back'
        if (options && typeof options === 'object' && options.side === 'back') {
            return 'back'
        }
        return 'front'
    }

    /**
     * Checks whether the caller requested opposite-side copper context.
     * @param {'front' | 'back' | { side?: 'front' | 'back', includeOppositeCopper?: boolean }} options
     * @returns {boolean}
     */
    static #includeOppositeCopper(options) {
        return Boolean(
            options &&
            typeof options === 'object' &&
            options.includeOppositeCopper === true
        )
    }

    /**
     * Keeps the names that the board gives its layers. The drawing finds the
     * layers of the shown side by the word "top" in their names, so the
     * projection of the bottom renames them. Whoever shows the name of a layer,
     * or hides the layer by its name, needs the one of the board.
     * @param {readonly object[]} layers Projected layers.
     * @param {readonly object[] | undefined} source Layers of the board in the same order.
     * @returns {object[]}
     */
    static #withOwnNames(layers, source) {
        return layers.map((layer, index) => {
            const { displayName, name } = source[index]

            return layer.name === name
                ? layer
                : { ...layer, displayName: displayName ?? name }
        })
    }

    /**
     * Numbers the layers of poured areas. Their records state it as a word,
     * which the projection of the bottom exchanges. All other objects keep the
     * number of their layer.
     * @param {readonly object[]} polygons Projected poured areas.
     * @param {readonly object[] | undefined} source Poured areas of the board in the same order.
     * @returns {object[]}
     */
    static #withLayerNumbers(polygons, source) {
        return polygons.map((polygon, index) => {
            const layerId =
                polygon.layerId ??
                polygon.layerCode ??
                AltiumPcbLayerNumbers.of(source[index].layer)

            return layerId ? { ...polygon, layerId } : polygon
        })
    }

    /**
     * Projects every copper-bearing pad into the requested composite view.
     * @param {readonly object[] | undefined} pads Source pads.
     * @param {'front' | 'back'} side Requested board side.
     * @returns {object[]}
     */
    static #prepareContextPads(pads, side) {
        return (pads || []).map((pad) =>
            PcbSideResolvedRenderModel.#projectPadForTopRenderer(pad, side)
        )
    }

    /**
     * Projects the authored aperture for one pad into the top-oriented
     * renderer while retaining front-only apertures as opposite-side context.
     * @param {object} pad Source pad.
     * @param {'front' | 'back'} side Requested board side.
     * @returns {object}
     */
    static #projectPadForTopRenderer(pad, side) {
        const layerId = PcbSideResolvedRenderModel.#effectivePadLayerId(pad)
        const apertureSide =
            layerId === 1 ? 'front' : layerId === 32 ? 'back' : side
        const projectedPad = {
            ...pad,
            copperRenderGroup: apertureSide === side ? 'surface' : 'subsurface'
        }
        if (apertureSide !== 'back') return projectedPad

        return {
            ...projectedPad,
            sizeTopX: PcbSideResolvedRenderModel.#firstFiniteValue(
                pad.sizeBottomX,
                pad.sizeMidX,
                pad.sizeTopX
            ),
            sizeTopY: PcbSideResolvedRenderModel.#firstFiniteValue(
                pad.sizeBottomY,
                pad.sizeMidY,
                pad.sizeTopY
            ),
            shapeTop: PcbSideResolvedRenderModel.#firstFiniteValue(
                pad.shapeBottom,
                pad.shapeMid,
                pad.shapeTop
            ),
            roundedRectShapeTop: PcbSideResolvedRenderModel.#firstFiniteValue(
                pad.roundedRectShapeBottom,
                pad.roundedRectShapeMid,
                pad.roundedRectShapeTop
            ),
            cornerRadiusTop: PcbSideResolvedRenderModel.#firstFiniteValue(
                pad.cornerRadiusBottom,
                pad.cornerRadiusMid,
                pad.cornerRadiusTop
            )
        }
    }

    /**
     * Resolves the authored Altium layer id for a pad.
     * @param {object | null} pad Pad to inspect.
     * @returns {number | null}
     */
    static #effectivePadLayerId(pad) {
        const layerId = Number(pad?.layerId)
        if (Number.isInteger(layerId) && layerId > 0) return layerId

        const legacyLayerId = Number(pad?.legacyLayerId)
        return Number.isInteger(legacyLayerId) && legacyLayerId > 0
            ? legacyLayerId
            : null
    }

    /**
     * Returns the first finite numeric value.
     * @param {...unknown} values Values to inspect.
     * @returns {number | undefined}
     */
    static #firstFiniteValue(...values) {
        for (const value of values) {
            const number = Number(value)
            if (Number.isFinite(number)) return number
        }
        return undefined
    }

    /**
     * Filters one primitive collection to the requested surface. Thousands of
     * primitives share a layer, so each layer is judged once.
     * @param {readonly object[] | undefined} primitives
     * @param {'front' | 'back'} side
     * @param {Map<unknown, boolean>} visibleLayers Judged layers of the side.
     * @returns {object[]}
     */
    static #filterPrimitives(primitives, side, visibleLayers) {
        return (primitives || []).filter((primitive) => {
            const layerId = primitive?.layerId ?? primitive?.layerCode
            if (!visibleLayers.has(layerId)) {
                visibleLayers.set(
                    layerId,
                    PcbSideResolvedRenderModel.#isLayerVisibleOnSide(
                        layerId,
                        side
                    )
                )
            }
            return visibleLayers.get(layerId)
        })
    }

    /**
     * Checks whether a layer belongs to the requested surface or is a shared
     * non-surface layer.
     * @param {unknown} layerId
     * @param {'front' | 'back'} side
     * @returns {boolean}
     */
    static #isLayerVisibleOnSide(layerId, side) {
        if (PcbLayerGroups.isCopper(layerId)) return true

        const layerSide = PcbLayerGroups.describeLayer(layerId).side
        if (layerSide === 'top') return side === 'front'
        if (layerSide === 'bottom') return side === 'back'
        return true
    }
}

/**
 * Resolves a normalized PCB model for the requested board side.
 * @param {object | null} board
 * @param {'front' | 'back' | { side?: 'front' | 'back', includeOppositeCopper?: boolean }} [options]
 * @returns {object | null}
 */
export function preparePcbSideResolvedRenderModel(board, options = {}) {
    return PcbSideResolvedRenderModel.resolve(board, options)
}

/**
 * Checks whether a primitive belongs to an Altium copper signal layer.
 * @param {object | null} primitive
 * @returns {boolean}
 */
export function isCopperPrimitive(primitive) {
    return PcbSideResolvedRenderModel.isCopperPrimitive(primitive)
}
