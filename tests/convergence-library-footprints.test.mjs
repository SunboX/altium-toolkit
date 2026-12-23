import assert from 'node:assert/strict'
import test from 'node:test'
import { unzlibSync } from 'fflate'
import {
    AltiumPcbLibExporter,
    PcbLibModelParser,
    PcbLibStreamExtractor
} from '../src/extensions.mjs'
import { AltiumLibraryReader } from './helpers/AltiumLibraryReader.mjs'

const STEP_TEXT = 'ISO-10303-21;\nEND-ISO-10303-21;'

/**
 * Builds an invented part.
 * @param {object} footprint Fields of the footprint.
 * @param {object} [fields] Fields of the part.
 * @returns {object}
 */
function part(footprint, fields = {}) {
    return {
        id: 'part',
        name: 'Part',
        symbol: { name: 'FAKE_SYMBOL' },
        footprint: { name: 'FAKE_FOOTPRINT', pads: [], ...footprint },
        ...fields
    }
}

/**
 * Exports a part and reads the records of its footprint.
 * @param {object} bundle Part to export.
 * @returns {{ name: string, records: { kind: number, parts: Uint8Array[] }[], streams: Map<string, Uint8Array> }}
 */
function footprintOf(bundle) {
    const streams = AltiumLibraryReader.streams(
        AltiumPcbLibExporter.export([bundle])
    )
    return {
        streams,
        ...AltiumLibraryReader.footprint(streams.get('FAKE_FOOTPRINT/Data'))
    }
}

/**
 * Reads the settings of the board in the head of a library.
 * @param {Map<string, Uint8Array>} streams Streams of a library.
 * @returns {{ text: string, fields: Record<string, string>, names: string[] }}
 */
function libraryHead(streams) {
    const bytes = streams.get('Library/Data')
    const view = AltiumLibraryReader.view(bytes)
    const length = view.getUint32(0, true)
    const text = AltiumLibraryReader.text(bytes.subarray(4, 4 + length))
    const names = AltiumLibraryReader.blocks(bytes.subarray(8 + length)).map(
        (block) => AltiumLibraryReader.text(block.bytes.subarray(1))
    )
    assert.equal(view.getUint32(4 + length, true), names.length)
    return {
        text,
        names,
        fields: AltiumLibraryReader.fields(bytes.subarray(4, 4 + length))
    }
}

test('footprint libraries list their footprints and the board settings', () => {
    const file = AltiumPcbLibExporter.export([
        part({
            name: 'FIRST',
            tracks: [{ x1: 0, y1: 0, x2: 9, y2: 0, layerId: 69 }]
        }),
        part({ name: 'SECOND/B' })
    ])
    const streams = AltiumLibraryReader.streams(file)
    const { text, fields, names } = libraryHead(streams)

    assert.deepEqual(names, ['FIRST', 'SECOND/B'])
    assert.ok(streams.has('SECOND_B/Data'))
    assert.ok(streams.has('SectionKeys'))
    assert.match(
        AltiumLibraryReader.text(streams.get('FileHeader')),
        /PCB 6\.0 Binary Library File/u
    )
    // Altium Designer opens no library that names neither file nor date.
    assert.ok(fields.FILENAME)
    assert.ok(fields.DATE)
    assert.ok(fields.TIME)
    assert.ok(text.endsWith('\0'))
    assert.match(text, /\r\|RECORD=Board/u)
})

