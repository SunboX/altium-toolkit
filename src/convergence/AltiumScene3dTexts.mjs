// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbTextAnchor } from './AltiumPcbTextAnchor.mjs'
import { PcbInvertedTextArea } from './PcbInvertedTextArea.mjs'
import { PcbTextLetters } from './PcbTextLetters.mjs'
import { PcbScene3dTextBoxLayoutResolver } from '../ui/PcbScene3dTextBoxLayoutResolver.mjs'

/** Sides of the outer copper layers by their Altium number. */
const COPPER_SIDES = new Map([
    [1, 'top'],
    [32, 'bottom']
])
const STROKE_FONT = 0
/** Font size in parts of the text height when no font states it. */
const DEFAULT_FONT_SCALE = 0.895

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
        return (Array.isArray(pcb?.texts) ? pcb.texts : [])
            .filter(AltiumScene3dTexts.#isShownOnCopper)
            .map((text) =>
                AltiumScene3dTexts.state(
                    AltiumScene3dTexts.#row(text),
                    pcb.embeddedFonts
                )
            )
    }

    /**
     * Completes one text of the scene.
     * @param {Record<string, any>} text Text that belongs to the scene.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {Record<string, any>} The same text.
     */
    static state(text, embeddedFonts) {
        // The angles are relative to the board, even if the glyphs are mirrored.
        text.rotationFrame = 'board'
        AltiumScene3dTexts.#applyMeasuredStrokeSpan(text)
        if (PcbInvertedTextArea.isFilled(text)) {
            text.invertedArea = AltiumScene3dTexts.#invertedArea(
                text,
                embeddedFonts
            )
        }
        return text
    }

    /**
     * Tells whether a text shows something on an outer copper layer.
     * @param {Record<string, any> | null | undefined} text Native text.
     * @returns {boolean}
     */
    static #isShownOnCopper(text) {
        return (
            COPPER_SIDES.has(Number(text?.layerId)) &&
            text.visible !== false &&
            text.isPlaceholder !== true &&
            String(text.text ?? '').trim() !== ''
        )
    }

    /**
     * Builds the row of one copper text. Native places count `y` down and
     * native angles run clockwise, angles of the scene run counter-clockwise.
     * Altium puts the first baseline on the place of a text. Only a text frame
     * can hold its text at the center or at the top. An inverted one keeps its
     * place, since its area is counted from there.
     * @param {Record<string, any>} text Native text.
     * @returns {Record<string, any>}
     */
    static #row(text) {
        const height = Math.max(Number(text.height) || 0, 1)
        const textBox = PcbScene3dTextBoxLayoutResolver.resolve(text)
        const value = String(text.text)
        const anchor = AltiumPcbTextAnchor.resolve(
            PcbInvertedTextArea.isFilled(text)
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
            side: COPPER_SIDES.get(Number(text.layerId)),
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
        const fontSize =
            text.sizeX * AltiumScene3dTexts.#fontScale(text, letters)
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

    /**
     * Resolves the font size in parts of the text height as the drawing does.
     * @param {Record<string, any>} text Text that belongs to the scene.
     * @param {PcbTextLetters} letters Letters of the text.
     * @returns {number}
     */
    static #fontScale(text, letters) {
        return Number(
            [
                text.trueTypeFontScale,
                text.fontMetrics?.emScaleFromPcbHeight,
                letters.scale
            ].find((scale) => Number(scale) > 0) ?? DEFAULT_FONT_SCALE
        )
    }

    /**
     * Transfers an auto-sized single-line envelope onto the stroke glyph run.
     * Each end includes the border and one pen width outside its centerlines.
     * @param {Record<string, any>} text Text that belongs to the scene.
     */
    static #applyMeasuredStrokeSpan(text) {
        if (
            text.isFrame !== false ||
            text.fontType !== STROKE_FONT ||
            text.isInverted ||
            text.useInvertedRectangle ||
            text.isPlaceholder ||
            !(
                text.textboxRectWidth > 0 &&
                text.strokeWidth > 0 &&
                text.textBorderMil >= 0
            ) ||
            /^\s|\s$|[\r\n]/u.test(text.text)
        ) {
            return
        }
        const span =
            text.textboxRectWidth - 2 * (text.strokeWidth + text.textBorderMil)
        if (Number.isFinite(span) && span >= 0) {
            text.strokeSpanMil = span
        }
    }
}

Object.freeze(AltiumScene3dTexts.prototype)
Object.freeze(AltiumScene3dTexts)
