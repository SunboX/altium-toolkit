// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicRepeatedChannelParser } from '../core/altium/SchematicRepeatedChannelParser.mjs'

const { getDisplayText, parseNumericField } = ParserUtils
const SHEET_SYMBOL_RECORD = '15'
const SHEET_ENTRY_RECORD = '16'
const SHEET_NAME_RECORD = '32'
// Read models that the historical parser lists behind the repeated channels.
const FOLLOWING_MODELS = Object.freeze([
    'embeddedFiles',
    'nativeStreams',
    'opaqueRecords',
    'qa',
    'connectivityQa'
])

/**
 * Reads the repeated channels of natively numbered schematics from the sheet
 * symbols that declare them without changing the preserved historical
 * parser.
 */
export class AltiumSchematicRepeatedChannelNormalizer {
    /**
     * Returns a structurally shared schematic view whose repeated channels
     * follow the sheet symbols as native streams store them: the name of a
     * sheet symbol is a record that the symbol owns, and so are its sheet
     * entries. A document in which a sheet name or a sheet entry does not
     * address an earlier sheet symbol as a native object number keeps the
     * historical read model.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        if (!ownership.ownsNatively(SHEET_ENTRY_RECORD, SHEET_NAME_RECORD)) {
            return schematic
        }

        const parsed = ownership
            .positionsOf(SHEET_SYMBOL_RECORD)
            .flatMap(
                (position) =>
                    AltiumSchematicRepeatedChannelNormalizer.#channels(
                        ownership,
                        position
                    ) || []
            )

        return parsed.length
            ? AltiumSchematicRepeatedChannelNormalizer.#withChannels(
                  schematic,
                  {
                      ...parsed[0],
                      rooms: parsed.flatMap((channels) => channels.rooms),
                      netAliases: parsed.flatMap(
                          (channels) => channels.netAliases
                      )
                  }
              )
            : schematic
    }

    /**
     * Sets the repeated channels of one schematic model at the place the
     * historical parser lists them.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>} repeatedChannels Repeated channels.
     * @returns {Record<string, any>} Schematic view with the channels.
     */
    static #withChannels(schematic, repeatedChannels) {
        if ('repeatedChannels' in schematic) {
            return { ...schematic, repeatedChannels }
        }

        const models = Object.entries(schematic)
        const following = models.findIndex(([name]) =>
            FOLLOWING_MODELS.includes(name)
        )
        const position = following < 0 ? models.length : following

        return Object.fromEntries([
            ...models.slice(0, position),
            ['repeatedChannels', repeatedChannels],
            ...models.slice(position)
        ])
    }

    /**
     * Reads the repeated channel one sheet symbol declares. The historical
     * parser sees just that symbol and the sheet entries it owns. A symbol
     * whose own fields declare no repeat declares it through the sheet name
     * it owns.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the sheet symbol row.
     * @returns {Record<string, any> | null} Repeated channels of the symbol, or null when it declares none.
     */
    static #channels(ownership, position) {
        const symbol = ownership.record(position)
        // The historical parser matches a sheet entry to the room whose
        // drawing order, or else record index, its owner index stores.
        const link = {
            OwnerIndex: String(
                parseNumericField(symbol.fields, 'IndexInSheet') ??
                    symbol.recordIndex ??
                    0
            )
        }
        const entries = ownership
            .childrenOf(position, SHEET_ENTRY_RECORD)
            .map((child) => ownership.record(child, link))
        const names = ownership
            .childrenOf(position, SHEET_NAME_RECORD)
            .map((child) => getDisplayText(ownership.record(child).fields))
            .filter(Boolean)

        // A symbol that declares the repeat in its own fields keeps it.
        for (const replacements of [{}, ...names.map((Name) => ({ Name }))]) {
            const channels = SchematicRepeatedChannelParser.parse([
                ownership.record(position, replacements),
                ...entries
            ])

            if (channels) return channels
        }

        return null
    }
}

Object.freeze(AltiumSchematicRepeatedChannelNormalizer.prototype)
Object.freeze(AltiumSchematicRepeatedChannelNormalizer)
