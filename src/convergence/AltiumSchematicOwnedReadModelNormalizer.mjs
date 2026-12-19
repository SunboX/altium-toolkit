// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicCodeSymbolNormalizer } from './AltiumSchematicCodeSymbolNormalizer.mjs'
import { AltiumSchematicDirectiveSemanticsNormalizer } from './AltiumSchematicDirectiveSemanticsNormalizer.mjs'
import { AltiumSchematicHarnessNormalizer } from './AltiumSchematicHarnessNormalizer.mjs'
import { AltiumSchematicHarnessQaNormalizer } from './AltiumSchematicHarnessQaNormalizer.mjs'
import { AltiumSchematicImplementationNormalizer } from './AltiumSchematicImplementationNormalizer.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRepeatedChannelNormalizer } from './AltiumSchematicRepeatedChannelNormalizer.mjs'
import { AltiumSchematicSheetSymbolNormalizer } from './AltiumSchematicSheetSymbolNormalizer.mjs'
import { AltiumSchematicTemplateNormalizer } from './AltiumSchematicTemplateNormalizer.mjs'

// Every normalizer rebuilds the read model of one record family from the
// records that their owner index addresses as a native object number.
const FAMILY_NORMALIZERS = Object.freeze([
    AltiumSchematicDirectiveSemanticsNormalizer,
    AltiumSchematicTemplateNormalizer,
    AltiumSchematicHarnessNormalizer,
    AltiumSchematicCodeSymbolNormalizer,
    AltiumSchematicRepeatedChannelNormalizer,
    AltiumSchematicImplementationNormalizer,
    AltiumSchematicSheetSymbolNormalizer
])

/**
 * Rebuilds the schematic read models that hang owned records on their owner
 * from native object numbering without changing the preserved historical
 * parsers.
 */
export class AltiumSchematicOwnedReadModelNormalizer {
    /**
     * Returns a structurally shared document view whose owner-linked read
     * models follow the native object numbers of the record streams. The
     * ownership of a document is resolved once and shared by all record
     * families; every family decides on its own records whether they are
     * numbered natively and keeps its historical read model otherwise. A
     * document whose records were not read from native record streams keeps
     * all of them. The harness connectors of every document read their side
     * from their own record, which needs no object numbers.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        if (!schematic) return documentModel

        const ownership = AltiumSchematicNativeOwnership.of(schematic)
        const owned = ownership
            ? FAMILY_NORMALIZERS.reduce(
                  (view, normalizer) => normalizer.normalize(view, ownership),
                  schematic
              )
            : schematic
        const normalized = AltiumSchematicHarnessQaNormalizer.normalize(
            AltiumSchematicHarnessNormalizer.normalizeConnectorSides(owned)
        )

        return normalized === schematic
            ? documentModel
            : { ...documentModel, schematic: normalized }
    }
}

Object.freeze(AltiumSchematicOwnedReadModelNormalizer.prototype)
Object.freeze(AltiumSchematicOwnedReadModelNormalizer)
