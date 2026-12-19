// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicBindingProvenanceParser } from '../core/altium/SchematicBindingProvenanceParser.mjs'
import { AltiumSchematicHarnessQaNormalizer } from './AltiumSchematicHarnessQaNormalizer.mjs'
import { AltiumSchematicReadModelKeys } from './AltiumSchematicReadModelKeys.mjs'
import { AltiumSchematicRowIdentity } from './AltiumSchematicRowIdentity.mjs'

const RECORD_KEY = 'schematic-record-'
const PART = 'schematic-component-'
const MODEL = 'schematic-implementation-'
const MODEL_LIST = 'schematic-implementation-list-'
const CODE_SYMBOL = 'schematic-code-symbol-'
const CODE_ENTRY = 'schematic-code-entry-'
const CODE_TEXT = 'schematic-code-text-'
const CROSS_SHEET_CONNECTOR = 'cross-sheet-connector-'
const HARNESS_CONNECTOR = 'harness-connector-'
const RECORD_ID = 'record-'
const MODEL_LIST_RECORD = '44'
const TEMPLATE_RECORD = '39'

// Row lists of the schematic read models whose rows are named by a key the
// historical parsers build from the drawing order or else the record index
// of their record. `record` is the field that holds the record key or the
// record index of that record, `keys` gives the key prefix by the field that
// names the row, and `owners` the key prefix by the field that names the row
// that owns it.
const KEYED_LISTS = Object.freeze([
    {
        path: ['implementations', 'components'],
        record: 'recordKey',
        keys: { componentKey: PART }
    },
    {
        path: ['implementations', 'implementations'],
        record: 'recordKey',
        keys: { key: MODEL },
        owners: { ownerComponentKey: PART, ownerListKey: MODEL_LIST }
    },
    {
        path: ['bindings', 'components'],
        record: 'recordKey',
        keys: { componentKey: PART }
    },
    {
        path: ['displayModes', 'components'],
        record: 'recordKey',
        keys: { componentKey: PART }
    },
    {
        path: ['codeSymbols', 'symbols'],
        record: 'recordKey',
        keys: { key: CODE_SYMBOL, recordId: RECORD_ID }
    },
    {
        path: ['codeSymbols', 'entries'],
        record: 'recordKey',
        keys: { key: CODE_ENTRY },
        owners: { ownerSymbolKey: CODE_SYMBOL }
    },
    {
        path: ['codeSymbols', 'texts'],
        record: 'recordKey',
        keys: { key: CODE_TEXT },
        owners: { ownerSymbolKey: CODE_SYMBOL }
    },
    {
        path: ['codeSymbols', 'markers'],
        record: 'recordKey',
        keys: { key: 'schematic-code-marker-', recordId: RECORD_ID }
    },
    {
        path: ['repeatedChannels', 'rooms'],
        record: 'sheetSymbolKey',
        keys: { key: 'repeated-channel-' }
    },
    {
        path: ['hyperlinks'],
        record: 'recordKey',
        keys: { key: 'schematic-hyperlink-' }
    },
    {
        path: ['crossSheetConnectors', 'connectors'],
        record: 'recordKey',
        keys: { key: CROSS_SHEET_CONNECTOR, recordId: RECORD_ID }
    },
    {
        path: ['harnesses', 'connectors'],
        record: 'recordKey',
        keys: { key: HARNESS_CONNECTOR, recordId: RECORD_ID }
    },
    ...[
        'noErc',
        'parameterSets',
        'differentialPairs',
        'compileMasks',
        'blankets'
    ].map((list) => ({
        path: ['directiveSemantics', list],
        record: 'recordIndex',
        keys: { recordId: RECORD_ID }
    }))
])

// Key lists in which an owner row names the rows that name it as their
// owner: `field` holds the keys of the rows of `children` whose field `names`
// stores the key the owner row carries in its field `owner`, and `record` is
// the field that holds the record key of the owner row. A list that is
// `ownersOnly` holds just the owner rows that such a row names.
const CHILD_KEY_LISTS = Object.freeze([
    {
        path: ['implementations', 'components'],
        record: 'recordKey',
        field: 'implementationKeys',
        owner: 'componentKey',
        children: ['implementations', 'implementations'],
        names: 'ownerComponentKey',
        namespaces: [PART, MODEL],
        ownersOnly: true
    },
    {
        path: ['codeSymbols', 'symbols'],
        record: 'recordKey',
        field: 'entryKeys',
        owner: 'key',
        children: ['codeSymbols', 'entries'],
        names: 'ownerSymbolKey',
        namespaces: [CODE_SYMBOL, CODE_ENTRY]
    },
    {
        path: ['codeSymbols', 'symbols'],
        record: 'recordKey',
        field: 'textKeys',
        owner: 'key',
        children: ['codeSymbols', 'texts'],
        names: 'ownerSymbolKey',
        namespaces: [CODE_SYMBOL, CODE_TEXT]
    }
])

