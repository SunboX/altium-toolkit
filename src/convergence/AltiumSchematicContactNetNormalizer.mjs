// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserDiagnosticNormalizer } from '../core/altium/ParserDiagnosticNormalizer.mjs'
import { SchematicConnectivityQaBuilder } from '../core/altium/SchematicConnectivityQaBuilder.mjs'
import { AltiumSchematicComponentDesignators } from './AltiumSchematicComponentDesignators.mjs'
import { AltiumSchematicContactNodes } from './AltiumSchematicContactNodes.mjs'
import { AltiumSchematicNetNaming } from './AltiumSchematicNetNaming.mjs'

// Member lists of a net, in the order the historical net builder writes
// them behind the fields that name the net.
const MEMBER_LISTS = Object.freeze([
    'segments',
    'labels',
    'powerPorts',
    'crossSheetConnectors',
    'pins',
    'ports',
    'junctions',
    'busEntries',
    'sheetEntries'
])
const NAMING_FIELDS = Object.freeze([
    'name',
    'autoName',
    'autoNameSource',
    'aliasCandidates'
])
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
 * Connects the objects of a schematic that the preserved historical net
 * builder leaves out, without changing it: it forms nets from wires alone,
 * looks at one end of a port, misses objects that lie a rounding beside a
 * long wire, and keeps wires apart that cross at a junction.
 */
export class AltiumSchematicContactNetNormalizer {
    /**
     * Returns a structurally shared document view whose nets hold all the
     * objects that are connected by their place. An object on a wire belongs
     * to the net of the wire, and wires that cross at a junction are one
     * net. Two objects that touch without a wire are one net when at least
     * one of them carries a signal: a pin, a power port, an off-sheet
     * connector, a port or a sheet entry. A net label names that net, and
     * junctions and bus entries at the place are listed with it, but none of
     * these makes a net by itself. Where a port leads on to a wire, the
     * objects join the net of the wire. Nets are named and joined by power
     * port name like the nets of wires, and the connectivity report follows
     * the nets. A document whose nets hold all such objects already is
     * returned as it is.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic

        if (!Array.isArray(schematic?.nets)) return documentModel

        const { nets, diagnostics } =
            AltiumSchematicContactNetNormalizer.#nets(schematic)

        if (nets === schematic.nets) return documentModel

        const connectivityQa =
            AltiumSchematicContactNetNormalizer.#connectivityQa(schematic, nets)

        return {
            ...documentModel,
            ...(diagnostics.length
                ? {
                      diagnostics: [
                          ...(documentModel.diagnostics || []),
                          ...ParserDiagnosticNormalizer.normalizeMany(
                              diagnostics
                          )
                      ]
                  }
                : {}),
            schematic: {
                ...schematic,
                nets,
                ...(connectivityQa ? { connectivityQa } : {})
            }
        }
    }

    /**
     * Builds the net list with the contact nodes in it. A node that meets
     * the nets of wires extends the first of them, which takes in the
     * others. Every other node is a net of its own behind them, in the order
     * of the nodes, so the nets of wires keep their place and their number.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {{ nets: Record<string, any>[], diagnostics: { severity: 'warning', message: string }[] }} The nets of the model itself when no node changes them.
     */
    static #nets(schematic) {
        const contacts = AltiumSchematicContactNodes.of(schematic).filter(
            (node) => AltiumSchematicContactNetNormalizer.#connects(node)
        )
        const designators = contacts.some((node) => node.pins.length)
            ? AltiumSchematicComponentDesignators.byOwnerIndex(schematic)
            : new Map()
        const unknownName = AltiumSchematicNetNaming.unknownNames(
            schematic.nets
        )
        const wireNets = [...schematic.nets]
        const contactNets = []
        const built = new Set()
        const diagnostics = []