test('pads keep place, size, hole, and shape', () => {
    const { name, records, streams } = footprintOf(
        part({
            pads: [
                {
                    number: '1',
                    x: -50,
                    y: 5,
                    width: 40,
                    height: 60,
                    layerId: 1,
                    shape: 'rect'
                },
                {
                    number: '2',
                    x: 50,
                    y: 0,
                    width: 60,
                    height: 60,
                    holeDiameter: 35,
                    layerId: 74,
                    shape: 'round',
                    rotation: -30
                },
                {
                    number: '',
                    x: 0,
                    y: 0,
                    width: 50,
                    height: 50,
                    holeDiameter: 50,
                    layerId: 74,
                    shape: 'round',
                    isPlated: false
                }
            ]
        })
    )
    const pads = records.map(({ parts }) => {
        const main = parts[4]
        return {
            number: AltiumLibraryReader.text(parts[0].subarray(1)),
            layer: main[0],
            place: AltiumLibraryReader.mils(main, 13, 2),
            size: AltiumLibraryReader.mils(main, 21, 2),
            hole: AltiumLibraryReader.mils(main, 45)[0],
            shape: main[49],
            rotation: AltiumLibraryReader.view(main).getFloat64(52, true),
            isPlated: main[60]
        }
    })

    assert.equal(name, 'FAKE_FOOTPRINT')
    assert.equal(
        AltiumLibraryReader.view(streams.get('FAKE_FOOTPRINT/Header')).getInt32(
            0,
            true
        ),
        3
    )
    assert.deepEqual(pads, [
        {
            number: '1',
            layer: 1,
            place: [-50, 5],
            size: [40, 60],
            hole: 0,
            shape: 2,
            rotation: 0,
            isPlated: 1
        },
        {
            number: '2',
            layer: 74,
            place: [50, 0],
            size: [60, 60],
            hole: 35,
            shape: 1,
            rotation: 330,
            isPlated: 1
        },
        {
            number: '',
            layer: 74,
            place: [0, 0],
            size: [50, 50],
            hole: 50,
            shape: 1,
            rotation: 0,
            isPlated: 0
        }
    ])
    // Simple pads need no part for slots and corners.
    assert.ok(records.every(({ parts }) => parts[5].length === 0))
})

test('pads state slots and rounded corners in a part of their own', () => {
    const { records } = footprintOf(
        part({
            pads: [
                {
                    number: '1',
                    x: 0,
                    y: 0,
                    width: 60,
                    height: 100,
                    holeDiameter: 30,
                    holeLength: 60,
                    holeRotation: 90,
                    shape: 'round'
                },
                {
                    number: '2',
                    x: 150,
                    y: 0,
                    width: 40,
                    height: 60,
                    cornerRadius: 10,
                    layerId: 1,
                    shape: 'rect'
                }
            ]
        })
    )
    const [slot, corner] = records.map(({ parts }) => parts[5])

    // 29 widths, 29 heights, 29 shapes, and an unused byte come first.
    assert.equal(slot.length, 596)
    assert.equal(slot[262], 2)
    assert.deepEqual(AltiumLibraryReader.mils(slot, 263), [60])
    assert.equal(AltiumLibraryReader.view(slot).getFloat64(267, true), 90)
    assert.equal(slot[531], 0)

    assert.equal(corner[262], 0)
    assert.equal(corner[531], 1)
    assert.equal(corner[532], 9)
    // The radius counts in percent of half the shorter side.
    assert.equal(corner[564], 50)
})

