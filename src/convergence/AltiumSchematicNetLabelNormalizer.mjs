// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicTextParser } from '../core/altium/SchematicTextParser.mjs'
import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'

const { getDisplayText } = ParserUtils
const { read, view } = AltiumSchematicRecordFields
const NET_LABEL = '25'

/**
 * Gives every net label of a schematic its text row. The preserved
 * historical parser leaves out a net label that stands to the left of a port
 * with the same name. The native editor draws both names, and the label
 * names the net of its wire.
 */
export class AltiumSchematicNetLabelNormalizer {
    /**
     * Returns a structurally shared document view whose text rows hold every
     * net label that the sheet shows. A row that is missing is built from
     * its record by the historical parser and lies where the record stores
     * it. It stands behind the rows that are there, so a net that has a name
     * keeps it. The text count of the summary and the connectivity report
     * follow the rows; the stage that connects objects by their place puts
     * the labels on their nets. The text rows have to lie where their
     * records store them.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const records = schematic?.ownership?.records

        if (!Array.isArray(schematic?.texts) || !Array.isArray(records)) {
            return documentModel
        }

        const missing = AltiumSchematicNetLabelNormalizer.#missingRows(
            schematic,
            records
        )

        if (!missing.length) return documentModel

        const { summary } = documentModel
        const completed = {
            ...schematic,
            texts: [...schematic.texts, ...missing]
        }

        return {
            ...documentModel,
            ...(Number.isFinite(summary?.textCount)
                ? {
                      summary: {
                          ...summary,
                          textCount: summary.textCount + missing.length
                      }
                  }
                : {}),
            schematic: {
                ...completed,
                ...AltiumSchematicConnectivityReport.of(completed)
            }
        }
    }

    /**
     * Builds the rows of the net labels that have a record and no row.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Record<string, any>[]} Missing rows in the order of their records.
     */
    static #missingRows(schematic, records) {
        const labels = records.filter(
            (record) =>
                AltiumSchematicNativeOwnership.recordType(record) === NET_LABEL
        )
        const rows = schematic.texts.filter(
            (text) => text?.recordType === NET_LABEL
        )

        if (labels.length <= rows.length) return []

        const known = new Map()

        for (const row of rows) {
            const identity = AltiumSchematicNetLabelNormalizer.#identity(row)
            known.set(identity, (known.get(identity) ?? 0) + 1)
        }

        return AltiumSchematicNetLabelNormalizer.#rows(
            // A net label belongs to the sheet. One that names an owner is
            // part of a symbol, which need not show it.
            labels.filter((record) => !read(record.fields, 'OwnerIndex')),
            schematic,
            records
        ).filter((row) => {
            const identity = AltiumSchematicNetLabelNormalizer.#identity(row)
            const count = known.get(identity) ?? 0

            known.set(identity, count - 1)

            return count < 1
        })
    }

    /**
     * Builds the rows of net label records the way the historical parser
     * does, at the place their records store.
     * @param {Record<string, any>[]} labels Ownership rows of the net labels.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Record<string, any>[]} Rows without those of hidden and empty labels.
     */
    static #rows(labels, schematic, records) {
        const sheet = schematic.sheet || {}
        let parameters
        const texts = labels
            .map((record) => {
                const fields = view(record.fields)

                // Only a text that refers to a parameter needs them.
                if (getDisplayText(fields).trim().startsWith('=')) {
                    parameters ??= SchematicTextParser.extractSchematicMetadata(
                        records.map((row) => ({ fields: view(row.fields) }))
                    )
                }

                return SchematicTextParser.normalizeSchematicTextRecord(
                    fields,
                    parameters || {},
                    sheet,
                    sheet.fonts || {}
                )
            })
            .filter(Boolean)

        return AltiumSchematicTextPlacementNormalizer.normalize({
            schematic: { texts, ownership: { records: labels } }
        }).schematic.texts
    }

    /**
     * Builds what tells the row of one net label apart from others.
     * @param {Record<string, any>} row Text row at its stored place.
     * @returns {string}
     */
    static #identity(row) {
        return JSON.stringify([
            Number(row.renderOrder ?? 0),
            Number(row.sourceOrientation ?? 0),
            row.x,
            row.y,
            row.text
        ])
    }
}

Object.freeze(AltiumSchematicNetLabelNormalizer.prototype)
Object.freeze(AltiumSchematicNetLabelNormalizer)
