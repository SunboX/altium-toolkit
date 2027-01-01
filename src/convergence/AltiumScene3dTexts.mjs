// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'
import { AltiumStrokeTextLines } from './AltiumStrokeTextLines.mjs'
import { PcbInvertedTextArea } from './PcbInvertedTextArea.mjs'
import { PcbTextLetters } from './PcbTextLetters.mjs'
import { PcbScene3dTextBoxLayoutResolver } from '../ui/PcbScene3dTextBoxLayoutResolver.mjs'

/** Sides of the outer copper layers by their Altium number. */
const COPPER_SIDES = new Map([
    [1, 'top'],
    [32, 'bottom']
])

/** Sides of the solder mask layers by their Altium number. */
const MASK_SIDES = new Map([
    [37, 'top'],
    [38, 'bottom']
])

/**
 * States the texts of a 3D scene the way that its viewers draw them.
 */
export class AltiumScene3dTexts {
    /**
     * Builds the texts on both outer copper layers. They have the fields of
     * overlay texts. Inner layers cannot be seen and stay out.
     * @param {Record<string, any> | null | undefined} pcb Native board.
     * @returns {Record<string, any>[]}
     */
    static copper(pcb) {
        return AltiumScene3dTexts.#onLayers(pcb, COPPER_SIDES)
    }

    /**
     * Builds the field of a scene detail with the texts on both solder mask
     * layers. These layers are stored inverted, so letters open the mask.
     * @param {Record<string, any> | null | undefined} pcb Native board.
     * @returns {{ maskTexts?: Record<string, any>[] }} Rows like those of copper texts. Nothing for boards without such a text.
     */
    static maskDetail(pcb) {
        const maskTexts = AltiumScene3dTexts.#onLayers(pcb, MASK_SIDES)
        return maskTexts.length ? { maskTexts } : {}
    }

    /**
     * Builds the texts that show something on two layers.
     * @param {Record<string, any> | null | undefined} pcb Native board.
     * @param {Map<number, 'top' | 'bottom'>} sides Side of each layer.
     * @returns {Record<string, any>[]}
     */
    static #onLayers(pcb, sides) {
        return (Array.isArray(pcb?.texts) ? pcb.texts : [])
            .filter(
                (text) =>
                    sides.has(Number(text?.layerId)) &&
                    AltiumScene3dTexts.#isShown(text)
            )
            .flatMap((text) =>
                AltiumScene3dTexts.state(
                    AltiumScene3dTexts.#row(
                        text,
                        sides.get(Number(text.layerId))
                    ),
                    pcb.embeddedFonts
                )
            )
    }

    /**
     * Completes one text of the scene. A text in a stroke font becomes a row
     * per line, which starts at the place of its feet and states its width.
     * @param {Record<string, any>} text Text that belongs to the scene.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {Record<string, any>[]}
     */
    static state(text, embeddedFonts) {
        // The angles are relative to the board, even if the glyphs are mirrored.
        text.rotationFrame = 'board'
        if (AltiumStrokeTextLines.isStroke(text)) {
            return AltiumScene3dTexts.#strokeRows(text)
        }
        if (PcbInvertedTextArea.isFilled(text)) {
            text.invertedArea = AltiumScene3dTexts.#invertedArea(
                text,
                embeddedFonts
            )
        }
        return [text]
    }

    /**
     * States the lines of a text in a stroke font. Angles of the scene run
     * counter-clockwise, native angles clockwise.
     * @param {Record<string, any>} text Text that belongs to the scene.
     * @returns {Record<string, any>[]}
     */
    static #strokeRows(text) {
        return AltiumStrokeTextLines.resolve({
            ...text,
            rotation: -(Number(text.rotation) || 0)
        }).map(({ text: value, x, y, width }) => ({
            ...text,
            text: value,
            value,
            x,
            y,
            hAlign: 'left',
            vAlign: 'baseline',
            strokeSpanMil: width
        }))
    }

    /**
     * Tells whether a text shows something.
     * @param {Record<string, any>} text Native text.
     * @returns {boolean}
     */
    static #isShown(text) {
        return (
            text.visible !== false &&
            text.isPlaceholder !== true &&
            String(text.text ?? '').trim() !== ''
        )
    }

    /**
     * Builds the row of one text. Native places count `y` down and
     * native angles run clockwise, angles of the scene run counter-clockwise.
     * Altium puts the first baseline on the place of a text. Only a text frame
     * can hold its text at the center or at the top. An inverted one keeps its
     * place, since its area is counted from there, and so does one in a stroke
     * font, whose lines find their own.
     * @param {Record<string, any>} text Native text.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {Record<string, any>}
     */
    static #row(text, side) {
        const height = Math.max(Number(text.height) || 0, 1)
        const textBox = PcbScene3dTextBoxLayoutResolver.resolve(text)
        const value = String(text.text)
        const anchor = AltiumPcbTextAnchor.resolve(
            PcbInvertedTextArea.isFilled(text) ||
                AltiumStrokeTextLines.isStroke(text)
                ? { ...text, isFrame: false }
                : text
        )

        return {
            ...text,
            x: anchor.x,
            y: anchor.y,
            ...(textBox ? { textBox } : {}),
            text: value,
            value,
            sizeX: height,
            sizeY: height,
            thickness: Math.max(Number(text.strokeWidth) || 0, 1),
            hAlign: anchor.column,
            vAlign: anchor.row === 'bottom' ? 'baseline' : anchor.row,
            mirrored: text.mirrored === true,
            side,
            rotation: (((360 - (Number(text.rotation) || 0)) % 360) + 360) % 360
        }
    }

    /**
     * States the filled area of an inverted text and the lines that are cut
     * out of it, as in the drawing of the board. All places count from the
     * place of the text, to the right and down, before the text is mirrored
     * and turned.
     * @param {Record<string, any>} text Text that belongs to the scene.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {{ x: number, y: number, width: number, height: number, fontSize: number, lines: { text: string, x: number, y: number, width: number }[] }} Upper left corner and size of the area, and per line its characters, baseline, left edge, and width of what is visible.
     */
    static #invertedArea(text, embeddedFonts) {
        const letters = new PcbTextLetters(text, embeddedFonts)
        const fontSize = text.sizeX * letters.scaleOf(text)
        const { lines, place } = PcbInvertedTextArea.resolve(
            text,
            letters,
            fontSize
        )

        return {
            x: place.x,
            y: place.y,
            width: place.width,
            height: place.height,
            fontSize,
            lines: lines
                .map(({ text: characters, left, right }, index) => ({
                    text: characters.trim(),
                    x: place.starts[index] + left,
                    y: place.baseline + index * place.step,
                    width: right - left
                }))
                .filter(({ width }) => width > 0)
        }
    }
}

Object.freeze(AltiumScene3dTexts.prototype)
Object.freeze(AltiumScene3dTexts)