test('drawings and texts of footprints keep place, layer, and content', () => {
    const { records, streams } = footprintOf(
        part({
            pads: [],
            tracks: [{ x1: -10, y1: 1, x2: 10, y2: 2, width: 6, layerId: 33 }],
            arcs: [
                {
                    x: 1,
                    y: 2,
                    radius: 30,
                    startAngle: 0,
                    endAngle: 270,
                    width: 6,
                    layerId: 33
                }
            ],
            fills: [{ x1: 10, y1: 10, x2: -10, y2: -10, layerId: 69 }],
            texts: [
                { x: 100, y: 50, text: '1 Ω', height: 40, layerId: 33 },
                { x: 0, y: 0, text: ' ', height: 40, layerId: 33 }
            ]
        })
    )
    const [track, arc, fill, text, ...others] = records

    assert.equal(others.length, 0)
    assert.deepEqual(
        [track, arc, fill, text].map(({ kind, parts }) => [kind, parts[0][0]]),
        [
            [4, 33],
            [1, 33],
            [6, 69],
            [5, 33]
        ]
    )
    assert.deepEqual(
        AltiumLibraryReader.mils(track.parts[0], 13, 5),
        [-10, 1, 10, 2, 6]
    )
    assert.deepEqual(AltiumLibraryReader.mils(arc.parts[0], 13, 3), [1, 2, 30])
    assert.deepEqual(
        AltiumLibraryReader.mils(fill.parts[0], 13, 4),
        [-10, -10, 10, 10]
    )
    assert.deepEqual(
        AltiumLibraryReader.mils(text.parts[0], 13, 3),
        [100, 50, 40]
    )
    assert.equal(text.parts[0].length, 226)
    assert.equal(AltiumLibraryReader.text(text.parts[1].subarray(1)), '1 ?')
    const [wide] = AltiumLibraryReader.blocks(
        streams.get('FAKE_FOOTPRINT/WideStrings')
    )
    assert.deepEqual(AltiumLibraryReader.fields(wide.bytes), {
        ENCODEDTEXT0: '49,32,937'
    })
})

test('keepouts of footprints are marked and state what they keep away', () => {
    const square = [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 50 }
    ]
    const objects = (fields) => ({
        tracks: [{ x1: 0, y1: 0, x2: 50, y2: 0, width: 6, ...fields }],
        arcs: [
            {
                x: 0,
                y: 0,
                radius: 30,
                startAngle: 0,
                endAngle: 90,
                width: 6,
                ...fields
            }
        ],
        fills: [{ x1: 0, y1: 0, x2: 50, y2: 50, ...fields }],
        regions: [{ points: square, ...fields }]
    })
    /**
     * Reads the flags and the stated targets of the objects of a footprint.
     * @param {object} fields Fields of every object.
     * @returns {[number, number, number][]}
     */
    const marks = (fields) => {
        const { records } = footprintOf(part(objects(fields)))
        const places = { 4: 45, 1: 56, 6: 46 }

        return records.map(({ kind, parts: [content] }) => [
            kind,
            content[2],
            kind in places
                ? content[places[kind]]
                : Number(
                      /KEEPOUTRESTRIC=(\d+)/u.exec(
                          AltiumLibraryReader.text(content)
                      )?.[1] ?? 0
                  )
        ])
    }

    assert.deepEqual(marks({ layerId: 1 }), [
        [4, 0, 0],
        [1, 0, 0],
        [6, 0, 0],
        [11, 0, 0]
    ])
    assert.deepEqual(marks({ layerId: 1, isKeepout: true }), [
        [4, 2, 0x1f],
        [1, 2, 0x1f],
        [6, 2, 0x1f],
        [11, 2, 0x1f]
    ])
    assert.deepEqual(
        marks({ layerId: 56, isKeepout: true, keepoutRestrictions: 0x02 }),
        [
            [4, 2, 0x02],
            [1, 2, 0x02],
            [6, 2, 0x02],
            [11, 2, 0x02]
        ]
    )
    // Targets stand for the number. A missing one is kept away.
    assert.deepEqual(
        marks({
            layerId: 1,
            isKeepout: true,
            keepoutTargets: { pads: false, tracks: true }
        }).map(([, , stated]) => stated),
        [0x07, 0x07, 0x07, 0x07]
    )
})

test('texts start left below the point that their place states', () => {
    const corner = (fields) => {
        const { records } = footprintOf(
            part({
                texts: [{ x: 0, y: 0, text: 'ABCD', height: 40, ...fields }]
            })
        )
        return AltiumLibraryReader.mils(records[0].parts[0], 13, 2)
    }
    const [left, bottom] = corner({ anchor: { x: 0.5, y: 0.5 } })

    assert.deepEqual(corner({}), [0, 0])
    assert.ok(left < -40 && left > -120)
    assert.equal(bottom, -20)
    // A quarter turn takes the way to the left down, and the way down right.
    const turned = corner({ anchor: { x: 0.5, y: 0.5 }, rotation: 90 })
    assert.ok(Math.abs(turned[0] - 20) < 0.001)
    assert.ok(Math.abs(turned[1] - left) < 0.001)
    // A place for another text takes the room of that text.
    assert.deepEqual(
        corner({
            text: '.Comment',
            shownText: 'ABCD',
            anchor: { x: 0.5, y: 0.5 }
        }),
        [left, bottom]
    )
})

