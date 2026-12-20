// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicConnectivityQaBuilder } from '../core/altium/SchematicConnectivityQaBuilder.mjs'

// Findings of the historical connectivity report that follow from the nets,
// with the summary counter of each. They open the finding list of the
// report.
const NET_FINDING_COUNTERS = Object.freeze({
    'schematic.connectivity.implicit-net-name': 'implicitNetCount',
    'schematic.connectivity.dangling-label': 'danglingLabelCount',
    'schematic.connectivity.orphan-port': 'orphanPortCount',
    'schematic.connectivity.unconnected-pin': 'unconnectedPinCount',
    'schematic.connectivity.ambiguous-junction': 'ambiguousJunctionCount'
})
// Findings about the pins close the finding list of the report, and their
// counters close its summary.
const PIN_FINDING_CODE = 'schematic.pin.'
const PIN_COUNTERS = Object.freeze([
    'hiddenPinLabelCount',
    'powerElectricalAmbiguityCount',
    'pinEndpointSymbolCount'
])

/**
 * Keeps the connectivity report of a schematic in step with its nets and the
 * objects that can be on them.
 */
export class AltiumSchematicConnectivityReport {
    /**
     * Brings the report in step with a schematic whose nets or net labels
     * have changed. The historical report builder derives the findings that
     * follow from the nets again; all other findings and counters of the
     * report are kept.
     * @param {Record<string, any>} schematic Native schematic model with its nets and objects as they are now.
     * @returns {{ connectivityQa?: Record<string, any> }} The report under its name in the model, or nothing when the model carries none.
     */
    static of(schematic) {
        const report = schematic.connectivityQa

        if (!Array.isArray(report?.findings) || !report.summary) return {}

        const current = SchematicConnectivityQaBuilder.build({
            nets: schematic.nets,
            texts: schematic.texts,
            pins: schematic.pins,
            ports: schematic.ports,
            junctions: schematic.junctions
        })
        const followsFromNets = (finding) =>
            Object.hasOwn(NET_FINDING_COUNTERS, String(finding?.code || ''))
        const findings = [
            ...current.findings.filter(followsFromNets),
            ...report.findings.filter((finding) => !followsFromNets(finding))
        ]

        return {
            connectivityQa: {
                ...report,
                summary: {
                    ...report.summary,
                    netCount: current.summary.netCount,
                    findingCount: findings.length,
                    ...Object.fromEntries(
                        Object.values(NET_FINDING_COUNTERS).map((counter) => [
                            counter,
                            current.summary[counter]
                        ])
                    )
                },
                findings
            }
        }
    }

    /**
     * Brings the report in step with a schematic whose pins or pin labels
     * have changed. The historical report builder derives the findings about
     * the pins themselves again; all other findings and counters of the
     * report are kept.
     * @param {Record<string, any>} schematic Native schematic model with its pins as they are now.
     * @returns {{ connectivityQa?: Record<string, any> }} The report under its name in the model, or nothing when the model carries none.
     */
    static ofPins(schematic) {
        const report = schematic.connectivityQa

        if (!Array.isArray(report?.findings) || !report.summary) return {}

        const current = SchematicConnectivityQaBuilder.build({
            pins: schematic.pins
        })
        const isPinFinding = (finding) =>
            String(finding?.code || '').startsWith(PIN_FINDING_CODE)
        const findings = [
            ...report.findings.filter((finding) => !isPinFinding(finding)),
            ...current.findings.filter(isPinFinding)
        ]

        return {
            connectivityQa: {
                ...report,
                summary: Object.fromEntries([
                    ...Object.entries({
                        ...report.summary,
                        findingCount: findings.length
                    }).filter(([counter]) => !PIN_COUNTERS.includes(counter)),
                    ...PIN_COUNTERS.filter(
                        (counter) => counter in current.summary
                    ).map((counter) => [counter, current.summary[counter]])
                ]),
                findings
            }
        }
    }
}

Object.freeze(AltiumSchematicConnectivityReport.prototype)
Object.freeze(AltiumSchematicConnectivityReport)
