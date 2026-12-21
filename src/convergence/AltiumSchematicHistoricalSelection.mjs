// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { SchematicMultipartOwnerMatcher } from '../core/altium/SchematicMultipartOwnerMatcher.mjs'

const { getField, parseNumericField } = ParserUtils
const { isDisplayModeSelectablePrimitive } = SchematicComponentOwnerTextResolver
const PART_RECORD = '1'
// The part id under which a record belongs to the whole placed part.
const WHOLE_PART = '-1'

/**
 * Tells which records of a schematic the historical parser draws, the way it
 * decides it. A record of a placed part has to belong to the display mode and
 * to the part that the parser takes for its owner. For the mode the parser
 * takes the stored mode of the part, and the first mode after the normal one
 * when none or the normal one is stored. It leaves out every record that names
 * a mode when another record of the same owner names a part and no mode. For
 * the part it matches every placed part to an owner index, by the records that
 * follow the part in the file or by the place of their drawing, and a later
 * part can take the owner of an earlier one.
 */
export class AltiumSchematicHistoricalSelection {
    /**
     * Selections that the reader of a schematic made, by the ownership rows
     * of its model.
     * @type {WeakMap<object[], AltiumSchematicHistoricalSelection>}
     */
    static #made = new WeakMap()

    /** @type {{ fields: Record<string, string | string[]>, recordIndex: number }[]} */
    #records

    /** @type {{ fields: Record<string, string | string[]>, recordIndex: number }[]} */
    #componentRecords

    // Whether a record names a part other than the first. Only then can the
    // part that the parser takes for an owner hide one of its records.
    /** @type {boolean} */
    #partsMatter

    /** @type {Set<string> | null} */
    #ownersWithImplicitDisplayMode = null

    /** @type {Map<string, number> | null} */
    #activeDisplayModes = null

    /** @type {Map<string, string> | null} */
    #activeParts = null

