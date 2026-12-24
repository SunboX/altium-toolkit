// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stands in for the canvas of a browser that measures texts.
 */
export class FakeCanvas {
    /**
     * Installs a canvas until the end of a test.
     * @param {import('node:test').TestContext} t Test.
     * @param {(text: string, font: string) => number} width Width of a text in parts of the font size.
     * @returns {string[]} Fonts that have measured something so far.
     */
    static install(t, width) {
        const { context, fonts } = FakeCanvas.#measure(width)
        const { document } = globalThis
        globalThis.document = {
            createElement: () => ({ getContext: () => context })
        }
        t.after(() => {
            globalThis.document = document
        })

        return fonts
    }

    /**
     * Installs what a worker has instead until the end of a test.
     * @param {import('node:test').TestContext} t Test.
     * @param {(text: string, font: string) => number} width Width of a text in parts of the font size.
     * @returns {string[]} Fonts that have measured something so far.
     */
    static installInWorker(t, width) {
        const { context, fonts } = FakeCanvas.#measure(width)
        const { OffscreenCanvas } = globalThis
        globalThis.OffscreenCanvas = class {
            /**
             * Returns the drawing surface.
             * @returns {object}
             */
            getContext() {
                return context
            }
        }
        t.after(() => {
            globalThis.OffscreenCanvas = OffscreenCanvas
        })

        return fonts
    }

    /**
     * Creates a surface that measures texts.
     * @param {(text: string, font: string) => number} width Width of a text in parts of the font size.
     * @returns {{ context: object, fonts: string[] }} Surface and the fonts that have measured something so far.
     */
    static #measure(width) {
        const fonts = []
        const context = {
            font: '',
            measureText(text) {
                fonts.push(context.font)
                const size = Number(/([\d.]+)px/u.exec(context.font)[1])
                return {
                    width: width(text, context.font) * size,
                    actualBoundingBoxLeft: -0.05 * size,
                    actualBoundingBoxRight:
                        (width(text, context.font) - 0.05) * size,
                    actualBoundingBoxAscent: 0.75 * size,
                    actualBoundingBoxDescent: 0.25 * size
                }
            }
        }

        return { context, fonts }
    }
}