        for (const node of contacts) {
            // No net is in two nodes, so the nets of this node still stand
            // in the list as the model has them.
            const [first, ...others] = node.nets
            const members = AltiumSchematicContactNetNormalizer.#members(
                node,
                designators
            )
            const joined = first
                ? AltiumSchematicContactNetNormalizer.#appended(first, [
                      ...others,
                      members
                  ])
                : { segments: [], ...members }
            const names = AltiumSchematicNetNaming.explicitNames(joined)
            const net = AltiumSchematicContactNetNormalizer.#named(
                joined,
                names,
                () => first?.name ?? unknownName()
            )

            if (first) wireNets[wireNets.indexOf(first)] = net
            else contactNets.push(net)
            for (const other of others) {
                wireNets.splice(wireNets.indexOf(other), 1)
            }
            built.add(net)

            // A net that had all these names before has its warning.
            if (
                names.length > 1 &&
                !node.nets.some(
                    (known) =>
                        AltiumSchematicNetNaming.explicitNames(known).length ===
                        names.length
                )
            ) {
                diagnostics.push(
                    AltiumSchematicNetNaming.ambiguityDiagnostic(names)
                )
            }
        }

        return {
            nets: built.size
                ? AltiumSchematicContactNetNormalizer.#joinedByPowerName(
                      [...wireNets, ...contactNets],
                      built
                  )
                : schematic.nets,
            diagnostics
        }
    }

    /**
     * Decides whether the objects of one contact node belong to a net: to
     * the net of a wire they meet, or to the one they make.
     * @param {Record<string, any>} node Contact node.
     * @returns {boolean}
     */
    static #connects(node) {
        if (node.nets.length) return true

        // An off-sheet connector is in the model as a power port and as a
        // connector row, so the two count as one object.
        const signals =
            node.pins.length +
            node.ports.length +
            node.sheetEntries.length +
            Math.max(node.powerPorts.length, node.crossSheetConnectors.length)

        return signals > 0 && signals + node.labels.length > 1
    }

    /**
     * Lists the objects of one node the way a net lists its members. A net
     * carries its pins with the designator of their component and a copy of
     * the off-sheet connectors on it; the other members are the objects of
     * the model themselves.
     * @param {Record<string, any>} node Contact node.
     * @param {Map<string, string>} designators Component designators by owner index.
     * @returns {Record<string, Record<string, any>[]>} Member lists without the segments.
     */
    static #members(node, designators) {
        return {
            labels: node.labels,
            powerPorts: node.powerPorts,
            crossSheetConnectors: node.crossSheetConnectors.map(
                (connector) => ({
                    key: connector.key,
                    name: connector.name,
                    x: connector.x,
                    y: connector.y,
                    style: connector.style
                })
            ),
            pins: node.pins.map((pin) => {
                const componentDesignator =
                    pin.componentDesignator ||
                    designators.get(String(pin.ownerIndex || '').trim())

                return componentDesignator
                    ? { ...pin, componentDesignator }
                    : pin
            }),
            ports: node.ports,
            junctions: node.junctions,
            busEntries: node.busEntries,
            sheetEntries: node.sheetEntries
        }
    }

    /**
     * Appends the members of other nets or nodes to one net, list by list
     * and in the given order. Nets whose wires cross each list the objects
     * at the crossing, so a member that the net has already is left out. The
     * net itself is not changed.
     * @param {Record<string, any>} net Net to extend.
     * @param {Record<string, Record<string, any>[]>[]} sources Nets or member lists to append.
     * @returns {Record<string, any>} Original net when nothing is appended, or an extended view.
     */
    static #appended(net, sources) {
        const lists = {}

        for (const list of MEMBER_LISTS) {
            if (!sources.some((source) => source[list]?.length)) continue

            const identity = (member) =>
                AltiumSchematicContactNodes.identity(list, member)
            const members = [...(net[list] || [])]
            const listed = new Set(members.map(identity))
            const count = members.length

            for (const source of sources) {
                const added = (source[list] || []).filter(
                    (member) => !listed.has(identity(member))
                )

                for (const member of added) {
                    members.push(member)
                    listed.add(identity(member))
                }
            }

            if (members.length > count) lists[list] = members
        }

        return Object.keys(lists).length ? { ...net, ...lists } : net
    }

    /**
     * Names one net by its members the way the historical net builder does:
     * the first explicit name, or else a numbered name with the aliases of
     * the pins.
     * @param {Record<string, any>} net Net with its member lists.
     * @param {string[]} names Explicit names of the net.
     * @param {() => string} unnamed Gives the name of the net when its members name none.
     * @returns {Record<string, any>} Net with the naming fields ahead of its lists.
     */
    static #named(net, names, unnamed) {
        return {
            name: names.length ? names[0] : unnamed(),
            ...(names.length
                ? {}
                : AltiumSchematicNetNaming.implicit(net.pins)),
            ...Object.fromEntries(
                Object.entries(net).filter(
                    ([field]) => !NAMING_FIELDS.includes(field)
                )
            )
        }
    }

    /**
     * Joins the nets whose power ports agree on one name, the way the
     * historical net builder joins the separate nets of one power rail: the
     * first net of a name takes the members of the later ones. Two nets that
     * this stage has not built stay as the historical builder left them.
     * @param {Record<string, any>[]} nets Nets in their order.
     * @param {Set<Record<string, any>>} built Nets that this stage built or extended.
     * @returns {Record<string, any>[]}
     */
    static #joinedByPowerName(nets, built) {
        const joined = []
        const members = []
        const positions = new Map()

        for (const net of nets) {
            const powerName = AltiumSchematicNetNaming.powerName(net)
            const position = powerName ? positions.get(powerName) : undefined

            if (
                position !== undefined &&
                (built.has(net) || built.has(joined[position]))
            ) {
                members[position].push(net)
                continue
            }
            if (powerName && position === undefined) {
                positions.set(powerName, joined.length)
            }

            joined.push(net)
            members.push([])
        }

        return joined.map((net, position) =>
            AltiumSchematicContactNetNormalizer.#appended(
                net,
                members[position]
            )
        )
    }

    /**
     * Brings the connectivity report in step with the nets. The historical
     * report builder derives the findings that follow from the nets again;
     * all other findings and counters of the report are kept.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>[]} nets Nets of the model now.
     * @returns {Record<string, any> | null} Report, or null when the model carries none.
     */
    static #connectivityQa(schematic, nets) {
        const report = schematic.connectivityQa

        if (!Array.isArray(report?.findings) || !report.summary) return null

        const current = SchematicConnectivityQaBuilder.build({
            nets,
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
            ...report,
            summary: {
                ...report.summary,
                netCount: nets.length,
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

Object.freeze(AltiumSchematicContactNetNormalizer.prototype)
Object.freeze(AltiumSchematicContactNetNormalizer)
