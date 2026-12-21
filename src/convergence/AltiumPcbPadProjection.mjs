// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPinNumber } from './AltiumPinNumber.mjs'

const PAD_TYPES = new Set(['pcb_smtpad', 'pcb_plated_hole', 'pcb_hole'])

/**
 * One pin of a part. `padIndex` is the place of its first pad in the file.
 * @typedef {{ name: string, padIndex: number, owner: { pcbComponentId: string, sourceComponentId: string } | undefined }} PadPin
 */

/**
 * What the rows of one pad state.
 * @typedef {{ pin: PadPin, sourcePortId: string, pcbPortId: string, side: 'top' | 'bottom' }} PadPlace
 */

/**
 * Projects the pads of a board with their names, sides, and parts. The
 * historical adapter numbers unnamed pads through, places every pad on the top
 * side, and gives pads without a part to the first one. A source port stands
 * for a pin of a part, so pads of one part that share a name share their port.
 * A pad without a name is a pin of its own that states no number.
 */
export class AltiumPcbPadProjection {
    /**
     * Corrects the pad rows of the historical adapter. It lists for every pad
     * the source port, the board port, and the pad or hole, in this order.
     * @param {object[]} elements Rows emitted by the native adapter.
     * @param {Record<string, any>} native Native document with a board.
     * @returns {object[]} Canonical rows.
     */
    static project(elements, native) {
        const pads = Primitives.array(native.pcb.pads)
        const idScope = Primitives.idScope(
            native,
            Primitives.sourceFormat(native)
        )
        const pins = AltiumPcbPadProjection.#pins(
            pads,
            AltiumPcbPadProjection.#owners(idScope, native.pcb)
        )
        const ids = AltiumPcbPadProjection.#portIds(idScope, pins)
        const rows = []
        let padIndex = 0

        for (let index = 0; index < elements.length; index += 1) {
            const [sourcePort, pcbPort, pad] = elements.slice(index, index + 3)
            if (
                padIndex >= pads.length ||
                sourcePort.type !== 'source_port' ||
                pcbPort?.type !== 'pcb_port' ||
                !PAD_TYPES.has(pad?.type)
            ) {
                rows.push(sourcePort)
                continue
            }

            const pin = pins[padIndex]
            const place = {
                pin,
                sourcePortId: ids.source.get(pin),
                pcbPortId: ids.pcb[padIndex],
                side: AltiumPcbPadProjection.#side(pads[padIndex])
            }
            if (pin.padIndex === padIndex) {
                rows.push(AltiumPcbPadProjection.#sourcePort(sourcePort, place))
            }
            rows.push(
                AltiumPcbPadProjection.#pcbPort(pcbPort, place),
                AltiumPcbPadProjection.#pad(pad, place)
            )
            padIndex += 1
            index += 2
        }

        return rows
    }

    /**
     * Lists the ids that the adapter gives the parts of the board.
     * @param {string} idScope Document id scope.
     * @param {Record<string, any>} pcb Native board.
     * @returns {Map<string, { pcbComponentId: string, sourceComponentId: string }>} Ids by component key.
     */
    static #owners(idScope, pcb) {
        const id = (type, component, index) =>
            Primitives.id(idScope, [
                type,
                component.designator || component.name || index
            ])

