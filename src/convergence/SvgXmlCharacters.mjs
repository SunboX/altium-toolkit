// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Finds all of them, and complete surrogate pairs as well. This check passes
// the megabytes of a large board several times faster than the exact one.
const SUSPICIOUS =
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/
// XML 1.0 has no way to write these characters, not even as a reference.
const FORBIDDEN =
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Surrogate}]/gu

/**
 * Keeps drawings readable as XML. Texts of native files may hold control
 * characters. A page that reads the markup as HTML forgives them, while every
 * program that opens the drawing as an SVG file rejects it as a whole.
 */
export class SvgXmlCharacters {
    /**
     * Removes the characters that XML cannot hold.
     * @param {string} markup SVG markup.
     * @returns {string} Markup without these characters.
     */
    static clean(markup) {
        const text = String(markup)
        return SUSPICIOUS.test(text) ? text.replace(FORBIDDEN, '') : text
    }
}
