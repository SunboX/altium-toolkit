// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDrawingLayers } from './AltiumPcbDrawingLayers.mjs'
import { AltiumPcbLayerNames } from './AltiumPcbLayerNames.mjs'
import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'

const TEXT_KINDS = new Map([
    ['designator', 'reference'],
    ['comment', 'value']
])
const STROKE_FONT = 0

/** KiCad layer for comments, which are no copper. */
const COMMENT_LAYER = 'Cmts.User'

/**
 * Projects the texts of a board, which the historical adapter leaves out.
 * Places have `y` pointing down and angles count clockwise, as in the other
 * rows of Altium boards.
 */
export class AltiumPcbTextProjection {
    /**
     * Builds one row for every text that has something to show.
     * @param {Record<string, any>} pcb Native board.
     * @param {string} idScope Document id scope.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} parts Parts by component key.
     * @returns {object[]}
     */
    static rows(pcb, idScope, parts) {
        const copper = new AltiumPcbCopperLayers(pcb)
        const drawing = new AltiumPcbDrawingLayers(pcb)

        return Primitives.array(pcb.texts).flatMap((text, index) => {
            const part = parts.get(String(text.componentIndex))
            const value = AltiumPcbTextProjection.#value(pcb, text, part)

            return value.trim()
                ? [
                      AltiumPcbTextProjection.#row(
                          text,
                          value,
                          part,
                          copper,
                          drawing,
                          (type) => Primitives.id(idScope, [type, index])
                      )
                  ]
                : []
        })
    }

    /**
     * Builds the row of one text.
     * @param {Record<string, any>} text Native text.
     * @param {string} value Shown characters.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart | undefined} part Part that owns the text.
     * @param {AltiumPcbCopperLayers} copper Copper layers of the board.
     * @param {AltiumPcbDrawingLayers} drawing Drawing layers of the board.
     * @param {(type: string) => string} idOf Names the row of a type.
     * @returns {object}
     */
    static #row(text, value, part, copper, drawing, idOf) {
        const type = AltiumPcbTextProjection.#type(text, part)
        const size = Primitives.milNumber(text.height, 0)
        const stroke = Primitives.milNumber(text.strokeWidth, 0)
        const place = AltiumPcbTextAnchor.resolveLetters(text)
        const alignment =
            place.row === 'center' && place.column === 'center'
                ? 'center'
                : place.row + '_' + place.column
        const layerName = AltiumPcbTextProjection.#kicadName(
            text.layerId,
            copper,
            drawing
        )
        const isMirrored = text.mirrored === true

        return {
            type,
            [type + '_id']: idOf(type),
            ...(part ? { pcb_component_id: part.pcbComponentId } : {}),
            text: value,
            ...(size > 0 ? { font_size: size } : {}),
            anchor_position: Primitives.milPoint(place.x, place.y),
            // Notes know the corners and the center only.
            anchor_alignment:
                /note/u.test(type) && /^center_|_center$/u.test(alignment)
                    ? 'center'
                    : alignment,
            source_anchor_alignment: alignment,
            // The other types know the two sides only.
            layer:
                type === 'pcb_copper_text' &&
                AltiumPcbCopperLayers.isInner(text.layerId)
                    ? copper.innerName(text.layerId)
                    : AltiumPcbTextProjection.#side(text, part, drawing),
            ccw_rotation: Primitives.number(text.rotation, 0),
            ...(type === 'pcb_note_text'
                ? { is_mirrored_from_top_view: isMirrored }
                : { is_mirrored: isMirrored }),
            is_hidden: text.visible === false,
            // The pen draws the letters of stroke fonts only.
            ...(stroke > 0 && text.fontType === STROKE_FONT
                ? { stroke_width: stroke }
                : {}),
            ...AltiumPcbTextProjection.#knockout(text),
            ...(TEXT_KINDS.has(text.role)
                ? { source_text_kind: TEXT_KINDS.get(text.role) }
                : {}),
            ...(layerName ? { source_layer: layerName } : {}),
            ...(PcbLayerGroups.isInternalPlane(text.layerId)
                ? { altium_layer: Number(text.layerId) }
                : {})
        }
    }

    /**
     * Names the KiCad layer of a text. Altium stores planes inverted, so
     * letters on a plane are gaps in its copper. The name of the plane would
     * turn them into copper, so they become a comment.
     * @param {unknown} layerId Altium layer number.
     * @param {AltiumPcbCopperLayers} copper Copper layers of the board.
     * @param {AltiumPcbDrawingLayers} drawing Drawing layers of the board.
     * @returns {string} Name, or an empty text when no layer corresponds.
     */
    static #kicadName(layerId, copper, drawing) {
        if (PcbLayerGroups.isInternalPlane(layerId)) return COMMENT_LAYER

        return AltiumPcbCopperLayers.isInner(layerId)
            ? copper.innerKicadName(layerId)
            : drawing.kicadName(layerId)
    }

    /**
     * Tells that the letters are holes in a filled area, and how large it is.
     * An area without a size of its own reaches around the letters.
     * @param {Record<string, any>} text Native text.
     * @returns {object}
     */
    static #knockout(text) {
        // Altium draws the letters of stroke fonts as lines in any case.
        if (text.isInverted !== true || text.fontType === STROKE_FONT) return {}
        const frame = AltiumPcbTextAnchor.filledFrame(text)
        if (frame) {
            return {
                is_knockout: true,
                source_frame_width: Primitives.milNumber(frame.width, 0),
                source_frame_height: Primitives.milNumber(frame.height, 0)
            }
        }
        const margin = Primitives.milNumber(text.marginBorderWidth, -1)
        return {
            is_knockout: true,
            ...(margin >= 0
                ? {
                      knockout_padding: {
                          left: margin,
                          top: margin,
                          bottom: margin,
                          right: margin
                      }
                  }
                : {})
        }
    }

    /**
     * Names the row type of a text. The types for silkscreen, copper, and
     * fabrication layers belong to a part, so a text of the board is a note.
     * @param {Record<string, any>} text Native text.
     * @param {object | undefined} part Part that owns the text.
     * @returns {string}
     */
    static #type(text, part) {
        if (!part) return 'pcb_note_text'
        if (PcbLayerGroups.isOverlay(text.layerId)) return 'pcb_silkscreen_text'
        if (PcbLayerGroups.isCopper(text.layerId)) return 'pcb_copper_text'
        return 'pcb_fabrication_note_text'
    }

    /**
     * Resolves the side of a text. Layers without a side show the texts of a
     * part on the side of the part, and mirrored texts for the bottom.
     * @param {Record<string, any>} text Native text.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart | undefined} part Part that owns the text.
     * @param {AltiumPcbDrawingLayers} drawing Drawing layers of the board.
     * @returns {'top' | 'bottom'}
     */
    static #side(text, part, drawing) {
        return Primitives.side(
            drawing.side(text.layerId) ||
                part?.component.layer ||
                (text.mirrored === true ? 'bottom' : 'top')
        )
    }

    /**
     * Resolves the shown characters. The board parser fills in what it knows
     * of the document; the part and the layer are known here.
     * @param {Record<string, any>} pcb Native board.
     * @param {Record<string, any>} text Native text.
     * @param {import('./AltiumPcbPartIds.mjs').PcbPart | undefined} part Part that owns the text.
     * @returns {string}
     */
    static #value(pcb, text, part) {
        const known = new Map([
            ['designator', part?.component.designator],
            ['comment', part?.component.comment],
            ['layer_name', AltiumPcbLayerNames.nameOf(pcb, text.layerId)]
        ])
        const expression = Primitives.array(text.specialString?.expressionParts)

        return expression.length
            ? expression
                  .map((entry) =>
                      entry.unresolved
                          ? known.get(String(entry.name).toLowerCase()) ||
                            entry.value
                          : entry.value
                  )
                  .join('')
            : String(text.text ?? '')
    }
}

Object.freeze(AltiumPcbTextProjection.prototype)
Object.freeze(AltiumPcbTextProjection)
