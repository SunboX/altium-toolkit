// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicHarnessRenderer as LegacySchematicHarnessRenderer } from '../ui/SchematicHarnessRenderer.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'
import { SchematicFontMetrics } from './SchematicFontMetrics.mjs'

const { createSvgText, projectSchematicY } = SchematicSvgUtils

// Distance of a name from the connector edge its entry lies on.
const NAME_INSET = 5
// Share of the font size by which the baseline of a name lies off the axis
// of its entry, so the name sits centred on that axis.
const BASELINE_SHARE = 1 / 3
const TEXT_COLOR = 'var(--schematic-default-ink-color)'

/**
 * Draws signal harnesses and harness connectors. Their shapes come from the
 * preserved renderer. The names of the entries and the type labels are drawn
 * here, as large and as close to the edge as the native editor draws them:
 * the preserved renderer draws them larger than other text and further
 * inside the connector, so long names leave it at the opposite edge, and it
 * writes every name level, so names on the top and bottom side cover each
 * other.
 */
export class SchematicHarnessRenderer {
    /**
     * Builds complete harness markup. It has the structure of the markup of
     * the preserved renderer.
     * @param {{ connectors?: object[], signalHarnesses?: object[] } | null | undefined} harnesses Harness read model.
     * @param {number} sheetHeight Height that projects schematic Y coordinates into the drawing.
     * @param {{ sheet?: { fonts?: Record<string, { size: number, family: string, bold: boolean, italic?: boolean }> }, fonts?: Map<object, { size: number, family: string, bold: boolean, italic?: boolean }> }} [options] Sheet whose first font is the default font, and the font of the entries and type labels that name one.
     * @returns {string} Harness markup.
     */
    static buildMarkup(harnesses, sheetHeight, options = {}) {
        return (
            SchematicHarnessRenderer.#shapeMarkup(
                { signalHarnesses: harnesses?.signalHarnesses },
                sheetHeight
            ) +
            (harnesses?.connectors || [])
                .map((connector) =>
                    SchematicHarnessRenderer.#connectorMarkup(
                        connector,
                        sheetHeight,
                        options
                    )
                )
                .join('')
        )
    }

    /**
     * Builds one harness connector with the names of its entries and its
     * type label.
     * @param {{ entries?: object[], typeLabel?: object }} connector Harness connector.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {string}
     */
    static #connectorMarkup(connector, sheetHeight, options) {
        const entries = connector.entries || []
        const texts = [
            ...entries.map((entry) =>
                SchematicHarnessRenderer.#nameMarkup(
                    connector,
                    entry,
                    sheetHeight,
                    options
                )
            ),
            SchematicHarnessRenderer.#typeLabelMarkup(
                connector.typeLabel,
                sheetHeight,
                options
            )
        ]

        // The groups of the entries close in the order of the model and the
        // group of the connector closes last, so every closing tag takes the
        // next text. A replacer function keeps a text from being read as a
        // replacement pattern.
        return SchematicHarnessRenderer.#shapeMarkup(
            {
                connectors: [
                    {
                        ...connector,
                        entries: entries.map((entry) => ({
                            ...entry,
                            name: ''
                        })),
                        typeLabel: undefined
                    }
                ]
            },
            sheetHeight
        ).replaceAll('</g>', () => texts.shift() + '</g>')
    }

    /**
     * Draws harness parts through the preserved renderer. The parts carry
     * no text, so no font is needed.
     * @param {{ connectors?: object[], signalHarnesses?: object[] }} harnesses Harness read model without texts.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @returns {string}
     */
    static #shapeMarkup(harnesses, sheetHeight) {
        return LegacySchematicHarnessRenderer.buildMarkup(
            harnesses,
            sheetHeight,
            {}
        )
    }

    /**
     * Builds the name of one entry. It extends from the edge its entry lies
     * on into the connector.
     * @param {object} connector Harness connector.
     * @param {{ name?: string }} entry Harness entry.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {string} Markup of the name, empty for an entry without one.
     */
    static #nameMarkup(connector, entry, sheetHeight, options) {
        const textOptions = SchematicHarnessRenderer.#textOptions(
            entry,
            options
        )
        const place = SchematicHarnessRenderer.#namePlace(
            connector,
            entry,
            sheetHeight,
            Number(textOptions.fontSize || 0) * BASELINE_SHARE
        )

        return createSvgText(
            'schematic-harness-entry-label',
            place.x,
            place.y,
            entry.name || '',
            TEXT_COLOR,
            place.anchor,
            { ...textOptions, rotation: place.rotation }
        )
    }

    /**
     * Resolves where the name of one entry is drawn. Entries on the top and
     * bottom side lie side by side, so their names read from bottom to top,
     * as the names of sheet entries on these sides do.
     * @param {{ x?: number, y?: number, width?: number, height?: number }} connector Harness connector.
     * @param {{ side?: string, distanceFromTop?: number }} entry Harness entry; its distance counts from the left edge on the top and bottom side.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {number} baselineShift Distance of the baseline from the axis of the entry.
     * @returns {{ x: number, y: number, anchor: 'start' | 'end', rotation: number }}
     */
    static #namePlace(connector, entry, sheetHeight, baselineShift) {
        const x = Number(connector.x) || 0
        const y = Number(connector.y) || 0
        const distance = Number(entry.distanceFromTop) || 0

        if (entry.side === 'top' || entry.side === 'bottom') {
            const isOnTop = entry.side === 'top'

            return {
                // An upright name has its cell left of the baseline.
                x: x + distance + baselineShift,
                y: projectSchematicY(
                    sheetHeight,
                    isOnTop
                        ? y - NAME_INSET
                        : y - (Number(connector.height) || 0) + NAME_INSET
                ),
                // Upwards leads into the connector from its bottom edge and
                // out of it from its top edge, where the name ends at its
                // anchor.
                anchor: isOnTop ? 'end' : 'start',
                rotation: -90
            }
        }

        const isOnLeft = entry.side === 'left'

        return {
            x: isOnLeft
                ? x + NAME_INSET
                : x + (Number(connector.width) || 0) - NAME_INSET,
            y: projectSchematicY(sheetHeight, y - distance) + baselineShift,
            anchor: isOnLeft ? 'start' : 'end',
            rotation: 0
        }
    }

    /**
     * Builds the type label of one connector. Its text cell stands on the
     * stored point, so the baseline runs the descent of the font above it.
     * @param {{ text?: string, x: number, y: number } | null | undefined} typeLabel Harness type label.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {string} Markup of the label, empty for a connector without one.
     */
    static #typeLabelMarkup(typeLabel, sheetHeight, options) {
        if (!typeLabel) return ''

        const textOptions = SchematicHarnessRenderer.#textOptions(
            typeLabel,
            options
        )
        const { descent } = SchematicFontMetrics.cell(textOptions.fontFamily)

        return createSvgText(
            'schematic-harness-type',
            typeLabel.x,
            projectSchematicY(sheetHeight, typeLabel.y) -
                Number(textOptions.fontSize || 0) * descent,
            typeLabel.text || '',
            TEXT_COLOR,
            'start',
            textOptions
        )
    }

    /**
     * Resolves the font of one harness text with the size reduction every
     * viewer text gets. The historical typography reads the first font of a
     * sheet, so the font a text names is handed to it as that font.
     * @param {object} text Harness entry or type label.
     * @param {{ sheet?: object, fonts?: Map<object, object> }} options Font sources.
     * @returns {{ fontSize?: number, fontFamily: string, fontWeight: number, fontStyle?: string }}
     */
    static #textOptions(text, options) {
        const font = options.fonts?.get(text)

        return SchematicTypography.buildViewerSchematicFontOptions(
            font ? { fonts: { 1: font } } : options.sheet
        )
    }
}

Object.freeze(SchematicHarnessRenderer.prototype)
Object.freeze(SchematicHarnessRenderer)
