// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { PcbTextPrimitiveRenderer } from '../ui/PcbTextPrimitiveRenderer.mjs'
import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'
import { PcbDrawingTextComposite } from './PcbDrawingTextComposite.mjs'
import { PcbInvertedTextComposite } from './PcbInvertedTextComposite.mjs'

const SURFACE_GROUP = '<g class="pcb-copper pcb-copper--surface">'
const TEXT_GROUP = /<g class="pcb-texts"[^>]*>/u
const TRANSFORM = /\stransform="[^"]*"/u
const START = ' text-anchor="start" dominant-baseline="alphabetic"'
const COLUMNS = { left: 'start', center: 'middle', right: 'end' }
const ROWS = { top: 'hanging', center: 'central', bottom: 'alphabetic' }
const FIRST_LINE = '<tspan x="0" dy="0">'
const LINE = /<tspan x="0" dy="([\d.]+)">/gu
const KNOCKOUT_ID = /( id="|url\(#)pcb-text-knockout-/gu

/**
 * Draws the texts on the outer copper layers as part of the copper. The
 * historical renderer selects texts by the names of silkscreen, mask, and
 * paste layers. It draws copper texts only when no layer has such a name, and
 * then in the color of the silkscreen.
 */
export class PcbCopperTextComposite {
    /**
     * Hides the texts on the outer copper layers from the historical renderer.
     * All texts keep their place in the list, and with it their numbers.
     * @param {Record<string, any>} documentModel PCB document.
     * @param {{ layerView?: object }} [options] Render options. The view of a single layer shows its texts already.
     * @returns {Record<string, any>} The same document when it has no such texts.
     */
    static withoutCopperTexts(documentModel, options = {}) {
        const texts = documentModel?.pcb?.texts || []
        const isCopper = ({ layerId } = {}) =>
            PcbLayerGroups.isTopCopper(layerId) ||
            PcbLayerGroups.isBottomCopper(layerId)
        if (options?.layerView || !texts.some(isCopper)) return documentModel

        return {
            ...documentModel,
            pcb: {
                ...documentModel.pcb,
                texts: texts.map((text) =>
                    isCopper(text) ? { ...text, visible: false } : text
                )
            }
        }
    }

    /**
     * Adds the copper texts of the shown side below its pads and vias, whose
     * holes stay visible.
     * @param {string} markup Rendered board.
     * @param {Record<string, any>} documentModel PCB document.
     * @param {{ side?: 'top' | 'bottom', layerView?: object }} [options] Render options.
     * @returns {string}
     */
    static apply(markup, documentModel, options = {}) {
        if (options?.layerView) return markup

        const layerId = options?.side === 'bottom' ? 32 : 1
        const texts = PcbTextPrimitiveRenderer.select(
            [{ layerId, name: 'Top Overlay' }],
            documentModel?.pcb?.texts || []
        )
        if (!texts.length) return markup

        const transform =
            TRANSFORM.exec(TEXT_GROUP.exec(markup)?.[0] || '')?.[0] || ''
        const context = PcbDrawingTextComposite.semanticContext(documentModel)
        // The masks of inverted texts are numbered in every group.
        const drawn = PcbInvertedTextComposite.apply(
            texts
                .map((text, index) =>
                    PcbCopperTextComposite.#draw(text, context).replace(
                        KNOCKOUT_ID,
                        `$1pcb-copper-text-knockout-${index}-`
                    )
                )
                .join(''),
            documentModel
        )

        return markup.replace(
            SURFACE_GROUP,
            (group) =>
                `${group}<g class="pcb-copper-texts"${transform}>${drawn}</g>`
        )
    }

    /**
     * Draws one text. A text frame holds its text at one of nine points. The
     * renderer places the inverted ones itself.
     * @param {Record<string, any>} text Native text.
     * @param {object} context Semantic context of the drawing.
     * @returns {string}
     */
    static #draw(text, context) {
        const { x, y, row, column } = AltiumPcbTextAnchor.resolve(text)
        if (text.isInverted || (row === 'bottom' && column === 'left')) {
            return PcbTextPrimitiveRenderer.render([text], {
                semanticContext: context
            })
        }

        const placed = { ...text, x, y }
        const { texts } = context.primitiveIndexes
        texts.set(placed, texts.get(text))
        const drawn = PcbTextPrimitiveRenderer.render([placed], {
            semanticContext: context
        }).replace(
            START,
            ` text-anchor="${COLUMNS[column]}" dominant-baseline="${ROWS[row]}"`
        )
        if (row !== 'center') return drawn

        // All lines together lie around the center.
        const down = [...drawn.matchAll(LINE)]
            .map(([, step]) => Number(step))
            .reduce((sum, step) => sum + step, 0)
        return drawn.replace(FIRST_LINE, `<tspan x="0" dy="${-down / 2}">`)
    }
}

Object.freeze(PcbCopperTextComposite.prototype)
Object.freeze(PcbCopperTextComposite)
