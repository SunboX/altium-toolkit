// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Two points are the same place when they differ by at most this much on
// each axis. The historical net builder joins wire ends and finds the
// members of a wire with this tolerance, and the connectivity report matches
// its findings with it, so every reader of the net model agrees on what the
// same place is. It absorbs the rounding of a stored coordinate and of a pin
// end computed from one; points that are merely close stay apart.
const TOLERANCE = 0.01
// Edge length of the grid cells that hold the points for the search. Any
// length above the tolerance keeps two points of one place in neighbouring
// cells.
const CELL = 1
// Net list that the texts of one record type belong to.
const TEXT_LISTS = Object.freeze({ 17: 'powerPorts', 25: 'labels' })
const MEMBER_LISTS = Object.freeze([
    'labels',
    'powerPorts',
    'crossSheetConnectors',
    'pins',
    'ports',
    'junctions',
    'busEntries',
    'sheetEntries'
])

/**
 * One connection point of a schematic object, with the net list that the
 * object belongs to.
 * @typedef {{ list: string, object: Record<string, any>, x: number, y: number }} ContactPoint
 */

/**
 * The objects that touch one another without a wire, by the net list they
 * belong to and in the order of the model. `x` and `y` are the lowest
 * coordinates of the touching points, and `nets` are the nets of the wires
 * that a port of the node leads to.
 * @typedef {{ x: number, y: number, nets: Record<string, any>[], labels: Record<string, any>[], powerPorts: Record<string, any>[], crossSheetConnectors: Record<string, any>[], pins: Record<string, any>[], ports: Record<string, any>[], junctions: Record<string, any>[], busEntries: Record<string, any>[], sheetEntries: Record<string, any>[] }} ContactNode
 */

/**
 * Finds the places of a schematic at which the connection points of several
 * objects lie on one another without a wire.
 */
