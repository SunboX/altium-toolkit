// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Edits single elements of rendered markup. The search for the start of an
 * attribute passes megabytes of markup many times faster than an expression
 * that tries every element. Values are escaped, so that neither a quotation
 * mark nor an angle bracket can stand inside of them.
 */
export class SvgElementEditor {
    /**
     * Replaces the opening tags that hold an attribute.
     * @param {string} markup SVG markup.
     * @param {string} attribute Start of the attribute, such as ` data-id="7`.
     * @param {(tag: string) => string} edit Returns the new tag.
     * @returns {string}
     */
    static replace(markup, attribute, edit) {
        const parts = []
        let cursor = 0
        let found = markup.indexOf(attribute)
        while (found >= 0) {
            const start = markup.lastIndexOf('<', found)
            const end = markup.indexOf('>', found) + 1
            parts.push(
                markup.slice(cursor, start),
                edit(markup.slice(start, end))
            )
            cursor = end
            found = markup.indexOf(attribute, cursor)
        }
        if (!parts.length) return markup
        parts.push(markup.slice(cursor))
        return parts.join('')
    }
}

Object.freeze(SvgElementEditor.prototype)
Object.freeze(SvgElementEditor)
