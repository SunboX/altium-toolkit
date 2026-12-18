// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Row lists of the schematic read models with the field that names a row.
const KEY_FIELDS = [
    ['implementations.components', 'componentKey'],
    ['implementations.implementations', 'key'],
    ['bindings.components', 'componentKey'],
    ['displayModes.components', 'componentKey'],
    ['codeSymbols.symbols', 'key'],
    ['codeSymbols.entries', 'key'],
    ['codeSymbols.texts', 'key'],
    ['codeSymbols.markers', 'key'],
    ['repeatedChannels.rooms', 'key'],
    ['hyperlinks', 'key'],
    ['crossSheetConnectors.connectors', 'key'],
    ['harnesses.connectors', 'key']
]
// Row lists whose rows carry a record id. The differential pairs repeat rows
// of the parameter sets and are left out.
const RECORD_ID_LISTS = [
    'directiveSemantics.noErc',
    'directiveSemantics.parameterSets',
    'directiveSemantics.compileMasks',
    'directiveSemantics.blankets',
    'template.identity',
    'codeSymbols.symbols',
    'codeSymbols.markers',
    'crossSheetConnectors.connectors',
    'harnesses.connectors'
]
// Fields that name rows of another list: referencing list, referencing
// field, named list, and the field that names its rows.
const REFERENCES = [
    [
        'implementations.implementations',
        'ownerComponentKey',
        'bindings.components',
        'componentKey'
    ],
    [
        'implementations.components',
        'componentKey',
        'bindings.components',
        'componentKey'
    ],
    [
        'displayModes.components',
        'componentKey',
        'bindings.components',
        'componentKey'
    ],
    [
        'implementations.components',
        'implementationKeys',
        'implementations.implementations',
        'key'
    ],
    [
        'bindings.components',
        'implementationKeys',
        'implementations.implementations',
        'key'
    ],
    ['codeSymbols.entries', 'ownerSymbolKey', 'codeSymbols.symbols', 'key'],
    ['codeSymbols.texts', 'ownerSymbolKey', 'codeSymbols.symbols', 'key'],
    ['codeSymbols.symbols', 'entryKeys', 'codeSymbols.entries', 'key'],
    ['codeSymbols.symbols', 'textKeys', 'codeSymbols.texts', 'key'],
    ['harnesses.bundleLinks', 'connectorKey', 'harnesses.connectors', 'key'],
    ['connectivityQa.findings', 'connectorKey', 'harnesses.connectors', 'key'],
    [
        'nets.crossSheetConnectors',
        'key',
        'crossSheetConnectors.connectors',
        'key'
    ]
]

/**
 * Probes the schematic read models of fake documents for keys that name
 * several rows and for references that do not name exactly one row.
 */
export class SchematicReadModelKeyTestProbe {
    /**
     * Lists every key and every record id the rows of the read models carry.
     * @param {Record<string, any>} schematic Schematic model.
     * @returns {string[]} List path, field and key per row, in row order.
     */
    static keys(schematic) {
        return [
            ...KEY_FIELDS,
            ...RECORD_ID_LISTS.map((path) => [path, 'recordId'])
        ].flatMap(([path, field]) =>
            SchematicReadModelKeyTestProbe.#values(schematic, path, field).map(
                (key) => path + '.' + field + ' ' + key
            )
        )
    }

    /**
     * Lists every key that more than one row of a list carries, and every
     * record id that more than one row of the document carries.
     * @param {Record<string, any>} schematic Schematic model.
     * @returns {string[]} List path, field, key and row count per shared key.
     */
    static sharedKeys(schematic) {
        return [
            ...KEY_FIELDS.flatMap(([path, field]) =>
                SchematicReadModelKeyTestProbe.#shared(
                    path + '.' + field,
                    SchematicReadModelKeyTestProbe.#values(
                        schematic,
                        path,
                        field
                    )
                )
            ),
            ...SchematicReadModelKeyTestProbe.#shared(
                'recordId',
                RECORD_ID_LISTS.flatMap((path) =>
                    SchematicReadModelKeyTestProbe.#values(
                        schematic,
                        path,
                        'recordId'
                    )
                )
            )
        ]
    }

    /**
     * Lists every reference between the read models that names no row or
     * more than one row.
     * @param {Record<string, any>} schematic Schematic model.
     * @returns {string[]} Referencing path, field, key and named row count per loose reference.
     */
    static looseReferences(schematic) {
        return REFERENCES.flatMap(([path, field, namedPath, namedField]) => {
            const counts = SchematicReadModelKeyTestProbe.#counts(
                SchematicReadModelKeyTestProbe.#values(
                    schematic,
                    namedPath,
                    namedField
                )
            )

            return [
                ...new Set(
                    SchematicReadModelKeyTestProbe.#values(
                        schematic,
                        path,
                        field
                    )
                )
            ]
                .filter((key) => counts.get(key) !== 1)
                .map(
                    (key) =>
                        path +
                        '.' +
                        field +
                        ' ' +
                        key +
                        ' names ' +
                        (counts.get(key) || 0)
                )
        })
    }

    /**
     * Collects the values one field holds in the rows at one path. A field
     * that holds a list contributes every value of the list.
     * @param {Record<string, any>} schematic Schematic model.
     * @param {string} path Dot-separated path to the rows; lists on the way are entered.
     * @param {string} field Field name.
     * @returns {string[]} Values in row order.
     */
    static #values(schematic, path, field) {
        return [...path.split('.'), field]
            .reduce(
                (values, name) =>
                    values.flatMap((value) => value?.[name] ?? []),
                [schematic]
            )
            .filter((value) => typeof value === 'string' && value)
    }

    /**
     * Counts how often every value occurs.
     * @param {string[]} values Values.
     * @returns {Map<string, number>} Count by value.
     */
    static #counts(values) {
        const counts = new Map()

        for (const value of values) {
            counts.set(value, (counts.get(value) || 0) + 1)
        }

        return counts
    }

    /**
     * Describes the values that occur more than once.
     * @param {string} label Label of the values.
     * @param {string[]} values Values.
     * @returns {string[]} Label, value and count per shared value.
     */
    static #shared(label, values) {
        return [...SchematicReadModelKeyTestProbe.#counts(values)]
            .filter(([, count]) => count > 1)
            .map(([value, count]) => label + ' ' + value + ' names ' + count)
    }
}
