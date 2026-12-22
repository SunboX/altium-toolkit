// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { AltiumPcbLayerNames } from './AltiumPcbLayerNames.mjs'

const BOARD_STREAM = 'Board6/Data'
const KIND_FIELD = /^LAYER(\d+)MECHKIND$/u

/** What a mechanical layer shows when the board says so. */
const KINDS = new Map([
    ['ASSEMBLYTOP', { type: 'fabrication', side: 'top', kicad: 'F.Fab' }],
    ['ASSEMBLYBOTTOM', { type: 'fabrication', side: 'bottom', kicad: 'B.Fab' }],
    ['COURTYARDTOP', { type: 'courtyard', side: 'top', kicad: 'F.CrtYd' }],
    ['COURTYARDBOTTOM', { type: 'courtyard', side: 'bottom', kicad: 'B.CrtYd' }]
])

/**
 * What the drawings on a layer are.
 * @typedef {{ type: 'silkscreen' | 'fabrication' | 'courtyard', side: 'top' | 'bottom' | undefined, kicad: string }} DrawingLayer
 */

/**
 * Describes the layers of a board that hold drawings and no copper. The number
 * of a mechanical layer tells nothing about its purpose, but the board can
 * state one for it.
 */
export class AltiumPcbDrawingLayers {
    /** @type {Record<string, string>} */
    #kinds

    /** @type {Map<unknown, DrawingLayer | null>} */
    #known = new Map()

    /**
     * Reads the purposes of the mechanical layers.
     * @param {Record<string, any>} pcb Native board.
     */
    constructor(pcb) {
        this.#kinds = pcb.mechanicalLayerKinds || {}
    }

    /**
     * Reads the stated purposes of mechanical layers.
     * @param {{ fields: Record<string, string | string[]>, sourceStream?: string }[]} records Extracted records.
     * @returns {Record<string, string>} Purposes, such as `AssemblyTop`, by layer number.
     */
    static read(records) {
        const kinds = {}
        for (const { fields, sourceStream } of records) {
            if (sourceStream !== BOARD_STREAM) continue
            for (const [name, value] of Object.entries(fields)) {
                const layerId = KIND_FIELD.exec(name)?.[1]
                if (layerId && value) kinds[layerId] ??= String(value)
            }
        }

        return kinds
    }

    /**
     * Describes one layer.
     * @param {unknown} layerId Altium layer number.
     * @returns {DrawingLayer | null} Description, or nothing for copper, planes, keepouts, and unknown layers, which hold no drawings.
     */
    of(layerId) {
        if (!this.#known.has(layerId)) {
            this.#known.set(layerId, this.#describe(layerId))
        }

        return this.#known.get(layerId)
    }

    /**
     * Returns the KiCad layer that corresponds to one layer.
     * @param {unknown} layerId Altium layer number.
     * @returns {string} Name, or an empty text when no layer corresponds.
     */
    kicadName(layerId) {
        return (
            this.of(layerId)?.kicad || AltiumPcbLayerNames.kicadNameOf(layerId)
        )
    }

    /**
     * Returns the side of the board that a layer belongs to.
     * @param {unknown} layerId Altium layer number.
     * @returns {string | undefined} Side, or nothing if the layer has none.
     */
    side(layerId) {
        return (
            this.of(layerId)?.side || PcbLayerGroups.describeLayer(layerId).side
        )
    }

    /**
     * Describes one layer by its purpose and its number.
     * @param {unknown} layerId Altium layer number.
     * @returns {DrawingLayer | null}
     */
    #describe(layerId) {
        if (
            PcbLayerGroups.groupForLayerId(layerId) === 'unknown' ||
            PcbLayerGroups.isCopper(layerId) ||
            PcbLayerGroups.isInternalPlane(layerId) ||
            PcbLayerGroups.isMultiLayer(layerId) ||
            PcbLayerGroups.isKeepout(layerId)
        ) {
            return null
        }
        const kind = PcbLayerGroups.isMechanical(layerId)
            ? KINDS.get(String(this.#kinds[Number(layerId)]).toUpperCase())
            : undefined

        return (
            kind || {
                type: PcbLayerGroups.isOverlay(layerId)
                    ? 'silkscreen'
                    : 'fabrication',
                side: PcbLayerGroups.describeLayer(layerId).side,
                kicad: AltiumPcbLayerNames.kicadNameOf(layerId)
            }
        )
    }
}

Object.freeze(AltiumPcbDrawingLayers.prototype)
Object.freeze(AltiumPcbDrawingLayers)
