// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const PART_RECORD = '1'
const PIN_RECORD = '2'
// Record types that recovered text can hold a placed part under.
const RECOVERED_PART_RECORDS = Object.freeze([PART_RECORD, '45'])

/**
 * Tells which placed part of a schematic an owner index addresses, and reads
 * the record of every part.
 */
export class AltiumSchematicPartOwners {
    /** @type {(Record<string, any> | undefined)[]} */
    #records

    /** @type {Map<string, number>} */
    #partsByOwnerIndex

    /** @type {boolean} */
    #isNative

    /**
     * Creates the lookup of one schematic.
     * @param {(Record<string, any> | undefined)[]} records Ownership row of every part.
     * @param {Map<string, number>} partsByOwnerIndex Part position by lookup key.
     * @param {boolean} isNative Whether the owner indexes are native object numbers.
     */
    constructor(records, partsByOwnerIndex, isNative) {
        this.#records = records
        this.#partsByOwnerIndex = partsByOwnerIndex
        this.#isNative = isNative
    }

    /**
     * Reads the part owners of one native schematic. Where the owner indexes
     * are native object numbers, the records state the owner of every
     * object. In any other schematic the owner of an object is recovered
     * from the records around a part and from its designator text.
     * @param {Record<string, any> | undefined} schematic Native schematic.
     * @returns {AltiumSchematicPartOwners}
     */
    static of(schematic) {
        const ownership = AltiumSchematicPartOwners.nativeOwnershipOf(schematic)

        return ownership
            ? AltiumSchematicPartOwners.#native(
                  ownership,
                  ownership.positionsOf(PART_RECORD)
              )
            : AltiumSchematicPartOwners.#recovered(
                  Primitives.array(schematic?.components),
                  Primitives.array(schematic?.ownership?.records)
              )
    }

    /**
     * Reads the native ownership of a schematic whose owner indexes lead to
     * its parts as native object numbers. Its part records then stand in the
     * order of the placed parts, one for each.
     * @param {Record<string, any> | undefined} schematic Native schematic.
     * @returns {AltiumSchematicNativeOwnership | null} Ownership index, or null when the owner of an object has to be recovered.
     */
    static nativeOwnershipOf(schematic) {
        const parts = Primitives.array(schematic?.components)
        const ownership = parts.length
            ? AltiumSchematicNativeOwnership.of(schematic)
            : null

        return ownership &&
            AltiumSchematicPartOwners.#addressesParts(ownership) &&
            ownership.positionsOf(PART_RECORD).length === parts.length
            ? ownership
            : null
    }

    /**
     * Returns true when the owner indexes are native object numbers, so an
     * owner index that addresses no part belongs to none.
     * @returns {boolean}
     */
    get isNative() {
        return this.#isNative
    }

    /**
     * Returns the position of the part that owns an object. Native streams
     * number their objects on their own, so one owner index can address a
     * part in one stream and another object in the next. The record type of
     * the object tells them apart: the part must own a record of that type.
     * @param {unknown} ownerIndex Owner index of the object.
     * @param {unknown} [recordType] Record type of the object where its row keeps it.
     * @returns {number | undefined}
     */
    partOf(ownerIndex, recordType) {
        return this.#partsByOwnerIndex.get(
            AltiumSchematicPartOwners.#key(
                ownerIndex,
                this.#isNative ? recordType : ''
            )
        )
    }

    /**
     * Reads one field of the record of a part.
     * @param {number | undefined} part Part position.
     * @param {string} name Field name.
     * @returns {string} Field value, or an empty string.
     */
    field(part, name) {
        return AltiumSchematicRecordFields.read(
            this.#records[part]?.fields,
            name
        )
    }

    /**
     * Returns true when a part shows the objects of one part and one display
     * mode of its symbol. A symbol of several parts and modes stores the
     * objects of all of them, and the record of a placed part tells which
     * one it shows. An object that names no part is common to all parts,
     * and a missing display mode is the first one. An object under a
     * negative part id, such as the designator or a parameter, belongs to
     * the placed part as a whole and shows in every part and mode.
     * @param {number | undefined} part Part position.
     * @param {{ ownerPartId: number, ownerPartDisplayMode: number }} object Part and display mode that the object belongs to.
     * @returns {boolean}
     */
    shows(part, { ownerPartId, ownerPartDisplayMode }) {
        const currentPartId = this.#number(part, 'CurrentPartId')

        if (ownerPartId < 0) return true

        return (
            (ownerPartId <= 0 ||
                currentPartId <= 0 ||
                ownerPartId === currentPartId) &&
            ownerPartDisplayMode === this.#displayModeOf(part)
        )
    }

    /**
     * Returns true when a part shows its hidden pins as well.
     * @param {number | undefined} part Part position.
     * @returns {boolean}
     */
    showsHiddenPins(part) {
        return ParserUtils.parseBoolean(this.field(part, 'ShowHiddenPins'))
    }

    /**
     * Returns the display mode that a part is shown in. Some programs write
     * a text into that field. A value that names none of the modes the part
     * has stands for the first one.
     * @param {number | undefined} part Part position.
     * @returns {number}
     */
    #displayModeOf(part) {
        const displayMode = this.#number(part, 'DisplayMode')

        return displayMode > 0 &&
            displayMode < this.#number(part, 'DisplayModeCount')
            ? displayMode
            : 0
    }

    /**
     * Reads one number from the record of a part.
     * @param {number | undefined} part Part position.
     * @param {string} name Field name.
     * @returns {number} Field value, or zero for a field that is missing or holds a text.
     */
    #number(part, name) {
        return Number(this.field(part, name)) || 0
    }

    /**
     * Returns true when the owner indexes of a schematic lead to its parts
     * as native object numbers. The pins tell, because only a part owns
     * pins: at least one of them addresses a part, and none addresses
     * another object. An owner index that addresses nothing leaves its own
     * record without an owner and says nothing about the others. In a
     * schematic without such a pin, all owner indexes have to agree with
     * native object numbers.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership.
     * @returns {boolean}
     */
    static #addressesParts(ownership) {
        const owners = ownership
            .positionsOf(PIN_RECORD)
            .map((pin) => ownership.ownerOf(pin))
            .filter((owner) => owner >= 0)

        return owners.length
            ? owners.every((owner) => ownership.typeOf(owner) === PART_RECORD)
            : ownership.numbersNatively
    }

    /**
     * Collects the owner indexes that the children of every part store.
     * @param {AltiumSchematicNativeOwnership} ownership Native ownership.
     * @param {number[]} positions Record position of every part.
     * @returns {AltiumSchematicPartOwners}
     */
    static #native(ownership, positions) {
        const partsByOwnerIndex = new Map()

        for (const [part, position] of positions.entries()) {
            for (const child of ownership.childrenOf(position)) {
                for (const recordType of ['', ownership.typeOf(child)]) {
                    AltiumSchematicPartOwners.#claim(
                        partsByOwnerIndex,
                        AltiumSchematicPartOwners.#key(
                            ownership.ownerIndexOf(child),
                            recordType
                        ),
                        part
                    )
                }
            }
        }

        return new AltiumSchematicPartOwners(
            positions.map((position) => ownership.row(position)),
            partsByOwnerIndex,
            true
        )
    }

    /**
     * Recovers the owner indexes of every part from explicit owner fields,
     * from the records around the part and from its designator text.
     * @param {Record<string, any>[]} parts Placed parts.
     * @param {Record<string, any>[]} records Ownership rows.
     * @returns {AltiumSchematicPartOwners}
     */
    static #recovered(parts, records) {
        const partRecords = records.filter((record) =>
            RECOVERED_PART_RECORDS.includes(String(record?.recordType || ''))
        )
        const matched = parts.map((part, index) =>
            AltiumSchematicPartOwners.#matchingRecord(part, index, partRecords)
        )
        const labelOwners = AltiumSchematicPartOwners.#labelOwners(
            parts,
            records
        )
        const partsByOwnerIndex = new Map()

        for (const [index, part] of parts.entries()) {
            const ownerIndexes = [
                part?.ownerIndex,
                ...Primitives.array(part?.ownerIndexes),
                ...(matched[index]
                    ? SchematicComponentOwnerTextResolver.resolveOwnerIndexes(
                          matched[index],
                          records
                      )
                    : []),
                ...labelOwners[index]
            ]

            for (const ownerIndex of ownerIndexes) {
                AltiumSchematicPartOwners.#claim(
                    partsByOwnerIndex,
                    AltiumSchematicPartOwners.#key(ownerIndex),
                    index
                )
            }
        }

        return new AltiumSchematicPartOwners(matched, partsByOwnerIndex, false)
    }

    /**
     * Finds the record of one part: the one at its position, or the one with
     * its unique id where the two lists do not run in step.
     * @param {Record<string, any>} part Placed part.
     * @param {number} index Part position.
     * @param {Record<string, any>[]} records Part records.
     * @returns {Record<string, any> | undefined}
     */
    static #matchingRecord(part, index, records) {
        const uniqueId = String(part?.uniqueId || '').trim()
        const matches = (record) =>
            String(record?.uniqueId || '').trim() === uniqueId

        return uniqueId && !matches(records[index])
            ? records.find(matches) || records[index]
            : records[index]
    }

    /**
     * Deals the owner indexes of the designator texts out to the parts that
     * carry the designator. Parts that share a designator take turns, so
     * none of them collects the objects of the others.
     * @param {Record<string, any>[]} parts Placed parts.
     * @param {Record<string, any>[]} records Ownership rows.
     * @returns {unknown[][]} Owner indexes by part position.
     */
    static #labelOwners(parts, records) {
        const ownersByText = new Map()

        for (const record of records) {
            if (String(record?.name || '').toLowerCase() !== 'designator') {
                continue
            }

            const text = String(record?.text || '').trim()
            if (!ownersByText.has(text)) ownersByText.set(text, new Set())
            ownersByText.get(text).add(record?.ownerIndex)
        }

        const partsByText = new Map()

        for (const [index, part] of parts.entries()) {
            const text = String(part?.designator || '').trim()
            if (!text) continue
            if (!partsByText.has(text)) partsByText.set(text, [])
            partsByText.get(text).push(index)
        }

        const labelOwners = parts.map(() => [])

        for (const [text, indexes] of partsByText) {
            const owners = [...(ownersByText.get(text) || [])]

            for (const [turn, ownerIndex] of owners.entries()) {
                labelOwners[indexes[turn % indexes.length]].push(ownerIndex)
            }
        }

        return labelOwners
    }

    /**
     * Assigns one lookup key to a part unless an earlier part has it.
     * @param {Map<string, number>} partsByOwnerIndex Part position by lookup key.
     * @param {string} key Lookup key.
     * @param {number} part Part position.
     * @returns {void}
     */
    static #claim(partsByOwnerIndex, key, part) {
        if (key && !partsByOwnerIndex.has(key)) partsByOwnerIndex.set(key, part)
    }

    /**
     * Builds the lookup key of one owned object.
     * @param {unknown} ownerIndex Owner index of the object.
     * @param {unknown} [recordType] Record type of the object; none keys the owner index alone.
     * @returns {string} Lookup key, or an empty string without an owner index.
     */
    static #key(ownerIndex, recordType) {
        const key = String(ownerIndex ?? '').trim()

        return key && recordType ? key + ' ' + recordType : key
    }
}

Object.freeze(AltiumSchematicPartOwners.prototype)
Object.freeze(AltiumSchematicPartOwners)
