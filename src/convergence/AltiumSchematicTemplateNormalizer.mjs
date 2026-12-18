// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicTemplateParser } from '../core/altium/SchematicTemplateParser.mjs'

const TEMPLATE_RECORD = '39'

/**
 * Lists the records a sheet template owns in natively numbered schematics
 * without changing the preserved historical parser.
 */
export class AltiumSchematicTemplateNormalizer {
    /**
     * Returns a structurally shared schematic view whose template sidecar
     * lists the records that address the template record as a native object
     * number. A template can own records of any kind, so the lists only
     * change in a record sequence that numbers all of its objects natively.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const template = schematic.template
        // The template sidecar describes the first template record.
        const [position] = ownership.positionsOf(TEMPLATE_RECORD)

        if (!template || position === undefined || !ownership.numbersNatively) {
            return schematic
        }

        // The historical owner lookup resolves the record index of the
        // template record to that record.
        const link = { OwnerIndex: String(ownership.row(position).recordIndex) }
        const owned = SchematicTemplateParser.parse([
            ownership.record(position),
            ...ownership
                .childrenOf(position)
                .map((child) => ownership.record(child, link))
        ])

        return owned
            ? {
                  ...schematic,
                  template: {
                      ...template,
                      ownedRecordKeys: owned.ownedRecordKeys,
                      ownedGraphics: owned.ownedGraphics
                  }
              }
            : schematic
    }
}

Object.freeze(AltiumSchematicTemplateNormalizer.prototype)
Object.freeze(AltiumSchematicTemplateNormalizer)