// Fields of a cross-sheet connector that a net copies for the connectors on
// it.
const NET_CONNECTOR_FIELDS = Object.freeze(['key', 'name', 'x', 'y', 'style'])

/**
 * Gives every row of the schematic read models a key of its own without
 * changing the preserved historical parsers.
 */
export class AltiumSchematicReadModelKeyNormalizer {
    /**
     * Returns a structurally shared document view in which the keys the
     * historical parsers build from the drawing order or else the record
     * index of a record name one row each, and every reference to such a key
     * names the row it belongs to. The rows of one key prefix are numbered
     * among themselves by {@link AltiumSchematicRowIdentity}. A document
     * whose keys already name one row each, by a drawing order or a record
     * index, is returned as it is.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const keys = AltiumSchematicReadModelKeys.of(schematic)

        if (!keys) return documentModel

        AltiumSchematicReadModelKeyNormalizer.#register(schematic, keys)

        if (!keys.changesIn()) return documentModel

        // The copies of connector keys are matched to the connectors by the
        // keys the connectors carry so far, so they are renamed first.
        const keyed = [
            AltiumSchematicReadModelKeyNormalizer.#bundleLinks,
            AltiumSchematicReadModelKeyNormalizer.#netConnectors,
            AltiumSchematicReadModelKeyNormalizer.#keyedLists,
            AltiumSchematicReadModelKeyNormalizer.#childKeyLists,
            AltiumSchematicReadModelKeyNormalizer.#bindings,
            AltiumSchematicReadModelKeyNormalizer.#template,
            AltiumSchematicReadModelKeyNormalizer.#harnessFindings
        ].reduce((view, rename) => rename(view, keys), schematic)

        return keyed === schematic
            ? documentModel
            : { ...documentModel, schematic: keyed }
    }

    /**
     * Enters the records behind all keyed rows into the namespaces of their
     * keys.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {void}
     */
    static #register(schematic, keys) {
        for (const list of KEYED_LISTS) {
            for (const row of AltiumSchematicReadModelKeyNormalizer.#rows(
                schematic,
                list.path
            )) {
                const recordKey =
                    AltiumSchematicReadModelKeyNormalizer.#recordKey(
                        row,
                        list.record
                    )

