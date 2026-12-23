// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSvgUtils } from '../ui/PcbSvgUtils.mjs'
import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'
import { AltiumPcbContourArcs } from './AltiumPcbContourArcs.mjs'
import { SvgElementEditor } from './SvgElementEditor.mjs'

const MARK = 'arc-'
const MARKED_START = ` data-net-index="${MARK}`
const MARKED_NET = / data-net-index="arc-(\d+)"/u
// The turn of an SVG arc: larger than half a circle, and with the clock.
const TURN = /( A \S+ \S+ 0) [01] [01] /u

/**
 * Draws the arcs of boards along their stated way. The historical renderer
 * takes the shorter way between the ends of an arc, turns some half circles
 * over, and takes the arcs of regions for the rest of their circle.
 */
export class PcbArcComposite {
    /**
     * Renders a document whose arcs the renderer can find again, and whose
     * contours it cannot misread.
     * @template T
     * @param {Record<string, any>} documentModel PCB document.
     * @param {(documentModel: Record<string, any>) => T} render Historical renderer.
     * @param {(rendered: T, finish: (markup: string) => string) => T} apply Finishes the rendered markup.
     * @returns {T} Rendered result, untouched for boards whose arcs the renderer draws well.
     */
    static render(documentModel, render, apply) {
        const pcb = documentModel?.pcb
        if (!pcb) return render(documentModel)

        const isMirrored = Number(pcb.textGroupTransform?.scaleX) < 0
        const drawn = PcbArcComposite.#contours(pcb, isMirrored)
        const marked = []
        const arcs = (pcb.arcs || []).map((arc) => {
            const sweep = AltiumPcbArcSweep.measure(arc || {}, isMirrored)
            if (!AltiumPcbArcSweep.isAmbiguous(sweep)) return arc

            marked.push({ sweep, netIndex: arc.netIndex })
            // The renderer states this index as it is, even for the copies
            // that it makes of the arcs of parts.
            return {
                ...arc,
                netName: PcbArcComposite.#netName(arc, pcb.nets),
                netIndex: MARK + (marked.length - 1)
            }
        })
        if (!marked.length) return render({ ...documentModel, pcb: drawn })

        return apply(
            render({ ...documentModel, pcb: { ...drawn, arcs } }),
            (markup) => PcbArcComposite.#turn(markup, marked)
        )
    }

    /**
     * States the arcs of the outline, of copper polygons, and of regions in
     * the way that the renderer reads them.
     * @param {Record<string, any>} pcb Board, or a view of it.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @returns {Record<string, any>}
     */
    static #contours(pcb, isMirrored) {
        const outlined = (owner) =>
            Array.isArray(owner?.segments)
                ? {
                      ...owner,
                      segments: AltiumPcbContourArcs.segments(
                          owner.segments,
                          isMirrored
                      )
                  }
                : owner
        const drawn = { ...pcb, boardOutline: outlined(pcb.boardOutline) }
        if (Array.isArray(pcb.polygons)) {
            drawn.polygons = pcb.polygons.map(outlined)
        }
        for (const kind of ['regions', 'shapeBasedRegions']) {
            if (!Array.isArray(pcb[kind])) continue
            drawn[kind] = pcb[kind].map((region) =>
                AltiumPcbContourArcs.drawnRegion(region, isMirrored)
            )
        }

        return drawn
    }

    /**
     * Turns the marked arcs the right way and takes the marks off.
     * @param {string} markup Historical renderer markup.
     * @param {{ sweep: number, netIndex: unknown }[]} marked Arcs by their marks.
     * @returns {string}
     */
    static #turn(markup, marked) {
        return SvgElementEditor.replace(markup, MARKED_START, (element) => {
            const mark = Number(MARKED_NET.exec(element)[1])
            const { sweep, netIndex } = marked[mark]
            const isLarge = Number(AltiumPcbArcSweep.isLarge(sweep))
            const isClockwise = Number(sweep > 0)
            const net = String(netIndex ?? '')

            return element
                .replace(TURN, `$1 ${isLarge} ${isClockwise} `)
                .replace(MARKED_NET, () =>
                    net
                        ? ` data-net-index="${PcbSvgUtils.escapeHtml(net)}"`
                        : ''
                )
        })
    }

    /**
     * Finds the name of the net, which the mark hides from the renderer.
     * @param {{ netName?: string, netIndex?: unknown }} arc Arc primitive.
     * @param {{ netIndex?: unknown, name?: string }[]} [nets] Nets of the board.
     * @returns {string | undefined}
     */
    static #netName({ netName, netIndex }, nets) {
        const index = Number(netIndex)
        if (netName || !Number.isInteger(index)) return netName

        return nets?.findLast((net) => Number(net?.netIndex) === index)?.name
    }
}

Object.freeze(PcbArcComposite.prototype)
Object.freeze(PcbArcComposite)
