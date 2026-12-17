// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicOwnerIndexResolver } from './AltiumSchematicOwnerIndexResolver.mjs'

const PRIMARY_STREAM = 'FileHeader'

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
     * an earlier record instead. A parent always precedes its children.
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
            parentsByChildKey[keys[position]] = {
                parentKey: keys[parent],
                ownerIndex: records[position].ownerIndex
            }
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
            AltiumSchematicOwnerIndexResolver.resolveOwnerPositions(
                records,
                AltiumSchematicOwnershipNormalizer.#unreadableFrames(schematic)
            )
        const linkedOwners =
            AltiumSchematicOwnershipNormalizer.#linkedOwnerLookup(records)

        return records.map((record, position) => {
            const ownerIndex = String(record?.ownerIndex ?? '').trim()
            if (!ownerIndex) return -1

            const linkedOwner = linkedOwners.get(ownerIndex)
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
     * Collects, per stream in serialization order, the frame positions that
     * the historical parser preserved as opaque frames instead of records.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {number[][]} Unreadable frame positions per stream.
     */
    static #unreadableFrames(schematic) {
        const opaqueRecords = Array.isArray(schematic.opaqueRecords)
            ? schematic.opaqueRecords
            : []
        if (!opaqueRecords.length) return []

        // The stream inventory lists the auxiliary record streams in the
        // order in which their records follow the primary stream.
        const streamNames = [
            PRIMARY_STREAM,
            ...(Array.isArray(schematic.nativeStreams?.streams)
                ? schematic.nativeStreams.streams
                : []
            )
                .filter(
                    (row) => row?.known && row.sourceStream !== PRIMARY_STREAM
                )
                .map((row) => String(row.sourceStream))
        ]

        return streamNames.map((streamName) =>
            opaqueRecords
                .filter((frame) => frame?.sourceStream === streamName)
                .map((frame) => frame.recordIndex)
        )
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
     * Builds a compact child descriptor for grouped owner lists.
     * @param {Record<string, any>} record Ownership row.
     * @param {string} key Row key.
     * @returns {Record<string, any>}
     */
    static #childDescriptor(record, key) {
        return Object.fromEntries(
            Object.entries({
                key,
                recordIndex: record?.recordIndex,
                recordType: record?.recordType,
                ownerIndex: record?.ownerIndex,
                indexInSheet: record?.indexInSheet,
                name: record?.name
            }).filter(
                ([, value]) =>
                    value !== null && value !== undefined && value !== ''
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
