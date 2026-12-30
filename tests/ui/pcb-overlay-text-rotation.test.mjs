import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dBuilder } from '../../src/convergence/PcbScene3dBuilder.mjs'

test('overlay angles keep their board frame on either face and with either mirror state', () => {
    const texts = [33, 34].flatMap((layerId) =>
        [false, true].map((mirrored) => ({
            layerId,
            mirrored,
            rotation: 28,
            text: 'A',
            x: 70,
            y: 120,
            height: 12
        }))
    )
    const { detail } = PcbScene3dBuilder.build({
        pcb: {
            boardOutline: { minX: 0, minY: 0, widthMil: 300, heightMil: 200 },
            primitiveLayers: [
                { layerId: 33, name: 'Top Overlay' },
                { layerId: 34, name: 'Bottom Overlay' }
            ],
            texts
        }
    })
    for (const side of [detail.silkscreen.top, detail.silkscreen.bottom]) {
        assert.deepEqual(
            side.texts.map(({ mirrored, rotation, rotationFrame, x, y }) => [
                mirrored,
                rotation,
                rotationFrame,
                x,
                y
            ]),
            [
                [false, 332, 'board', 70, 120],
                [true, 332, 'board', 70, 120]
            ]
        )
    }
})

test('only an automatic single-line stroke envelope supplies a measured glyph span', () => {
    // The width of these letters is not known, so the stated one counts.
    const label = {
        text: 'ΩΩ',
        layerId: 33,
        x: 30,
        y: 30,
        height: 12,
        strokeWidth: 2,
        textboxRectWidth: 40,
        textBorderMil: 1.5,
        isFrame: false,
        fontType: 0
    }
    const variants = [
        {},
        { isFrame: true },
        { isFrame: undefined },
        { fontType: 1 },
        { text: 'ΩΩ\nΩΩ' },
        { text: ' ΩΩ' },
        { textboxRectWidth: 0 }
    ]
    const { detail } = PcbScene3dBuilder.build({
        pcb: {
            boardOutline: { minX: 0, minY: 0, widthMil: 300, heightMil: 200 },
            primitiveLayers: [{ layerId: 33, name: 'Top Overlay' }],
            texts: variants.map((variant) => ({ ...label, ...variant }))
        }
    })
    assert.deepEqual(
        detail.silkscreen.top.texts.map((text) => text.strokeSpanMil),
        [33, 20, 20, undefined, 20, 20, 20, 20]
    )
})
