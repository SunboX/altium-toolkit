// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumCircuitJsonProjection } from '../src/convergence/AltiumCircuitJsonProjection.mjs'
import { AltiumPcbLayerNames } from '../src/convergence/AltiumPcbLayerNames.mjs'
import { AltiumPcbModelFiles } from '../src/extensions.mjs'
import { CircuitJsonModelAdapter } from '../src/core/circuit-json/CircuitJsonModelAdapter.mjs'

const TOP = 1
const BOTTOM = 32
const TOP_OVERLAY = 33
const BOTTOM_OVERLAY = 34
const MECHANICAL_1 = 57
const MULTI_LAYER = 74
const MIL = 0.0254

/**
 * Projects a fake native board to its canonical rows.
 * @param {Record<string, any>} pcb Native board.
 * @returns {(type: string) => Record<string, any>[]} Rows by type.
 */
function board(pcb) {
    const native = {
        fileName: 'neutral-board.PcbDoc',
        fileType: 'PcbDoc',
        kind: 'pcb',
        pcb: {
            components: [],
            nets: [],
            pads: [],
            tracks: [],
            vias: [],
            texts: [],
            ...pcb
        }
    }
    const rows = AltiumCircuitJsonProjection.project(
        CircuitJsonModelAdapter.fromRendererModel(native),
        native
    )

    return (type) => rows.filter((row) => row.type === type)
}

/**
 * Builds a fake part.
 * @param {number} componentIndex Native index.
 * @param {string} designator Designator.
 * @param {object} [fields] Other native fields.
 * @returns {object}
 */
function part(componentIndex, designator, fields = {}) {
    return {
        componentIndex,
        designator,
        x: 1000,
        y: 1000,
        layer: 'TOP',
        rotation: 0,
        pattern: 'BOX',
        ...fields
    }
}

/**
 * Builds a fake pad.
 * @param {string} name Pad name.
 * @param {object} [fields] Other native fields.
 * @returns {object}
 */
function pad(name, fields = {}) {
    return {
        name,
        componentIndex: 0,
        layerId: TOP,
        x: 1000,
        y: 1000,
        sizeTopX: 40,
        sizeTopY: 40,
        shapeTop: 2,
        ...fields
    }
}

/**
 * Builds a fake text.
 * @param {string} text Shown characters.
 * @param {object} [fields] Other native fields.
 * @returns {object}
 */
function label(text, fields = {}) {
    return {
        text,
        layerId: TOP_OVERLAY,
        x: 1000,
        y: 2000,
        height: 50,
        strokeWidth: 10,
        fontType: 0,
        rotation: 0,
        mirrored: false,
        visible: true,
        ...fields
    }
}

/**
 * Compares two points with the accuracy of the rows.
 * @param {{ x: number, y: number }} actual Point in millimeters.
 * @param {number} x Expected place in mils.
 * @param {number} y Expected place in mils.
 * @returns {void}
 */
function assertPlace(actual, x, y) {
    assert.ok(Math.abs(actual.x - x * MIL) < 1e-4, `${actual.x} for ${x}`)
    assert.ok(Math.abs(actual.y - y * MIL) < 1e-4, `${actual.y} for ${y}`)
}

/**
 * Verifies pads and vias name their net although no track reaches them, and
 * the ones without a net name none.
 */
test('pads and vias state their net without a track', () => {
    const rows = board({
        components: [part(0, 'U1')],
        nets: [{ name: 'SIG_A' }, { name: 'SIG_B' }],
        pads: [
            pad('1', { netIndex: 0 }),
            pad('2', { x: 1100, netIndex: 1 }),
            pad('3', { x: 1200 })
        ],
        vias: [
            { x: 1300, y: 1000, diameter: 24, holeDiameter: 12, netIndex: 1 },
            { x: 1400, y: 1000, diameter: 24, holeDiameter: 12 }
        ]
    })
    const [first, second] = rows('source_net').map((row) => row.source_net_id)

    assert.deepEqual(
        rows('source_net').map((row) => row.name),
        ['SIG_A', 'SIG_B']
    )
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.source_net_id),
        [first, second, undefined]
    )
    assert.deepEqual(
        rows('pcb_via').map((row) => row.source_net_id),
        [second, undefined]
    )
    assert.deepEqual(
        rows('source_port').map((row) => row.connected_source_net_ids),
        [[first], [second], undefined]
    )
})

