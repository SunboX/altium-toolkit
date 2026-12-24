// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSvgUtils } from '../ui/PcbSvgUtils.mjs'
import { AltiumPcbFillCorners } from './AltiumPcbFillCorners.mjs'
import { PcbLayerViewPrimitives } from './PcbLayerViewPrimitives.mjs'
import { SvgElementEditor } from './SvgElementEditor.mjs'

const FILL_START = ' data-element-key="pcb-fill-'
const FILL_ELEMENT =
    /^<rect class="[^"]*"( x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*" rx="[^"]*")[^>]* data-element-key="pcb-fill-(\d+)"/u

/**
 * Turns the fills of rendered boards that lie at an angle. The historical
 * renderer draws the box around them.
 */
export class PcbTurnedFillComposite {
    /**
     * Turns the drawn fills that list their corners.
     * @param {string} markup Historical renderer markup.
     * @param {Record<string, any>} documentModel PCB document of the markup.
     * @param {Record<string, any>} [layerView] The only drawn layer, if any.
     * @returns {string}
     */
    static apply(markup, documentModel, layerView) {
        const turned = new Map()
        for (const [index, fill] of PcbLayerViewPrimitives.select(
            documentModel?.pcb?.fills || [],
            layerView
        ).entries()) {
            const rectangle = AltiumPcbFillCorners.measure(fill)
            if (rectangle) turned.set(String(index), rectangle)
        }
        if (!turned.size) return markup

        return SvgElementEditor.replace(markup, FILL_START, (element) => {
            const [, place, index] = FILL_ELEMENT.exec(element) || []
            const rectangle = turned.get(index)

            return rectangle
                ? element.replace(place, () =>
                      PcbTurnedFillComposite.#place(rectangle)
                  )
                : element
        })
    }

    /**
     * Describes the place of a turned rectangle with the rounded corners of
     * the historical renderer.
     * @param {{ x: number, y: number, width: number, height: number, rotation: number }} rectangle Center, sides, and angle.
     * @returns {string} SVG attributes.
     */
    static #place({ x, y, width, height, rotation }) {
        const number = PcbSvgUtils.formatNumber
        const attributes = Object.entries({
            x: number(x - width / 2),
            y: number(y - height / 2),
            width: number(width),
            height: number(height),
            rx: number(Math.min(width, height) / 6),
            transform: `rotate(${number(rotation)} ${number(x)} ${number(y)})`
        })

        return attributes.map(([name, value]) => ` ${name}="${value}"`).join('')
    }
}

Object.freeze(PcbTurnedFillComposite.prototype)
Object.freeze(PcbTurnedFillComposite)
