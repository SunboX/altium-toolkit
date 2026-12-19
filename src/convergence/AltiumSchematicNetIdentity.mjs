// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const NET_ROW = 'source_net'

/**
 * Names the nets of a schematic and finds the net of a wire. Separate
 * conductors with the same net name are one net, so they share one
 * `source_net`. Names that only differ in characters an id does not keep,
 * such as `+5V` and `-5V`, are separate nets with separate ids.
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

        // A net without a name is known by its position, as a number that no
        // net name equals.
        this.#names = nets.map(
            (net, index) => Primitives.string(net?.name, '') || index
        )

        const names = [...new Set(this.#names)]
        const ids = CircuitJsonDistinctIds.assign(
            names.map((name) => [Primitives.sourceNetId(idScope, name)])
        )

        this.#idsByName = new Map(
            names.map((name, position) => [name, ids[position]])
        )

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
     * Returns the canonical id of the net with one name.
     * @param {unknown} name Net name.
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
     * Writes the ids into the net rows of the historical adapter, which
     * lists the native nets in order, and keeps one row per net.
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
            const key = JSON.stringify([id, element.name])
            index += 1

            if (seen.has(key)) continue
            seen.add(key)
            result.push(
                id === element.source_net_id
                    ? element
                    : { ...element, source_net_id: id }
            )
        }

        return result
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
