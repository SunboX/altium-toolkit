// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Two points touch when they differ by at most this much on each axis. The
// historical net builder joins wire ends with this tolerance. It absorbs the
// rounding of a stored coordinate and of a pin end computed from one.
const TOUCH = 0.01
// How far on each axis an object connects to what it does not touch, in
// document units: 0.04 mm. A position that was converted between a metric and
// an inch grid can end up this far from the wire it belongs to, and Altium
// connects the two all the same.
const REACH = 0.16
// Edge length of the grid cells that hold the points for the search. Any
// length above the reach keeps two points of one place in neighbouring
// cells.
const CELL = 1
// Record types of a wire, of a net label and of a power port.
const WIRE = '27'
const NET_LABEL = '25'
const POWER_PORT = '17'
// Member lists of which a net holds copies instead of the objects of the
// model.
const COPIED_LISTS = Object.freeze(['crossSheetConnectors', 'pins'])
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
 * One line of the model with its net, its start, its way to the end, and its
 * bounds. The net of a bus is not given.
 * @typedef {{ net?: Record<string, any>, recordType?: string, x: number, y: number, dx: number, dy: number, left: number, right: number, bottom: number, top: number }} LineSpan
 */

/**
 * Objects that are connected and that their nets do not list yet, by the net
 * list they belong to and in the order of the model. `nets` are the nets of
 * the wires that the objects meet, in the order of the model, and `x` and
 * `y` are the lowest coordinates of the connected points.
 * @typedef {{ x: number, y: number, nets: Record<string, any>[], labels: Record<string, any>[], powerPorts: Record<string, any>[], crossSheetConnectors: Record<string, any>[], pins: Record<string, any>[], ports: Record<string, any>[], junctions: Record<string, any>[], busEntries: Record<string, any>[], sheetEntries: Record<string, any>[] }} ContactNode
 */

/**
 * Finds the objects of a schematic that are connected by their place alone:
 * because their connection points lie on one another or a hair apart, or
 * because they lie on or beside a wire whose net misses them. A junction
 * connects the wires at its place in the same way.
 */
export class AltiumSchematicContactNodes {
    /**
     * Lists the contact nodes of one schematic. The connection points are
     * the electrical end of a pin, the place of a power port, net label,
     * off-sheet connector, junction and sheet entry, and both ends of a port
     * and of a bus entry. Objects whose points are within reach of one
     * another are at one place and connected, and a wire that runs through
     * the place connects them to its net, however long the wire is. A port
     * carries its net from one end to the other, so the objects and wires at
     * its two ends are one node. Wires that cross are different nets unless
     * a junction at the crossing connects them, and nothing is connected at
     * a crossing without one. A bus entry carries nothing on, because the
     * wires that leave a bus are different nets. For the same reason nothing
     * is connected at a place on a bus. A line that is not a wire connects
     * nothing either; the objects that the historical net builder has found
     * on one are left as they are.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {ContactNode[]} Nodes that add an object to a net, make a net or join nets, ordered by their place, lowest first.
     */
    static of(schematic) {
        const nets = schematic.nets || []
        const segments = nets.flatMap((net) =>
            (net.segments || []).map((line) =>
                AltiumSchematicContactNodes.#span(line, net)
            )
        )
        const drawings = segments.filter((span) => span.recordType !== WIRE)
        const wiresAndBuses = [
            ...segments.filter((span) => span.recordType === WIRE),
            ...(schematic.lines || [])
                .filter((line) => line.isBus === true)
                .map((line) => AltiumSchematicContactNodes.#span(line))
        ]
        const netsOf = new Map()

        for (const place of AltiumSchematicContactNodes.#groups(
            AltiumSchematicContactNodes.#points(
                AltiumSchematicContactNodes.#lists(schematic)
            ),
            () => []
        )) {
            const lines = place.flatMap((point) =>
                AltiumSchematicContactNodes.#linesAt(point, wiresAndBuses)
            )
            const bus = lines.some((line) => !line.net)
            const meeting = [...new Set(lines.map((line) => line.net))]
            const crossing =
                meeting.length > 1 &&
                !place.some((point) => point.list === 'junctions')
            const contact =
                new Set(place.map((point) => point.object)).size > 1 &&
                !place.some((point) =>
                    drawings.some((line) =>
                        AltiumSchematicContactNodes.#holds(line, point)
                    )
                )

            if (bus || crossing || (!meeting.length && !contact)) continue

            for (const point of place) netsOf.set(point, meeting)
        }

