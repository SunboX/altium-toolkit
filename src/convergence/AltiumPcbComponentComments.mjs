// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const COMMENT_PARAMETERS = ['comment', 'value']

/** Keeps the authored comment of each PCB component, which holds its value. */
export class AltiumPcbComponentComments {
    /**
     * Adds `comment` to every component that has one. The flagged comment text
     * of the component comes first and its parameters follow. A component
     * without either stays unchanged, so nothing is guessed from its
     * description or footprint.
     * @param {object[] | undefined} components Parsed PCB components.
     * @param {object[] | null} [texts] Texts with explicit native roles.
     * @returns {void}
     */
    static apply(components, texts) {
        const comments = AltiumPcbComponentComments.#byComponentIndex(texts)
        for (const component of components || []) {
            const comment =
                comments.get(component.componentIndex) ||
                AltiumPcbComponentComments.#parameter(component.parameters)
            if (comment) component.comment = comment
        }
    }

    /**
     * Indexes authored comments by their native component. Only framed texts
     * with a resolved visibility carry the native comment flag; the role of an
     * older text is inferred from its font and may name any footprint text.
     * @param {object[] | null | undefined} texts Decoded PCB texts.
     * @returns {Map<number, string>} Comments by component index.
     */
    static #byComponentIndex(texts) {
        const comments = new Map()
        for (const text of texts || []) {
            if (
                text.isComment !== true ||
                text.isPlaceholder === true ||
                typeof text.visible !== 'boolean'
            ) {
                continue
            }
            const comment = String(text.text ?? '').trim()
            if (comment) comments.set(text.componentIndex, comment)
        }
        return comments
    }

    /**
     * Reads the comment or value parameter of one component.
     * @param {Record<string, unknown> | undefined} parameters Parameters.
     * @returns {string} Parameter text or an empty string.
     */
    static #parameter(parameters) {
        const entries = Object.entries(parameters || {})
        for (const name of COMMENT_PARAMETERS) {
            for (const [key, value] of entries) {
                const text = String(value ?? '').trim()
                if (text && key.trim().toLowerCase() === name) return text
            }
        }
        return ''
    }
}
