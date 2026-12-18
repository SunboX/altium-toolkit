// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicCodeSymbolParser } from '../core/altium/SchematicCodeSymbolParser.mjs'

const SYMBOL_RECORD = '220'
const ENTRY_RECORD = '221'
const TEXT_RECORDS = Object.freeze(['222', '223'])

/**
 * Hands the code symbols of natively numbered schematics the entries and
 * texts they own without changing the preserved historical parser.
 */
export class AltiumSchematicCodeSymbolNormalizer {
    /**
     * Returns a structurally shared schematic view whose code entries and
     * code texts sit on the code symbol that their owner index addresses as
     * a native object number. A document in which a code entry or code text
     * does not address an earlier code symbol that way keeps the historical
     * read model.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic, ownership) {
        const codeSymbols = schematic.codeSymbols
        const positions = ownership.positionsOf(SYMBOL_RECORD)

        if (
            !codeSymbols ||
            !positions.length ||
            !ownership.ownsNatively(ENTRY_RECORD, ...TEXT_RECORDS)
        ) {
            return schematic
        }

        const entries = new Map()
        const texts = new Map()
        const symbols = positions.flatMap((position) =>
            AltiumSchematicCodeSymbolNormalizer.#symbols(
                ownership,
                position,
                entries,
                texts
            )
        )

        return {
            ...schematic,
            codeSymbols: {
                ...codeSymbols,
                symbols,
                entries: AltiumSchematicCodeSymbolNormalizer.#rows(
                    ownership,
                    ownership.positionsOf(ENTRY_RECORD),
                    entries,
                    'entries'
                ),
                texts: AltiumSchematicCodeSymbolNormalizer.#rows(
                    ownership,
                    ownership.positionsOf(...TEXT_RECORDS),
                    texts,
                    'texts'
                )
            }
        }
    }

    /**
     * Normalizes one code symbol against the entries and texts it owns and
     * collects their rows. The historical parser sees just that symbol, so
     * no other symbol can claim them.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number} position Array position of the code symbol row.
     * @param {Map<number, Record<string, any>>} entries Entry rows by array position, filled here.
     * @param {Map<number, Record<string, any>>} texts Text rows by array position, filled here.
     * @returns {Record<string, any>[]} The normalized symbol.
     */
    static #symbols(ownership, position, entries, texts) {
        const entryPositions = ownership.childrenOf(position, ENTRY_RECORD)
        const textPositions = ownership.childrenOf(position, ...TEXT_RECORDS)
        // The historical symbol lookup resolves the record index of a code
        // symbol to that symbol.
        const link = { OwnerIndex: String(ownership.row(position).recordIndex) }
        const parsed = SchematicCodeSymbolParser.parse([
            ownership.record(position),
            ...[...entryPositions, ...textPositions].map((child) =>
                ownership.record(child, link)
            )
        ])

        for (const [index, child] of entryPositions.entries()) {
            entries.set(
                child,
                AltiumSchematicCodeSymbolNormalizer.#withStoredOwnerIndex(
                    parsed.entries[index],
                    ownership.ownerIndexOf(child)
                )
            )
        }

        for (const [index, child] of textPositions.entries()) {
            texts.set(
                child,
                AltiumSchematicCodeSymbolNormalizer.#withStoredOwnerIndex(
                    parsed.texts[index],
                    ownership.ownerIndexOf(child)
                )
            )
        }

        return parsed.symbols
    }

    /**
     * Restores the owner index one record stores on its row. A record that
     * is owned within its own stream can store none, and its row then
     * carries none either.
     * @param {Record<string, any>} row Entry or text row.
     * @param {string} ownerIndex Stored owner index, or an empty string.
     * @returns {Record<string, any>}
     */
    static #withStoredOwnerIndex(row, ownerIndex) {
        return Object.fromEntries(
            Object.entries(row).flatMap(([key, value]) => {
                if (key !== 'ownerIndex') return [[key, value]]

                return ownerIndex ? [[key, ownerIndex]] : []
            })
        )
    }

    /**
     * Lists the rows of one record family in serialization order. A record
     * that no code symbol owns keeps the row the historical parser builds
     * for it on its own.
     * @param {import('./AltiumSchematicNativeOwnership.mjs').AltiumSchematicNativeOwnership} ownership Native ownership of the model.
     * @param {number[]} positions Array positions of the family rows.
     * @param {Map<number, Record<string, any>>} owned Rows of owned records by array position.
     * @param {'entries' | 'texts'} family Family list of the historical read model.
     * @returns {Record<string, any>[]}
     */
    static #rows(ownership, positions, owned, family) {
        return positions.flatMap(
            (position) =>
                owned.get(position) ||
                SchematicCodeSymbolParser.parse([ownership.record(position)])[
                    family
                ]
        )
    }
}

Object.freeze(AltiumSchematicCodeSymbolNormalizer.prototype)
Object.freeze(AltiumSchematicCodeSymbolNormalizer)
