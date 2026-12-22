// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const NAME = /[A-Za-z_][\w:.-]*/y
const FORBIDDEN =
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Surrogate}]/u
const BARE_AMPERSAND = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/iu

/**
 * Reads markup as strictly as a program that opens an SVG file.
 */
export class XmlReader {
    /**
     * Finds the first fault that keeps a drawing from being an XML file.
     * @param {string} markup Markup that holds one drawing.
     * @returns {string} Fault with the text around it, empty without one.
     */
    static fault(markup) {
        const start = markup.indexOf('<svg')
        const end = markup.lastIndexOf('</svg>')
        if (start < 0 || end < start) return 'no drawing'

        const text = markup.slice(start, end + '</svg>'.length)
        const at = (name, index) =>
            `${name}: ${text.slice(Math.max(0, index - 60), index + 20)}`
        const forbidden = FORBIDDEN.exec(text)
        if (forbidden) return at('forbidden character', forbidden.index)
        const ampersand = BARE_AMPERSAND.exec(text)
        if (ampersand) return at('bare ampersand', ampersand.index)

        const open = []
        let index = text.indexOf('<')
        while (index >= 0) {
            const tag = text.startsWith('</', index)
                ? XmlReader.#endTag(text, index, open)
                : XmlReader.#startTag(text, index, open)
            if (tag.fault) return at(tag.fault, tag.index)
            index = text.indexOf('<', tag.index)
        }

        return open.length ? 'never closed: ' + open.join(' > ') : ''
    }

    /**
     * Reads an end tag.
     * @param {string} text XML text.
     * @param {number} index Index of the tag.
     * @param {string[]} open Names of the open elements.
     * @returns {{ index: number, fault?: string }}
     */
    static #endTag(text, index, open) {
        const end = text.indexOf('>', index)
        const name = text.slice(index + 2, end).trim()

        return open.pop() === name
            ? { index: end + 1 }
            : { index, fault: 'closes another element' }
    }

    /**
     * Reads a start tag with its attributes.
     * @param {string} text XML text.
     * @param {number} index Index of the tag.
     * @param {string[]} open Names of the open elements.
     * @returns {{ index: number, fault?: string }}
     */
    static #startTag(text, index, open) {
        const name = XmlReader.#match(NAME, text, index + 1)
        if (!name) return { index, fault: 'no element name' }

        const seen = new Set()
        let position = index + 1 + name[0].length
        for (;;) {
            const gap = XmlReader.#match(/\s*/y, text, position)[0].length
            position += gap
            if (text.startsWith('/>', position)) return { index: position + 2 }
            if (text[position] === '>') {
                open.push(name[0])
                return { index: position + 1 }
            }

            const attribute = XmlReader.#match(
                /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y,
                text,
                position
            )
            if (!attribute || !gap) {
                return { index: position, fault: 'no attribute' }
            }
            if (seen.has(attribute[1])) {
                return { index: position, fault: 'doubled attribute' }
            }
            seen.add(attribute[1])
            position += attribute[0].length
        }
    }

    /**
     * Matches a sticky expression at one place.
     * @param {RegExp} pattern Sticky expression.
     * @param {string} text Text.
     * @param {number} index Place.
     * @returns {RegExpExecArray | null}
     */
    static #match(pattern, text, index) {
        pattern.lastIndex = index
        return pattern.exec(text)
    }
}