        return new Map(
            Primitives.array(pcb.components).map((component, index) => [
                Primitives.componentKey(component, index),
                {
                    pcbComponentId: id('pcb_component', component, index),
                    sourceComponentId: id('source_component', component, index)
                }
            ])
        )
    }

    /**
     * Gives every pin a source port and every pad a board port of its own.
     * @param {string} idScope Document id scope.
     * @param {PadPin[]} pins Pins in the order of the pads.
     * @returns {{ source: Map<PadPin, string>, pcb: string[] }} Source port ids by pin and board port ids by pad.
     */
    static #portIds(idScope, pins) {
        const distinctPins = [...new Set(pins)]
        const sourceIds = CircuitJsonDistinctIds.assign(
            distinctPins.map((pin) =>
                AltiumPcbPadProjection.#sourcePortIds(idScope, pin)
            )
        )
        const source = new Map(
            distinctPins.map((pin, index) => [pin, sourceIds[index]])
        )

        return {
            source,
            pcb: CircuitJsonDistinctIds.assign(
                pins.map((pin) => [
                    Primitives.id(idScope, ['pcb_port', source.get(pin)])
                ])
            )
        }
    }

    /**
     * Finds the pin of every pad.
     * @param {Record<string, unknown>[]} pads Native pads.
     * @param {Map<string, { pcbComponentId: string, sourceComponentId: string }>} owners Part ids by component key.
     * @returns {PadPin[]} Pins in the order of the pads.
     */
    static #pins(pads, owners) {
        const known = new Map()

        return pads.map((pad, padIndex) => {
            const name = Primitives.string(
                pad.name || pad.pinName || pad.designator,
                ''
            )
            const owner = owners.get(String(pad.componentIndex))
            const pin = { name, padIndex, owner }
            // Only a part can have several pads on one pin.
            if (!name || !owner) return pin

            const key = JSON.stringify([String(pad.componentIndex), name])
            if (!known.has(key)) known.set(key, pin)
            return known.get(key)
        })
    }

    /**
     * Lists the ids that a source port asks for. Names that differ in their
     * signs only, such as `+` and `-`, have the same id, so the place of the
     * pad in the file tells them apart.
     * @param {string} idScope Document id scope.
     * @param {PadPin} pin Pin of the port.
     * @returns {string[]}
     */
    static #sourcePortIds(idScope, { name, padIndex, owner }) {
        const ownerId = owner?.sourceComponentId || 'unassigned'
        const byPlace = ['source_port', ownerId, name, 'pad', padIndex]

        return name
            ? [
                  Primitives.id(idScope, ['source_port', ownerId, name]),
                  Primitives.id(idScope, byPlace)
              ]
            : [Primitives.id(idScope, byPlace)]
    }

    /**
     * Corrects the source port of one pin.
     * @param {Record<string, any>} row Adapter row.
     * @param {PadPlace} place Pin and ports of its first pad.
     * @returns {object}
     */
    static #sourcePort(row, { pin, sourcePortId }) {
        const { pin_number: countedNumber, ...port } = row

        return AltiumPcbPadProjection.#withoutOpenFields({
            ...port,
            source_port_id: sourcePortId,
            source_component_id: pin.owner?.sourceComponentId,
            // The format requires a name, which must not pass for a number.
            name: pin.name || 'Pad ' + (pin.padIndex + 1),
            port_hints: pin.name ? [pin.name] : undefined,
            ...AltiumPinNumber.field(pin.name)
        })
    }

    /**
     * Corrects the board port of one pad.
     * @param {Record<string, any>} row Adapter row.
     * @param {PadPlace} place Pin, ports, and side of the pad.
     * @returns {object}
     */
    static #pcbPort(row, { pin, sourcePortId, pcbPortId, side }) {
        return AltiumPcbPadProjection.#withoutOpenFields({
            ...row,
            pcb_port_id: pcbPortId,
            source_port_id: sourcePortId,
            pcb_component_id: pin.owner?.pcbComponentId,
            layers: row.layers.length > 1 ? row.layers : [side]
        })
    }

    /**
     * Corrects one pad or hole. A hole without copper has no port.
     * @param {Record<string, any>} row Adapter row.
     * @param {PadPlace} place Pin, ports, and side of the pad.
     * @returns {object}
     */
    static #pad(row, { pin, pcbPortId, side }) {
        return AltiumPcbPadProjection.#withoutOpenFields({
            ...row,
            pcb_component_id: pin.owner?.pcbComponentId,
            ...(row.type === 'pcb_hole'
                ? {}
                : {
                      pcb_port_id: pcbPortId,
                      port_hints: pin.name ? [pin.name] : undefined
                  }),
            ...(row.type === 'pcb_smtpad' ? { layer: side } : {})
        })
    }

    /**
     * Returns the board side of a pad. Native pads state their layer by its
     * number only.
     * @param {Record<string, any>} pad Native pad.
     * @returns {'top' | 'bottom'}
     */
    static #side(pad) {
        return Primitives.side(
            pad.layer ||
                PcbLayerGroups.describeLayer(pad.layerId ?? pad.layerCode).side
        )
    }

    /**
     * Leaves out the fields that a pad without a part or a name cannot state.
     * @param {Record<string, unknown>} row Circuit JSON row.
     * @returns {Record<string, unknown>}
     */
    static #withoutOpenFields(row) {
        return Object.fromEntries(
            Object.entries(row).filter(([, value]) => value !== undefined)
        )
    }
}

Object.freeze(AltiumPcbPadProjection.prototype)
Object.freeze(AltiumPcbPadProjection)