test('texts are as wide as the letters that Altium draws', () => {
    // Sixths of the height between the first and the last line of the letters,
    // as the Gerber files of Altium Designer show them.
    const drawn = [
        ['8', 4],
        ['1', 2],
        ['BB', 10],
        ['11', 7],
        ['R12', 15],
        ['PIN 1', 25],
        ['A.', 7],
        ['.', 1],
        ['50 mil', 31],
        ['Output', 31],
        // Letters that are narrower or wider than others, between two of them
        // and at the end.
        ...[
            ['!', 2, 0],
            ['|', 3, 0],
            ["'", 4, 1],
            ['(', 5, 2],
            [':', 5, 1],
            ['>', 5, 3],
            [',', 6, 2],
            ['j', 6, 2],
            ['k', 6, 3],
            ['r', 6, 3],
            ['%', 7, 5],
            ['"', 8, 5],
            ['\u00b0', 9, 9],
            ['\u00b1', 8, 8],
            ['\u00b5', 4, 2]
        ].flatMap(([letter, advance, end]) => [
            ['H' + letter + 'H', 10 + advance],
            ['H' + letter, 6 + end]
        ]),
        ['', 0]
    ]
    for (const [text, sixths] of drawn) {
        for (const [x, isMirrored] of [
            [1, false],
            [0.5, false],
            [1, true]
        ]) {
            const { records } = footprintOf(
                part({
                    texts: [
                        {
                            x: 0,
                            y: 0,
                            text: '.Comment',
                            shownText: text,
                            height: 60,
                            strokeWidth: 9,
                            isMirrored,
                            anchor: { x, y: 0 }
                        }
                    ]
                })
            )
            const [left] = AltiumLibraryReader.mils(records[0].parts[0], 13, 2)
            const way = isMirrored ? 1 : -1
            assert.ok(Math.abs(left - way * x * sixths * 10) < 0.001, text)
        }
    }
})

test('texts keep their TrueType font and its style', () => {
    const written = (fields) => {
        const { records } = footprintOf(
            part({
                texts: [{ x: 0, y: 0, text: 'HH', height: 60, ...fields }]
            })
        )
        const bytes = records[0].parts[0]
        const [x, , height] = AltiumLibraryReader.mils(bytes, 13, 3)
        const name = new TextDecoder('utf-16le').decode(bytes.subarray(46, 110))
        return {
            x,
            height,
            style: [bytes[43], bytes[44], bytes[45]],
            name: name.slice(0, name.indexOf('\0'))
        }
    }
    const right = { anchor: { x: 1, y: 0 } }

    // The stroke font has neither a name nor a style.
    assert.deepEqual(
        written({ isBold: true, isItalic: true, strokeWidth: 9 }).style,
        [0, 0, 0]
    )
    const verdana = written({ fontName: 'Verdana', isItalic: true })
    assert.deepEqual([verdana.name, verdana.style], ['Verdana', [1, 0, 1]])
    // A name that is too long for its field still ends with a zero.
    assert.equal(written({ fontName: 'x'.repeat(40) }).name, 'x'.repeat(31))

    // Widths of the drawn letters in Altium Designer, in mil. The capital
    // letters are as high as the text states if it has a pen.
    for (const [style, width] of [
        [{}, 107.28],
        [{ isBold: true }, 108.26],
        [{ isItalic: true }, 120.06],
        [{ isBold: true, isItalic: true }, 120.65]
    ]) {
        const text = { fontName: 'Arial', strokeWidth: 9, ...style }
        const { x, height } = written({ ...text, ...right })
        assert.ok(Math.abs(height - 93.58) < 0.01)
        assert.ok(Math.abs(x + width) < 0.3, JSON.stringify([style, x]))
    }
})