export class AltiumSchematicContactNodes {
    /**
     * Lists the contact nodes of one schematic. The connection points are
     * the electrical end of a pin, the place of a power port, net label,
     * off-sheet connector, junction and sheet entry, and both ends of a port
     * and of a bus entry. A place that a wire touches is left to the nets of
     * wires, and a place on a bus carries the bus, so neither is a contact.
     * A port carries its net from one end to the other: the contacts at its
     * two ends are one node, and a wire at one end links the contact at the
     * other end to the net of that wire. A bus entry carries nothing on,
     * because the wires that leave a bus are different nets.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {ContactNode[]} Nodes of at least two objects ordered by their place, lowest first.
     */
    static of(schematic) {
        const points = AltiumSchematicContactNodes.#points(schematic)
        const nets = schematic.nets || []
        const lines = [
            ...nets.flatMap((net) => net.segments || []),
            ...(schematic.lines || []).filter((line) => line.isBus === true)
        ]
        const touching = new Set(
            AltiumSchematicContactNodes.#groups(points, () => [])
                .filter(
                    (place) =>
                        new Set(place.map((point) => point.object)).size > 1 &&
                        !place.some((point) =>
                            AltiumSchematicContactNodes.#touches(lines, point)
                        )
                )
                .flat()
        )
        const wireNets = new Map()

        for (const { list, object } of touching) {
            if (list !== 'ports' || wireNets.has(object)) continue

            wireNets.set(
                object,
                AltiumSchematicContactNodes.#wireNet(object, nets)
            )
        }

        return AltiumSchematicContactNodes.#groups(
            points.filter((point) => touching.has(point)),
            ({ list, object }) =>
                list === 'ports' ? [object, wireNets.get(object)] : []
        )
            .map((group) =>
                AltiumSchematicContactNodes.#node(
                    group,
                    nets.filter((net) =>
                        group.some(({ object }) => wireNets.get(object) === net)
                    )
                )
            )
            .sort((left, right) => left.y - right.y || left.x - right.x)
    }

    /**
     * Collects the connection points of all objects, list by list in the
     * order of the model.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {ContactPoint[]}
     */
    static #points(schematic) {
        const points = []
        const add = (list, object, places) => {
            for (const place of places) {
                const x = Number(place.x)
                const y = Number(place.y)

                if (Number.isFinite(x) && Number.isFinite(y)) {
                    points.push({ list, object, x, y })
                }
            }
        }

        for (const text of schematic.texts || []) {
            const list = TEXT_LISTS[text.recordType]

            if (list) add(list, text, [text])
        }
        for (const connector of schematic.crossSheetConnectors?.connectors ||
            []) {
            add('crossSheetConnectors', connector, [connector])
        }
        for (const pin of schematic.pins || []) {
            add('pins', pin, [AltiumSchematicContactNodes.#pinEnd(pin)])
        }
        for (const port of schematic.ports || []) {
            add('ports', port, AltiumSchematicContactNodes.#portEnds(port))
        }
        for (const junction of schematic.junctions || []) {
            add('junctions', junction, [junction])
        }
        for (const busEntry of schematic.busEntries || []) {
            add('busEntries', busEntry, [
                { x: busEntry.x1, y: busEntry.y1 },
                { x: busEntry.x2, y: busEntry.y2 }
            ])
        }
        for (const sheetEntry of schematic.sheetEntries || []) {
            add('sheetEntries', sheetEntry, [sheetEntry])
        }

        return points
    }

    /**
     * Resolves the electrical end of one pin the way the historical net
     * builder does.
     * @param {{ x: number, y: number, length: number, orientation?: string }} pin Normalized pin.
     * @returns {{ x: number, y: number }}
     */
    static #pinEnd(pin) {
        switch (pin.orientation) {
            case 'right':
                return { x: pin.x + pin.length, y: pin.y }
            case 'top':
                return { x: pin.x, y: pin.y + pin.length }
            case 'bottom':
                return { x: pin.x, y: pin.y - pin.length }
            default:
                return { x: pin.x - pin.length, y: pin.y }
        }
    }

    /**
     * Resolves both ends of one port. A port runs from its location along
     * its width, upwards when its arrow points up or down and to the right
     * otherwise.
     * @param {{ x: number, y: number, width: number, direction?: string }} port Normalized port.
     * @returns {{ x: number, y: number }[]}
     */
    static #portEnds(port) {
        const upright = port.direction === 'up' || port.direction === 'down'

        return [
            { x: port.x, y: port.y },
            upright
                ? { x: port.x, y: port.y + port.width }
                : { x: port.x + port.width, y: port.y }
        ]
    }

    /**
     * Finds the net of the wire that one port hangs on with either end.
     * @param {Record<string, any>} port Normalized port.
     * @param {Record<string, any>[]} nets Nets of the model.
     * @returns {Record<string, any> | undefined} The net, or undefined when no wire touches the port, or when the wires at it belong to several nets, which a contact must not join.
     */
    static #wireNet(port, nets) {
        const ends = AltiumSchematicContactNodes.#portEnds(port)
        const touched = nets.filter((net) =>
            ends.some((end) =>
                AltiumSchematicContactNodes.#touches(net.segments, end)
            )
        )

        return touched.length === 1 ? touched[0] : undefined
    }

    /**
     * Groups the points that lie at the same place, directly or through
     * other points of that place, and the points that share a carrier.
     * @param {ContactPoint[]} points Connection points.
     * @param {(point: ContactPoint) => (Record<string, any> | undefined)[]} carriersOf Lists the objects that carry a net from this point to others.
     * @returns {ContactPoint[][]} Groups of at least two points, each in the order of the points.
     */
    static #groups(points, carriersOf) {
        const parents = points.map((_, index) => index)
        const find = (index) => {
            while (parents[index] !== index) {
                parents[index] = parents[parents[index]]
                index = parents[index]
            }

            return index
        }
        const union = (left, right) => {
            parents[find(right)] = find(left)
        }
        const cells = new Map()
        const carriers = new Map()

        for (const [index, point] of points.entries()) {
            const column = Math.floor(point.x / CELL)
            const row = Math.floor(point.y / CELL)

            for (const nearColumn of [column - 1, column, column + 1]) {
                for (const nearRow of [row - 1, row, row + 1]) {
                    for (const other of cells.get(nearColumn + ':' + nearRow) ||
                        []) {
                        if (
                            AltiumSchematicContactNodes.#samePlace(
                                points[other],
                                point
                            )
                        ) {
                            union(other, index)
                        }
                    }
                }
            }

            const cell = column + ':' + row

            if (!cells.has(cell)) cells.set(cell, [])
            cells.get(cell).push(index)

            for (const carrier of carriersOf(point).filter(Boolean)) {
                if (carriers.has(carrier)) union(carriers.get(carrier), index)
                else carriers.set(carrier, index)
            }
        }

        const groups = new Map()

        for (const [index, point] of points.entries()) {
            const root = find(index)

            if (!groups.has(root)) groups.set(root, [])
            groups.get(root).push(point)
        }

        return [...groups.values()].filter((group) => group.length > 1)
    }

    /**
     * Sorts the objects of one group of points into the member lists of a
     * node. An object with two points in the group is listed once.
     * @param {ContactPoint[]} points Points of one node, in the order of the model.
     * @param {Record<string, any>[]} nets Nets of the wires the node leads to.
     * @returns {ContactNode}
     */
    static #node(points, nets) {
        return {
            x: Math.min(...points.map((point) => point.x)),
            y: Math.min(...points.map((point) => point.y)),
            nets,
            ...Object.fromEntries(
                MEMBER_LISTS.map((list) => [
                    list,
                    [
                        ...new Set(
                            points
                                .filter((point) => point.list === list)
                                .map((point) => point.object)
                        )
                    ]
                ])
            )
        }
    }

    /**
     * Returns true when two points are the same place.
     * @param {{ x: number, y: number }} left First point.
     * @param {{ x: number, y: number }} right Second point.
     * @returns {boolean}
     */
    static #samePlace(left, right) {
        return (
            Math.abs(left.x - right.x) <= TOLERANCE &&
            Math.abs(left.y - right.y) <= TOLERANCE
        )
    }

    /**
     * Returns true when a point lies on one of the lines, ends included, by
     * the rule the historical net builder finds the members of a wire with.
     * @param {{ x1: number, y1: number, x2: number, y2: number }[] | undefined} lines Lines of the model.
     * @param {{ x: number, y: number }} point Point to test.
     * @returns {boolean}
     */
    static #touches(lines, point) {
        return (lines || []).some((line) => {
            const x1 = Number(line.x1)
            const y1 = Number(line.y1)
            const x2 = Number(line.x2)
            const y2 = Number(line.y2)
            const cross =
                (point.y - y1) * (x2 - x1) - (point.x - x1) * (y2 - y1)

            return (
                Math.abs(cross) <= TOLERANCE &&
                point.x >= Math.min(x1, x2) - TOLERANCE &&
                point.x <= Math.max(x1, x2) + TOLERANCE &&
                point.y >= Math.min(y1, y2) - TOLERANCE &&
                point.y <= Math.max(y1, y2) + TOLERANCE
            )
        })
    }
}

Object.freeze(AltiumSchematicContactNodes.prototype)
Object.freeze(AltiumSchematicContactNodes)
