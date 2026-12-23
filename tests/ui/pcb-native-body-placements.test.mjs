import assert from 'node:assert/strict'
import test from 'node:test'
import { AltiumPcbBodyRecordReader } from '../../src/convergence/AltiumPcbBodyRecordReader.mjs'
import { PcbScene3dBuilder } from '../../src/convergence/PcbScene3dBuilder.mjs'
import { PcbScene3dModelRegistry } from '../../src/convergence/PcbScene3dModelRegistry.mjs'

/** Encodes a synthetic MODEL record, including its binary owner. */
function record(owner, fields, vertices = [], shapeBased = false) {
    const text = Buffer.from(fields + '\0')
    const stride = shapeBased ? 37 : 16
    const bytes = Buffer.alloc(27 + text.length + 4 + vertices.length * stride)
    bytes[0] = 12
    bytes.writeUInt32LE(bytes.length - 5, 1)
    bytes.writeUInt16LE(owner, 12)
    bytes.writeUInt32LE(text.length, 23)
    text.copy(bytes, 27)
    bytes.writeUInt32LE(vertices.length, 27 + text.length)
    for (const [i, [x, y]] of vertices.entries()) {
        const pos = 31 + text.length + i * stride
        if (shapeBased) {
            bytes.writeInt32LE(x * 10000, pos + 1)
            bytes.writeInt32LE(y * 10000, pos + 5)
        } else {
            bytes.writeDoubleLE(x * 10000, pos)
            bytes.writeDoubleLE(y * 10000, pos + 8)
        }
    }
    return bytes
}

test('native contour streams retain owners, shared poses and signed geometry', () => {
    const fields =
        '|MODELID=F1|MODEL.MODELTYPE=0|BODYPROJECTION=1|MODEL.EXTRUDED.MAXZ=14mil|STANDOFFHEIGHT=-6mil'
    const vertices = [
        [7, 9],
        [20, 5],
        [5, 18]
    ]
    const plain = Buffer.concat([
        record(7, fields, vertices),
        record(0, fields, vertices),
        record(0xffff, fields, vertices)
    ])
    const shape = record(7, fields, vertices, true)
    const bodies = AltiumPcbBodyRecordReader.read(
        new Map([
            ['ComponentBodies6/Data', plain],
            ['ShapeBasedComponentBodies6/Data', shape]
        ])
    )
    assert.deepEqual(
        bodies.map((body) => body.componentIndex),
        [7, 0, undefined]
    )
    for (const body of bodies) {
        assert.equal(body.projectionSide, 'bottom')
        assert.equal(body.staticGeometry.standoffHeightMil, -6)
        assert.deepEqual(
            body.staticGeometry.verticesMil,
            vertices.map(([x, y]) => ({ x, y }))
        )
    }
    assert.equal(
        AltiumPcbBodyRecordReader.read(
            new Map([['ComponentBodies6/Data', plain.subarray(0, -5)]])
        ),
        null
    )
})

test('a framed primitive without a model keeps neighboring STEP placements on their authored faces', () => {
    const top =
        '|MODELID=A|MODEL.NAME=part.step|MODEL.EMBED=TRUE|BODYPROJECTION=0|MODEL.2D.X=31mil|MODEL.2D.Y=15mil'
    const bottom =
        '|MODELID=B|MODEL.NAME=unit.step|MODEL.EMBED=TRUE|BODYPROJECTION=1|MODEL.2D.X=-40mil|MODEL.2D.Y=85mil|MODEL.3D.ROTX=90|MODEL.3D.DZ=-7mil'
    const metadata = '|KIND=0|BODYPROJECTION=1|OVERALLHEIGHT=16mil'
    const streams = new Map(
        ['ShapeBasedComponentBodies6/Data', 'ComponentBodies6/Data'].map(
            (name, index) => [
                name,
                Buffer.concat([
                    record(0, top),
                    record(2, metadata, [[20, 10]], index === 0),
                    record(7, bottom)
                ])
            ]
        )
    )
    const bodies = AltiumPcbBodyRecordReader.read(streams)
    assert.deepEqual(
        bodies.map((body) => [body.componentIndex, body.projectionSide]),
        [
            [0, 'top'],
            [7, 'bottom']
        ]
    )
    assert.deepEqual(bodies[1].positionMil, { x: -40, y: 85 })
    assert.equal(bodies[1].modelRotationDeg.x, 90)
    assert.equal(bodies[1].dzMil, -7)
})