/**
 * Verifies nets keep apart whose names differ only in characters that an id
 * drops, on pads, vias, tracks, and the sources of tracks.
 */
test('nets that differ in their signs stay apart', () => {
    const names = ['+5V', '-5V', '5V']
    const track = (netIndex) => ({
        x1: 0,
        y1: 100 * netIndex,
        x2: 500,
        y2: 100 * netIndex,
        width: 10,
        layerId: TOP,
        netIndex
    })
    const rows = board({
        components: [part(0, 'U1')],
        nets: names.map((name) => ({ name })),
        pads: names.map((_, netIndex) =>
            pad(String(netIndex + 1), { x: 1000 + 100 * netIndex, netIndex })
        ),
        tracks: names.map((_, netIndex) => track(netIndex))
    })
    const ids = rows('source_net').map((row) => row.source_net_id)
    const sources = new Map(
        rows('source_trace').map((row) => [row.source_trace_id, row])
    )

    assert.deepEqual(
        rows('source_net').map((row) => row.name),
        names
    )
    assert.equal(new Set(ids).size, 3)
    assert.deepEqual(
        rows('pcb_smtpad').map((row) => row.source_net_id),
        ids
    )
    assert.deepEqual(
        rows('pcb_trace').map(
            (row) => sources.get(row.source_trace_id).connected_source_net_ids
        ),
        ids.map((id) => [id])
    )
})

/**
 * Verifies a pin with several pads lists the nets of all of them once.
 */
test('a pin states the nets of all its pads', () => {
    const rows = board({
        components: [part(0, 'U1')],
        nets: [{ name: 'SIG_A' }, { name: 'SIG_B' }],
        pads: [
            pad('EP', { netIndex: 0 }),
            pad('EP', { x: 1100, netIndex: 1 }),
            pad('EP', { x: 1200, netIndex: 0 })
        ]
    })

    assert.deepEqual(
        rows('source_port').map((row) => row.connected_source_net_ids),
        [rows('source_net').map((row) => row.source_net_id)]
    )
})

/**
 * Verifies a hole without copper has no net, whatever its record says.
 */
test('holes without copper state no net', () => {
    const rows = board({
        nets: [{ name: 'SIG_A' }],
        pads: [
            pad('', {
                componentIndex: null,
                layerId: MULTI_LAYER,
                holeDiameter: 40,
                isPlated: false,
                netIndex: 0
            })
        ]
    })

    assert.deepEqual(
        rows('pcb_hole').map((row) => row.source_net_id),
        [undefined]
    )
})

/**
 * Verifies texts of a part name the part and their kind of layer, while texts
 * of the board are notes.
 */
test('texts follow their owner and their layer', () => {
    const rows = board({
        components: [part(0, 'U1')],
        texts: [
            label('U1', { componentIndex: 0, role: 'designator' }),
            label('BOX', {
                componentIndex: 0,
                role: 'comment',
                visible: false
            }),
            label('A', { componentIndex: 0, layerId: TOP }),
            label('B', { componentIndex: 0, layerId: MECHANICAL_1 }),
            label('REV 1'),
            label('  ')
        ]
    })
    const owner = rows('pcb_component')[0].pcb_component_id
    const read = (type) =>
        rows(type).map((row) => [
            row.text,
            row.pcb_component_id,
            row.source_text_kind,
            row.source_layer,
            row.is_hidden
        ])

    assert.deepEqual(read('pcb_silkscreen_text'), [
        ['U1', owner, 'reference', 'F.SilkS', false],
        ['BOX', owner, 'value', 'F.SilkS', true]
    ])
    assert.deepEqual(read('pcb_copper_text'), [
        ['A', owner, undefined, 'F.Cu', false]
    ])
    assert.deepEqual(read('pcb_fabrication_note_text'), [
        ['B', owner, undefined, 'User.1', false]
    ])
    assert.deepEqual(read('pcb_note_text'), [
        ['REV 1', undefined, undefined, 'F.SilkS', false]
    ])
})

