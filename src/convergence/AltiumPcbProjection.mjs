// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDeepLayers } from './AltiumPcbDeepLayers.mjs'
import { AltiumPcbDrawingLayers } from './AltiumPcbDrawingLayers.mjs'
import { AltiumPcbModelProjection } from './AltiumPcbModelProjection.mjs'
import { AltiumPcbNetIdentity } from './AltiumPcbNetIdentity.mjs'
import { AltiumPcbOutlinePath } from './AltiumPcbOutlinePath.mjs'
import { AltiumPcbPadProjection } from './AltiumPcbPadProjection.mjs'
import { AltiumPcbPartCopper } from './AltiumPcbPartCopper.mjs'
import { AltiumPcbPartDrawing } from './AltiumPcbPartDrawing.mjs'
import { AltiumPcbPartIds } from './AltiumPcbPartIds.mjs'
import { AltiumPcbPartKeepouts } from './AltiumPcbPartKeepouts.mjs'
import { AltiumPcbTextProjection } from './AltiumPcbTextProjection.mjs'
import { AltiumPcbTrackProjection } from './AltiumPcbTrackProjection.mjs'
import { AltiumPcbViaProjection } from './AltiumPcbViaProjection.mjs'

/**
 * Completes the board rows of the historical adapter with what the native
 * board states about nets, copper layers, pads, drawings, keepouts of parts,
 * texts, and 3D models.
 */
export class AltiumPcbProjection {
    /**
     * Corrects the rows of one board and adds the missing ones.
     * @param {object[]} adapted Rows emitted by the native adapter, which needs no more than the first track.
     * @param {Record<string, any>} native Native document with a board.
     * @returns {object[]} Canonical rows.
     */
    static project(adapted, native) {
        const { pcb } = native
        const idScope = Primitives.idScope(
            native,
            Primitives.sourceFormat(native)
        )
        const parts = AltiumPcbPartIds.byKey(idScope, pcb)
        const nets = new AltiumPcbNetIdentity(pcb, idScope)
        const rows = AltiumPcbPadProjection.project(
            AltiumPcbViaProjection.project(
                AltiumPcbProjection.#describeBoard(nets.project(adapted), pcb),
                pcb
            ),
            native
        )
        const board = rows.find((row) => row.type === 'pcb_board')
        const traces = new AltiumPcbTrackProjection(
            pcb,
            idScope,
            nets,
            parts
        ).rows(pcb.tracks)
        const additions = [
            ...AltiumPcbPartDrawing.rows(
                pcb,
                idScope,
                parts,
                new AltiumPcbDrawingLayers(pcb)
            ),
            ...AltiumPcbPartCopper.rows(pcb, idScope, parts, nets, traces),
            ...AltiumPcbPartKeepouts.rows(pcb, idScope, parts),
            ...AltiumPcbTextProjection.rows(pcb, idScope, parts),
            ...AltiumPcbModelProjection.rows(
                pcb,
                idScope,
                parts,
                Primitives.number(board?.thickness, 0)
            )
        ]

        return [
            ...AltiumPcbTrackProjection.insert(
                rows.map(AltiumPcbDeepLayers.named),
                traces
            ),
            ...additions.map(AltiumPcbDeepLayers.named)
        ]
    }

    /**
     * States the number of copper layers and the way of the outline. The adapter
     * counts every entry of the stack, so also dielectrics, solder mask, paste,
     * and overlays, and it leaves out the arcs of the outline. An outline of
     * rows consists of points, so points along the arcs stand for them. The
     * names of rows count inner layers from the top, so the board also states
     * which number each of them has in Altium.
     * @param {object[]} rows Rows of one board.
     * @param {Record<string, any>} pcb Native board.
     * @returns {object[]}
     */
    static #describeBoard(rows, pcb) {
        const { count, layerIds } = new AltiumPcbCopperLayers(pcb)
        const corners = AltiumPcbOutlinePath.corners(
            Primitives.array(pcb.boardOutline?.segments)
        )
        const outline = corners.map(({ x, y }) => Primitives.milPoint(x, y))

        return rows.map((row) =>
            row.type === 'pcb_board'
                ? {
                      ...row,
                      num_layers: count,
                      ...(layerIds.length
                          ? { altium_copper_layer_ids: layerIds }
                          : {}),
                      ...(outline.length ? { outline } : {})
                  }
                : row
        )
    }
}

Object.freeze(AltiumPcbProjection.prototype)
Object.freeze(AltiumPcbProjection)
