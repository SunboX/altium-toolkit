// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbLayerGroups } from '../core/altium/PcbLayerGroups.mjs'
import { CircuitJsonDistinctIds } from '../core/circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbPadDrawing } from './AltiumPcbPadDrawing.mjs'
import { AltiumPcbPartIds } from './AltiumPcbPartIds.mjs'
import { AltiumPinNumber } from './AltiumPinNumber.mjs'

const PAD_TYPES = new Set(['pcb_smtpad', 'pcb_plated_hole', 'pcb_hole'])

/**
 * One pin of a part. `padIndex` is the place of its first pad in the file.
 * @typedef {{ name: string, padIndex: number, owner: import('./AltiumPcbPartIds.mjs').PcbPart | undefined }} PadPin
 */

/**
 * What the rows of one pad state.
 * @typedef {{ pin: PadPin, sourcePortId: string, pcbPortId: string, netIds: string[] | undefined, layer: string }} PadPlace
 */

/**
 * Projects the pads of a board with their names, sides, and parts. The
 * historical adapter numbers unnamed pads through, places every pad on the top
 * side, and gives pads without a part to the first one. A source port stands
 * for a pin of a part, so pads of one part that share a name share their port.
 * A pad without a name is a pin of its own that states no number. A pad on a
 * layer without copper is a drawing and no pin.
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
        const owners = AltiumPcbPartIds.byKey(idScope, native.pcb)
        const pins = AltiumPcbPadProjection.#pins(pads, owners)
        const nets = AltiumPcbPadProjection.#nets(elements, pins)
        const ids = AltiumPcbPadProjection.#portIds(idScope, pins)
        const layers = new AltiumPcbCopperLayers(native.pcb)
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

            const nativePad = pads[padIndex]
            const pin = pins.get(padIndex)
            if (pin) {
                const place = {
                    pin,
                    sourcePortId: ids.source.get(pin),
                    pcbPortId: ids.pcb.get(padIndex),
                    netIds: nets.get(pin),
                    layer: AltiumPcbPadProjection.#layer(nativePad, layers)
                }
                if (pin.padIndex === padIndex) {
                    rows.push(
                        AltiumPcbPadProjection.#sourcePort(sourcePort, place)
                    )
                }
                rows.push(
                    AltiumPcbPadProjection.#pcbPort(pcbPort, place),
                    AltiumPcbPadProjection.#pad(pad, place)
                )
            } else {
                rows.push(
                    ...AltiumPcbPadDrawing.rows(
                        nativePad,
                        padIndex,
                        idScope,
                        owners.get(String(nativePad.componentIndex))
                    )
                )
            }
            padIndex += 1
            index += 2
        }

        return rows
    }

    /**
     * Collects the nets of every pin. Its pads can be on several nets.
     * @param {object[]} elements Rows emitted by the native adapter.
     * @param {Map<number, PadPin>} pins Pins by the place of their pads.
     * @returns {Map<PadPin, string[]>} Net ids by pin.
     */
    static #nets(elements, pins) {
        const nets = new Map()
        const pads = elements.filter((element) => PAD_TYPES.has(element.type))

        for (const [padIndex, pin] of pins) {
            const id = pads[padIndex]?.source_net_id
            if (id) nets.set(pin, [...new Set([...(nets.get(pin) || []), id])])
        }

        return nets
    }

    /**
     * Gives every pin a source port and every pad a board port of its own.
     * @param {string} idScope Document id scope.
     * @param {Map<number, PadPin>} pins Pins by the place of their pads.
     * @returns {{ source: Map<PadPin, string>, pcb: Map<number, string> }} Source port ids by pin and board port ids by pad.
     */
    static #portIds(idScope, pins) {
        const distinctPins = [...new Set(pins.values())]
        const sourceIds = CircuitJsonDistinctIds.assign(
            distinctPins.map((pin) =>
                AltiumPcbPadProjection.#sourcePortIds(idScope, pin)
            )
        )
        const source = new Map(
            distinctPins.map((pin, index) => [pin, sourceIds[index]])
        )
        const pcbIds = CircuitJsonDistinctIds.assign(
            [...pins.values()].map((pin) => [
                Primitives.id(idScope, ['pcb_port', source.get(pin)])
            ])
        )

        return {
            source,
            pcb: new Map(
                [...pins.keys()].map((padIndex, index) => [
                    padIndex,
                    pcbIds[index]
                ])
            )
        }
    }

    /**
     * Finds the pin of every pad that has copper.
     * @param {Record<string, unknown>[]} pads Native pads.
     * @param {Map<string, import('./AltiumPcbPartIds.mjs').PcbPart>} owners Parts by component key.
     * @returns {Map<number, PadPin>} Pins by the place of their pads.
     */
    static #pins(pads, owners) {
        const known = new Map()
        const pins = new Map()

        for (const [padIndex, pad] of pads.entries()) {
            if (AltiumPcbPadDrawing.isDrawing(pad)) continue

            const name = Primitives.string(
                pad.name || pad.pinName || pad.designator,
                ''
            )
            const owner = owners.get(String(pad.componentIndex))
            const pin = { name, padIndex, owner }
            // Only a part can have several pads on one pin.
            const key =
                name && owner
                    ? JSON.stringify([String(pad.componentIndex), name])
                    : padIndex
            if (!known.has(key)) known.set(key, pin)
            pins.set(padIndex, known.get(key))
        }

        return pins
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
    static #sourcePort(row, { pin, sourcePortId, netIds }) {
        const { pin_number: countedNumber, ...port } = row

        return AltiumPcbPadProjection.#withoutOpenFields({
            ...port,
            source_port_id: sourcePortId,
            source_component_id: pin.owner?.sourceComponentId,
            // The format requires a name, which must not pass for a number.
            name: pin.name || 'Pad ' + (pin.padIndex + 1),
            port_hints: pin.name ? [pin.name] : undefined,
            connected_source_net_ids: netIds,
            ...AltiumPinNumber.field(pin.name)
        })
    }

    /**
     * Corrects the board port of one pad.
     * @param {Record<string, any>} row Adapter row.
     * @param {PadPlace} place Pin, ports, and layer of the pad.
     * @returns {object}
     */
    static #pcbPort(row, { pin, sourcePortId, pcbPortId, layer }) {
        return AltiumPcbPadProjection.#withoutOpenFields({
            ...row,
            pcb_port_id: pcbPortId,
            source_port_id: sourcePortId,
            pcb_component_id: pin.owner?.pcbComponentId,
            layers: row.layers.length > 1 ? row.layers : [layer]
        })
    }

    /**
     * Corrects one pad or hole. A hole without copper has no port.
     * @param {Record<string, any>} row Adapter row.
     * @param {PadPlace} place Pin, ports, and layer of the pad.
     * @returns {object}
     */
    static #pad(row, { pin, pcbPortId, layer }) {
        return AltiumPcbPadProjection.#withoutOpenFields({
            ...row,
            pcb_component_id: pin.owner?.pcbComponentId,
            ...(row.type === 'pcb_hole'
                ? {}
                : {
                      pcb_port_id: pcbPortId,
                      port_hints: pin.name ? [pin.name] : undefined
                  }),
            ...(row.type === 'pcb_smtpad' ? { layer } : {})
        })
    }

    /**
     * Names the copper layer of a pad. Native pads state their layer by its
     * number only.
     * @param {Record<string, any>} pad Native pad.
     * @param {AltiumPcbCopperLayers} layers Copper layers of the board.
     * @returns {string}
     */
    static #layer(pad, layers) {
        const layerId = pad.layerId ?? pad.layerCode
        if (AltiumPcbCopperLayers.isInner(layerId)) {
            return layers.innerName(layerId)
        }

        return Primitives.side(
            pad.layer || PcbLayerGroups.describeLayer(layerId).side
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