/**
 * Verifies place, height, angle, pen, mirroring, and side of a text.
 */
test('texts keep their place and appearance', () => {
    const rows = board({
        components: [part(0, 'U1', { layer: 'BOTTOM' })],
        texts: [
            label('U1', {
                componentIndex: 0,
                layerId: BOTTOM_OVERLAY,
                rotation: 90,
                mirrored: true
            }),
            label('N', {
                componentIndex: 0,
                layerId: MECHANICAL_1,
                fontType: 1,
                isInverted: true
            }),
            label('M', { mirrored: true, layerId: MECHANICAL_1 })
        ]
    })
    const [text] = rows('pcb_silkscreen_text')
    const [drawn] = rows('pcb_fabrication_note_text')
    const [note] = rows('pcb_note_text')

    assertPlace(text.anchor_position, 1000, 2000)
    assert.equal(text.font_size, 50 * MIL)
    assert.equal(text.stroke_width, 10 * MIL)
    assert.equal(text.ccw_rotation, 90)
    assert.equal(text.is_mirrored, true)
    assert.equal(text.layer, 'bottom')
    assert.equal(text.anchor_alignment, 'bottom_left')
    // The pen of a TrueType text says nothing, and the part tells the side.
    assert.equal(drawn.stroke_width, undefined)
    assert.equal(drawn.is_knockout, true)
    assert.equal(drawn.layer, 'bottom')
    assert.equal(note.is_mirrored_from_top_view, true)
    assert.equal(note.layer, 'bottom')
})

/**
 * Verifies the anchor of a text in a frame, which holds it at one of nine
 * points that count downwards and then to the right.
 */
test('texts in frames are held at the stated point', () => {
    const frame = (fields) =>
        label('BOXED', {
            isFrame: true,
            textboxRectWidth: 400,
            textboxRectHeight: 200,
            ...fields
        })
    const rows = board({
        components: [part(0, 'U1')],
        texts: [
            frame({ textboxRectJustification: 1 }),
            frame({ textboxRectJustification: 5 }),
            frame({ textboxRectJustification: 8 }),
            frame({ textboxRectJustification: 9, mirrored: true }),
            frame({ textboxRectJustification: 9, rotation: 90 }),
            frame({ textboxRectJustification: 0 }),
            frame({ textboxRectJustification: 8, componentIndex: 0 })
        ]
    })
    const notes = rows('pcb_note_text')
    const places = [
        [1000, 1800, 'top_left', 'top_left'],
        [1200, 1900, 'center', 'center'],
        [1400, 1900, 'center', 'center_right'],
        [600, 2000, 'bottom_right', 'bottom_right'],
        [1000, 2400, 'bottom_right', 'bottom_right'],
        [1000, 2000, 'bottom_left', 'bottom_left']
    ]

    assert.equal(notes.length, places.length)
    for (const [index, [x, y, alignment, exact]] of places.entries()) {
        assertPlace(notes[index].anchor_position, x, y)
        assert.equal(notes[index].anchor_alignment, alignment)
        assert.equal(notes[index].source_anchor_alignment, exact)
    }
    assert.equal(
        rows('pcb_silkscreen_text')[0].anchor_alignment,
        'center_right'
    )
})

/**
 * Verifies the filled area of inverted texts. One with a size of its own holds
 * the letters as a text frame does, any other one reaches around them.
 */
