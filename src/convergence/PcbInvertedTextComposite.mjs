// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbSvgUtils } from '../ui/PcbSvgUtils.mjs'
import { PcbInvertedTextArea } from './PcbInvertedTextArea.mjs'
import { PcbLayerViewPrimitives } from './PcbLayerViewPrimitives.mjs'
import { PcbTextLetters } from './PcbTextLetters.mjs'

const INVERTED = ' pcb-text--inverted" '
const INDEX = / data-element-key="pcb-text-(\d+)"/u
const CUT_OUT = /( id="|url\(#)pcb-text-knockout-\d+/gu
const MASK_ID = /<mask id="([^"]*)"/u
const FONT_SIZE = / font-size="([\d.]+)"/u

/**
 * Fits the filled areas of inverted outline texts to their letters. The
 * historical renderer measures the letters in whatever font the browser has
 * ready. A font that comes with the board is loaded only after the first
 * drawing, so its areas did not fit and changed with the next one.
 */
export class PcbInvertedTextComposite {
    /**
     * Draws the inverted outline texts in rendered markup again. The
     * historical renderer counts the cut-outs of every group of texts from 0.
     * They get the numbers of their texts here, since two texts of a drawing
     * with the same name for their cut-outs show the same letters.
     * @param {string} markup Rendered board or texts.
     * @param {Record<string, any>} documentModel PCB document of the markup.
     * @param {Record<string, any>} [layerView] The only drawn layer, if any.
     * @returns {string}
     */
    static apply(markup, documentModel, layerView) {
        const pcb = documentModel?.pcb
        if (!pcb?.texts?.some((text) => text?.isInverted)) return markup

        const texts = PcbLayerViewPrimitives.select(pcb.texts, layerView)
        const parts = []
        let cursor = 0
        let found = markup.indexOf(INVERTED)
        while (found >= 0) {
            const start = markup.lastIndexOf('<g ', found)
            const end = markup.indexOf('</g>', found)
            const rendered = markup.slice(start, end)
            const [, number] = INDEX.exec(rendered)
            const group = rendered.replace(
                CUT_OUT,
                `$1pcb-text-knockout-${number}`
            )
            const text = texts[number]
            parts.push(
                markup.slice(cursor, start),
                PcbInvertedTextArea.isFilled(text)
                    ? PcbInvertedTextComposite.#draw(
                          group,
                          text,
                          pcb.embeddedFonts
                      )
                    : group
            )
            cursor = end
            found = markup.indexOf(INVERTED, cursor)
        }

        parts.push(markup.slice(cursor))
        return parts.join('')
    }

    /**
     * Draws one text with the place and the identity of the rendered one.
     * @param {string} group Rendered text without its closing tag.
     * @param {Record<string, any>} text Native text.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {string} Drawn text without its closing tag.
     */
    static #draw(group, text, embeddedFonts) {
        const letters = new PcbTextLetters(text, embeddedFonts)
        const size = PcbInvertedTextComposite.#fontSize(group, text, letters)
        const { lines, place } = PcbInvertedTextArea.resolve(
            text,
            letters,
            size
        )
        const id = MASK_ID.exec(group)[1]
        const number = PcbSvgUtils.formatNumber
        const area = ` x="${number(place.x)}" y="${number(place.y)}" width="${number(place.width)}" height="${number(place.height)}"`

        return (
            group.slice(0, group.indexOf('>') + 1) +
            `<mask id="${id}" maskUnits="userSpaceOnUse" mask-type="luminance"${area}>` +
            `<rect class="pcb-text__knockout-mask-fill"${area} fill="#fff" />` +
            PcbInvertedTextComposite.#letters(
                lines.map((line) => line.text),
                place,
                size,
                letters.font
            ) +
            '</mask>' +
            `<rect class="pcb-text__knockout-fill"${area} mask="url(#${id})" />`
        )
    }

    /**
     * Draws the letters that are cut out of the area.
     * @param {string[]} lines Characters of the lines.
     * @param {{ baseline: number, step: number, starts: number[] }} place Place of the lines.
     * @param {number} size Font size.
     * @param {{ family: string, weight: number, style: string }} font Font of the letters.
     * @returns {string}
     */
    static #letters(lines, { baseline, step, starts }, size, font) {
        const number = PcbSvgUtils.formatNumber
        const content = lines.map(PcbSvgUtils.escapeHtml)

        return (
            `<text class="pcb-text__knockout-glyphs" x="${number(starts[0])}" y="${number(baseline)}"` +
            ` font-size="${number(size)}" font-family="${PcbSvgUtils.escapeHtml(font.family)}"` +
            ` font-weight="${font.weight}"` +
            (font.style === 'normal' ? '' : ` font-style="${font.style}"`) +
            ` text-anchor="start" dominant-baseline="alphabetic" fill="#000"${PcbTextLetters.spacing}>` +
            (lines.length === 1
                ? content[0]
                : content
                      .map(
                          (line, index) =>
                              `<tspan x="${number(starts[index])}" y="${number(baseline + index * step)}">${line}</tspan>`
                      )
                      .join('')) +
            '</text>'
        )
    }

    /**
     * Resolves the size of the font. The renderer knows it already unless the
     * font comes with the board under a name that it did not recognize.
     * @param {string} group Rendered text.
     * @param {Record<string, any>} text Native text.
     * @param {PcbTextLetters} letters Letters of the text.
     * @returns {number} Size in mils.
     */
    static #fontSize(group, text, letters) {
        const rendered = Number(FONT_SIZE.exec(group)?.[1])
        if (text.trueTypeFontScale || text.fontMetrics || !letters.scale) {
            return rendered
        }

        return Number(text.height) > 0
            ? Number(text.height) * letters.scale
            : rendered
    }
}

Object.freeze(PcbInvertedTextComposite.prototype)
Object.freeze(PcbInvertedTextComposite)
