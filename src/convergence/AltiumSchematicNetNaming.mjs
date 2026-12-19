// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Name the historical net builder gives a net without an explicit name,
// followed by the running number of that net.
const UNKNOWN_NET = 'UnknownNet'

/**
 * Names schematic nets by the rules of the preserved historical net builder,
 * for nets that are built from their members without a wire.
 */
export class AltiumSchematicNetNaming {
    /**
     * Lists the names the members of one net give it, in the order the
     * historical net builder ranks them: power ports, then off-sheet
     * connectors, then net labels. The first one names the net.
     * @param {{ powerPorts?: { text?: string }[], crossSheetConnectors?: { name?: string }[], labels?: { text?: string }[] }} net Net or its member lists.
     * @returns {string[]} Distinct names.
     */
    static explicitNames(net) {
        return [
            ...new Set(
                [
                    ...(net.powerPorts || []).map((item) => item.text),
                    ...(net.crossSheetConnectors || []).map(
                        (item) => item.name
                    ),
                    ...(net.labels || []).map((item) => item.text)
                ].filter(Boolean)
            )
        ]
    }

    /**
     * Returns the name under which the historical net builder joins the
     * separate nets of one power port name: the one name all power ports of
     * the net agree on, compared without regard to case.
     * @param {{ powerPorts?: { text?: string }[] }} net Net or its member lists.
     * @returns {string} Upper-case name, or an empty string when the power ports name none or several.
     */
    static powerName(net) {
        const names = new Set(
            (net.powerPorts || [])
                .map((powerPort) => String(powerPort.text || '').trim())
                .filter(Boolean)
                .map((name) => name.toUpperCase())
        )

        return names.size === 1 ? [...names][0] : ''
    }

    /**
     * Derives the naming of a net without an explicit name from its pins:
     * the alias of the first pin and the aliases of all of them.
     * @param {Record<string, any>[]} pins Pins of the net.
     * @returns {{ autoName?: string, autoNameSource?: string, aliasCandidates?: string[] }} Naming fields, or none when no pin gives an alias.
     */
    static implicit(pins) {
        const candidates = []
        const names = new Set()
        const add = (scope, label, source) => {
            const name = scope + '.' + label

            if (!label || names.has(name)) return

            names.add(name)
            candidates.push({ name, source })
        }

        for (const pin of pins || []) {
            const component = String(pin?.componentDesignator || '').trim()
            const owner = String(pin?.ownerIndex || '').trim()
            const designator = String(pin?.designator || '').trim()
            const name = String(pin?.name || '').trim()

            if (component) {
                add(component, designator, 'component-pin')
                add(component, name, 'component-pin-name')
            } else if (owner) {
                add('owner-' + owner, designator, 'owner-pin')
                add('owner-' + owner, name, 'owner-pin-name')
            } else {
                add('pin', name, 'pin-name')
            }
        }

        return candidates.length
            ? {
                  autoName: candidates[0].name,
                  autoNameSource: candidates[0].source,
                  aliasCandidates: candidates.map((candidate) => candidate.name)
              }
            : {}
    }

    /**
     * Numbers further nets without an explicit name. The historical net
     * builder counts such nets from zero, so the lowest number that no net
     * uses continues its count.
     * @param {{ name: string }[]} nets Nets that keep their names.
     * @returns {() => string} Returns the next free name on every call.
     */
    static unknownNames(nets) {
        const used = new Set(nets.map((net) => net.name))
        let next = 0

        return () => {
            while (used.has(UNKNOWN_NET + next)) next += 1

            return UNKNOWN_NET + next++
        }
    }

    /**
     * Builds the warning of the historical net builder for a net whose
     * members give it several names.
     * @param {string[]} names Explicit names of the net.
     * @returns {{ severity: 'warning', message: string }}
     */
    static ambiguityDiagnostic(names) {
        return {
            severity: 'warning',
            message:
                'Multiple explicit net names were recovered for one schematic net: ' +
                names.join(', ') +
                '.'
        }
    }
}

Object.freeze(AltiumSchematicNetNaming.prototype)
Object.freeze(AltiumSchematicNetNaming)
