// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Describes the nets of a schematic in short, for comparisons in tests.
 */
export class SchematicNetOutlineTestHelper {
    /**
     * Describes one net by its naming fields and the names of its members,
     * and leaves out what it has none of.
     * @param {Record<string, any>} net Native schematic net.
     * @returns {Record<string, any>}
     */
    static outline(net) {
        return Object.fromEntries(
            Object.entries({
                name: net.name,
                autoName: net.autoName,
                autoNameSource: net.autoNameSource,
                aliasCandidates: net.aliasCandidates,
                labels: net.labels.map((label) => label.text),
                powerPorts: net.powerPorts.map((powerPort) => powerPort.text),
                connectors: net.crossSheetConnectors.map(
                    (connector) => connector.name
                ),
                pins: net.pins.map(
                    (pin) => pin.componentDesignator + '.' + pin.designator
                ),
                ports: net.ports.map((port) => port.name),
                junctions: net.junctions.map(({ x, y }) => [x, y]),
                busEntries: net.busEntries.map(({ x1, y1 }) => [x1, y1]),
                sheetEntries: net.sheetEntries.map((entry) => entry.name)
            }).filter(([, value]) => value !== undefined && value.length)
        )
    }

    /**
     * Counts the findings of the connectivity report that follow from the
     * nets.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {{ unnamed: number, labels: number, ports: number, pins: number, junctions: number }}
     */
    static openEnds(schematic) {
        const { summary } = schematic.connectivityQa

        return {
            unnamed: summary.implicitNetCount,
            labels: summary.danglingLabelCount,
            ports: summary.orphanPortCount,
            pins: summary.unconnectedPinCount,
            junctions: summary.ambiguousJunctionCount
        }
    }
}
