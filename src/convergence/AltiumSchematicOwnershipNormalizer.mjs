// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicOwnerIndexResolver } from './AltiumSchematicOwnerIndexResolver.mjs'

/**
 * Rebuilds the parent and child links of the native schematic ownership
 * sidecar from native object numbering without changing the preserved
 * historical parser.
 */
export class AltiumSchematicOwnershipNormalizer {
    /**
     * Deepest hierarchy level that still nests its children. Native ownership
     * is only a few levels deep, so the bound just keeps malformed owner
     * chains from growing the nested projection without limit.
     */
    static MAX_HIERARCHY_DEPTH = 64

    /**
     * Returns a structurally shared document view whose ownership sidecar
     * links every owned record to the record its owner index addresses. An
     * owner index is resolved as a native object number first; an index that
     * addresses no native object links through the `IndexInSheet` value of
     * an earlier record instead. A record that is flagged as owned within
     * its own stream and stores no owner index links to the first object of
     * that stream where the record streams were read frame by frame. A
     * parent always precedes its children.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const records = schematic?.ownership?.records
        if (!Array.isArray(records) || !records.length) return documentModel

        const keys = records.map((record, position) =>
            AltiumSchematicOwnershipNormalizer.#key(record, position)
        )
        const parents = AltiumSchematicOwnershipNormalizer.#parentPositions(
            records,
            keys,
            schematic
        )
        const childPositions = records.map(() => [])
        const childrenByParentKey = {}
        const parentsByChildKey = {}

        for (const [position, parent] of parents.entries()) {
            if (parent < 0) continue

            childPositions[parent].push(position)
            if (!childrenByParentKey[keys[parent]]) {
                childrenByParentKey[keys[parent]] = []
            }

            childrenByParentKey[keys[parent]].push(
                AltiumSchematicOwnershipNormalizer.#childDescriptor(
                    records[position],
                    keys[position]
                )
            )
            parentsByChildKey[keys[position]] =
                AltiumSchematicOwnershipNormalizer.#parentLink(
                    records[position],
                    keys[parent]
                )
        }

        return {
            ...documentModel,
            schematic: {
                ...schematic,
                ownership: {
                    ...schematic.ownership,
                    hierarchy: parents.flatMap((parent, position) =>
                        parent < 0
                            ? [
                                  AltiumSchematicOwnershipNormalizer.#hierarchyNode(
                                      position,
                                      records,
                                      childPositions,
                                      0
                                  )
                              ]
                            : []
                    ),
                    childrenByParentKey,
                    parentsByChildKey
                }
            }
        }
    }

    /**
     * Resolves the parent of every ownership row.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @param {string[]} keys Row keys by array position.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {number[]} Array position of each row's parent, or -1.
     */
    static #parentPositions(records, keys, schematic) {
        const nativeOwners =
            AltiumSchematicOwnerIndexResolver.resolveSchematicOwnerPositions(
                schematic
            )
        const linkedOwners =
            AltiumSchematicOwnershipNormalizer.#linkedOwnerLookup(records)
        // A record that stores no owner index is placed by its stream alone,
        // so it is only linked where the streams of the document are told
        // apart.
        const placesUnnumberedRecords =
            AltiumSchematicNativeOwnership.isReadFrameByFrame(schematic)

        return records.map((record, position) => {
            const ownerIndex = String(record?.ownerIndex ?? '').trim()
            if (!ownerIndex && !placesUnnumberedRecords) return -1

            const linkedOwner = ownerIndex
                ? linkedOwners.get(ownerIndex)
                : undefined
            const parent =
                nativeOwners[position] >= 0
                    ? nativeOwners[position]
                    : linkedOwner !== undefined && linkedOwner < position
                      ? linkedOwner
                      : -1

            return parent >= 0 && keys[parent] !== keys[position] ? parent : -1
        })
    }

    /**
     * Indexes rows by `IndexInSheet` for record sets whose owner indexes
     * carry that value instead of a native object number.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Map<string, number>} First row position by `IndexInSheet`.
     */
    static #linkedOwnerLookup(records) {
        const lookup = new Map()

        for (const [position, record] of records.entries()) {
            const indexInSheet = record?.indexInSheet
            if (!Number.isInteger(indexInSheet) || indexInSheet < 0) continue

            const key = String(indexInSheet)
            if (!lookup.has(key)) lookup.set(key, position)
        }

        return lookup
    }

    /**
     * Builds one nested hierarchy node.
     * @param {number} position Array position of the row.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @param {number[][]} childPositions Child row positions by parent position.
     * @param {number} depth Zero-based hierarchy level of the node.
     * @returns {Record<string, any>}
     */
    static #hierarchyNode(position, records, childPositions, depth) {
        const children = childPositions[position]
        const nestsChildren =
            depth < AltiumSchematicOwnershipNormalizer.MAX_HIERARCHY_DEPTH

        return {
            ...records[position],
            children: nestsChildren
                ? children.map((child) =>
                      AltiumSchematicOwnershipNormalizer.#hierarchyNode(
                          child,
                          records,
                          childPositions,
                          depth + 1
                      )
                  )
                : [],
            // The flat parent and child maps stay complete past this level.
            ...(!nestsChildren && children.length
                ? { truncatedChildCount: children.length }
                : {})
        }
    }

    /**
     * Builds the parent link of one owned row. The link repeats the owner
     * index the row stores, so the link of a row that stores none carries
     * only the parent key.
     * @param {Record<string, any>} record Ownership row.
     * @param {string} parentKey Key of the row that owns the record.
     * @returns {Record<string, any>} Parent key and, where stored, owner index.
     */
    static #parentLink(record, parentKey) {
        return AltiumSchematicOwnershipNormalizer.#withoutEmptyValues({
            parentKey,
            ownerIndex: record?.ownerIndex
        })
    }

    /**
     * Builds a compact child descriptor for grouped owner lists.
     * @param {Record<string, any>} record Ownership row.
     * @param {string} key Row key.
     * @returns {Record<string, any>}
     */
    static #childDescriptor(record, key) {
        return AltiumSchematicOwnershipNormalizer.#withoutEmptyValues({
            key,
            recordIndex: record?.recordIndex,
            recordType: record?.recordType,
            ownerIndex: record?.ownerIndex,
            indexInSheet: record?.indexInSheet,
            name: record?.name
        })
    }

    /**
     * Drops the entries of one object that hold no value, as the rows of the
     * sidecar omit the fields a record does not store.
     * @param {Record<string, unknown>} value Candidate object.
     * @returns {Record<string, any>}
     */
    static #withoutEmptyValues(value) {
        return Object.fromEntries(
            Object.entries(value).filter(
                ([, entry]) =>
                    entry !== null && entry !== undefined && entry !== ''
            )
        )
    }

    /**
     * Resolves the stable key of one ownership row.
     * @param {Record<string, any> | undefined} record Ownership row.
     * @param {number} position Array position of the row.
     * @returns {string}
     */
    static #key(record, position) {
        return String(
            record?.key ||
                'schematic-record-' +
                    (Number.isInteger(record?.recordIndex)
                        ? record.recordIndex
                        : position)
        )
    }
}

Object.freeze(AltiumSchematicOwnershipNormalizer.prototype)
Object.freeze(AltiumSchematicOwnershipNormalizer)
