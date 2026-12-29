// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SfntLetters } from './SfntLetters.mjs'

const DEFAULT_FAMILY = 'Arial'
/** Font size in parts of the text height when no font states it. */
const DEFAULT_SCALE = 0.895
const MONOSPACE =
    /^(?:consolas|courier|courier new|menlo|monaco|liberation mono)$/iu
const ARIAL = /^arial\b/iu
const BOLD = 600
/** Size of the font in which a browser measures its own letters. */
const SAMPLE_SIZE = 1000
/** Letters stand apart by their widths alone. */
const SPACING = 'font-kerning:none;font-variant-ligatures:none'
/** Heights of letters that nothing states, in parts of the font size. */
const ESTIMATED = { top: 0.82, bottom: -0.18 }
/** What browsers do to the letters of a font that has no bold or italic. */
const ARTIFICIAL_SLANT = 1 / 4
const ARTIFICIAL_GROWTH = 1 / 64

/**
 * @typedef {{ left: number, right: number, top: number, bottom: number }} Edges
 * Visible edges in parts of the font size. They count from the start on the
 * baseline, to the right and up.
 */

/**
 * Measures the letters of an outline text the way that browsers draw them. A
 * font that comes with the board is measured in its file. A browser loads it
 * only after the first drawing and would measure another font until then.
 */
export class PcbTextLetters {
    /** Opened fonts, so that every drawing finds them again. */
    static #files = new WeakMap()

    #family
    #weight
    #isItalic
    #face
    #file = null
    #canvas