test('native placements respect the projection plane, model anchor and foil stack', () => {
    const body = {
        modelId: 'F2',
        embedded: true,
        componentIndex: 4,
        name: 'body.step',
        projectionSide: 'top',
        positionMil: { x: 52, y: 37 },
        rotationDeg: 320,
        modelRotationDeg: { x: 27, y: 12, z: 265 },
        dzMil: -3
    }
    const pin = {
        ...body,
        modelId: 'F3',
        embedded: false,
        projectionSide: 'bottom',
        staticGeometry: {
            kind: 'cylinder',
            status: 'complete',
            radiusMil: 2,
            heightMil: 20,
            standoffHeightMil: -4
        }
    }
    const pcb = {
        boardOutline: { minX: 0, minY: 0, widthMil: 100, heightMil: 100 },
        appearance3d: { boardCoreColor: 0 },
        layers: [
            { legacyLayerId: 1, copperThicknessMil: 2 },
            { thicknessMil: 17 },
            { legacyLayerId: 32, copperThicknessMil: 1 }
        ],
        components: [
            {
                componentIndex: 1,
                designator: 'Q1',
                x: 52,
                y: 37,
                layer: 'BOTTOM'
            },
            { componentIndex: 4, designator: 'Q2', x: 90, y: 70, layer: 'TOP' }
        ],
        componentBodies: [pin, body]
    }
    const options = {
        modelRegistry: {
            resolveComponentBodyModel: () => ({
                origin: 'embedded',
                format: 'step',
                name: 'body.step'
            }),
            resolveComponentModel: () => null
        }
    }
    const scene = PcbScene3dBuilder.build({ pcb }, options)
    assert.equal(scene.board.thicknessMil, 20)
    assert.equal(scene.board.edgeColor, 0)
    const [external] = scene.externalPlacements
    assert.equal(external.designator, 'Q2')
    assert.deepEqual(external.positionMil, { x: 2, y: -13, z: 10 })
    assert.deepEqual(external.modelTransform, {
        rotationDeg: { x: -27, y: -12, z: -55 },
        dzMil: -3
    })
    assert.equal(external.externalModel.preserveSourceOrigin, true)
    const freeBody = {
        ...body,
        componentIndex: undefined,
        identifier: 'Shell',
        projectionSide: 'bottom'
    }
    const [bottom] = PcbScene3dBuilder.build(
        { pcb: { ...pcb, componentBodies: [freeBody] } },
        options
    ).externalPlacements
    assert.equal(bottom.designator, 'Shell')
    assert.equal(bottom.mountSide, 'bottom')
    assert.deepEqual(bottom.positionMil, { x: 2, y: -13, z: -10 })
    assert.deepEqual(bottom.modelTransform, {
        rotationDeg: { x: -27, y: -12, z: 585 },
        dzMil: -3
    })
    const [contact] = scene.staticBodyPlacements
    assert.equal(contact.designator, 'Q2')
    assert.equal(contact.mountSide, 'bottom')
    assert.equal(contact.positionMil.z, -16)
    assert.equal(
        PcbScene3dBuilder.build({ pcb }, { ...options, boardThicknessMil: 30 })
            .board.thicknessMil,
        30
    )
    assert.equal(
        PcbScene3dBuilder.build(
            { pcb: { ...pcb, layers: pcb.layers.slice(0, 2) } },
            options
        ).board.thicknessMil,
        63
    )
})

test('placements of a repeated model share one object', () => {
    const modelRegistry = PcbScene3dModelRegistry.create(
        [],
        ['A', 'B'].map((id) => ({
            id,
            checksum: null,
            name: 'body.step',
            format: 'step',
            sourceStream: 'Models/' + id,
            payloadText: 'ISO-10303-21;'
        }))
    )
    const body = (modelId, x) => ({
        modelId,
        embedded: true,
        name: 'body.step',
        projectionSide: 'top',
        positionMil: { x, y: 10 },
        rotationDeg: 0,
        modelRotationDeg: { x: 0, y: 0, z: 0 },
        dzMil: 0
    })
    const { externalPlacements } = PcbScene3dBuilder.build(
        {
            pcb: {
                boardOutline: {
                    minX: 0,
                    minY: 0,
                    widthMil: 100,
                    heightMil: 100
                },
                components: [],
                componentBodies: ['A', 'B', 'A', 'A'].map((id, index) =>
                    body(id, 20 * index)
                )
            }
        },
        { modelRegistry }
    )
    const [first, other, ...repeated] = externalPlacements.map(
        ({ externalModel }) => externalModel
    )

    assert.deepEqual(
        externalPlacements.map(({ positionMil }) => positionMil.x),
        [-50, -30, -10, 10]
    )
    assert.equal(first.sourceStream, 'Models/A')
    assert.equal(first.preserveSourceOrigin, true)
    assert.equal(other.sourceStream, 'Models/B')
    assert.equal(repeated.length, 2)
    for (const model of repeated) assert.equal(model, first)
    // Other users of the registry see its models without the mark.
    assert.equal(
        'preserveSourceOrigin' in
            modelRegistry.resolveComponentBodyModel(body('A', 0)),
        false
    )
})