test('inverted texts state their filled area', () => {
    const inverted = (fields) =>
        label('HOLES', {
            componentIndex: 0,
            fontType: 1,
            isInverted: true,
            marginBorderWidth: 20,
            textboxRectWidth: 400,
            textboxRectHeight: 200,
            textboxRectJustification: 5,
            ...fields
        })
    const [sized, around, plain, stroke] = board({
        components: [part(0, 'U1')],
        texts: [
            inverted({ useInvertedRectangle: true }),
            inverted({ useInvertedRectangle: false }),
            inverted({ useInvertedRectangle: true, isInverted: false }),
            inverted({ fontType: 0 })
        ]
    })('pcb_silkscreen_text')

    assertPlace(sized.anchor_position, 1200, 1900)
    assert.equal(sized.anchor_alignment, 'center')
    assert.equal(sized.is_knockout, true)
    assert.equal(sized.source_frame_width, 400 * MIL)
    assert.equal(sized.source_frame_height, 200 * MIL)
    assert.equal(sized.knockout_padding, undefined)
    assertPlace(around.anchor_position, 1000, 2000)
    assert.equal(around.anchor_alignment, 'bottom_left')
    assert.equal(around.source_frame_width, undefined)
    assert.deepEqual(around.knockout_padding, {
        left: 20 * MIL,
        top: 20 * MIL,
        bottom: 20 * MIL,
        right: 20 * MIL
    })
    assertPlace(plain.anchor_position, 1000, 2000)
    assert.equal(plain.is_knockout, undefined)
    assert.equal(plain.knockout_padding, undefined)
    // Altium inverts no letters of stroke fonts.
    assert.equal(stroke.is_knockout, undefined)
    assert.equal(stroke.knockout_padding, undefined)
})

/**
 * Verifies variables that only the part and the layer can fill in, and that
 * an unknown one stays as it is written.
 */
test('variables of texts show the part and the layer', () => {
    const variable = (name, fields) =>
        label('.' + name, {
            specialString: {
                expressionParts: [
                    { value: 'x ', unresolved: false },
                    { name, value: '.' + name, unresolved: true }
                ]
            },
            ...fields
        })
    const rows = board({
        layers: [{ legacyLayerId: TOP, name: 'Copper A' }],
        components: [part(0, 'U1', { comment: '10k' })],
        texts: [
            variable('Designator', { componentIndex: 0 }),
            variable('Comment', { componentIndex: 0 }),
            variable('Layer_Name', { componentIndex: 0 }),
            variable('Layer_Name', { layerId: TOP }),
            variable('Designator'),
            variable('Other')
        ]
    })

    assert.deepEqual(
        rows('pcb_silkscreen_text').map((row) => row.text),
        ['x U1', 'x 10k', 'x Top Overlay']
    )
    assert.deepEqual(
        rows('pcb_note_text').map((row) => row.text),
        ['x Copper A', 'x .Designator', 'x .Other']
    )
})

/**
 * Verifies the names of layers in both programs.
 */
test('layers have names in Altium and in KiCad', () => {
    const names = [1, 3, 32, 37, 40, 58, 74, 999, undefined].map((layer) => [
        AltiumPcbLayerNames.nameOf({}, layer),
        AltiumPcbLayerNames.kicadNameOf(layer)
    ])

    assert.deepEqual(names, [
        ['Top Layer', 'F.Cu'],
        ['Mid-Layer 2', 'In2.Cu'],
        ['Bottom Layer', 'B.Cu'],
        ['Top Solder', 'F.Mask'],
        ['Internal Plane 2', ''],
        ['Mechanical 2', 'User.2'],
        ['Multi-Layer', ''],
        ['', ''],
        ['', '']
    ])
})

/**
 * Builds a fake body with a model file.
 * @param {object} [fields] Other native fields.
 * @returns {object}
 */
function body(fields = {}) {
    return {
        componentIndex: 0,
        embedded: true,
        modelId: 'M1',
        checksum: 11,
        name: 'box.step',
        positionMil: { x: 1100, y: 1000 },
        rotationDeg: 0,
        modelRotationDeg: { x: 0, y: 0, z: 0 },
        dzMil: 0,
        ...fields
    }
}

/**
 * Verifies the place of models in footprints on both sides and at an angle.
 */
