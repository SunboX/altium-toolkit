// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumParser } from '../src/core/altium/AltiumParser.mjs'
import { AltiumSchematicDocumentReader } from '../src/convergence/AltiumSchematicDocumentReader.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory

/**
 * Builds harness records in the Additional stream: connector A owns A1 and A2
 * (owner 0, OwnerIndex omitted), connector B owns B1 and B2 (owner 3).
 * @returns {string[]} Auxiliary harness records.
 */
function harnessRecords() {
    return [
        Records.harnessConnector(100),
        Records.harnessEntry(null, 'A1', 2),
        Records.harnessEntry(null, 'A2', 4),
        Records.harnessConnector(300),
        Records.harnessEntry(3, 'B1', 2),
        Records.harnessEntry(3, 'B2', 4)
    ]
}

/**
 * Lists entry names per connector.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {string[][]} Entry names.
 */
function entryNames(schematic) {
    return schematic.harnesses.connectors.map((connector) =>
        (connector.entries || []).map((entry) => entry.name)
    )
}

for (const wires of [1, 10]) {
    test(
        'harness entries follow OwnerIndexAdditionalList with ' +
            wires +
            ' unrelated FileHeader record(s)',
        () => {
            const primary = Array.from(
                { length: wires },
                (_, i) =>
                    '|RECORD=27|LocationCount=2|X1=' +
                    (100 + 10 * i) +
                    '|Y1=100|X2=' +
                    (100 + 10 * i) +
                    '|Y2=200'
            )
            const data = Records.document(primary, harnessRecords())
            const historical = AltiumParser.parseArrayBufferToRendererModel(
                'harness.SchDoc',
                data
            ).schematic
            const canonical = AltiumSchematicDocumentReader.read(
                'harness.SchDoc',
                data
            ).schematic

            assert.deepEqual(entryNames(historical), [
                ['A1', 'A2'],
                ['B1', 'B2']
            ])
            assert.deepEqual(entryNames(canonical), [
                ['A1', 'A2'],
                ['B1', 'B2']
            ])
        }
    )
}
