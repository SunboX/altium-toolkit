// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { PcbPrimitiveOutline } from './PcbPrimitiveOutline.mjs'
import { SvgElementEditor } from './SvgElementEditor.mjs'

const MARK = 'keepout-'
const MARKED_START = ` data-net-index="${MARK}`
const MARKED_NET = / data-net-index="keepout-(\d+)"/u
// What a keepout has in common with the element that it replaces.
const KEPT_ATTRIBUTES =
    / data-(?:element-key|layer-key|layer-display-name|layer-id)="[^"]*"/gu
const PATH_DATA = / d="([^"]*)"/u
const NEXT_GROUP = '<g class="pcb-footprints">'
// Keepouts look the same as those of KiCad and CircuitJSON boards.
const STYLE = [
    ['fill', '#d24646'],
    ['fill-opacity', 0.1],
    ['fill-rule', 'evenodd'],
    ['stroke', '#d24646'],
    ['stroke-opacity', 0.74],
    ['stroke-width', 1.2],
    // Lengths of non-scaling strokes are screen pixels.
    ['stroke-dasharray', '5 3'],
    ['vector-effect', 'non-scaling-stroke'],
    ['pointer-events', 'none']
]
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('')
const OPPOSITE_OPACITY = 0.45

/**
 * Draws the keepouts on copper layers as areas above the copper. The
 * historical renderer draws them like copper. They are no copper and nothing
 * to select, so they carry no net and no part and take no pointer events.
 */
export class PcbKeepoutComposite {
    /**
     * Renders a document whose keepouts the renderer can find again.
     * @template T
     * @param {Record<string, any>} documentModel PCB document.
     * @param {(documentModel: Record<string, any>) => T} render Historical renderer.
     * @param {(rendered: T, finish: (markup: string, options?: Record<string, any>) => string) => T} apply Finishes the rendered markup.
     * @returns {T} Rendered result, untouched for boards without such keepouts.
     */
    static render(documentModel, render, apply) {
        const keepouts = []
        const marked = AltiumPcbKeepouts.replaceOnCopper(
            documentModel,
            (object, kind) => {
                keepouts.push({ object, kind })
                // The renderer states this index as it is. Everything else
                // stays, so the other objects keep their numbers and groups.
                return [
                    {
                        ...object,
                        netName: undefined,
                        netIndex: MARK + (keepouts.length - 1)
                    }
                ]
            }
        )
        if (!keepouts.length) return render(documentModel)

        const isMirrored = Number(marked.pcb.textGroupTransform?.scaleX) < 0

        return apply(render(marked), (markup, options) =>
            PcbKeepoutComposite.#move(markup, keepouts, isMirrored, options)
        )
    }

    /**
     * Moves the marked elements out of the copper into a group of their own.
     * @param {string} markup Historical renderer markup.
     * @param {{ object: Record<string, any>, kind: string }[]} keepouts Keepouts by their marks.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @param {{ side?: string, layerView?: object }} [options] Render options.
     * @returns {string}
     */
    static #move(markup, keepouts, isMirrored, options) {
        const opposite = []
        const visible = []
        const move = (element) => {
            const mark = Number(MARKED_NET.exec(element)[1])
            const { object, kind } = keepouts[mark]
            const isVisible = PcbKeepoutComposite.#isVisible(object, options)
            const area = PcbKeepoutComposite.#area(object, kind, isMirrored)
            const drawn =
                `<path class="pcb-keepout${isVisible ? '' : ' pcb-keepout--opposite'}"` +
                ' data-primitive="keepout"' +
                element.match(KEPT_ATTRIBUTES).join('') +
                ` d="${area ?? PATH_DATA.exec(element)[1]}"` +
                STYLE +
                (isVisible ? '' : ` opacity="${OPPOSITE_OPACITY}"`) +
                ' />'
            ;(isVisible ? visible : opposite).push(drawn)

            return ''
        }
        const copper = SvgElementEditor.replace(markup, MARKED_START, move)
        const drawn = [...opposite, ...visible]
        if (!drawn.length) return copper

        return copper.replace(
            NEXT_GROUP,
            (next) =>
                '<g class="pcb-keepouts">' + drawn.join('') + '</g>' + next
        )
    }

    /**
     * Returns whether a keepout lies on the side that the drawing shows.
     * @param {Record<string, any>} object Keepout.
     * @param {{ side?: string, layerView?: object }} [options] Render options.
     * @returns {boolean}
     */
    static #isVisible({ layerId, layerCode }, options) {
        if (options?.layerView) return true

        // Boards prepared for the bottom side count their layers backwards.
        return options?.side === 'bottom' || layerCode < 0
            ? PcbLayerGroups.isBottomCopper(layerId)
            : PcbLayerGroups.isTopCopper(layerId)
    }

    /**
     * Describes the area of a keepout. Regions are drawn as areas already.
     * @param {Record<string, any>} object Keepout.
     * @param {string} kind Collection of the keepout.
     * @param {boolean} isMirrored Whether the board is seen from below.
     * @returns {string | null} Path data, or null for a region.
     */
    static #area(object, kind, isMirrored) {
        if (kind === 'tracks') return PcbPrimitiveOutline.track(object)
        if (kind === 'arcs') return PcbPrimitiveOutline.arc(object, isMirrored)
        return kind === 'fills' ? PcbPrimitiveOutline.fill(object) : null
    }
}

Object.freeze(PcbKeepoutComposite.prototype)
Object.freeze(PcbKeepoutComposite)
