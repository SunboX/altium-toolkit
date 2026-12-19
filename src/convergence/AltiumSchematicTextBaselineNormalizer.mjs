// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicOwnerPinLabelLayout } from '../ui/SchematicOwnerPinLabelLayout.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'
import { SchematicFontMetrics } from './SchematicFontMetrics.mjs'

// Free texts, net labels, sheet names, sheet file names, designators, and
// parameters. Power ports and notes are placed by renderers of their own.
const PLACED_RECORDS = Object.freeze(['4', '25', '32', '33', '34', '41'])

/**
 * Hands the preserved historical renderer the baseline of every text. The
 * native editor lays the edge of the text cell on the stored point, so a text
 * on a wire stands clear of the wire with its descenders as well. The
 * historical renderer draws the baseline through the point instead.
 */
export class AltiumSchematicTextBaselineNormalizer {
    /**
     * Returns a structurally shared document view for the drawing, whose
     * texts name the start of their baseline instead of their stored point.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or view for the drawing.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic

        if (!Array.isArray(schematic?.texts)) return documentModel

        const moved = new Map()

        for (const text of schematic.texts) {
            const offset = AltiumSchematicTextBaselineNormalizer.#offset(
                text,
                schematic.pins || []
            )

            if (offset) {
                moved.set(text, {
                    ...text,
                    x: text.x + offset.x,
                    y: text.y + offset.y,
                    verticalAnchor: undefined
                })
            }
        }

        if (!moved.size) return documentModel

        return {
            ...documentModel,
            schematic: AltiumSchematicTextPlacementNormalizer.withTexts(
                schematic,
                moved
            )
        }
    }

    /**
     * Resolves the way from the stored point of one text to its baseline.
     * The way runs across the text, so it turns with the text.
     * @param {Record<string, any>} text Text row.
     * @param {Record<string, any>[]} pins Pin rows.
     * @returns {{ x: number, y: number } | null} Way in sheet units, or null for a text that is not placed by its cell.
     */
    static #offset(text, pins) {
        if (
            !PLACED_RECORDS.includes(String(text?.recordType)) ||
            !Number.isFinite(text.x) ||
            !Number.isFinite(text.y) ||
            AltiumSchematicTextBaselineNormalizer.#followsPin(text, pins)
        ) {
            return null
        }

        const { fontSize, rotation } =
            SchematicTypography.buildSchematicTextRenderOptions(text)
        const distance =
            (fontSize || 0) *
            AltiumSchematicTextBaselineNormalizer.#baselineShare(text)

        if (!distance) return null
        if (!rotation) return { x: 0, y: distance }

        const angle = (rotation * Math.PI) / 180

        return {
            x: distance * Math.sin(angle),
            y: distance * Math.cos(angle)
        }
    }

    /**
     * Resolves how far the baseline lies above the part of the text cell
     * that the stored point is on.
     * @param {Record<string, any>} text Text row.
     * @returns {number} Share of the font size, negative below the point.
     */
    static #baselineShare(text) {
        const { ascent, descent } = SchematicFontMetrics.cell(text.fontFamily)

        if (text.verticalAnchor === 'top') return -ascent
        if (text.verticalAnchor === 'middle') return (descent - ascent) / 2

        return descent
    }

    /**
     * Returns true for a text the historical renderer lays on the axis of
     * the pin it names instead of its stored point.
     * @param {Record<string, any>} text Text row.
     * @param {Record<string, any>[]} pins Pin rows.
     * @returns {boolean}
     */
    static #followsPin(text, pins) {
        return Boolean(
            text.isMirrored &&
            text.rotation &&
            SchematicOwnerPinLabelLayout.resolveMirroredOwnerPinLabelPlacement(
                text,
                SchematicOwnerPinLabelLayout.findExplicitOwnerPinLabelMatch(
                    text,
                    pins
                )
            )
        )
    }
}

Object.freeze(AltiumSchematicTextBaselineNormalizer.prototype)
Object.freeze(AltiumSchematicTextBaselineNormalizer)