    /**
     * Keeps the records that the historical parser decides by. What it takes
     * from them is read when it is first asked for.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} componentRecords Records of the placed parts.
     */
    constructor(records, componentRecords) {
        this.#records = records
        this.#componentRecords = componentRecords
        this.#partsMatter = AltiumSchematicHistoricalSelection.#namesOtherParts(
            records,
            componentRecords
        )
    }

    /**
     * Reads the selection of one schematic.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records the way the historical parser reads them, in file order.
     * @returns {AltiumSchematicHistoricalSelection}
     */
    static of(records) {
        return new AltiumSchematicHistoricalSelection(
            records,
            records.filter(
                (record) => getField(record.fields, 'RECORD') === PART_RECORD
            )
        )
    }

    /**
     * Keeps the selection that the reader of a schematic made, for the stage
     * that asks for it next. The model tells the records only as they are
     * stored, and not how they were read.
     * @param {object[]} rows Ownership rows of the model.
     * @param {AltiumSchematicHistoricalSelection} selection Selection.
     * @returns {void}
     */
    static keep(rows, selection) {
        AltiumSchematicHistoricalSelection.#made.set(rows, selection)
    }

    /**
     * Hands out the selection that the reader of a schematic made. It goes to
     * one stage only, so that no model holds on to the records it was read
     * from.
     * @param {object[]} rows Ownership rows of the model.
     * @returns {AltiumSchematicHistoricalSelection | null}
     */
    static take(rows) {
        const selection = AltiumSchematicHistoricalSelection.#made.get(rows)

        AltiumSchematicHistoricalSelection.#made.delete(rows)

        return selection ?? null
    }

    /**
     * Records in file order, the way the historical parser reads them.
     * @returns {{ fields: Record<string, string | string[]>, recordIndex: number }[]}
     */
    get records() {
        return this.#records
    }

    /**
     * Part id that the historical parser takes for each owner index. It
     * decides the letter of a designator as well.
     * @returns {Map<string, string>}
     */
    get activeParts() {
        this.#activeParts ??=
            SchematicMultipartOwnerMatcher.collectActiveMultipartOwnerParts(
                this.#records,
                this.#componentRecords
            )

        return this.#activeParts
    }

    /**
     * Tells whether the historical parser draws one record.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @returns {boolean}
     */
    draws(fields) {
        return (
            this.#drawsDisplayMode(fields) &&
            (!this.#partsMatter ||
                SchematicMultipartOwnerMatcher.isActiveOwnerPartRecord(
                    fields,
                    this.activeParts
                ))
        )
    }

    /**
     * Tells whether a record belongs to the display mode that the historical
     * parser takes for its owner.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @returns {boolean}
     */
    #drawsDisplayMode(fields) {
        const ownerIndex = getField(fields, 'OwnerIndex')
        const displayMode = parseNumericField(fields, 'OwnerPartDisplayMode')

        if (!ownerIndex || displayMode === null) return true

        this.#ownersWithImplicitDisplayMode ??=
            AltiumSchematicHistoricalSelection.#implicitDisplayModeOwners(
                this.#records
            )
        if (this.#ownersWithImplicitDisplayMode.has(ownerIndex)) return false

        this.#activeDisplayModes ??=
            AltiumSchematicHistoricalSelection.#activeDisplayModesOf(
                this.#records,
                this.#componentRecords
            )

        const activeDisplayMode = this.#activeDisplayModes.get(ownerIndex)

        return (
            activeDisplayMode === undefined || displayMode === activeDisplayMode
        )
    }

    /**
     * Tells whether the part that the historical parser matches to an owner
     * can hide a record. The parser takes that part from a part record or
     * from the pins of the owner, and hides a record of another part. Where
     * no record names a part other than the first, every part it can take is
     * the first one and it hides none.
     * @param {{ fields: Record<string, string | string[]> }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]> }[]} componentRecords Records of the placed parts.
     * @returns {boolean}
     */
    static #namesOtherParts(records, componentRecords) {
        return (
            componentRecords.some(
                ({ fields }) =>
                    !['', '1'].includes(
                        String(parseNumericField(fields, 'CurrentPartId') || '')
                    )
            ) ||
            records.some(
                ({ fields }) =>
                    getField(fields, 'OwnerIndex') &&
                    !['', WHOLE_PART, '1'].includes(
                        getField(fields, 'OwnerPartId')
                    )
            )
        )
    }

    /**
     * Collects the owners that have a part-specific drawing record without a
     * display mode.
     * @param {{ fields: Record<string, string | string[]> }[]} records Records in file order.
     * @returns {Set<string>}
     */
    static #implicitDisplayModeOwners(records) {
        const owners = new Set()

        for (const { fields } of records) {
            const ownerIndex = getField(fields, 'OwnerIndex')
            const ownerPartId = getField(fields, 'OwnerPartId')

            if (
                ownerIndex &&
                ownerPartId &&
                ownerPartId !== WHOLE_PART &&
                !getField(fields, 'OwnerPartDisplayMode') &&
                isDisplayModeSelectablePrimitive(fields)
            ) {
                owners.add(ownerIndex)
            }
        }

        return owners
    }

    /**
     * Maps the owner indexes that may stand for a placed part to the display
     * mode that the historical parser takes for it.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} componentRecords Records of the placed parts.
     * @returns {Map<string, number>}
     */
    static #activeDisplayModesOf(records, componentRecords) {
        const activeDisplayModes = new Map()

        for (const componentRecord of componentRecords) {
            const displayMode =
                parseNumericField(componentRecord.fields, 'DisplayMode') || 1
            const displayModeCount =
                parseNumericField(componentRecord.fields, 'DisplayModeCount') ||
                0
            const ownerIndexes =
                AltiumSchematicHistoricalSelection.#ownerIndexCandidates(
                    records,
                    componentRecord
                )

            if (displayModeCount <= 1 && !ownerIndexes.size) continue

            for (const ownerIndex of ownerIndexes) {
                activeDisplayModes.set(ownerIndex, displayMode)
            }
        }

        return activeDisplayModes
    }

    /**
     * Lists the owner indexes that may point at one placed part: its index in
     * the sheet, its record index, and the owners of the records with a
     * display mode that follow it up to the next part.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }} componentRecord Record of the placed part.
     * @returns {Set<string>}
     */
    static #ownerIndexCandidates(records, componentRecord) {
        const ownerIndexes = new Set()
        const indexInSheet = parseNumericField(
            componentRecord.fields,
            'IndexInSheet'
        )
        const recordIndex = componentRecord.recordIndex

        if (indexInSheet !== null) ownerIndexes.add(String(indexInSheet))
        if (!Number.isInteger(recordIndex)) return ownerIndexes

        ownerIndexes.add(String(recordIndex))
        for (let index = recordIndex + 1; index < records.length; index += 1) {
            const { fields } = records[index]

            if (getField(fields, 'RECORD') === PART_RECORD) break
            if (!getField(fields, 'OwnerPartDisplayMode')) continue

            const ownerIndex = getField(fields, 'OwnerIndex')
            if (ownerIndex) ownerIndexes.add(ownerIndex)
        }

        return ownerIndexes
    }
}

Object.freeze(AltiumSchematicHistoricalSelection.prototype)
Object.freeze(AltiumSchematicHistoricalSelection)