test('inverted texts take the only kind of font that Altium inverts', () => {
    const written = (fields) => {
        const { records } = footprintOf(
            part({
                texts: [{ x: 0, y: 0, text: 'HH', height: 64, ...fields }]
            })
        )
        const bytes = records[0].parts[0]
        const [x, y, height] = AltiumLibraryReader.mils(bytes, 13, 3)
        return {
            place: [x, y].map(Math.round),
            height,
            isTrueType: bytes[43] === 1,
            isInverted: bytes[110] === 1,
            margin: AltiumLibraryReader.mils(bytes, 111, 1)[0],
            isSized: bytes[123] === 1,
            size: AltiumLibraryReader.mils(bytes, 124, 2),
            point: bytes[132]
        }
    }
    const inverted = { isInverted: true, margin: 20 }
    const frame = { width: 400, height: 200 }

    const plain = written({ margin: 20, frame })
    assert.equal(plain.isTrueType, false)
    assert.equal(plain.isInverted, false)
    assert.deepEqual([plain.margin, plain.isSized], [0, false])

    const around = written(inverted)
    assert.equal(around.isTrueType, true)
    assert.equal(around.isInverted, true)
    assert.equal(around.isSized, false)
    assert.deepEqual(
        [around.place, around.height, around.margin],
        [[0, 0], 64, 20]
    )
    // Capital letters of a pen are as high as the text, those of Arial are not.
    const pen = written({ isInverted: true, strokeWidth: 10 })
    assert.ok(Math.abs(pen.height - 99.8) < 0.1)
    assert.ok(Math.abs(pen.margin - (64 / 9 + 5)) < 0.001)
    // Two letters of 0.722 with a font size of 57.3 and capitals of 41. The
    // room of 0.16 beside them does not count.
    const middle = { x: 0.5, y: 0.5 }
    assert.deepEqual(written({ ...inverted, anchor: middle }).place, [-37, -21])
    assert.deepEqual(
        written({ ...inverted, anchor: middle, isMirrored: true }).place,
        [37, -21]
    )

    // A frame lies with its corner at the place, and tells where its text is.
    const points = [0, 0.5, 1].flatMap((x) =>
        [1, 0.5, 0].map((y) =>
            written({ ...inverted, frame, anchor: { x, y } })
        )
    )
    assert.deepEqual(
        points.map(({ point }) => point),
        [1, 2, 3, 4, 5, 6, 7, 8, 9]
    )
    assert.ok(points.every(({ isSized }) => isSized))
    assert.deepEqual(points[4].size, [400, 200])
    assert.deepEqual(points[4].place, [-200, -100])
    assert.deepEqual(points[6].place, [-400, -200])
    assert.deepEqual(
        written({
            ...inverted,
            frame,
            anchor: { x: 1, y: 1 },
            rotation: 90,
            isMirrored: true
        }).place,
        [200, 400]
    )
})

