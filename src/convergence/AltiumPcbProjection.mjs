// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbModelProjection } from './AltiumPcbModelProjection.mjs'
import { AltiumPcbNetIdentity } from './AltiumPcbNetIdentity.mjs'
import { AltiumPcbPadProjection } from './AltiumPcbPadProjection.mjs'
import { AltiumPcbPartIds } from './AltiumPcbPartIds.mjs'
import { AltiumPcbRoutingProjection } from './AltiumPcbRoutingProjection.mjs'
import { AltiumPcbTextProjection } from './AltiumPcbTextProjection.mjs'
import { AltiumPcbViaProjection } from './AltiumPcbViaProjection.mjs'

/**
 * Completes the board rows of the historical adapter with what the native
 * board states about nets, copper layers, pads, texts, and 3D models.
 */
export class AltiumPcbProjection {
    /**
     * Corrects the rows of one board and adds the missing ones.
     * @param {object[]} adapted Rows emitted by the native adapter.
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
        // Sources of tracks are told apart by their net, so nets come first.
        const connected = new AltiumPcbNetIdentity(pcb, idScope).project(
            adapted
        )
        const rows = AltiumPcbPadProjection.project(
            AltiumPcbRoutingProjection.project(
                AltiumPcbViaProjection.project(connected, pcb),
                native
            ),
            native
        )
        const board = rows.find((row) => row.type === 'pcb_board')

        return [
            ...rows,
            ...AltiumPcbTextProjection.rows(pcb, idScope, parts),
            ...AltiumPcbModelProjection.rows(
                pcb,
                idScope,
                parts,
                Primitives.number(board?.thickness, 0)
            )
        ]
    }
}

Object.freeze(AltiumPcbProjection.prototype)
Object.freeze(AltiumPcbProjection)
