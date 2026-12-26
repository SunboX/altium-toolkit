// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'

/** Copper needs no role, and the multi-layer holds what reaches through it. */
const layersWithoutRole = new Set(['copper', 'multi-layer'])
const kindsWithoutRole = new Set(['pad', 'via'])

/**
 * Finds what the objects that a page fades or hides together have in common:
 * the side of the board that their part lies on, and what their layer is for.
 * Only the outermost element of an object states both. A page that fades every
 * marked element would fade the inner ones twice.
 */
export class PcbObjectMarks {
    /**
     * Reads the index of the part that an object belongs to. Objects of the
     * board itself state `null`, which does not count as the first part.
     * @param {{ componentIndex?: unknown } | null | undefined} primitive Primitive record.
     * @returns {number | null}
     */
    static componentIndex(primitive) {
        const value = primitive?.componentIndex
        if (value === null || value === undefined || value === '') return null

        const index = Number(value)
        return Number.isInteger(index) ? index : null
    }

    /**
     * Lists the sides of all parts by their index. A board that is prepared for
     * one side holds the parts of that side only. It still shows pads of the
     * others, so it brings the sides of all parts along.
     * @param {{ components?: object[], componentSides?: Map<number, 'top' | 'bottom'> } | null | undefined} pcb Normalized PCB model.
     * @returns {Map<number, 'top' | 'bottom'>}
     */
    static componentSides(pcb) {
        if (pcb?.componentSides instanceof Map) return pcb.componentSides

        const sides = new Map()
        for (const component of pcb?.components || []) {
            const index = PcbObjectMarks.componentIndex(component)
            if (index === null) continue
            const layer = String(component.layer || '')
                .trim()
                .toLowerCase()
            const isBottom = layer.includes('bottom') || layer === 'bot'
            sides.set(index, isBottom ? 'bottom' : 'top')
        }
        return sides
    }

    /**
     * Resolves the side that the part of an object lies on.
     * @param {object} primitive Primitive record.
     * @param {Map<number, 'top' | 'bottom'> | undefined} componentSides Sides of `componentSides()`.
     * @returns {'top' | 'bottom' | undefined} Side, undefined without a part.
     */
    static componentSide(primitive, componentSides) {
        const index = PcbObjectMarks.componentIndex(primitive)
        return index === null ? undefined : componentSides?.get(index)
    }

    /**
     * Resolves what the layer of an object is for. Copper goes without a role,
     * and so do pads and vias, which reach through several layers.
     * @param {string} primitiveKind Public primitive kind.
     * @param {{ role?: string } | null | undefined} layer Layer descriptor.
     * @returns {string | undefined}
     */
    static layerRole(primitiveKind, layer) {
        const role = layer?.role
        return !role ||
            layersWithoutRole.has(role) ||
            kindsWithoutRole.has(primitiveKind)
            ? undefined
            : role
    }

    /**
     * Resolves the role of a layer that has a fixed number in Altium.
     * @param {unknown} layerId Legacy layer id.
     * @returns {string} Role, empty for unknown layers.
     */
    static roleOfLayerId(layerId) {
        const legacyLayerId = Number(layerId)
        if (!Number.isInteger(legacyLayerId)) return ''
        if (
            PcbLayerGroups.isCopper(legacyLayerId) ||
            PcbLayerGroups.isInternalPlane(legacyLayerId)
        ) {
            return 'copper'
        }
        if (PcbLayerGroups.isOverlay(legacyLayerId)) return 'overlay'
        if (PcbLayerGroups.isPaste(legacyLayerId)) return 'paste'
        if (PcbLayerGroups.isSolderMask(legacyLayerId)) return 'mask'
        if (PcbLayerGroups.isDrill(legacyLayerId)) return 'drill'
        if (PcbLayerGroups.isKeepout(legacyLayerId)) return 'keepout'
        if (PcbLayerGroups.isMechanical(legacyLayerId)) return 'mechanical'
        if (PcbLayerGroups.isMultiLayer(legacyLayerId)) return 'multi-layer'
        return ''
    }
}

Object.freeze(PcbObjectMarks.prototype)
Object.freeze(PcbObjectMarks)