    /**
     * Finds the font of a text.
     * @param {Record<string, any>} text Native text.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     */
    constructor(text, embeddedFonts) {
        this.#family = PcbTextLetters.#familyName(
            text.fontFamily || text.fontName
        )
        this.#weight = Number(text.fontWeight) || (text.isBold ? 700 : 400)
        this.#isItalic = text.fontStyle
            ? text.fontStyle !== 'normal'
            : text.isItalic === true
        this.#face = this.#findFace(embeddedFonts)
        if (this.#face) {
            this.#file = PcbTextLetters.#open(this.#face.font)
        }
    }

    /**
     * Attributes that let a browser draw the letters of a text element as far
     * apart as they are measured here.
     * @returns {string}
     */
    static get spacing() {
        return PcbTextLetters.attributes()
    }

    /**
     * Writes these attributes for a text element with more style of its own.
     * @param {string} [style] Declarations, such as `font-weight:400;`.
     * @returns {string}
     */
    static attributes(style = '') {
        return ` xml:space="preserve" style="${style}${SPACING}"`
    }

    /**
     * Font size in parts of the text height, when the board states it.
     * @returns {number | null}
     */
    get scale() {
        return Number(this.#face?.font.metrics?.emScaleFromPcbHeight) || null
    }

    /**
     * Resolves the font size in parts of the text height as the drawing does.
     * @param {Record<string, any>} text Text whose letters these are.
     * @returns {number}
     */
    scaleOf(text) {
        return Number(
            [
                text.trueTypeFontScale,
                text.fontMetrics?.emScaleFromPcbHeight,
                this.scale
            ].find((scale) => Number(scale) > 0) ?? DEFAULT_SCALE
        )
    }

    /**
     * Names the font for a drawing. Letters that it does not have are taken
     * from the same fonts in which they are measured.
     * @returns {{ family: string, weight: number, style: string }} Values of CSS properties.
     */
    get font() {
        return {
            family: [`'${this.#family.replace(/['\\]/gu, '\\$&')}'`]
                .concat(this.#substitutes())
                .join(', '),
            weight: this.#weight,
            style: this.#isItalic ? 'italic' : 'normal'
        }
    }

    /**
     * Measures one line. Altium does not move single pairs of letters closer
     * together, so the letters follow each other by their widths alone.
     * @param {string} line Characters.
     * @returns {Edges} All edges are 0 for a blank line.
     */
    measure(line) {
        const edges = { left: [], right: [], top: [], bottom: [] }
        let start = 0
        for (const character of line) {
            const letter = this.#letter(character)
            if (letter.right > letter.left) {
                edges.left.push(start + letter.left)
                edges.right.push(start + letter.right)
                edges.top.push(letter.top)
                edges.bottom.push(letter.bottom)
            }
            start += letter.advance
        }

        return edges.left.length
            ? {
                  left: Math.min(...edges.left),
                  right: Math.max(...edges.right),
                  top: Math.max(...edges.top),
                  bottom: Math.min(...edges.bottom)
              }
            : { left: 0, right: 0, top: 0, bottom: 0 }
    }

    /**
     * Measures one letter.
     * @param {string} character Character.
     * @returns {Edges & { advance: number }}
     */
    #letter(character) {
        const code = character.codePointAt(0)
        const letter = this.#file?.letter(code)
        const measured = letter
            ? this.#drawn(code, { ...ESTIMATED, ...letter })
            : this.#systemLetter(character)

        return /\s/u.test(character)
            ? { ...measured, left: 0, right: 0 }
            : measured
    }

    /**
     * Applies what a browser does to the letters of an embedded font that is
     * less bold or less slanted than the text. It slants the thickened ones.
     * @param {number} code Unicode code point.
     * @param {Edges & { advance: number }} letter Letter of the font.
     * @returns {Edges & { advance: number }}
     */
    #drawn(code, letter) {
        if (letter.right <= letter.left) return letter

        const growth =
            this.#weight >= BOLD && this.#face.weight < BOLD
                ? ARTIFICIAL_GROWTH
                : 0
        const slant =
            this.#isItalic && !this.#face.isItalic ? ARTIFICIAL_SLANT : 0
        // Without an outline, all corners of the letter could be filled.
        const { left, right } = (slant && this.#file.slanted(code, slant)) || {
            left: letter.left + letter.bottom * slant,
            right: letter.right + letter.top * slant
        }
        const reach = growth * (1 + slant)

        return {
            advance: letter.advance,
            left: left - reach,
            right: right + reach,
            top: letter.top + growth,
            bottom: letter.bottom - growth
        }
    }

    /**
     * Measures a letter that does not come with the board in the font that the
     * browser has. Without a browser its width is estimated.
     * @param {string} character Character.
     * @returns {Edges & { advance: number }}
     */
    #systemLetter(character) {
        this.#canvas ??= this.#openCanvas()
        const metrics = this.#canvas?.measureText(character)
        const part = (value, other) =>
            Number.isFinite(value) ? value / SAMPLE_SIZE : other
        const advance = part(
            metrics?.width,
            MONOSPACE.test(this.#family) ? 0.62 : 0.56
        )

        return {
            advance,
            left: part(-metrics?.actualBoundingBoxLeft, 0),
            right: part(metrics?.actualBoundingBoxRight, advance),
            top: part(metrics?.actualBoundingBoxAscent, ESTIMATED.top),
            bottom: part(-metrics?.actualBoundingBoxDescent, ESTIMATED.bottom)
        }
    }

    /**
     * Prepares a browser for measuring, in a page as well as in a worker. An
     * embedded font is left out, since the letters in question are missing
     * there.
     * @returns {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null}
     */
    #openCanvas() {
        const { document, OffscreenCanvas } = globalThis
        const canvas =
            document?.createElement?.('canvas') ??
            (OffscreenCanvas ? new OffscreenCanvas(1, 1) : null)
        const context = canvas?.getContext?.('2d') ?? null
        if (context) {
            const { family, weight, style } = this.font
            const families = this.#file
                ? this.#substitutes().join(', ')
                : family
            context.textAlign = 'left'
            context.font = `${style} ${weight} ${SAMPLE_SIZE}px ${families}`
        }

        return context
    }

    /**
     * Lists the fonts that stand in for letters which the named one does not
     * have, as in the 3D view.
     * @returns {string[]}
     */
    #substitutes() {
        if (MONOSPACE.test(this.#family)) {
            return [
                'Menlo',
                'Monaco',
                "'Liberation Mono'",
                "'Courier New'",
                'monospace'
            ]
        }

        return ARIAL.test(this.#family)
            ? ["'Helvetica Neue'", 'Helvetica', 'Arial', 'sans-serif']
            : ['Arial', 'sans-serif']
    }

    /**
     * Finds the embedded font that a browser takes for the text. The slant
     * counts before the weight, and the last one of equal fonts wins.
     * @param {Record<string, any>[]} [embeddedFonts] Fonts that come with the board.
     * @returns {{ font: Record<string, any>, isItalic: boolean, weight: number, distance: number } | null}
     */
    #findFace(embeddedFonts) {
        const family = this.#family.toLowerCase()
        const faces = (Array.isArray(embeddedFonts) ? embeddedFonts : [])
            .filter(
                (font) =>
                    font?.payloadBase64 &&
                    PcbTextLetters.#familyName(font.name).toLowerCase() ===
                        family
            )
            .map((font) => this.#rate(font))

        return faces.reduce(
            (best, face) =>
                !best || face.distance <= best.distance ? face : best,
            null
        )
    }

    /**
     * Counts how far a font of the family is from the wanted slant and weight.
     * @param {Record<string, any>} font Embedded font.
     * @returns {{ font: Record<string, any>, isItalic: boolean, weight: number, distance: number }}
     */
    #rate(font) {
        const style = String(font.style || '')
        const isItalic = /italic|oblique/iu.test(style)
        const stated = Number(font.metrics?.weightClass)
        const weight = stated >= 100 ? stated : /bold/iu.test(style) ? 700 : 400

        return {
            font,
            isItalic,
            weight,
            distance:
                this.#weightDistance(weight) +
                (isItalic === this.#isItalic ? 0 : 10000)
        }
    }

    /**
     * Counts how far a weight is from the wanted one, by the rules of CSS.
     * Heavy texts prefer the heavier fonts and light ones the lighter fonts.
     * Between them, fonts of medium weight come first and heavy ones last.
     * @param {number} weight Weight of a font.
     * @returns {number}
     */
    #weightDistance(weight) {
        const wanted = this.#weight
        const more = weight - wanted
        if (more > 0 && (wanted < 400 || (wanted <= 500 && weight > 500))) {
            return 2000 + more
        }

        return more < 0 && wanted >= 400 ? 1000 - more : Math.abs(more)
    }

    /**
     * Opens the file of an embedded font once.
     * @param {Record<string, any>} font Embedded font.
     * @returns {SfntLetters | null}
     */
    static #open(font) {
        const files = PcbTextLetters.#files
        if (!files.has(font)) {
            files.set(font, SfntLetters.open(font.payloadBase64))
        }

        return files.get(font)
    }

    /**
     * Cleans the name of a font. Its field has a fixed length and can hold the
     * rest of a longer name behind the end.
     * @param {unknown} name Stated name.
     * @returns {string}
     */
    static #familyName(name) {
        return (
            String(name || '')
                .split('\0')[0]
                .trim() || DEFAULT_FAMILY
        )
    }
}

Object.freeze(PcbTextLetters.prototype)
Object.freeze(PcbTextLetters)
