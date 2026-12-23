// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    AltiumPcbBottomViewMirror,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../src/extensions.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'
import { FakePcbBoard } from './helpers/FakePcbBoard.mjs'
import { XmlReader } from './helpers/XmlReader.mjs'

const Records = SchematicOwnedRecordTestFactory
const TOP = 1
const BOTTOM = 32
const WITHOUT_SIDECAR = { includeSemanticMetadata: false }
const SETTLED = { repairLegacyModel: false }
const SIDECAR =
    /<metadata id="(?:pcb|schematic)-semantic-metadata"[^>]*>[^<]+<\/metadata>/gu
// Shows the name and the number of a pin, without a flag that nearly all files
// set as well.
const RARE_PIN = 26

/**
 * Parses a board of 1000 by 500 mil with a part, copper on both sides, a long
 * arc, a keepout, and a turned fill.
 * @returns {Record<string, any>} Native document.
 */
function board() {
    const layers = [TOP, BOTTOM]

    return FakePcbBoard.parse({
        board: {
            RECORD: 'Board',
            LAYER1NAME: 'Top Layer',
            LAYER1NEXT: BOTTOM,
            LAYER32NAME: 'Bottom Layer',
            LAYER32PREV: TOP,
            ...FakePcbBoard.contour([
                [0, 0],
                [1000, 0],
                [1000, 500],
                [0, 500]
            ])
        },
        components: [FakePcbBoard.component('U1')],
        pads: [FakePcbBoard.pad('1', { hole: 20 })],
        tracks: layers.flatMap((layer) => [
            FakePcbBoard.track([100, 100, 300, 100], { layer }),
            FakePcbBoard.track([100, 200, 300, 200], { layer, keepout: true })
        ]),
        arcs: layers.map((layer) =>
            FakePcbBoard.arc([500, 300, 50], [0, 270], { layer })
        ),
        fills: layers.map((layer) =>
            FakePcbBoard.fill([800, 100, 900, 150], { layer, rotation: 30 })
        )
    }).native
}

/**
 * Writes a record of a sheet.
 * @param {number} type Record type.
 * @param {number} x Place in units of the sheet.
 * @param {number} y Place in units of the sheet.
 * @param {Record<string, string | number>} fields Further fields.
 * @returns {string}
 */
function record(type, x, y, fields) {
    return Object.entries({
        RECORD: type,
        'Location.X': x,
        'Location.Y': y,
        ...fields
    })
        .map(([name, value]) => `|${name}=${value}`)
        .join('')
}

/**
 * Lists sheets that the historical parser reads in its own way each: it shows
 * the first display mode of a part, moves a net label away from a part, turns
 * a power port, and leaves out a pin.
 * @returns {ArrayBuffer[]} Files of the sheets.
 */
function sheets() {
    const owner = { OwnerIndex: 1, OwnerPartId: 1 }
    const part = (fields) =>
        record(1, 240, 100, {
            LibReference: 'BOX',
            PartCount: 2,
            DisplayModeCount: 2,
            CurrentPartId: 1,
            ...fields
        })
    const body = (width, fields) =>
        record(14, 240, 100, {
            ...owner,
            'Corner.X': 240 + width,
            'Corner.Y': 140,
            ...fields
        })
    const pin = record(2, 240, 130, {
        ...owner,
        PinLength: 10,
        PinConglomerate: RARE_PIN,
        Name: 'IO',
        Designator: 1
    })

    return [
        [
            part({ DisplayMode: 1 }),
            body(60),
            body(80, { OwnerPartDisplayMode: 1 })
        ],
        [
            part(),
            body(60),
            record(34, 230, 130, {
                OwnerIndex: 1,
                OwnerPartId: -1,
                Name: 'Designator',
                Text: 'U1'
            }),
            record(25, 180, 130, { Text: 'SIGNAL' })
        ],
        [record(17, 60, 150, { Text: 'VCC', Style: 2, Orientation: 3 })],
        [part(), body(60), pin]
    ].map((records) => Records.document(records))
}

/**
 * Lists what every view of a board draws.
 * @param {Record<string, any>} native Native document.
 * @param {Record<string, any>} [options] Render options.
 * @returns {string[]} SVG markup.
 */
function views(native, options = {}) {
    return [
        PcbSvgRenderer.render(native, options),
        PcbSvgRenderer.render(AltiumPcbBottomViewMirror.apply(native), {
            ...options,
            side: 'bottom'
        }),
        PcbSvgRenderer.render(native, {
            ...options,
            hiddenLayers: ['Bottom Layer']
        }),
        PcbSvgRenderer.render(native, {
            ...options,
            layerView: {
                layerId: TOP,
                layerKey: 'L1',
                displayName: 'Top Layer'
            }
        })
    ]
}

/**
 * Verifies the option leaves the sidecar out and nothing else, and that
 * boards keep it without the option.
 */
test('drawings of boards leave out their sidecar on request', () => {
    const native = board()
    const usual = views(native)
    const plain = views(native, WITHOUT_SIDECAR)

    for (const [index, markup] of usual.entries()) {
        assert.equal(markup.match(SIDECAR)?.length, 1)
        assert.equal(plain[index], markup.replace(SIDECAR, ''))
        assert.match(plain[index], / data-element-key="pcb-track-0"/u)
        assert.equal(XmlReader.fault(plain[index]), '')
    }
    for (const includeSemanticMetadata of [undefined, null, true]) {
        assert.deepEqual(views(native, { includeSemanticMetadata }), usual)
    }
    assert.deepEqual(views(native), usual)
})

test('drawings of sheets leave out their sidecar on request', () => {
    const line = { recordId: 'wire-1', x1: 10, y1: 10, x2: 90, y2: 10 }
    const [, sheet] = sheets()

    for (const [native, kept] of [
        [Records.parse(sheet).extensions.altium.native, />SIGNAL</u],
        [{ schematic: { lines: [line] } }, / data-record-id="wire-1"/u]
    ]) {
        const usual = SchematicSvgRenderer.render(native)
        const plain = SchematicSvgRenderer.render(native, WITHOUT_SIDECAR)

        assert.equal(usual.match(SIDECAR)?.length, 1)
        assert.equal(plain, usual.replace(SIDECAR, ''))
        assert.match(plain, kept)
        assert.equal(XmlReader.fault(plain), '')
        for (const includeSemanticMetadata of [undefined, null, true]) {
            assert.equal(
                SchematicSvgRenderer.render(native, {
                    includeSemanticMetadata
                }),
                usual
            )
        }
    }
})

/**
 * Verifies a model of the current parser looks the same without the repair,
 * while a model of the historical one is repaired unless the caller says
 * otherwise.
 */
test('drawings of sheets skip the repair of historical models on request', () => {
    // The sidecar states the nets of the model, which no repair changes, and
    // the id of the clip path counts the rows.
    const drawn = (native, options) =>
        SchematicSvgRenderer.render(native, {
            ...WITHOUT_SIDECAR,
            ...options
        }).replace(/schematic-content-clip-[\w.-]+/gu, 'clip')

    for (const data of sheets()) {
        const current = Records.parse(data).extensions.altium.native
        const historical = Records.historicalDocument(data)
        const usual = drawn(current)

        assert.equal(
            SchematicSvgRenderer.render(current, SETTLED),
            SchematicSvgRenderer.render(current)
        )
        for (const repairLegacyModel of [undefined, null, true]) {
            assert.equal(drawn(historical, { repairLegacyModel }), usual)
        }
        assert.equal(drawn(historical), usual)
        assert.notEqual(drawn(historical, SETTLED), usual)
    }
})
