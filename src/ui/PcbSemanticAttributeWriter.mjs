// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbObjectMarks } from './PcbObjectMarks.mjs'
import { PcbSvgUtils } from './PcbSvgUtils.mjs'

/**
 * Writes the data attributes that name the layer, the net, and the part of a
 * drawn object. Thousands of objects share them, so each is written once.
 */
export class PcbSemanticAttributeWriter {
    /** @type {WeakMap<object, string>} */
    #layers = new WeakMap()
    /** @type {WeakMap<object, string>} */
    #components = new WeakMap()
    /** @type {Map<string, { name: string, classes: string }>} */
    #nets = new Map()

    /**
     * Writes the attributes of one object.
     * @param {string} primitiveKind Public primitive kind.
     * @param {number | null} index Stable primitive index, null for an element that stands for several objects.
     * @param {{ layer?: object | null, netName?: string, netIndex?: unknown, netClasses: string[], component?: object | null, componentSide?: 'top' | 'bottom', padNumber?: string }} owner Layer, net, and part of the object, and the side of the part.
     * @returns {string}
     */
    write(primitiveKind, index, owner) {
        const net = this.#net(owner.netName, owner.netClasses)

        return (
            ` data-primitive="${primitiveKind}"` +
            (index === null
                ? ''
                : ` data-element-key="pcb-${primitiveKind}-${index}"`) +
            PcbSemanticAttributeWriter.#shared(
                this.#layers,
                owner.layer,
                (layer) => ({
                    'data-layer-key': layer.layerKey,
                    'data-layer-display-name': layer.displayName,
                    'data-layer-id': layer.layerId
                })
            ) +
            net.name +
            PcbSvgUtils.attributes({ 'data-net-index': owner.netIndex }) +
            net.classes +
            PcbSemanticAttributeWriter.#shared(
                this.#components,
                owner.component,
                (component) => ({
                    'data-component': component.designator,
                    'data-component-index': component.componentIndex,
                    'data-component-unique-id': component.uniqueId
                })
            ) +
            PcbSvgUtils.attributes({
                'data-component-side': owner.componentSide,
                'data-layer-role': PcbObjectMarks.layerRole(
                    primitiveKind,
                    owner.layer
                ),
                'data-pad-number': owner.padNumber || undefined
            })
        )
    }

    /**
     * Resolves the attributes of a net, before and after its index.
     * @param {string | undefined} netName Net name, empty without a net.
     * @param {string[]} netClasses Classes of the net.
     * @returns {{ name: string, classes: string }}
     */
    #net(netName, netClasses) {
        const key = netName || ''
        let net = this.#nets.get(key)
        if (!net) {
            net = {
                name: PcbSvgUtils.attributes({ 'data-net': netName }),
                classes: PcbSvgUtils.attributes({
                    'data-net-class': netClasses[0],
                    'data-net-classes':
                        netClasses.length > 1 ? netClasses : undefined
                })
            }
            this.#nets.set(key, net)
        }
        return net
    }

    /**
     * Returns the attributes that all objects of one owner share.
     * @param {WeakMap<object, string>} written Attributes by owner.
     * @param {object | null | undefined} owner Layer or part.
     * @param {(owner: object) => Record<string, unknown>} describe Lists the attributes.
     * @returns {string} Attributes, empty without an owner.
     */
    static #shared(written, owner, describe) {
        if (!owner) return ''
        let markup = written.get(owner)
        if (markup === undefined) {
            markup = PcbSvgUtils.attributes(describe(owner))
            written.set(owner, markup)
        }
        return markup
    }
}
