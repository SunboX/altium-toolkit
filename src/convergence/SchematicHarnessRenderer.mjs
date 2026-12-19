// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicHarnessRenderer as LegacySchematicHarnessRenderer } from '../ui/SchematicHarnessRenderer.mjs'
import { SchematicSvgUtils } from '../ui/SchematicSvgUtils.mjs'
import { SchematicTypography } from '../ui/SchematicTypography.mjs'

const { createSvgText, projectSchematicY } = SchematicSvgUtils

// Opening tag of the group the preserved renderer draws for every entry.
const ENTRY_GROUP = '<g class="schematic-harness-entry">'
// Distance of a name from the connector edge its entry lies on. The
// preserved renderer keeps the same distance on the left and right side.
const NAME_INSET = 8
// Distance of the baseline of a name from the axis of its entry, which
// centres the name on that axis as on the left and right side.
const BASELINE_SHIFT = 3

/**
 * Draws signal harnesses and harness connectors through the preserved
 * renderer and turns the entry names on the top and bottom side of a
 * connector. The preserved renderer writes every name level, so the names of
 * entries that lie side by side on one of these edges cover each other.
 */
export class SchematicHarnessRenderer {
    /**
     * Builds complete harness markup. Only the names of the entries on the
     * top and bottom side differ from the markup of the preserved renderer.
     * @param {{ connectors?: object[], signalHarnesses?: object[] } | null | undefined} harnesses Harness read model.
     * @param {number} sheetHeight Height that projects schematic Y coordinates into the drawing.
     * @param {{ fonts?: Record<string, { size: number, family: string, bold: boolean, italic?: boolean }> }} sheet Sheet whose first font is the font of all harness text.
     * @returns {string} Harness markup.
     */
    static buildMarkup(harnesses, sheetHeight, sheet) {
        const connectors = harnesses?.connectors || []
        const names = connectors.flatMap((connector) =>
            (connector.entries || []).map((entry) =>
                SchematicHarnessRenderer.#isOnLevelEdge(entry)
                    ? SchematicHarnessRenderer.#uprightName(
                          connector,
                          entry,
                          sheetHeight,
                          sheet
                      )
                    : ''
            )
        )

        if (!names.some(Boolean)) {
            return LegacySchematicHarnessRenderer.buildMarkup(
                harnesses,
                sheetHeight,
                sheet
            )
        }

        const [head, ...groups] = LegacySchematicHarnessRenderer.buildMarkup(
            {
                ...harnesses,
                connectors: connectors.map((connector) =>
                    SchematicHarnessRenderer.#withoutUprightNames(connector)
                )
            },
            sheetHeight,
            sheet
        ).split(ENTRY_GROUP)

        // The preserved renderer draws one group per entry in the order of
        // the model, so group and name share their position. A replacer
        // function keeps names from being read as replacement patterns.
        return [
            head,
            ...groups.map((group, index) =>
                names[index]
                    ? group.replace('</g>', () => names[index] + '</g>')
                    : group
            )
        ].join(ENTRY_GROUP)
    }

    /**
     * Tells whether an entry lies on the top or bottom side of its
     * connector, where the edge runs level and the entries lie side by side.
     * @param {{ side?: string }} entry Harness entry.
     * @returns {boolean}
     */
    static #isOnLevelEdge(entry) {
        return entry.side === 'top' || entry.side === 'bottom'
    }

    /**
     * Returns a view of one connector whose entries on the top and bottom
     * side carry no name, so the preserved renderer draws only their dots.
     * @param {{ entries?: { side?: string, name?: string }[] }} connector Harness connector.
     * @returns {object} Original connector or view without these names.
     */
    static #withoutUprightNames(connector) {
        if (!connector.entries?.some(SchematicHarnessRenderer.#isOnLevelEdge)) {
            return connector
        }

        return {
            ...connector,
            entries: connector.entries.map((entry) =>
                SchematicHarnessRenderer.#isOnLevelEdge(entry)
                    ? { ...entry, name: '' }
                    : entry
            )
        }
    }

    /**
     * Builds the name of one entry on the top or bottom side. It reads from
     * bottom to top and extends from its edge into the connector, as the
     * name of a sheet entry on these sides does.
     * @param {{ x?: number, y?: number, height?: number }} connector Harness connector.
     * @param {{ name?: string, side?: string, distanceFromTop?: number }} entry Harness entry; its distance counts from the left edge here.
     * @param {number} sheetHeight Height that projects schematic Y coordinates.
     * @param {{ fonts?: Record<string, object> }} sheet Sheet whose first font is the font of all harness text.
     * @returns {string} Markup of the name, empty for an entry without one.
     */
    static #uprightName(connector, entry, sheetHeight, sheet) {
        const isOnTop = entry.side === 'top'
        const top = projectSchematicY(sheetHeight, Number(connector.y) || 0)
        const axis =
            (Number(connector.x) || 0) + (Number(entry.distanceFromTop) || 0)

        return createSvgText(
            'schematic-harness-entry-label',
            // An upright name has its cell left of the baseline.
            axis + BASELINE_SHIFT,
            isOnTop
                ? top + NAME_INSET
                : top + (Number(connector.height) || 0) - NAME_INSET,
            entry.name || '',
            'var(--schematic-default-ink-color)',
            // Upwards leads into the connector from its bottom edge and out
            // of it from its top edge, where the name ends at its anchor.
            isOnTop ? 'end' : 'start',
            {
                ...SchematicTypography.buildDefaultSchematicFontOptions(sheet),
                rotation: -90
            }
        )
    }
}

Object.freeze(SchematicHarnessRenderer.prototype)
Object.freeze(SchematicHarnessRenderer)