test('models lie in the footprint as on the board', () => {
    const rows = board({
        components: [
            part(0, 'U1'),
            part(1, 'U2', { rotation: 90 }),
            part(2, 'U3', { layer: 'BOTTOM', rotation: 90 })
        ],
        embeddedModels: [{ id: 'M1', checksum: 11, name: 'box.step' }],
        componentBodies: [
            body({
                dzMil: 20,
                rotationDeg: 30,
                modelRotationDeg: { x: 90, y: 10, z: 180 }
            }),
            body({ componentIndex: 1 }),
            body({ componentIndex: 2 })
        ]
    })
    const models = rows('cad_component')
    const near = (actual, expected) => {
        for (const axis of ['x', 'y', 'z']) {
            assert.ok(
                Math.abs(actual[axis] - expected[axis]) < 1e-4,
                `${axis}: ${actual[axis]} for ${expected[axis]}`
            )
        }
    }

    assert.deepEqual(
        models.map((row) => row.pcb_component_id),
        rows('pcb_component').map((row) => row.pcb_component_id)
    )
    assert.deepEqual(
        models.map((row) => row.layer),
        ['top', 'top', 'bottom']
    )
    near(models[0].model_offset, { x: 2.54, y: 0, z: 0.508 })
    near(models[0].model_rotation, { x: -90, y: -10, z: 150 })
    near(models[1].model_offset, { x: 0, y: 2.54, z: 0 })
    near(models[1].model_rotation, { x: 0, y: 0, z: -90 })
    near(models[2].model_offset, { x: 0, y: -2.54, z: 0 })
    near(models[2].model_rotation, { x: 0, y: 0, z: 90 })
    assert.equal(models[0].model_step_url, 'box.step')
    assert.equal(models[0].model_unit_to_mm_scale_factor, 1)
})

/**
 * Verifies files with the same name but different content get names of their
 * own, bodies that share a file share its name, and paths are left out.
 */
test('models with different content have different names', () => {
    const rows = board({
        components: [part(0, 'U1')],
        embeddedModels: [
            { id: 'M1', checksum: 11, name: 'box.step' },
            { id: 'M1', checksum: 12, name: 'BOX.step' },
            { id: 'M2', checksum: 13, name: 'C:\\parts\\lid.x_t' }
        ],
        componentBodies: [
            body(),
            body({ checksum: 12 }),
            body(),
            body({ modelId: 'M2', checksum: 13 })
        ]
    })
    const models = rows('cad_component')

    assert.deepEqual(
        models.map((row) => row.model_asset.project_relative_path),
        ['box.step', 'BOX_2.step', 'box.step', 'lid.x_t']
    )
    assert.equal(models[3].model_step_url, undefined)
    assert.equal(new Set(models.map((row) => row.cad_component_id)).size, 4)
})

/**
 * Verifies bodies without a file, a part, or a name get no row.
 */
test('bodies without a file or a part name no model', () => {
    const rows = board({
        components: [part(0, 'U1')],
        embeddedModels: [],
        componentBodies: [
            body({ embedded: false }),
            body({ componentIndex: 9 }),
            body({ componentIndex: null }),
            body({ name: '' })
        ]
    })

    assert.deepEqual(rows('cad_component'), [])
})

/**
 * Verifies the files of a board are listed under the names of the rows, and
 * only the ones that the native model keeps unharmed.
 */
test('the files of a board have the names that its rows state', () => {
    const embeddedModels = [
        { id: 'M1', checksum: 11, name: 'box.step', payloadText: 'A' },
        { id: 'M1', checksum: 12, name: 'box.step', payloadText: 'B' },
        { id: 'M1', checksum: 12, name: 'box.step', payloadText: 'B' },
        { id: 'M3', checksum: 14, name: 'empty.step', payloadText: '' }
    ].map((model) => ({ ...model, format: 'step' }))
    embeddedModels.push({
        id: 'M2',
        checksum: 13,
        name: 'lid.sldprt',
        format: 'solidworks',
        payloadText: 'C'
    })
    const pcb = {
        components: [part(0, 'U1')],
        embeddedModels,
        componentBodies: [body(), body({ checksum: 12 })]
    }

    assert.deepEqual(
        AltiumPcbModelFiles.list({ pcb }).map((file) => [
            file.name,
            file.relativePath,
            file.format,
            file.text
        ]),
        [
            ['box.step', 'box.step', 'step', 'A'],
            ['box_2.step', 'box_2.step', 'step', 'B']
        ]
    )
    assert.deepEqual(
        board(pcb)('cad_component').map((row) => row.model_step_url),
        ['box.step', 'box_2.step']
    )
    assert.deepEqual(AltiumPcbModelFiles.list({}), [])
    assert.deepEqual(AltiumPcbModelFiles.list(null), [])
})
