// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder, PcbSvgRenderer } from '../src/extensions.mjs'
import { TextBoard } from './helpers/TextBoard.mjs'

const { record } = TextBoard
const NET = record('Net', { ID: 0, NAME: 'N1' })
const PART = record('Component', {
    ID: 0,
    LAYER: 'TOP',
    X: '100mil',
    Y: '100mil',
    ROTATION: 0,
    PATTERN: 'BOX',
    SOURCEDESIGNATOR: 'U1',
    UNIQUEID: 'AAAA'
})
const PAD = {
    NET: 0,
    COMPONENT: 0,
    LAYER: 'TOP',
    NAME: '1',
    X: '100mil',
    Y: '200mil',
    XSIZE: '40mil',
    YSIZE: '20mil',
    SHAPE: 'RECTANGLE',
    HOLESIZE: '0mil',
    ROTATION: ' 0.00000000000000E+0000',
    PLATED: 'TRUE'
}
const VIA = {
    NET: 0,
    X: '300mil',
    Y: '300mil',
    DIAMETER: '24mil',
    HOLESIZE: '12mil',
    STARTLAYER: 'TOP',
    ENDLAYER: 'BOTTOM'
}
const TRACK = {
    NET: 0,
    LAYER: 'TOP',
    X1: '100mil',
    Y1: '200mil',
    X2: '300mil',
    Y2: '300mil',
    WIDTH: '6mil'
}

/**
 * Picks fields of a row.
 * @param {Record<string, any>} row Source row.
 * @param {string[]} names Field names.
 * @returns {any[]}
 */
function pick(row, names) {
    return names.map((name) => row[name])
}

/**
 * Verifies pads, tracks, vias, arcs, and fills of a text board reach the
 * native rows with their links. Native rows count Y from the top.
 */
test('text boards keep their drawn objects', () => {
    const { pcb } = TextBoard.parse([
        NET,
        PART,
        record('Pad', PAD),
        record('Track', { ...TRACK, LAYER: 'MID2' }),
        record('Via', { ...VIA, ENDLAYER: 'MID3' }),
        record('Arc', {
            LAYER: 'TOPOVERLAY',
            COMPONENT: 0,
            'LOCATION.X': '500mil',
            'LOCATION.Y': '400mil',
            RADIUS: '50mil',
            STARTANGLE: ' 0.00000000000000E+0000',
            ENDANGLE: ' 9.00000000000000E+0001',
            WIDTH: '5mil'
        }),
        record('Fill', {
            LAYER: 'BOTTOM',
            NET: 0,
            X1: '10mil',
            Y1: '10mil',
            X2: '20mil',
            Y2: '30mil',
            ROTATION: 0
        })
    ])

    assert.deepEqual(
        pick(pcb.pads[0], ['name', 'x', 'y', 'sizeTopX', 'sizeTopY']),
        ['1', 100, 800, 40, 20]
    )
    assert.deepEqual(
        pick(pcb.pads[0], ['layerId', 'shapeTopName', 'netIndex']),
        [1, 'rectangular', 0]
    )
    assert.equal(pcb.pads[0].componentIndex, 0)
    assert.deepEqual(
        pick(pcb.tracks[0], ['x1', 'y1', 'x2', 'y2', 'width', 'layerId']),
        [100, 800, 300, 700, 6, 3]
    )
    assert.deepEqual(
        pick(pcb.vias[0], ['x', 'y', 'diameter', 'holeDiameter', 'netName']),
        [300, 700, 24, 12, 'N1']
    )
    assert.deepEqual(pick(pcb.vias[0], ['layerStartId', 'layerEndId']), [1, 4])
    assert.deepEqual(
        pick(pcb.arcs[0], ['x', 'y', 'radius', 'width', 'layerId']),
        [500, 600, 50, 5, 33]
    )
    assert.deepEqual(pick(pcb.arcs[0], ['startAngle', 'endAngle']), [0, 270])
    assert.deepEqual(
        pick(pcb.fills[0], ['x1', 'y1', 'x2', 'y2', 'layerId']),
        [10, 970, 20, 990, 32]
    )
})

