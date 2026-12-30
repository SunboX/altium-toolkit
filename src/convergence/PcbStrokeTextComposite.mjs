// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSvgUtils } from '../ui/PcbSvgUtils.mjs'
import { AltiumStrokeGlyphs } from './AltiumStrokeGlyphs.mjs'
import { AltiumStrokeLetters } from './AltiumStrokeLetters.mjs'
import { AltiumStrokeTextLines } from './AltiumStrokeTextLines.mjs'
import { PcbLayerViewPrimitives } from './PcbLayerViewPrimitives.mjs'

const START = '<text class="pcb-text '
const END = '</text>'
const INDEX = / data-element-key="pcb-text-(\d+)"/u
const DATA = / data-[\w-]+="[^"]*"/gu
const CLASS = /^<text class="([^"]*)"/u

/** Height of a capital letter in Arial, in parts of the font size. */
const CAPITAL_HEIGHT = 0.716

/** Widest pen that still counts as none, as in the 3D scene. */
const LEAST_PEN = 1

/** Colors of the drawing. A rule of a style sheet wins over them. */
const SILKSCREEN = 'var(--pcb-footprint-track-color)'
const COPPER = 'var(--pcb-surface-track-color)'

/**
 * Draws texts in stroke fonts with the lines that Altium Designer draws, as
 * wide as their pen. The historical renderer writes them in a system font,
 * whose letters are smaller and all equally bold. The characters stay in the
 * drawing as the title of the shape.
 */
export class PcbStrokeTextComposite {
    /**
     * Replaces the texts in stroke fonts. One that has letters without a known
     * shape stays a text of the system font in the right size and place.
     * @param {string} markup Rendered board or a part of it.
     * @param {Record<string, any>} documentModel PCB document of the markup.
     * @param {{ layerView?: Record<string, any>, isCopper?: boolean }} [options] The only drawn layer, if any, and whether the texts lie in the group of the outer copper layer.
     * @returns {string}
     */
    static apply(markup, documentModel, { layerView, isCopper = false } = {}) {
        const all = documentModel?.pcb?.texts
        if (!all?.some((text) => AltiumStrokeTextLines.isStroke(text))) {
            return markup
        }

        // The drawing of a single layer counts the texts of that layer alone.
        const texts = PcbLayerViewPrimitives.select(all, layerView)

        const parts = []
        let cursor = 0
        let start = markup.indexOf(START)
        while (start >= 0) {
            const end = markup.indexOf(END, start) + END.length
            const tag = markup.slice(start, markup.indexOf('>', start) + 1)
            const text = texts[Number(INDEX.exec(tag)?.[1])]
            if (text && AltiumStrokeTextLines.isStroke(text)) {
                parts.push(
                    markup.slice(cursor, start),
                    PcbStrokeTextComposite.#draw(
                        text,
                        tag,
                        isCopper ? COPPER : SILKSCREEN
                    )
                )
                cursor = end
            }
            start = markup.indexOf(START, end)
        }
        parts.push(markup.slice(cursor))
        return parts.join('')
    }

    /**
     * Draws one text. All its lines are one shape, so that strokes that cross
     * each other are no darker there, even in translucent colors.
     * @param {Record<string, any>} text Native text.
     * @param {string} tag Opening tag of the historical text.
     * @param {string} color Color of the strokes.
     * @returns {string}
     */
    static #draw(text, tag, color) {
        // Lines find their places before the text is mirrored and turned.
        const lines = AltiumStrokeTextLines.resolve({
            ...text,
            x: 0,
            y: 0,
            rotation: 0,
            mirrored: false
        })
        const font = text.strokeFontType
        const isKnown = lines.every((line) =>
            AltiumStrokeGlyphs.covers(line.text, font)
        )
        const height = Number(text.height) || 0
        if (!isKnown) {
            return PcbStrokeTextComposite.#systemText(text, tag, lines, height)
        }

        const pen = Math.max(Number(text.strokeWidth) || 0, LEAST_PEN)
        const label = lines.map((line) => line.text).join('\n')
        const path = lines
            .map((line) => PcbStrokeTextComposite.#path(line, height, font))
            .join('')
        const data = [...tag.matchAll(DATA)].map(([attribute]) => attribute)
        return (
            `<path class="${CLASS.exec(tag)[1]} pcb-text--stroke" ` +
            `transform="${PcbStrokeTextComposite.#transform(text)}" ` +
            `d="${path}" style="fill:none" stroke="${color}" ` +
            `stroke-width="${PcbSvgUtils.formatNumber(pen)}" ` +
            `stroke-linecap="round" stroke-linejoin="round"${data.join('')}>` +
            `<title>${PcbSvgUtils.escapeHtml(label)}</title></path>`
        )
    }

    /**
     * Writes a text with letters of the system font that are as high as those
     * of the stroke font.
     * @param {Record<string, any>} text Native text.
     * @param {string} tag Opening tag of the historical text.
     * @param {{ text: string, x: number, y: number }[]} lines Lines of the text.
     * @param {number} height Height of the text.
     * @returns {string}
     */
    static #systemText(text, tag, lines, height) {
        const attributes = {
            transform: PcbStrokeTextComposite.#transform(text),
            'font-size': PcbSvgUtils.formatNumber(height / CAPITAL_HEIGHT),
            'text-anchor': 'start',
            'dominant-baseline': 'alphabetic'
        }
        const placed = Object.entries(attributes).reduce(
            (edited, [name, value]) =>
                edited.replace(
                    new RegExp(` ${name}="[^"]*"`, 'u'),
                    ` ${name}="${value}"`
                ),
            tag
        )
        const content = lines
            .map(
                (line) =>
                    `<tspan x="${PcbSvgUtils.formatNumber(line.x)}" ` +
                    `y="${PcbSvgUtils.formatNumber(line.y)}">` +
                    `${PcbSvgUtils.escapeHtml(line.text)}</tspan>`
            )
            .join('')
        return `${placed}${content}${END}`
    }

    /**
     * Writes the strokes of a line. Files may state another width for letters
     * whose own is not certain, so the line gets as wide as that.
     * @param {{ text: string, x: number, y: number, width: number }} line Line of the text.
     * @param {number} height Height of the text.
     * @param {number} [font] Number of the stroke font in the record.
     * @returns {string}
     */
    static #path(line, height, font) {
        const own = AltiumStrokeLetters.width(line.text, height, font)
        const stretch = own > 0 ? line.width / own : 1

        return AltiumStrokeGlyphs.ways(line.text, height, font)
            .map((way) => {
                const points = way.map(
                    ([right, down]) =>
                        PcbSvgUtils.formatNumber(line.x + right * stretch) +
                        ' ' +
                        PcbSvgUtils.formatNumber(line.y + down)
                )
                return `M${points.join('L')}`
            })
            .join('')
    }

    /**
     * Places a text on the board.
     * @param {Record<string, any>} text Native text.
     * @returns {string}
     */
    static #transform(text) {
        const [x, y, angle] = [text.x, text.y, text.rotation].map((value) =>
            PcbSvgUtils.formatNumber(Number(value) || 0)
        )
        return (
            `translate(${x} ${y}) rotate(${angle})` +
            (text.mirrored === true ? ' scale(-1 1)' : '')
        )
    }
}

Object.freeze(PcbStrokeTextComposite.prototype)
Object.freeze(PcbStrokeTextComposite)
