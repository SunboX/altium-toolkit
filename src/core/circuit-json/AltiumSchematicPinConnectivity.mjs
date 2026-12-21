import { AltiumPinNumber } from '../../convergence/AltiumPinNumber.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from './CircuitJsonModelAdapterPrimitives.mjs'

/** Indexes the source model's electrical pin memberships for CircuitJSON. */
export class AltiumSchematicPinConnectivity {
    #ownersByIndex = new Map()
    #netIdsByPin = new Map()

    /**
     * Indexes the annotated copies of pins in native net groups.
     * @param {object[]} nets Native schematic nets.
     * @param {{ idAt: (index: number) => string }} netIdentity Source net id by net position.
     */
    constructor(nets, netIdentity) {
        for (const [index, net] of nets.entries()) {
            const netId = netIdentity.idAt(index)
            for (const pin of Primitives.array(net.pins)) {
                const ownerIndex = String(pin.ownerIndex ?? '')
                if (ownerIndex && pin.componentDesignator) {
                    this.#ownersByIndex.set(ownerIndex, pin.componentDesignator)
                }
                const key = AltiumSchematicPinConnectivity.#key(pin)
                if (!this.#netIdsByPin.has(key)) {
                    this.#netIdsByPin.set(key, new Set())
                }
                this.#netIdsByPin.get(key).add(netId)
            }
        }
    }

    /**
     * Projects the ordered source-port and schematic-port pairs emitted by the adapter.
     * The adapter takes the pin number for the designator of the owner, so its
     * owner is always replaced: by the component that owns the pin, or by none.
     * It also takes the name of a pin without a number for its number, and
     * leaves out a number that is not numeric.
     * The adapter also leaves out what the drawing of a pin needs: the part that
     * shows it and the length of its line.
     * @param {object[]} model Canonical document elements.
     * @param {object} schematic Native schematic facts.
     * @param {string} idScope Document identifier scope.
     * @param {{ sourceIds: Set<string>, sourceIdOfPin: (ownerIndex: unknown, designator: unknown) => string | undefined, drawnIdOfPin: (ownerIndex: unknown, designator: unknown) => string | undefined }} partIdentity Component id lookup.
     * @param {{ idAt: (index: number) => string }} netIdentity Source net id by net position.
     * @returns {object[]} Model with explicit pin ownership, membership and drawing.
     */
    static project(model, schematic, idScope, partIdentity, netIdentity) {
        const connectivity = new AltiumSchematicPinConnectivity(
            Primitives.array(schematic.nets),
            netIdentity
        )
        const pins = Primitives.array(schematic.pins)
        const replacedOwnerIds = new Set()
        const result = [...model]
        let pinIndex = 0
        for (const [index, element] of model.entries()) {
            if (element.type !== 'source_port' || pinIndex >= pins.length)
                continue
            const drawing = model[index + 1]
            if (
                drawing?.type !== 'schematic_port' ||
                drawing.source_port_id !== element.source_port_id
            )
                continue
            const pin = pins[pinIndex]
            const owner =
                pin.componentDesignator ||
                pin.ownerDesignator ||
                pin.owner ||
                connectivity.#ownersByIndex.get(String(pin.ownerIndex ?? ''))
            const ownerId = partIdentity.sourceIdOfPin(pin.ownerIndex, owner)
            const portId = Primitives.id(idScope, [
                'source_port',
                ownerId ?? 'unassigned',
                pin.pinNumber || pin.designator || pin.name,
                pinIndex
            ])
            const memberships = connectivity.#netIdsByPin.get(
                AltiumSchematicPinConnectivity.#key(pin)
            )
            if (ownerId !== element.source_component_id)
                replacedOwnerIds.add(element.source_component_id)
            const { pin_number: adaptedNumber, ...port } = element
            result[index] = {
                ...port,
                ...AltiumPinNumber.fields(pin.pinNumber || pin.designator),
                source_component_id: ownerId,
                source_port_id: portId,
                ...(memberships
                    ? { connected_source_net_ids: [...memberships] }
                    : {})
            }
            if (!ownerId) delete result[index].source_component_id
            result[index + 1] = {
                ...drawing,
                source_port_id: portId,
                schematic_port_id: Primitives.id(idScope, [
                    'schematic_port',
                    portId
                ]),
                ...AltiumSchematicPinConnectivity.#drawing(
                    pin,
                    partIdentity.drawnIdOfPin(pin.ownerIndex, owner)
                )
            }
            pinIndex += 1
        }

        const usedOwnerIds = new Set(partIdentity.sourceIds)
        for (const element of result) {
            if (
                element.type !== 'source_component' &&
                element.source_component_id
            ) {
                usedOwnerIds.add(element.source_component_id)
            }
        }
        return result.filter(
            (element) =>
                element.type !== 'source_component' ||
                !replacedOwnerIds.has(element.source_component_id) ||
                usedOwnerIds.has(element.source_component_id)
        )
    }

    /**
     * Describes how one pin is drawn. Its row stands at the body of the part,
     * so the outer end lies the stated length away in the direction it faces.
     * @param {object} pin Native schematic pin.
     * @param {string | undefined} componentId Drawn component of the pin.
     * @returns {{ schematic_component_id?: string, pin_length?: number }} Known fields.
     */
    static #drawing(pin, componentId) {
        const length = Primitives.round(Primitives.number(pin.length, 0))

        return {
            ...(componentId ? { schematic_component_id: componentId } : {}),
            ...(length > 0 ? { pin_length: length } : {})
        }
    }

    /**
     * Matches native pins with the annotated copies from net construction.
     * @param {object} pin Native schematic pin.
     * @returns {string} Source pin identity.
     */
    static #key(pin) {
        return JSON.stringify([
            String(
                pin.ownerIndex ??
                    pin.componentDesignator ??
                    pin.ownerDesignator ??
                    ''
            ),
            String(
                pin.pinNumber ?? pin.number ?? pin.designator ?? pin.name ?? ''
            ),
            pin.x,
            pin.y
        ])
    }
}
