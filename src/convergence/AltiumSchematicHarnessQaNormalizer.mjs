// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicConnectivityQaBuilder } from '../core/altium/SchematicConnectivityQaBuilder.mjs'

// Finding codes and summary counters that the historical connectivity
// report derives from the sheet entries and the harness read model.
const HARNESS_FINDING_CODE = 'schematic.connectivity.harness-'
const HARNESS_COUNTERS = Object.freeze([
    'harnessFindingCount',
    'unresolvedHarnessTypeCount',
    'unlinkedHarnessEntryCount',
    'harnessTypeMismatchCount'
])
// Findings about the pins close the finding list of the historical report,
// and their counters close its summary.
const PIN_FINDING_CODE = 'schematic.pin.'
const PIN_COUNTERS = Object.freeze([
    'hiddenPinLabelCount',
    'powerElectricalAmbiguityCount',
    'pinEndpointSymbolCount'
])

/**
 * Keeps the harness findings of the schematic connectivity report in step
 * with the sheet entries and the harness read model of the same document.
 */
export class AltiumSchematicHarnessQaNormalizer {
    /**
     * Returns a structurally shared schematic view whose connectivity report
     * lists the harness findings of the sheet entries and harness connectors
     * the model carries now. The historical parser derives these findings
     * before the owned records of a native stream are placed, so they can
     * describe sheet entries or harness entries that have moved since. A
     * report that already matches the model is kept as it is.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {Record<string, any>} Original model or normalized view.
     */
    static normalize(schematic) {
        const report = schematic.connectivityQa

        if (!Array.isArray(report?.findings) || !report.summary) {
            return schematic
        }

        const current = SchematicConnectivityQaBuilder.build({
            sheetEntries: schematic.sheetEntries,
            harnesses: schematic.harnesses
        })
        const isHarnessFinding = (finding) =>
            String(finding?.code || '').startsWith(HARNESS_FINDING_CODE)
        const reported = report.findings.filter(isHarnessFinding)

        if (JSON.stringify(reported) === JSON.stringify(current.findings)) {
            return schematic
        }

        const others = report.findings.filter(
            (finding) => !isHarnessFinding(finding)
        )
        const pinFindings = others.findIndex((finding) =>
            String(finding?.code || '').startsWith(PIN_FINDING_CODE)
        )
        const insertAt = pinFindings < 0 ? others.length : pinFindings
        const findings = [
            ...others.slice(0, insertAt),
            ...current.findings,
            ...others.slice(insertAt)
        ]

        return {
            ...schematic,
            connectivityQa: {
                ...report,
                summary: AltiumSchematicHarnessQaNormalizer.#summary(
                    report.summary,
                    current.summary,
                    findings.length
                ),
                findings
            }
        }
    }

    /**
     * Replaces the harness counters of one report summary at the place the
     * historical report lists them, ahead of the pin counters.
     * @param {Record<string, number>} summary Summary of the report.
     * @param {Record<string, number>} current Summary of the current harness findings.
     * @param {number} findingCount Number of findings the report lists now.
     * @returns {Record<string, number>}
     */
    static #summary(summary, current, findingCount) {
        const counters = Object.entries({ ...summary, findingCount }).filter(
            ([counter]) => !HARNESS_COUNTERS.includes(counter)
        )
        const pinCounters = counters.findIndex(([counter]) =>
            PIN_COUNTERS.includes(counter)
        )
        const insertAt = pinCounters < 0 ? counters.length : pinCounters

        return Object.fromEntries([
            ...counters.slice(0, insertAt),
            ...HARNESS_COUNTERS.filter((counter) => counter in current).map(
                (counter) => [counter, current[counter]]
            ),
            ...counters.slice(insertAt)
        ])
    }
}

Object.freeze(AltiumSchematicHarnessQaNormalizer.prototype)
Object.freeze(AltiumSchematicHarnessQaNormalizer)