                for (const [field, prefix] of Object.entries(list.keys)) {
                    keys.register(prefix, recordKey, row?.[field])
                }
            }
        }

        // The template sidecar describes the first template record.
        const recordId = schematic.template?.identity?.recordId
        const [template] = recordId ? keys.rowsOf(TEMPLATE_RECORD) : []

        if (template) keys.register(RECORD_ID, template.key, recordId)

        // No row list names the model lists. The historical parser names a
        // model list on its models by the `IndexInSheet` value the list
        // stores, so the lists that carry a key are the ones whose value a
        // model names.
        const named = new Set(
            AltiumSchematicReadModelKeyNormalizer.#rows(schematic, [
                'implementations',
                'implementations'
            ])
                .map((implementation) => implementation?.ownerListKey)
                .filter(Boolean)
        )

        for (const list of named.size ? keys.rowsOf(MODEL_LIST_RECORD) : []) {
            const order = AltiumSchematicRowIdentity.storedOrder(list)

            if (order !== null && named.has(MODEL_LIST + order)) {
                keys.register(MODEL_LIST, list.key, MODEL_LIST + order)
            }
        }
    }

    /**
     * Renames the rows of all keyed lists and the keys they store for the
     * row that owns them.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or renamed view.
     */
    static #keyedLists(schematic, keys) {
        const listings =
            AltiumSchematicReadModelKeyNormalizer.#listings(schematic)
        // A row that two lists share stays one row.
        const renamed = new Map()

        return KEYED_LISTS.reduce((view, list) => {
            const rows = AltiumSchematicReadModelKeyNormalizer.#at(
                view,
                list.path
            )

            if (!Array.isArray(rows)) return view

            return AltiumSchematicReadModelKeyNormalizer.#replaced(
                view,
                list.path,
                AltiumSchematicReadModelKeyNormalizer.#mapped(rows, (row) => {
                    if (!renamed.has(row)) {
                        renamed.set(
                            row,
                            AltiumSchematicReadModelKeyNormalizer.#keyedRow(
                                row,
                                list,
                                keys,
                                listings
                            )
                        )
                    }

                    return renamed.get(row)
                })
            )
        }, schematic)
    }

    /**
     * Indexes which owner rows list which rows among the rows they own, by
     * the keys the rows carry so far.
     * @param {Record<string, any>} schematic Native schematic model before its rows are renamed.
     * @returns {Map<string, Map<string, Set<string>>>} Per list of owned rows and owner field, the record keys of the listing owners by the key of the listed row.
     */
    static #listings(schematic) {
        return new Map(
            CHILD_KEY_LISTS.map((link) => {
                const owners = new Map()

                for (const owner of AltiumSchematicReadModelKeyNormalizer.#rows(
                    schematic,
                    link.path
                )) {
                    for (const childKey of Array.isArray(owner?.[link.field])
                        ? owner[link.field]
                        : []) {
                        if (!owners.has(childKey)) {
                            owners.set(childKey, new Set())
                        }

                        owners
                            .get(childKey)
                            .add(
                                AltiumSchematicReadModelKeyNormalizer.#recordKey(
                                    owner,
                                    link.record
                                )
                            )
                    }
                }

                return [
                    AltiumSchematicReadModelKeyNormalizer.#ownerField(
                        link.children,
                        link.names
                    ),
                    owners
                ]
            })
        )
    }

    /**
     * Names one field in which the rows of a list store the key of the row
     * that owns them.
     * @param {string[]} path Path of the list of owned rows.
     * @param {string} field Field that stores the key of the owner.
     * @returns {string}
     */
    static #ownerField(path, field) {
        return [...path, field].join('.')
    }

    /**
     * Renames one row of a keyed list. A field the row does not carry stays
     * absent.
     * @param {Record<string, any>} row Row of the list.
     * @param {{ path: string[], record: string, keys: Record<string, string>, owners?: Record<string, string> }} list Description of the list.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @param {Map<string, Map<string, Set<string>>>} listings Listing owners by list of owned rows and owner field.
     * @returns {Record<string, any>} Original row or renamed row.
     */
    static #keyedRow(row, list, keys, listings) {
        if (!row || typeof row !== 'object') return row

        const recordKey = AltiumSchematicReadModelKeyNormalizer.#recordKey(
            row,
            list.record
        )
        const fields = {}

        for (const [field, prefix] of Object.entries(list.keys)) {
            if (typeof row[field] === 'string') {
                fields[field] = keys.keyOf(prefix, recordKey) ?? row[field]
            }
        }

        for (const [field, prefix] of Object.entries(list.owners || {})) {
            if (typeof row[field] === 'string' && row[field]) {
                fields[field] = keys.ownerKey(
                    prefix,
                    row[field],
                    recordKey,
                    listings
                        .get(
                            AltiumSchematicReadModelKeyNormalizer.#ownerField(
                                list.path,
                                field
                            )
                        )
                        ?.get(row.key)
                )
            }
        }

        return AltiumSchematicReadModelKeyNormalizer.#withFields(row, fields)
    }

    /**
     * Lists on every owner row the keys of the rows that name it as their
     * owner, as the historical parsers do. Only the lists of a namespace
     * whose keys change are listed anew.
     * @param {Record<string, any>} schematic Native schematic model with renamed rows.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or relinked view.
     */
    static #childKeyLists(schematic, keys) {
        return CHILD_KEY_LISTS.reduce((view, link) => {
            const owners = AltiumSchematicReadModelKeyNormalizer.#at(
                view,
                link.path
            )

            if (!Array.isArray(owners) || !keys.changesIn(...link.namespaces)) {
                return view
            }

            const childKeys = new Map()

            for (const child of AltiumSchematicReadModelKeyNormalizer.#rows(
                view,
                link.children
            )) {
                const owner = child?.[link.names]

                if (!owner) continue
                if (!childKeys.has(owner)) childKeys.set(owner, [])

                childKeys.get(owner).push(child.key)
            }

            const linked = AltiumSchematicReadModelKeyNormalizer.#mapped(
                owners,
                (owner) => {
                    if (!Array.isArray(owner?.[link.field])) return owner

                    const named = childKeys.get(owner[link.owner]) || []

                    return AltiumSchematicReadModelKeyNormalizer.#sameList(
                        owner[link.field],
                        named
                    )
                        ? owner
                        : { ...owner, [link.field]: named }
                }
            )
            const listed = link.ownersOnly
                ? linked.filter((owner) => owner?.[link.field]?.length !== 0)
                : linked

            return AltiumSchematicReadModelKeyNormalizer.#replaced(
                view,
                link.path,
                listed.length === linked.length ? linked : listed
            )
        }, schematic)
    }

    /**
     * Derives the component bindings anew where the keys of parts or of
     * their implementations change, so every part is bound through the
     * implementations that name it alone. The historical binding parser
     * names each part by the key of its record in the part namespace.
     * @param {Record<string, any>} schematic Native schematic model with renamed implementations.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or rebound view.
     */
    static #bindings(schematic, keys) {
        const components = schematic.bindings?.components

        if (!Array.isArray(components) || !keys.changesIn(PART, MODEL)) {
            return schematic
        }

        const records = components.map((component) =>
            keys.record(PART, component?.recordKey)
        )

        if (records.includes(null)) return schematic

        const bindings = SchematicBindingProvenanceParser.parse(
            records,
            schematic.implementations
        )

        return bindings ? { ...schematic, bindings } : schematic
    }

    /**
     * Renames the harness connector every bundle link names. The historical
     * parser builds one bundle link per connector, in the same order.
     * @param {Record<string, any>} schematic Native schematic model before its connectors are renamed.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or renamed view.
     */
    static #bundleLinks(schematic, keys) {
        const harnesses = schematic.harnesses
        const connectors = harnesses?.connectors

        if (
            !Array.isArray(harnesses?.bundleLinks) ||
            !Array.isArray(connectors) ||
            !keys.changesIn(HARNESS_CONNECTOR)
        ) {
            return schematic
        }

        return AltiumSchematicReadModelKeyNormalizer.#replaced(
            schematic,
            ['harnesses', 'bundleLinks'],
            AltiumSchematicReadModelKeyNormalizer.#mapped(
                harnesses.bundleLinks,
                (link, index) => {
                    const connector = connectors[index]

                    return connector && link?.connectorKey === connector.key
                        ? AltiumSchematicReadModelKeyNormalizer.#withFields(
                              link,
                              {
                                  connectorKey:
                                      keys.keyOf(
                                          HARNESS_CONNECTOR,
                                          connector.recordKey
                                      ) ?? link.connectorKey
                              }
                          )
                        : link
                }
            )
        )
    }

    /**
     * Renames the copies of cross-sheet connectors that the nets carry. A
     * copy belongs to the connector it equals, in whatever order the net
     * lists its connectors. Connectors that equal one another are taken in
     * turn, so a net that lists each of them names each of them.
     * @param {Record<string, any>} schematic Native schematic model before its connectors are renamed.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or renamed view.
     */
    static #netConnectors(schematic, keys) {
        const connectors = schematic.crossSheetConnectors?.connectors

        if (
            !Array.isArray(schematic.nets) ||
            !Array.isArray(connectors) ||
            !keys.changesIn(CROSS_SHEET_CONNECTOR)
        ) {
            return schematic
        }

        return AltiumSchematicReadModelKeyNormalizer.#replaced(
            schematic,
            ['nets'],
            AltiumSchematicReadModelKeyNormalizer.#mapped(
                schematic.nets,
                (net) => {
                    if (!Array.isArray(net?.crossSheetConnectors)) return net

                    const named = new Set()

                    return AltiumSchematicReadModelKeyNormalizer.#replaced(
                        net,
                        ['crossSheetConnectors'],
                        AltiumSchematicReadModelKeyNormalizer.#mapped(
                            net.crossSheetConnectors,
                            (copy) => {
                                const equal = connectors.filter((connector) =>
                                    NET_CONNECTOR_FIELDS.every(
                                        (field) =>
                                            connector?.[field] === copy?.[field]
                                    )
                                )
                                const connector =
                                    equal.find(
                                        (candidate) => !named.has(candidate)
                                    ) ?? equal[0]

                                if (!connector) return copy

                                named.add(connector)

                                return AltiumSchematicReadModelKeyNormalizer.#withFields(
                                    copy,
                                    {
                                        key:
                                            keys.keyOf(
                                                CROSS_SHEET_CONNECTOR,
                                                connector.recordKey
                                            ) ?? copy.key
                                    }
                                )
                            }
                        )
                    )
                }
            )
        )
    }

    /**
     * Renames the record id of the template record in the template sidecar.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or renamed view.
     */
    static #template(schematic, keys) {
        const identity = schematic.template?.identity
        const [template] =
            identity?.recordId && keys.changesIn(RECORD_ID)
                ? keys.rowsOf(TEMPLATE_RECORD)
                : []
        const recordId = template && keys.keyOf(RECORD_ID, template.key)

        return recordId && recordId !== identity.recordId
            ? {
                  ...schematic,
                  template: {
                      ...schematic.template,
                      identity: { ...identity, recordId }
                  }
              }
            : schematic
    }

    /**
     * Keeps the harness findings of the connectivity report in step with the
     * renamed harness connectors.
     * @param {Record<string, any>} schematic Native schematic model with renamed connectors.
     * @param {AltiumSchematicReadModelKeys} keys Key index of the model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static #harnessFindings(schematic, keys) {
        return keys.changesIn(HARNESS_CONNECTOR)
            ? AltiumSchematicHarnessQaNormalizer.normalize(schematic)
            : schematic
    }

    /**
     * Reads the record key of the record behind one row from the field that
     * holds that key or the record index.
     * @param {Record<string, any> | undefined} row Row of a keyed list.
     * @param {string} field Field that holds the record key or record index.
     * @returns {string} Record key, or an empty string.
     */
    static #recordKey(row, field) {
        const value = row?.[field]

        return Number.isInteger(value)
            ? RECORD_KEY + value
            : String(value ?? '')
    }

    /**
     * Reads the value at one path of a model.
     * @param {Record<string, any>} model Model.
     * @param {string[]} path Field names from the model down to the value.
     * @returns {any} Value, or undefined when the path leads nowhere.
     */
    static #at(model, path) {
        return path.reduce((value, name) => value?.[name], model)
    }

    /**
     * Lists the rows at one path of a model.
     * @param {Record<string, any>} model Model.
     * @param {string[]} path Field names from the model down to the row list.
     * @returns {any[]} Rows, or nothing when the path leads to no list.
     */
    static #rows(model, path) {
        const rows = AltiumSchematicReadModelKeyNormalizer.#at(model, path)

        return Array.isArray(rows) ? rows : []
    }

    /**
     * Sets the value at one existing path of a model without changing the
     * model, and keeps the model itself where the value is the one it holds.
     * @param {Record<string, any>} model Model.
     * @param {string[]} path Field names from the model down to the value.
     * @param {any} value Value to set.
     * @returns {Record<string, any>} Original model or view with the value.
     */
    static #replaced(model, path, value) {
        const [name, ...rest] = path
        const replaced = rest.length
            ? AltiumSchematicReadModelKeyNormalizer.#replaced(
                  model[name],
                  rest,
                  value
              )
            : value

        return replaced === model[name] ? model : { ...model, [name]: replaced }
    }

    /**
     * Maps the rows of one list and keeps the list itself where no row
     * changes.
     * @param {any[]} rows Rows of the list.
     * @param {(row: any, index: number) => any} change Returns the row or its replacement.
     * @returns {any[]} Original list or mapped list.
     */
    static #mapped(rows, change) {
        const mapped = rows.map(change)

        return mapped.some((row, index) => row !== rows[index]) ? mapped : rows
    }

    /**
     * Sets fields of one row at the place they hold in it, and keeps the row
     * itself where every field already holds its value.
     * @param {Record<string, any>} row Row.
     * @param {Record<string, any>} fields Values by field name.
     * @returns {Record<string, any>} Original row or row with the values.
     */
    static #withFields(row, fields) {
        const changed = Object.entries(fields).filter(
            ([name, value]) => row[name] !== value
        )

        return changed.length ? { ...row, ...Object.fromEntries(changed) } : row
    }

    /**
     * Returns true when two lists hold the same values in the same order.
     * @param {any[]} left First list.
     * @param {any[]} right Second list.
     * @returns {boolean}
     */
    static #sameList(left, right) {
        return (
            left.length === right.length &&
            left.every((value, index) => value === right[index])
        )
    }
}

Object.freeze(AltiumSchematicReadModelKeyNormalizer.prototype)
Object.freeze(AltiumSchematicReadModelKeyNormalizer)