/**
 * Verifies the drawn objects reach the rows of the canonical model, the
 * drawing, and the 3D scene.
 */
test('text boards reach model, drawing, and scene', () => {
    const { native, rows } = TextBoard.parse([
        NET,
        PART,
        record('Pad', PAD),
        record('Pad', {
            ...PAD,
            NAME: '2',
            LAYER: 'MULTILAYER',
            X: '200mil',
            HOLESIZE: '15mil'
        }),
        record('Via', VIA),
        record('Track', TRACK)
    ])

    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.port_hints),
        [['1']]
    )
    assert.deepEqual(
        rows('pcb_plated_hole').map((row) => row.port_hints),
        [['2']]
    )
    assert.equal(rows('pcb_via').length, 1)
    assert.equal(rows('pcb_trace').length, 1)
    assert.deepEqual(
        rows('source_net').map((row) => row.name),
        ['N1']
    )

    const scene = PcbScene3dBuilder.build(native)
    assert.deepEqual(
        ['pads', 'tracks', 'vias'].map((name) => scene.detail[name].length),
        [2, 1, 1]
    )
    assert.match(String(PcbSvgRenderer.render(native)), /<line /u)
})

/**
 * Verifies every unit a file may use, and that a length without a unit
 * counts in mils.
 */
test('text boards state lengths in several units', () => {
    const { pcb } = TextBoard.parse(
        ['2.54mm', '0.1in', '100', '1.0E+2mil'].map((length) =>
            record('Track', { ...TRACK, X1: length })
        )
    )

    assert.deepEqual(
        pcb.tracks.map((row) => row.x1),
        [100, 100, 100, 100]
    )
})

/**
 * Verifies links follow the number that an object states and not its place,
 * and links to unknown objects are no links.
 */
test('links follow the numbers of the linked objects', () => {
    const { pcb } = TextBoard.parse([
        record('Net', { ID: 7, NAME: 'N7' }),
        record('Net', { ID: 3, NAME: 'N3' }),
        record('Track', { ...TRACK, NET: 3 }),
        record('Track', { ...TRACK, NET: 7 }),
        record('Track', { ...TRACK, NET: 0 })
    ])

    assert.deepEqual(
        pcb.tracks.map((row) => row.netName),
        ['N3', 'N7', undefined]
    )
})

/**
 * Verifies the layer names of both known writers.
 */
test('layer names lead to the layers of the board', () => {
    const names = [
        ['TOP', 1],
        ['MID1', 2],
        ['MIDLAYER30', 31],
        ['BOTTOM', 32],
        ['BOTTOMOVERLAY', 34],
        ['TOPPASTE', 35],
        ['BOTTOMSOLDER', 38],
        ['PLANE1', 39],
        ['INTERNALPLANE16', 54],
        ['KEEPOUT', 56],
        ['MECHANICAL1', 57],
        ['MECHANICAL16', 72]
    ]
    const { pcb } = TextBoard.parse(
        names.map(([LAYER]) => record('Track', { ...TRACK, LAYER }))
    )

    assert.deepEqual(
        pcb.tracks.map((row) => row.layerId),
        names.map(([, layer]) => layer)
    )
})

/**
 * Verifies pads with rounded corners, long holes, and a size of their own on
 * the bottom side.
 */
