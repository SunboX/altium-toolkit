// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'
import { SchematicHarnessParser } from '../core/altium/SchematicHarnessParser.mjs'

const CONNECTOR_RECORD = '215'
const ENTRY_RECORD = '216'
const TYPE_LABEL_RECORD = '217'
// Sides of a harness connector in the order of their native side codes.
const CONNECTOR_SIDES = Object.freeze(['left', 'right', 'top', 'bottom'])

/**
 * Completes the harness read model from the native records without changing
 * the preserved historical parser: hands the harness connectors of natively
 * numbered schematics the entries and the type label they own, and reads the
 * side of every harness connector from its own record.
 */
export class AltiumSchematicHarnessNormalizer {
    /**
     * Returns a structurally shared schematic view whose harness connectors
     * carry the entries and the type label that address them as a native
     * object number, and whose bundle links follow those connectors. A
     * document in which a harness entry or type label does not address an
     * earlier harness connector that way keeps the historical read model.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const harnesses = schematic.harnesses
        const positions =
            AltiumSchematicHarnessNormalizer.#connectorPositions(ownership)

        if (
            !positions.length ||
            harnesses?.connectors?.length !== positions.length
        ) {
            return schematic
        }

        const parsed = positions.map((position) =>
            SchematicHarnessParser.parse(
                AltiumSchematicHarnessNormalizer.#connectorRecords(
                    ownership,
                    position
                )
            )
        )

        return {
            ...schematic,
            harnesses: {
                ...harnesses,
                connectors: parsed.map(({ connectors }) => connectors[0]),
                bundleLinks: parsed.map(({ bundleLinks }, index) =>
                    AltiumSchematicHarnessNormalizer.#bundleLink(
                        bundleLinks[0],
                        harnesses.bundleLinks?.[index]
                    )
                )
            }
        }
    }

    /**
     * Returns a structurally shared schematic view whose harness connectors
     * carry the side their own record stores as `HarnessConnectorSide`. A
     * connector opens its brace on that side, and its signal harness
     * attaches there at the primary connection position. The historical
     * parser looks the side up under the field name of a harness entry,
     * which a connector record does not store, so it reads every connector
     * as a left one. A connector whose record stores no side code keeps the
     * side of the model, and so does one whose record the model does not
     * carry.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {Record<string, any> | undefined} Original model or normalized view.
     */
    static normalizeConnectorSides(schematic) {
        const harnesses = schematic?.harnesses
        const connectors = harnesses?.connectors
        const rows = schematic?.ownership?.records

        if (
            !Array.isArray(connectors) ||
            !connectors.length ||
            !Array.isArray(rows)
        ) {
            return schematic
        }

        const sides = AltiumSchematicHarnessNormalizer.#connectorSides(rows)
        let changed = false
        const sided = connectors.map((connector) => {
            const side = sides.get(connector?.recordKey)

            if (!side || side === connector.side) return connector

            changed = true
            return { ...connector, side }
        })

        return changed
            ? { ...schematic, harnesses: { ...harnesses, connectors: sided } }
            : schematic
    }

    /**
     * Lists the ownership rows of the entries and the type label one harness
     * connector owns when the harness records of the model name their owner
     * by native object number.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {((connectorRow: Record<string, any>) => Record<string, any>[]) | null} Lookup of the rows a connector row owns, or null when the harness records are not numbered natively.
     */
    static ownedRowLookup(schematic) {
        const ownership = AltiumSchematicNativeOwnership.of(schematic)

        if (
            !AltiumSchematicHarnessNormalizer.#connectorPositions(ownership)
                .length
        ) {
            return null
        }

        const positions = new Map(
            ownership
                .positionsOf(CONNECTOR_RECORD)
                .map((position) => [ownership.row(position), position])
        )

        return (connectorRow) =>
            ownership
                .childrenOf(
                    positions.get(connectorRow) ?? -1,
                    ENTRY_RECORD,
                    TYPE_LABEL_RECORD
                )
                .map((position) => ownership.row(position))
    }

    /**
     * Reads the side every harness connector record stores.
     * @param {Record<string, any>[]} rows Ownership rows.
     * @returns {Map<string, 'left' | 'right' | 'top' | 'bottom'>} Stored side by the key of the connector row.
     */
    static #connectorSides(rows) {
        const sides = new Map()

        for (const row of rows) {
            if (
                !row?.key ||
                AltiumSchematicNativeOwnership.recordType(row) !==
                    CONNECTOR_RECORD
            ) {
                continue
            }

            const code = String(
                AltiumSchematicRecordFields.read(
                    row.fields,
                    'HarnessConnectorSide'
                )
            ).trim()
            // A side code counts the sides; any other value names none.
            const side = /^\d+$/u.test(code)
                ? CONNECTOR_SIDES[Number(code)]
                : undefined

            if (side) sides.set(row.key, side)
        }

        return sides
    }

    /**
     * Lists the harness connectors of a model whose harness entries and type
     * labels each address an earlier harness connector.
     * @param {AltiumSchematicNativeOwnership | null} ownership Native ownership of the model.
     * @returns {number[]} Array positions of the connector rows, or nothing when the harness records are not numbered natively.
     */
    static #connectorPositions(ownership) {
        return ownership?.ownsNatively(ENTRY_RECORD, TYPE_LABEL_RECORD)
            ? ownership.positionsOf(CONNECTOR_RECORD)
            : []
    }

    /**
     * Builds the records of one harness connector for the historical parser,
     * which then sees just that connector and the records it owns.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the connector row.
     * @returns {{ recordIndex: number, fields: Record<string, string | string[]> }[]}
     */
    static #connectorRecords(ownership, position) {
        // The historical owner lookup resolves the record index of a
        // connector to that connector.
        const link = { OwnerIndex: String(ownership.row(position).recordIndex) }

        return [
            ownership.record(position),
            ...ownership
                .childrenOf(position, ENTRY_RECORD, TYPE_LABEL_RECORD)
                .map((child) => ownership.record(child, link))
        ]
    }

    /**
     * Completes the bundle link of one connector that the historical parser
     * built on its own: the link keeps its place in the document and the
     * signal harnesses of the document.
     * @param {Record<string, any>} bundleLink Bundle link of the lone connector.
     * @param {Record<string, any> | undefined} documentLink Historical bundle link of the same connector.
     * @returns {Record<string, any>}
     */
    static #bundleLink(bundleLink, documentLink) {
        return {
            ...bundleLink,
            ...(documentLink?.key ? { key: documentLink.key } : {}),
            ...(documentLink?.signalHarnessKeys
                ? { signalHarnessKeys: documentLink.signalHarnessKeys }
                : {})
        }
    }
}

Object.freeze(AltiumSchematicHarnessNormalizer.prototype)
Object.freeze(AltiumSchematicHarnessNormalizer)
