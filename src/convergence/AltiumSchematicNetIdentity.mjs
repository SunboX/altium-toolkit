// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumSchematicNetNaming } from './AltiumSchematicNetNaming.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const NET_ROW = 'source_net'

/**
 * Names the nets of a schematic and finds the net of a wire. Separate
 * conductors that share a name are one net, so they share one `source_net`.
 * A conductor with several names joins the conductors of all of them. Names
 * that only differ in characters an id does not keep, such as `+5V` and
 * `-5V`, are separate nets with separate ids.
 */
export class AltiumSchematicNetIdentity {
    /** @type {(string | number)[]} */
    #names

    /** @type {Map<string | number, string>} */
    #idsByName

    /** @type {Map<string, string>} */
    #idsBySegment = new Map()

    /**
     * Names the nets of one schematic.
     * @param {Record<string, any>} schematic Native schematic.
     * @param {string} idScope Document id scope.
     */
    constructor(schematic, idScope) {
        const nets = Primitives.array(schematic?.nets)
        const netNames = AltiumSchematicNetIdentity.#netNames(nets)

        // A net without a name is known by its position, as a number that no
        // net name equals.
        this.#names = nets.map(
            (net, index) =>
                netNames.get(Primitives.string(net?.name, '')) ?? index
        )

        const names = [...new Set(this.#names)]
        const ids = CircuitJsonDistinctIds.assign(
            names.map((name) => [Primitives.sourceNetId(idScope, name)])
        )

        this.#idsByName = new Map(
            names.map((name, position) => [name, ids[position]])
        )

        // A label may carry any of the names of its net.
        for (const [name, netName] of netNames) {
            this.#idsByName.set(name, this.#idsByName.get(netName))
        }

        for (const [index, net] of nets.entries()) {
            for (const segment of Primitives.array(net?.segments)) {
                const key = AltiumSchematicNetIdentity.#segmentKey(segment)

                if (!this.#idsBySegment.has(key)) {
                    this.#idsBySegment.set(key, this.idAt(index))
                }
            }
        }
    }

    /**
     * Returns the canonical id of the net at one position.
     * @param {number} index Position among the native nets.
     * @returns {string}
     */
    idAt(index) {
        return this.#idsByName.get(this.#names[index])
    }

    /**
     * Returns the canonical id of the net that carries one name.
     * @param {unknown} name Any name of the net.
     * @returns {string | undefined}
     */
    idOfName(name) {
        return this.#idsByName.get(Primitives.string(name, ''))
    }

    /**
     * Returns the canonical id of the net one wire segment belongs to. A
     * wire row stores no net, but the native nets list the segments they
     * run through, and segments with the same end points always touch.
     * @param {Record<string, any>} line Wire segment.
     * @returns {string | undefined}
     */
    idOfWire(line) {
        return (
            this.idOfName(line?.netName) ??
            this.#idsBySegment.get(AltiumSchematicNetIdentity.#segmentKey(line))
        )
    }

    /**
     * Writes the ids and the names into the net rows of the historical
     * adapter, which lists the native nets in order, and keeps one row per
     * net. The row of a net without a name keeps the one it has.
     * @param {object[]} model Canonical rows.
     * @returns {object[]} Rows with distinct net ids.
     */
    project(model) {
        const seen = new Set()
        const result = []
        let index = 0

        for (const element of model) {
            if (element?.type !== NET_ROW) {
                result.push(element)
                continue
            }

            const id = this.idAt(index) ?? element.source_net_id
            const known = this.#names[index]
            const name = typeof known === 'string' ? known : element.name
            const key = JSON.stringify([id, name])
            index += 1

            if (seen.has(key)) continue
            seen.add(key)
            result.push(
                id === element.source_net_id && name === element.name
                    ? element
                    : { ...element, source_net_id: id, name }
            )
        }

        return result
    }

    /**
     * Finds the net of every name. Conductors that share a name are one net,
     * so a conductor with several names joins the conductors of all of them.
     * @param {Record<string, any>[]} nets Native nets, one per conductor.
     * @returns {Map<string, string>} Name of the net by each of its names.
     */
    static #netNames(nets) {
        const conductors = nets
            .map((net) => ({
                names: AltiumSchematicNetIdentity.#namesOf(net),
                rank: AltiumSchematicNetIdentity.#rank(net)
            }))
            .filter(({ names }) => names.length)
        const groups = new Map()

        for (const { names } of conductors) {
            const group = new Set(
                names.flatMap((name) => [name, ...(groups.get(name) ?? [])])
            )

            for (const name of group) groups.set(name, group)
        }

        // The conductor that names the net comes first: the one with the
        // strongest kind of name, and among these one on which names meet.
        conductors.sort(
            (left, right) =>
                left.rank - right.rank ||
                Number(right.names.length > 1) - Number(left.names.length > 1)
        )

        const netNames = new Map()

        for (const { names } of conductors) {
            if (netNames.has(names[0])) continue

            for (const name of groups.get(names[0])) {
                netNames.set(name, names[0])
            }
        }

        return netNames
    }

    /**
     * Lists the names of one conductor: the one the native net carries, then
     * the others that its power ports, off-sheet connectors and net labels
     * give it.
     * @param {Record<string, any>} net Native net.
     * @returns {string[]} Distinct names, or none when the net has no name.
     */
    static #namesOf(net) {
        const name = Primitives.string(net?.name, '')

        if (!name) return []

        const explicit = AltiumSchematicNetNaming.explicitNames({
            powerPorts: Primitives.array(net.powerPorts),
            crossSheetConnectors: Primitives.array(net.crossSheetConnectors),
            labels: Primitives.array(net.labels)
        })

        return [
            ...new Set([
                name,
                ...explicit.map((text) => Primitives.string(text, name))
            ])
        ]
    }

    /**
     * Ranks the name of one conductor the way the historical net builder
     * ranks the names on a wire: power ports, then off-sheet connectors,
     * then everything else.
     * @param {Record<string, any>} net Native net.
     * @returns {number} Lower for a stronger name.
     */
    static #rank(net) {
        if (Primitives.array(net?.powerPorts).length) return 0

        return Primitives.array(net?.crossSheetConnectors).length ? 1 : 2
    }

    /**
     * Names one segment by its end points in either direction.
     * @param {Record<string, any>} segment Line segment.
     * @returns {string}
     */
    static #segmentKey(segment) {
        return [
            [Number(segment?.x1), Number(segment?.y1)].join(','),
            [Number(segment?.x2), Number(segment?.y2)].join(',')
        ]
            .sort()
            .join(' ')
    }
}

Object.freeze(AltiumSchematicNetIdentity.prototype)
Object.freeze(AltiumSchematicNetIdentity)