test('text boards keep the shapes of pads', () => {
    const { pcb } = TextBoard.parse([
        record('Pad', {
            ...PAD,
            SHAPE: 'ROUNDEDRECTANGLE',
            TOPLAYERCRPCT: 25
        }),
        record('Pad', {
            ...PAD,
            LAYER: 'MULTILAYER',
            HOLESIZE: '30mil',
            HOLETYPE: 2,
            HOLEWIDTH: '50mil',
            HOLEROTATION: 90
        }),
        record('Pad', {
            ...PAD,
            LAYER: 'MULTILAYER',
            HOLESIZE: '10mil',
            PADMODE: 1,
            TOPXSIZE: '30mil',
            TOPYSIZE: '30mil',
            TOPSHAPE: 'RECTANGLE',
            MIDXSIZE: '20mil',
            MIDYSIZE: '20mil',
            MIDSHAPE: 'ROUND',
            BOTXSIZE: '50mil',
            BOTYSIZE: '60mil',
            BOTSHAPE: 'OCTAGONAL'
        }),
        record('Pad', { ...PAD, HOLESIZE: '10mil', PLATED: 'FALSE' })
    ])
    const [rounded, slotted, stacked, open] = pcb.pads

    assert.deepEqual(
        pick(rounded, ['hasRoundedRect', 'cornerRadiusTop', 'isPlated']),
        [true, 25, true]
    )
    assert.deepEqual(
        pick(slotted, ['holeShapeName', 'holeDiameter', 'holeSlotLength']),
        ['slot', 30, 50]
    )
    assert.deepEqual(
        pick(stacked, ['sizeTopX', 'sizeMidX', 'sizeBottomX', 'sizeBottomY']),
        [30, 20, 50, 60]
    )
    assert.deepEqual(
        pick(stacked, ['shapeTopName', 'shapeMidName', 'shapeBottomName']),
        ['rectangular', 'round', 'octagonal']
    )
    assert.equal(open.isPlated, false)
})

/**
 * Verifies the mask openings that a pad states, and that a pad without a
 * paste opening has none.
 */
test('text boards keep the mask openings of pads', () => {
    const { pcb } = TextBoard.parse([
        record('Pad', {
            ...PAD,
            CSE: '3mil',
            CSEV: 2,
            CPE: '-2mil',
            CPEV: 2
        }),
        record('Pad', {
            ...PAD,
            SOLDERMASKEXPANSIONMODE: 'Manual',
            SOLDERMASKEXPANSION_MANUAL: '5mil',
            PASTEMASKENABLED: 'FALSE'
        })
    ])

    assert.deepEqual(
        pcb.pads.map((row) => [
            row.solderMaskExpansion,
            row.solderMaskExpansionMode
        ]),
        [
            [3, 2],
            [5, 2]
        ]
    )
    assert.equal(pcb.pads[0].pasteMaskExpansion, -2)
    assert.ok(pcb.pads[1].pasteMaskExpansion < -1000)
})

/**
 * Verifies a pad keeps a name in another script. Its bytes hold a blank of
 * a one-byte encoding, which must not be cut off.
 */
test('pad names keep all bytes of their characters', () => {
    const name = '\u00e0'
    const { pcb } = TextBoard.parse([
        record('Pad', {
            ...PAD,
            NAME: Buffer.from(name).toString('latin1')
        })
    ])

    assert.equal(pcb.pads[0].name, name)
})

/**
 * Verifies the contour of a custom pad belongs to the part and the net of
 * its pad, which the region names by the place of the pad.
 */
test('the shape of a custom pad belongs to its pad', () => {
    const { pcb } = TextBoard.parse([
        NET,
        PART,
        record('Pad', { ...PAD, NET: 5, COMPONENT: 5 }),
        record('Pad', { ...PAD, 'S0.LAYER': 'TOP', 'S0.VERTEXCOUNT': 3 }),
        record('Region', {
            LAYER: 'TOP',
            PADINDEX: 2,
            KIND: 0,
            HOLECOUNT: 0,
            ISSHAPEBASED: 'TRUE',
            VX0: '100mil',
            VY0: '200mil',
            VX1: '120mil',
            VY1: '200mil',
            VX2: '120mil',
            VY2: '220mil'
        })
    ])

    assert.deepEqual(
        pcb.pads.map((row) => Boolean(row.customShape)),
        [false, true]
    )
    assert.deepEqual(
        pick(pcb.shapeBasedRegions[0], ['componentIndex', 'netIndex']),
        [0, 0]
    )
})
