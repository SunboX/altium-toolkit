// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const MARKUP_CHARACTERS = /[&<>"]/u

/**
 * Formats the values of drawn boards. The results are those of
 * `SchematicSvgUtils`, but the common cases cost next to nothing, since a
 * large board states half a million values.
 */
export class PcbSvgUtils {
    /**
     * Escapes user-facing markup.
     * @param {unknown} value Text or number.
     * @returns {string}
     */
    static escapeHtml(value) {
        const text = String(value)
        return MARKUP_CHARACTERS.test(text)
            ? text
                  .replaceAll('&', '&amp;')
                  .replaceAll('<', '&lt;')
                  .replaceAll('>', '&gt;')
                  .replaceAll('"', '&quot;')
            : text
    }

    /**
     * Formats a concise numeric attribute.
     * @param {unknown} value Number.
     * @returns {string}
     */
    static formatNumber(value) {
        const number = Number(value)
        if (Number.isSafeInteger(number)) return String(number)

        const text = number.toFixed(2)
        return text.endsWith('.00') ? text.slice(0, -3) : text
    }

    /**
     * Renders a dictionary as attributes. Empty values are left out.
     * @param {Record<string, unknown> | null | undefined} attributes Attribute dictionary.
     * @returns {string}
     */
    static attributes(attributes) {
        let markup = ''
        for (const name of Object.keys(attributes || {})) {
            const value = attributes[name]
            if (
                value === null ||
                value === undefined ||
                value === '' ||
                (Array.isArray(value) && value.length === 0)
            ) {
                continue
            }
            markup += ` ${name}="${PcbSvgUtils.escapeHtml(value)}"`
        }
        return markup
    }
}
