// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDrawingLayers } from './AltiumPcbDrawingLayers.mjs'
import { AltiumPcbLayerNames } from './AltiumPcbLayerNames.mjs'

const TEXT_KINDS = new Map([
    ['designator', 'reference'],
    ['comment', 'value']
])
const STROKE_FONT = 0
const ROWS = ['top', 'center', 'bottom']
const COLUMNS = ['left', 'center', 'right']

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
        const place = AltiumPcbTextProjection.#place(text)
        const isInner = AltiumPcbCopperLayers.isInner(text.layerId)
        const layerName = isInner
            ? copper.innerKicadName(text.layerId)
            : drawing.kicadName(text.layerId)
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
                /note/u.test(type) && /^center_|_center$/u.test(place.alignment)
                    ? 'center'
                    : place.alignment,
            source_anchor_alignment: place.alignment,
            // The other types know the two sides only.
            layer:
                type === 'pcb_copper_text' && isInner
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
            ...(text.isInverted === true ? { is_knockout: true } : {}),
            ...(TEXT_KINDS.has(text.role)
                ? { source_text_kind: TEXT_KINDS.get(text.role) }
                : {}),
            ...(layerName ? { source_layer: layerName } : {})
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
     * Resolves the anchor of a text. A plain text starts at its place. A text
     * frame has its place in the lower left corner and holds its text at one
     * of nine points.
     * @param {Record<string, any>} text Native text.
     * @returns {{ x: number, y: number, alignment: string }} Place in mils.
     */
    static #place(text) {
        const place = {
            x: Primitives.number(text.x, 0),
            y: Primitives.number(text.y, 0),
            alignment: 'bottom_left'
        }
        const point = Number(text.textboxRectJustification) - 1
        if (text.isFrame !== true || !(point >= 0 && point < 9)) return place

        const column = Math.floor(point / 3)
        const row = point % 3
        const right =
            ((Primitives.number(text.textboxRectWidth, 0) * column) / 2) *
            (text.mirrored === true ? -1 : 1)
        const down =
            (Primitives.number(text.textboxRectHeight, 0) * (row - 2)) / 2
        const angle = (Primitives.number(text.rotation, 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)

        return {
            x: place.x + right * cos - down * sin,
            y: place.y + right * sin + down * cos,
            alignment:
                row === 1 && column === 1
                    ? 'center'
                    : ROWS[row] + '_' + COLUMNS[column]
        }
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