test('footprints embed STEP files with their checksum and a body', () => {
    const { records, streams } = footprintOf(
        part(
            { pads: [{ number: '1', x: 0, y: 0, width: 20, height: 20 }] },
            {
                models: [
                    {
                        name: 'made/body.step',
                        format: 'step',
                        text: STEP_TEXT,
                        transform: {
                            offsetMil: { x: 1, y: 2, z: 3 },
                            rotationDeg: { x: 0, y: 0, z: 90 }
                        }
                    },
                    { name: 'body.wrl', format: 'wrl', text: '#VRML V2.0 utf8' }
                ]
            }
        )
    )
    const bytes = new TextEncoder().encode(STEP_TEXT)
    const checksum = bytes.reduce(
        (sum, value, index) => sum + value * Math.max(index, 1),
        0
    )
    const [entry, ...others] = AltiumLibraryReader.blocks(
        streams.get('Library/Models/Data')
    )
    // This record has no bar in front of its first field.
    const model = AltiumLibraryReader.fields(entry.bytes)
    const body = AltiumLibraryReader.text(records[0].parts[0])

    assert.equal(others.length, 0)
    assert.equal(streams.has('Library/Models/1'), false)
    assert.deepEqual(
        [...unzlibSync(streams.get('Library/Models/0'))],
        [...bytes]
    )
    assert.equal(model.EMBED, 'TRUE')
    assert.equal(model.NAME, 'body.step')
    assert.equal(model.CHECKSUM, String(checksum))
    assert.equal(model.ROTZ, '90.000')
    assert.equal(model.DZ, '30000')
    assert.equal(records[0].kind, 12)
    assert.ok(body.includes('MODELID=' + model.ID))
    assert.ok(body.includes('MODEL.CHECKSUM=' + checksum))
    assert.ok(body.includes('MODEL.2D.X=1mil'))
    assert.ok(body.includes('MODEL.3D.DZ=3mil'))
})

test('a file that several bodies show is embedded once', () => {
    const model = (x, name = 'pin.step') => ({
        name,
        format: 'step',
        text: STEP_TEXT,
        transform: { offsetMil: { x, y: 0, z: 0 } }
    })
    const { records, streams } = footprintOf(
        part({}, { models: [model(0), model(100), model(200, 'other.step')] })
    )
    const files = AltiumLibraryReader.blocks(
        streams.get('Library/Models/Data')
    ).map(({ bytes }) => AltiumLibraryReader.fields(bytes))
    const bodies = records.map(({ parts }) => {
        const text = AltiumLibraryReader.text(parts[0])
        return [
            /MODELID=([^|]*)/u.exec(text)[1],
            /MODEL\.2D\.X=([^|]*)/u.exec(text)[1]
        ]
    })

    assert.deepEqual(
        files.map(({ NAME }) => NAME),
        ['pin.step', 'other.step']
    )
    assert.equal(streams.has('Library/Models/1'), true)
    assert.equal(streams.has('Library/Models/2'), false)
    assert.deepEqual(bodies, [
        [files[0].ID, '0mil'],
        [files[0].ID, '100mil'],
        [files[1].ID, '200mil']
    ])
})

test('generated models stand up and turn back with their part', () => {
    const { streams } = footprintOf(
        part(
            { component: { rotation: 270 } },
            {
                models: [
                    {
                        name: 'made.step',
                        format: 'step',
                        text: STEP_TEXT,
                        generated: true
                    }
                ]
            }
        )
    )
    const [entry] = AltiumLibraryReader.blocks(
        streams.get('Library/Models/Data')
    )
    const { ROTX, ROTY, ROTZ } = AltiumLibraryReader.fields(entry.bytes)
    assert.deepEqual([ROTX, ROTY, ROTZ], ['90.000', '0.000', '90.000'])
})

test('the toolkit reads exported footprint libraries', () => {
    const { streams } = footprintOf(
        part({
            pads: [
                {
                    number: '1',
                    x: -25,
                    y: 0,
                    width: 20,
                    height: 30,
                    layerId: 1
                },
                { number: '2', x: 25, y: 0, width: 20, height: 30, layerId: 1 }
            ],
            tracks: [{ x1: -40, y1: -20, x2: 40, y2: -20, layerId: 33 }]
        })
    )
    const { pcbLibrary } = PcbLibModelParser.parse(
        'made.PcbLib',
        PcbLibStreamExtractor.extractFromStreams(streams)
    )
    const [footprint] = pcbLibrary.footprints

    assert.equal(pcbLibrary.footprints.length, 1)
    assert.equal(footprint.name, 'FAKE_FOOTPRINT')
    assert.equal(footprint.pads.length, 2)
    assert.equal(footprint.tracks.length, 1)
})
