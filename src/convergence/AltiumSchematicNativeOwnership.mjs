// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicOwnerIndexResolver } from './AltiumSchematicOwnerIndexResolver.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

// Record types that exactly one kind of record owns, by the type of that
// owner: sheet entries and sheet labels belong to a sheet symbol, harness
// entries and harness type labels to a harness connector, code entries and
// code texts to a code symbol, a model list to a part, a model to a model
// list, and the map list, the parameter list and the map definers of a model
// to the record above them.
const SOLE_OWNER_TYPES = Object.freeze({
    16: '15',
    32: '15',
    33: '15',
    44: '1',
    45: '44',
    46: '45',
    47: '46',
    48: '45',
    216: '215',
    217: '215',
    221: '220',
    222: '220',
    223: '220'
})

/**
 * Indexes which record owns which in a schematic whose owner indexes are
 * native object numbers, and hands the owned records to the preserved
 * historical parsers one owner at a time.
 */
export class AltiumSchematicNativeOwnership {
    /** @type {Record<string, any>[]} */
    #records

    /** @type {{ owner: number, namesOwner: boolean }[]} */
    #links

    /** @type {Map<string, number[]> | null} */
    #positionsByType = null

    /** @type {number[][] | null} */
    #children = null

    /** @type {boolean | null} */
    #numbersNatively = null

    /**
     * Creates the index of one record sequence.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @param {{ owner: number, namesOwner: boolean }[]} links Resolved owner of every row.
     */
    constructor(records, links) {
        this.#records = records
        this.#links = links
    }

    /**
     * Returns true when the parser read the record streams of one native
     * schematic model frame by frame. The ownership rows of a compound
     * document then open every stream with its stream header and keep every
     * object number; records recovered from printable text can miss objects
     * and do not tell their streams apart.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {boolean}
     */
    static isReadFrameByFrame(schematic) {
        const records = schematic?.ownership?.records

        return (
            Array.isArray(records) &&
            Boolean(schematic.nativeStreams) &&
            AltiumSchematicOwnerIndexResolver.isStreamHeader(records[0])
        )
    }

    /**
     * Reads the ownership of one native schematic model. Object numbers are
     * only complete in a model whose record streams were read frame by
     * frame, so any other model has no native ownership.
     * @param {Record<string, any> | undefined} schematic Native schematic model.
     * @returns {AltiumSchematicNativeOwnership | null} Ownership index, or null when the object numbers of the model are not complete.
     */
    static of(schematic) {
        if (!AltiumSchematicNativeOwnership.isReadFrameByFrame(schematic)) {
            return null
        }

        return new AltiumSchematicNativeOwnership(
            schematic.ownership.records,
            AltiumSchematicOwnerIndexResolver.resolveSchematicOwnerLinks(
                schematic
            )
        )
    }

    /**
     * Reads the record type of one ownership row.
     * @param {Record<string, any> | undefined} record Ownership row.
     * @returns {string} Record type, or an empty string.
     */
    static recordType(record) {
        return String(
            record?.recordType ||
                AltiumSchematicRecordFields.read(record?.fields, 'RECORD')
        )
    }

    /**
     * Returns true when every owner index of the record sequence addresses
     * an earlier object and every record that only one kind of record owns
     * addresses a record of that kind. Record families whose owner can be of
     * several kinds rely on this evidence from the whole sequence.
     * @returns {boolean}
     */
    get numbersNatively() {
        this.#numbersNatively ??=
            this.#links.every((link) => !link.namesOwner || link.owner >= 0) &&
            this.ownsNatively(...Object.keys(SOLE_OWNER_TYPES))

        return this.#numbersNatively
    }

