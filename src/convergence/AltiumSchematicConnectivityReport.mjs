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
}

Object.freeze(AltiumSchematicConnectivityReport.prototype)
Object.freeze(AltiumSchematicConnectivityReport)
