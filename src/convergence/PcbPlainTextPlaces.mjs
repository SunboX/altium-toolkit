// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'
import { PcbInvertedTextArea } from './PcbInvertedTextArea.mjs'
import { PcbTextLetters } from './PcbTextLetters.mjs'
import { SvgXmlCharacters } from './SvgXmlCharacters.mjs'

/**
 * Places plain texts in outline fonts as Altium does. The visible edge of the
 * first letter lies on the place of the text. Fonts leave room beside their
 * letters, and drawings count it to the letter, so such texts started too far
 * to the right.
 */
export class PcbPlainTextPlaces {
    /**
     * Moves the plain texts of a board back by the room before their first
     * letter. All texts keep their place in the list, and with it their
     * numbers.
     * @param {Record<string, any>} documentModel PCB document.
     * @returns {Record<string, any>} The same document when no text moves.
     */
    static apply(documentModel) {
        const { texts, embeddedFonts } = documentModel?.pcb ?? {}
        if (!Array.isArray(texts)) return documentModel

        const placed = texts.map((text) =>
            PcbPlainTextPlaces.#place(text, embeddedFonts)
        )
        if (placed.every((text, index) => text === texts[index])) {
            return documentModel
        }

        return {
            ...documentModel,
            pcb: { ...documentModel.pcb, texts: placed }
        }
    }

    /**
     * Places one text. Its angle counts clockwise with `y` pointing down, and
     * a mirrored text runs to the left.
     * @param {Record<string, any>} text Native text.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {Record<string, any>} The same text when it does not move.
     */
    static #place(text, embeddedFonts) {
        if (!PcbPlainTextPlaces.#startsAtPlace(text)) return text

        const room = PcbPlainTextPlaces.#room(text, embeddedFonts)
        if (!room) return text

        const angle = ((Number(text.rotation) || 0) * Math.PI) / 180
        const back = text.mirrored === true ? room : -room
        return {
            ...text,
            x: (Number(text.x) || 0) + back * Math.cos(angle),
            y: (Number(text.y) || 0) + back * Math.sin(angle)
        }
    }

    /**
     * Measures the room before the first letter. The lines of a text move
     * together, by the least room of them.
     * @param {Record<string, any>} text Native text.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {number} Room in mils, negative for a letter that reaches out.
     */
    static #room(text, embeddedFonts) {
        const letters = new PcbTextLetters(text, embeddedFonts)
        const rooms = SvgXmlCharacters.clean(text.text ?? '')
            .split(/\r?\n/u)
            .filter((line) => line.trim())
            .map((line) => letters.measure(line).left)

        return rooms.length
            ? Math.min(...rooms) * text.height * letters.scaleOf(text)
            : 0
    }

    /**
     * Tells whether a text is written from its place to the right. Inverted
     * texts have a filled area that places its letters.
     * @param {Record<string, any> | null | undefined} text Native text.
     * @returns {boolean}
     */
    static #startsAtPlace(text) {
        return (
            PcbInvertedTextArea.isOutline(text) &&
            !text.isInverted &&
            text.visible !== false &&
            Number(text.height) > 0 &&
            AltiumPcbTextAnchor.resolve(text).column === 'left'
        )
    }
}

Object.freeze(PcbPlainTextPlaces.prototype)
Object.freeze(PcbPlainTextPlaces)