    /**
     * Returns true when every record of the given types that names an owner
     * addresses an earlier record of the one type that owns such records.
     * Any other owner shows that the owner indexes of these records carry
     * another identity than the native object number.
     * @param {...string} recordTypes Record types that one kind of record owns.
     * @returns {boolean}
     */
    ownsNatively(...recordTypes) {
        return recordTypes.every((recordType) =>
            this.positionsOf(recordType).every(
                (position) =>
                    !this.#links[position].namesOwner ||
                    this.typeOf(this.#links[position].owner) ===
                        SOLE_OWNER_TYPES[recordType]
            )
        )
    }

    /**
     * Returns the ownership row at one array position.
     * @param {number} position Array position of the row.
     * @returns {Record<string, any> | undefined}
     */
    row(position) {
        return this.#records[position]
    }

    /**
     * Returns the record type of the row at one array position.
     * @param {number} position Array position of the row.
     * @returns {string} Record type, or an empty string.
     */
    typeOf(position) {
        return AltiumSchematicNativeOwnership.recordType(
            this.#records[position]
        )
    }

    /**
     * Returns the array position of the row that owns one row.
     * @param {number} position Array position of the owned row.
     * @returns {number} Array position of the owner, or -1.
     */
    ownerOf(position) {
        return this.#links[position]?.owner ?? -1
    }

    /**
     * Returns the owner index one row stores.
     * @param {number} position Array position of the row.
     * @returns {string} Stored owner index, or an empty string.
     */
    ownerIndexOf(position) {
        const record = this.#records[position]

        return String(
            record?.ownerIndex ??
                AltiumSchematicRecordFields.read(record?.fields, 'OwnerIndex')
        )
    }

    /**
     * Lists the rows of the given record types in serialization order.
     * @param {...string} recordTypes Record types.
     * @returns {number[]} Array positions.
     */
    positionsOf(...recordTypes) {
        this.#positionsByType ??= this.#indexPositionsByType()

        const positions = recordTypes.flatMap(
            (recordType) => this.#positionsByType.get(String(recordType)) || []
        )

        return recordTypes.length > 1
            ? positions.sort((left, right) => left - right)
            : positions
    }

    /**
     * Lists the rows one row owns in serialization order.
     * @param {number} position Array position of the owner.
     * @param {...string} recordTypes Record types to keep; none keeps all.
     * @returns {number[]} Array positions of the owned rows.
     */
    childrenOf(position, ...recordTypes) {
        this.#children ??= this.#indexChildren()

        const children = this.#children[position] || []

        return recordTypes.length
            ? children.filter((child) =>
                  recordTypes.includes(this.typeOf(child))
              )
            : children
    }

    /**
     * Builds the record the historical parsers read for one row. Its fields
     * answer every spelling of a field name, as the fields of a stream
     * record do.
     * @param {number} position Array position of the row.
     * @param {Record<string, string | undefined>} [replacements] Fields to set in place of the stored ones.
     * @returns {{ recordIndex: number, fields: Record<string, string | string[]> }}
     */
    record(position, replacements = {}) {
        const record = this.#records[position]

        return {
            recordIndex: record.recordIndex,
            fields: AltiumSchematicRecordFields.view(
                record.fields,
                replacements
            )
        }
    }

    /**
     * Groups the array positions of all rows by record type.
     * @returns {Map<string, number[]>}
     */
    #indexPositionsByType() {
        const positionsByType = new Map()

        for (const [position, record] of this.#records.entries()) {
            const recordType = AltiumSchematicNativeOwnership.recordType(record)

            if (!positionsByType.has(recordType)) {
                positionsByType.set(recordType, [])
            }

            positionsByType.get(recordType).push(position)
        }

        return positionsByType
    }

    /**
     * Groups the array positions of all owned rows by their owner.
     * @returns {number[][]} Owned row positions by owner position.
     */
    #indexChildren() {
        const children = this.#records.map(() => [])

        for (const [position, link] of this.#links.entries()) {
            if (link.owner >= 0) children[link.owner].push(position)
        }

        return children
    }
}

Object.freeze(AltiumSchematicNativeOwnership.prototype)
Object.freeze(AltiumSchematicNativeOwnership)
