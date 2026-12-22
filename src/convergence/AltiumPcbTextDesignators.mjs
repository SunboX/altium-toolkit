// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'

const COMPONENT_STREAM = 'Components6/Data'
const TEXT_SOURCE = 'Texts6/Data'
// Far off every board, so that no contour seems to enclose the part.
const NOWHERE = { X: '1E300mil', Y: '1E300mil' }

/**
 * Names the parts of a board whose record states no designator. Altium writes
 * the designator of the schematic into the record, so a part that was placed
 * on the board by hand has none there. Its designator stands in the text of
 * the board that is flagged as the designator of this part. The historical
 * parser leaves parts without a designator out.
 */
export class AltiumPcbTextDesignators {
    /**
     * Completes the freshly extracted component records. A part whose name
     * another part holds already stays as it is, because the parser keeps one
     * part of each name and would drop the other one.
     *
     * The parser takes the contour that encloses all parts for the board. This
     * holds for the parts of the schematic, while logos and the like may lie
     * beside the board. So it gets the completed parts at the place of a part
     * that it knows, and `finish` puts them where they belong.
     * @param {{ fields: Record<string, string | string[]>, sourceStream?: string }[]} records Extracted records.
     * @param {Record<string, any>[] | null} texts Texts with explicit native roles.
     * @returns {Map<number, { x: number, y: number }>} Authored places of the completed parts by native index.
     */
    static apply(records, texts) {
        const completed = new Map()
        const names = AltiumPcbTextDesignators.#namesByComponent(texts)
        if (!names.size) return completed

        const parts = records
            .filter((record) => record.sourceStream === COMPONENT_STREAM)
            .map(({ fields }, index) => ({
                fields,
                index,
                shown: names.get(index),
                stated: ParserUtils.getField(fields, 'SOURCEDESIGNATOR')
            }))
            // The parser needs a footprint as well.
            .filter(({ fields }) => ParserUtils.getField(fields, 'PATTERN'))
        const known = new Map(
            parts
                .filter(({ stated }) => stated)
                .map(({ fields, shown, stated }) => [shown || stated, fields])
        )
        const { X, Y } = known.values().next().value || NOWHERE

        for (const { fields, index, shown, stated } of parts) {
            if (stated || !shown || known.has(shown)) continue
            known.set(shown, fields)
            completed.set(index, {
                x: ParserUtils.parseNumericField(fields, 'X') || 0,
                y: ParserUtils.parseNumericField(fields, 'Y') || 0
            })
            Object.assign(fields, { SOURCEDESIGNATOR: shown, X, Y })
        }

        return completed
    }

    /**
     * Puts the completed parts at their places and tells where their names
     * come from.
     * @param {Record<string, any>} document Parsed document.
     * @param {Map<number, { x: number, y: number }>} completed Authored places by native index.
     * @returns {void}
     */
    static finish({ pcb, pnp }, completed) {
        const { minY, heightMil } = pcb.boardOutline
        const placements = [pnp.entries, pnp.modes.componentOrigin.entries]

        for (const [position, component] of pcb.components.entries()) {
            const place = completed.get(component.componentIndex)
            if (!place) continue

            const x = place.x
            // The parser turns the board upside down.
            const y = 2 * minY + heightMil - place.y
            Object.assign(component, { x, y, designatorSource: TEXT_SOURCE })
            // The record itself states no designator.
            if (component.provenance) {
                const { sourceDesignator, ...provenance } = component.provenance
                component.provenance = provenance
            }
            for (const entries of placements) {
                AltiumPcbTextDesignators.#place(entries[position], x, y)
            }
        }
    }

    /**
     * Moves one entry of the placement data to the origin of its part.
     * @param {Record<string, any>} entry Entry of the part.
     * @param {number} x Horizontal place of the part.
     * @param {number} y Vertical place of the part.
     * @returns {void}
     */
    static #place(entry, x, y) {
        entry.componentOriginX = Number(x.toFixed(6))
        entry.componentOriginY = Number(y.toFixed(6))
        // A part with pads is placed by their center.
        if (entry.positionSource === 'component-origin') {
            entry.x = entry.componentOriginX
            entry.y = entry.componentOriginY
        }
    }

    /**
     * Indexes the designators by their part. Only framed texts with a resolved
     * visibility carry the native flag. The role of an older text is inferred
     * from its font and may name any text of a footprint.
     * @param {Record<string, any>[] | null} texts Decoded texts.
     * @returns {Map<number, string>}
     */
    static #namesByComponent(texts) {
        const names = new Map()
        for (const text of texts || []) {
            if (
                text.isDesignator !== true ||
                typeof text.visible !== 'boolean'
            ) {
                continue
            }
            const name = String(text.text ?? '').trim()
            if (name) names.set(text.componentIndex, name)
        }

        return names
    }
}

Object.freeze(AltiumPcbTextDesignators.prototype)
Object.freeze(AltiumPcbTextDesignators)