        const order = new Map(nets.map((net, index) => [net, index]))

        return AltiumSchematicContactNodes.#groups(
            [...netsOf.keys()],
            (point) => [
                ...netsOf.get(point),
                ...(point.list === 'ports' ? [point.object] : [])
            ]
        )
            .map((group) =>
                AltiumSchematicContactNodes.#node(
                    group,
                    [
                        ...new Set(group.flatMap((point) => netsOf.get(point)))
                    ].sort((left, right) => order.get(left) - order.get(right))
                )
            )
            .filter(
                (node) =>
                    node.nets.length > 1 ||
                    MEMBER_LISTS.some((list) => node[list].length)
            )
            .sort((left, right) => left.y - right.y || left.x - right.x)
    }

    /**
     * Returns what tells one object apart from others, in the model and in a
     * net alike. A copy is known by its list and its position: the historical
     * net builder takes a pin or connector into a net for its place alone, so
     * all of them at one position are in the same nets.
     * @param {string} list Net list that the object belongs to.
     * @param {Record<string, any>} object Object of the model, or its copy in a net.
     * @returns {Record<string, any> | string}
     */
    static identity(list, object) {
        return COPIED_LISTS.includes(list)
            ? [
                  list,
                  object.x,
                  object.y,
                  object.orientation,
                  object.length
              ].join(':')
            : object
    }

    /**
     * Sorts the objects of one schematic into the lists of a net.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {Record<string, Record<string, any>[]>}
     */
    static #lists(schematic) {
        const texts = schematic.texts || []

        return {
            labels: texts.filter((text) => text.recordType === NET_LABEL),
            powerPorts: texts.filter((text) => text.recordType === POWER_PORT),
            crossSheetConnectors:
                schematic.crossSheetConnectors?.connectors || [],
            pins: schematic.pins || [],
            ports: schematic.ports || [],
            junctions: schematic.junctions || [],
            busEntries: schematic.busEntries || [],
            sheetEntries: schematic.sheetEntries || []
        }
    }

    /**
     * Collects the connection points of listed objects, list by list and in
     * the order of each list.
     * @param {Record<string, any>} lists Net, or the lists of a schematic.
     * @returns {ContactPoint[]}
     */
    static #points(lists) {
        return MEMBER_LISTS.flatMap((list) =>
            (lists[list] || []).flatMap((object) =>
                AltiumSchematicContactNodes.#places(list, object)
            )
        ).filter(
            (point) => Number.isFinite(point.x) && Number.isFinite(point.y)
        )
    }

    /**
     * Resolves the connection points of one object.
     * @param {string} list Net list that the object belongs to.
     * @param {Record<string, any>} object Object of the model, or its copy in a net.
     * @returns {ContactPoint[]}
     */
    static #places(list, object) {
        const places =
            list === 'pins'
                ? [AltiumSchematicContactNodes.#pinEnd(object)]
                : list === 'ports'
                  ? AltiumSchematicContactNodes.#portEnds(object)
                  : list === 'busEntries'
                    ? [
                          { x: object.x1, y: object.y1 },
                          { x: object.x2, y: object.y2 }
                      ]
                    : [object]

        return places.map((place) => ({
            list,
            object,
            x: Number(place.x),
            y: Number(place.y)
        }))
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
     * Groups the points that lie at the same place, directly or through
     * other points of that place, and the points that share a carrier.
     * @param {ContactPoint[]} points Connection points.
     * @param {(point: ContactPoint) => Record<string, any>[]} carriersOf Lists the ports and nets that carry a signal from this point to others.
     * @returns {ContactPoint[][]} Groups that hold every point once, each in the order of the points.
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

            for (const carrier of carriersOf(point)) {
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

        return [...groups.values()]
    }

    /**
     * Sorts the objects of one group of points into the member lists of a
     * node, without the objects that a net of the node already lists. An
     * object with two points in the group is listed once.
     * @param {ContactPoint[]} points Points of one node, in the order of the model.
     * @param {Record<string, any>[]} nets Nets of the wires at these points.
     * @returns {ContactNode}
     */
    static #node(points, nets) {
        const identity = ({ list, object }) =>
            AltiumSchematicContactNodes.identity(list, object)
        const listed = new Set(
            nets
                .flatMap((net) => AltiumSchematicContactNodes.#points(net))
                .map(identity)
        )
        const missing = points.filter((point) => !listed.has(identity(point)))

        return {
            x: points.reduce((x, point) => Math.min(x, point.x), Infinity),
            y: points.reduce((y, point) => Math.min(y, point.y), Infinity),
            nets,
            ...Object.fromEntries(
                MEMBER_LISTS.map((list) => [
                    list,
                    [
                        ...new Set(
                            missing
                                .filter((point) => point.list === list)
                                .map((point) => point.object)
                        )
                    ]
                ])
            )
        }
    }

    /**
     * Lists the wires and buses that one connection point belongs to: the
     * ones it touches, or else the ones within its reach. A line that is
     * merely close does not count beside one that the point touches. Only a
     * junction, which is there to connect, takes in both.
     * @param {ContactPoint} point Connection point.
     * @param {LineSpan[]} lines Wires and buses of the schematic.
     * @returns {LineSpan[]}
     */
    static #linesAt(point, lines) {
        const near = lines.filter((line) =>
            AltiumSchematicContactNodes.#runsThrough(line, point, REACH)
        )
        const touching = near.filter((line) =>
            AltiumSchematicContactNodes.#runsThrough(line, point, TOUCH)
        )

        return touching.length && point.list !== 'junctions' ? touching : near
    }

    /**
     * Returns true when two connection points are the same place.
     * @param {{ x: number, y: number }} left First point.
     * @param {{ x: number, y: number }} right Second point.
     * @returns {boolean}
     */
    static #samePlace(left, right) {
        return (
            Math.abs(left.x - right.x) <= REACH &&
            Math.abs(left.y - right.y) <= REACH
        )
    }

    /**
     * Prepares one line for the search: its start, its way to the end, and
     * its bounds.
     * @param {{ x1: number, y1: number, x2: number, y2: number, recordType?: string }} line Line of the model.
     * @param {Record<string, any>} [net] Net that the line belongs to.
     * @returns {LineSpan}
     */
    static #span({ x1, y1, x2, y2, recordType }, net) {
        return {
            net,
            recordType,
            x: x1,
            y: y1,
            dx: x2 - x1,
            dy: y2 - y1,
            left: Math.min(x1, x2),
            right: Math.max(x1, x2),
            bottom: Math.min(y1, y2),
            top: Math.max(y1, y2)
        }
    }

    /**
     * Returns true when some point of a line, ends included, differs from
     * the given point by at most the given distance on each axis.
     * @param {LineSpan} span Line to test.
     * @param {{ x: number, y: number }} point Point to test.
     * @param {number} distance Largest difference on one axis.
     * @returns {boolean}
     */
    static #runsThrough(span, point, distance) {
        return (
            point.x >= span.left - distance &&
            point.x <= span.right + distance &&
            point.y >= span.bottom - distance &&
            point.y <= span.top + distance &&
            // The cross product grows with the length of the line. A line
            // shorter than one unit keeps the wider limit it has for the
            // historical net builder.
            AltiumSchematicContactNodes.#cross(span, point) <=
                Math.max(
                    TOUCH,
                    distance * (Math.abs(span.dx) + Math.abs(span.dy))
                )
        )
    }

    /**
     * Returns true when the historical net builder finds a point on a line.
     * It compares the cross product with a fixed limit, so the sideways
     * offset it allows shrinks with the length of the line.
     * @param {LineSpan} span Line to test.
     * @param {{ x: number, y: number }} point Point to test.
     * @returns {boolean}
     */
    static #holds(span, point) {
        return (
            AltiumSchematicContactNodes.#runsThrough(span, point, TOUCH) &&
            AltiumSchematicContactNodes.#cross(span, point) <= TOUCH
        )
    }

    /**
     * Returns the cross product of a line and the way from its start to a
     * point: the sideways offset of the point times the length of the line.
     * @param {LineSpan} span Line to test.
     * @param {{ x: number, y: number }} point Point to test.
     * @returns {number} Amount without its sign.
     */
    static #cross(span, point) {
        return Math.abs(
            (point.y - span.y) * span.dx - (point.x - span.x) * span.dy
        )
    }
}

Object.freeze(AltiumSchematicContactNodes.prototype)
Object.freeze(AltiumSchematicContactNodes)
