// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbTextLetters } from './PcbTextLetters.mjs'
import { SvgElementEditor } from './SvgElementEditor.mjs'

const STROKE_FONT = 0
const PLAIN_TEXT = ' class="pcb-text '
const WEIGHT = / font-weight="([^"]+)"/u

/**
 * Draws the letters of texts by the kind of their font. A stroke font has
 * lines for letters. An outline font has a weight, and Altium sets its letters
 * apart by their widths alone.
 */
export class PcbTextFontComposite {
    /**
     * Takes away what the records of texts in a stroke font state about
     * outline fonts: the weight of the letters and the filled area around
     * them. Altium draws neither. The style sheet of the drawing says how bold
     * such texts are. All texts keep their place in the list, and with it
     * their numbers.
     * @param {Record<string, any>} documentModel PCB document.
     * @returns {Record<string, any>} The same document when it has no such texts.
     */
    static withoutOutlineStyle(documentModel) {
        const texts = documentModel?.pcb?.texts || []
        const isStyled = (text) =>
            text?.fontType === STROKE_FONT &&
            Boolean(text.fontWeight || text.isInverted)
        if (!texts.some(isStyled)) return documentModel

        return {
            ...documentModel,
            pcb: {
                ...documentModel.pcb,
                texts: texts.map((text) =>
                    isStyled(text)
                        ? { ...text, fontWeight: undefined, isInverted: false }
                        : text
                )
            }
        }
    }

    /**
     * Gives plain outline texts the letters that Altium draws. Every rule of a
     * style sheet wins over the attribute with the weight, so the weight also
     * stands in the style of the text. Browsers move single pairs of letters
     * together and join spaces, so such texts became too short. Only texts in
     * an outline font state a weight.
     * @param {string} markup Rendered board.
     * @param {Record<string, any>} documentModel PCB document of the markup.
     * @returns {string}
     */
    static apply(markup, documentModel) {
        if (!documentModel?.pcb?.texts?.some((text) => text?.fontWeight)) {
            return markup
        }

        return SvgElementEditor.replace(markup, PLAIN_TEXT, (tag) => {
            const weight = WEIGHT.exec(tag)?.[1]
            if (!weight) return tag

            return (
                tag.slice(0, -1) +
                PcbTextLetters.attributes(`font-weight:${weight};`) +
                '>'
            )
        })
    }
}

Object.freeze(PcbTextFontComposite.prototype)
Object.freeze(PcbTextFontComposite)
