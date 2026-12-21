// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { zlibSync } from 'fflate'

import { SchematicNativeStreamTestFactory } from './SchematicNativeStreamTestFactory.mjs'
import { ScatteredOleTestFactory } from './ScatteredOleTestFactory.mjs'

const GRID = 10
const NAMES = Object.freeze([
    'LANE_A',
    'LANE_B',
    'CLOCK',
    'VDD',
    'GND',
    'D[0..3]'
])
const FONTS = Object.freeze(['Times New Roman', 'Fake "Sans"', 'Arial'])

// Flags of a pin: its direction, whether its name and its number show, and
// the bit that every electrical pin has set. The last one names none of it.
const PIN_FLAGS = Object.freeze([
    32, 33, 34, 35, 40, 42, 48, 49, 50, 51, 56, 57, 58, 58, 58, 59, 4
])

/**
 * Builds repeatable random fake schematics. Together they hold every type of
 * record that the parser reads, in odd company: parts with several parts and
 * display modes, objects without an owner or under a wrong one, missing and
 * upper-case fields, hidden texts, and lines that touch in every way.
 */
export class SchematicRandomSheetTestFactory {
    #state

    /**
     * Starts one series of sheets.
     * @param {number} seed Start value of the random numbers.
     */
    constructor(seed) {
        this.#state = seed
    }

    /**
     * Builds the records of one sheet in file order.
     * @returns {string[]}
     */
    records() {
        const records = this.#chance(92) ? [this.#sheetRecord()] : []

        for (let part = this.#next(5); part > 0; part -= 1) {
            this.#addPart(records)
        }
        for (let count = 6 + this.#next(30); count > 0; count -= 1) {
            records.push(this.#freeRecord())
        }
        for (let group = this.#next(4); group > 0; group -= 1) {
            this.#addGroup(records)
        }
        for (let wire = this.#next(4); wire > 0; wire -= 1) {
            this.#addNet(records)
        }

        return records.map((record) =>
            this.#chance(8) ? this.#upperCaseNames(record) : record
        )
    }

    /**
     * Writes records as the text form of a schematic.
     * @param {string[]} records Record texts.
     * @returns {ArrayBuffer}
     */
    static text(records) {
        return new TextEncoder().encode(
            [
                '|HEADER=Schematic Document|Weight=1|MinorVersion=2',
                ...records,
                ''
            ].join('\r\n')
        ).buffer
    }

    /**
     * Writes records as the framed streams of a compound schematic, some of
     * them in a second stream, beside frames and streams of other content.
     * @param {string[]} records Record texts.
     * @param {{ scattered?: boolean }} [options] Whether the sectors of the streams lie out of order.
     * @returns {ArrayBuffer}
     */
    static compound(records, { scattered = false } = {}) {
        const middle = Math.ceil(records.length * 0.8)
        const other = { frameType: 1, bytes: Uint8Array.of(7, 1, 2, 3) }
        const streams = [
            [
                'FileHeader',
                [
                    SchematicNativeStreamTestFactory.streamHeader,
                    ...records.slice(0, middle),
                    other
                ]
            ],
            ['Additional', records.slice(middle)]
        ]

        if (!scattered) {
            return SchematicNativeStreamTestFactory.document({
                ...Object.fromEntries(streams),
                'fake.png': ['no picture'],
                'EmbeddedFiles/notes.txt': ['A fake note beside the sheet.']
            })
        }

        return ScatteredOleTestFactory.write([
            ...streams.map(([name, frames]) => [
                name,
                SchematicRandomSheetTestFactory.frames(frames)
            ]),
            ['Preview', SchematicRandomSheetTestFactory.#preview()],
            ['Storage', SchematicRandomSheetTestFactory.#storage()]
        ])
    }

    /**
     * Builds the preview stream of a schematic with a picture of two dots.
     * @returns {Uint8Array}
     */
    static #preview() {
        const pixels = zlibSync(new Uint8Array(8).fill(0x80))
        const hex = Array.from(pixels, (byte) =>
            byte.toString(16).padStart(2, '0')
        ).join('')

        return new TextEncoder().encode(
            '[Preview]\r\nLargeImageWidth=2\r\nLargeImageHeight=1\r\n' +
                'LargeImageOriginalSize=8\r\nLargeImage=' +
                hex +
                '\r\n'
        )
    }

    /**
     * Builds the stream that packs the pictures of a schematic: the name, the
     * length and the compressed bytes of one picture.
     * @returns {Uint8Array}
     */
    static #storage() {
        const picture = zlibSync(
            Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2)
        )
        const name = new TextEncoder().encode('|HEADER=Pictures|fake.png')

        return Uint8Array.of(...name, picture.length, 0, 0, 0, ...picture)
    }

    /**
     * Encodes frames into one native stream.
     * @param {(string | { frameType: number, bytes: Uint8Array })[]} frames Record texts or raw frames.
     * @returns {Uint8Array}
     */
    static frames(frames) {
        return Uint8Array.from(
            frames.flatMap((frame) => {
                const isRecord = typeof frame === 'string'
                const payload = isRecord
                    ? [...new TextEncoder().encode(frame), 0]
                    : [...frame.bytes]

                return [
                    payload.length & 0xff,
                    payload.length >> 8,
                    0,
                    isRecord ? 0 : frame.frameType,
                    ...payload
                ]
            })
        )
    }

    /**
     * Returns the next random integer.
     * @param {number} limit Exclusive upper limit.
     * @returns {number}
     */
    #next(limit) {
        this.#state = (Math.imul(this.#state, 1_103_515_245) + 12_345) >>> 0

        return (this.#state >>> 12) % limit
    }

    /**
     * Decides by chance.
     * @param {number} percent Chance of a yes.
     * @returns {boolean}
     */
    #chance(percent) {
        return this.#next(100) < percent
    }

    /**
     * Picks one entry of a list.
     * @template T
     * @param {readonly T[]} list Choices.
     * @returns {T}
     */
    #pick(list) {
        return list[this.#next(list.length)]
    }

    /**
     * Returns a coordinate, mostly on the grid of the sheet.
     * @returns {number}
     */
    #coordinate() {
        return this.#next(40) * GRID + (this.#chance(10) ? this.#next(9) : 0)
    }

    /**
     * Writes the names of all fields in capital letters.
     * @param {string} record Record text.
     * @returns {string}
     */
    #upperCaseNames(record) {
        return record.replace(/\|([^=|]+)=/gu, (match) => match.toUpperCase())
    }

    /**
     * Writes a point, now and then with the decimals of its numbers in
     * fields of their own.
     * @param {string} name Field name of the point.
     * @returns {string}
     */
    #point(name) {
        const axis = (letter) =>
            '|' +
            name +
            '.' +
            letter +
            '=' +
            this.#coordinate() +
            (this.#chance(12)
                ? '|' + name + '.' + letter + '_Frac=' + this.#next(100_000)
                : '')

        return axis('X') + axis('Y')
    }

    /**
     * Writes two corners.
     * @returns {string}
     */
    #corners() {
        return this.#point('Location') + this.#point('Corner')
    }

    /**
     * Writes two corners and the four points of the rectangle between them.
     * @returns {string}
     */
    #listedRectangle() {
        const [x1, y1, x2, y2] = Array.from({ length: 4 }, () =>
            this.#coordinate()
        )

        return [
            '|Location.X=' + x1,
            '|Location.Y=' + y1,
            '|Corner.X=' + x2,
            '|Corner.Y=' + y2,
            '|LocationCount=4|X1=' + x1 + '|Y1=' + y1,
            '|X2=' + x2 + '|Y2=' + y1 + '|X3=' + x2 + '|Y3=' + y2,
            '|X4=' + x1 + '|Y4=' + y2
        ].join('')
    }

    /**
     * Writes a chain of points of which most run along one axis.
     * @param {number} count Number of points.
     * @returns {string}
     */
    #points(count) {
        let text = '|LocationCount=' + count
        let x = this.#coordinate()
        let y = this.#coordinate()

        for (let index = 1; index <= count; index += 1) {
            text += '|X' + index + '=' + x + '|Y' + index + '=' + y
            if (this.#chance(12)) x = this.#coordinate()
            if (this.#chance(50)) x = this.#coordinate()
            else y = this.#coordinate()
        }

        return text
    }

    /**
     * Writes the color, the line and the filling of an object.
     * @returns {string}
     */
    #style() {
        return (
            '|LineWidth=' +
            this.#next(3) +
            '|LineStyle=' +
            this.#next(3) +
            '|Color=' +
            this.#next(0xffffff) +
            '|AreaColor=' +
            this.#next(0xffffff) +
            (this.#chance(50) ? '|IsSolid=T' : '') +
            (this.#chance(20) ? '|Transparent=T' : '')
        )
    }

    /**
     * Writes a text with its place and its font.
     * @param {string} text Shown text.
     * @returns {string}
     */
    #label(text) {
        return (
            this.#point('Location') +
            '|Orientation=' +
            this.#next(4) +
            '|Justification=' +
            this.#next(9) +
            '|Color=' +
            this.#next(0xffffff) +
            '|FontID=' +
            this.#next(5) +
            (this.#chance(15) ? '|IsHidden=T' : '') +
            (this.#chance(15) ? '|IsMirrored=T' : '') +
            '|Text=' +
            text
        )
    }

    /**
     * Writes the record of the sheet.
     * @returns {string}
     */
    #sheetRecord() {
        const fonts = Array.from(
            { length: 1 + this.#next(4) },
            (_, index) =>
                '|Size' +
                (index + 1) +
                '=' +
                (8 + this.#next(8)) +
                '|FontName' +
                (index + 1) +
                '=' +
                this.#pick(FONTS) +
                (this.#chance(30) ? '|Bold' + (index + 1) + '=T' : '')
        )

        return (
            '|RECORD=31|FontIdCount=' +
            fonts.length +
            fonts.join('') +
            '|BorderOn=' +
            this.#pick(['T', 'F']) +
            '|TitleBlockOn=' +
            this.#pick(['T', 'F']) +
            (this.#chance(50) ? '|SheetStyle=' + this.#next(12) : '') +
            (this.#chance(60)
                ? '|UseCustomSheet=T|CustomX=' +
                  (300 + this.#next(900)) +
                  '|CustomY=' +
                  (200 + this.#next(700)) +
                  '|CustomXZones=' +
                  this.#next(9) +
                  '|CustomYZones=' +
                  this.#next(6)
                : '') +
            '|VisibleGridSize=10|SnapGridSize=5'
        )
    }

    /**
     * Adds a part with its pins, its texts, its drawing and its models.
     * @param {string[]} records Records so far.
     * @returns {void}
     */
    #addPart(records) {
        const owner = this.#chance(88) ? records.length : this.#next(20)
        const label = this.#pick(['U', 'R', 'C']) + (1 + this.#next(30))
        const parts = 1 + this.#next(4)
        const modes = 1 + this.#next(3)
        const x = this.#coordinate()
        const y = this.#coordinate()
        const owned = (type) =>
            '|RECORD=' +
            type +
            '|OwnerIndex=' +
            owner +
            (this.#chance(85)
                ? '|OwnerPartId=' + this.#pick([-1, 1, 1 + this.#next(parts)])
                : '') +
            (modes > 1 && this.#chance(60)
                ? '|OwnerPartDisplayMode=' + this.#next(modes)
                : '') +
            (this.#chance(40) ? '|IndexInSheet=' + this.#next(60) : '')

        records.push(
            '|RECORD=1|LibReference=BOX_' +
                this.#next(6) +
                '|PartCount=' +
                (parts + 1) +
                '|DisplayModeCount=' +
                modes +
                (this.#chance(80)
                    ? '|CurrentPartId=' + (1 + this.#next(parts))
                    : '') +
                (this.#chance(40) ? '|DisplayMode=' + this.#next(modes) : '') +
                '|OwnerPartId=-1|Location.X=' +
                x +
                '|Location.Y=' +
                y +
                (this.#chance(90) ? '|UniqueID=PART' + records.length : '')
        )
        for (let pin = 1 + this.#next(6); pin > 0; pin -= 1) {
            records.push(
                owned(2) +
                    '|Designator=' +
                    pin +
                    '|Name=' +
                    this.#pick(NAMES) +
                    '|PinLength=' +
                    this.#pick([10, 20, 30]) +
                    '|PinConglomerate=' +
                    this.#pick(PIN_FLAGS) +
                    '|Electrical=' +
                    this.#next(8) +
                    '|Location.X=' +
                    (x + this.#next(5) * GRID) +
                    '|Location.Y=' +
                    (y + this.#next(5) * GRID)
            )
        }
        for (let shape = this.#next(5); shape > 0; shape -= 1) {
            records.push(
                owned(this.#pick([4, 6, 13, 14])).concat(this.#shape())
            )
        }
        records.push(
            owned(34) + this.#label(label) + '|Name=Designator',
            owned(41) + this.#label('=Rating') + '|Name=Comment',
            owned(41) + this.#label('4k7 fake') + '|Name=Value',
            owned(41) + this.#label('5 %') + '|Name=Rating'
        )
        if (this.#chance(60)) {
            const list = records.length

            records.push(
                '|RECORD=44|OwnerIndex=' + owner,
                '|RECORD=45|OwnerIndex=' +
                    list +
                    '|ModelName=SHAPE_' +
                    label +
                    '|ModelType=PCBLIB|IsCurrent=T|DatafileCount=1' +
                    '|ModelDatafileEntity0=FakeShapes|ModelDatafileKind0=PCBLib',
                '|RECORD=46|OwnerIndex=' + (list + 1),
                '|RECORD=47|OwnerIndex=' +
                    (list + 2) +
                    '|DesIntf=1|DesImpCount=1|DesImp0=1',
                '|RECORD=48|OwnerIndex=' + (list + 1)
            )
        }
    }

    /**
     * Adds a wire with what can lie on it: names, a power object, a junction,
     * a port, the only pin of a part and an entry of a sheet symbol.
     * @param {string[]} records Records so far.
     * @returns {void}
     */
    #addNet(records) {
        const x = this.#coordinate()
        const y = this.#coordinate()
        const name = this.#pick(NAMES)
        const at = (dx, dy = 0) =>
            '|Location.X=' + (x + dx) + '|Location.Y=' + (y + dy)
        const first = records.length

        records.push(
            '|RECORD=27|LineWidth=1|LocationCount=2|X1=' +
                x +
                '|Y1=' +
                y +
                '|X2=' +
                (x + 80) +
                '|Y2=' +
                y
        )
        if (this.#chance(60)) {
            records.push(
                '|RECORD=1|LibReference=ONE|PartCount=2|CurrentPartId=1' +
                    '|OwnerPartId=-1' +
                    at(100),
                '|RECORD=2|OwnerPartId=1|OwnerIndex=' +
                    (first + 1) +
                    '|Designator=1|PinLength=20|PinConglomerate=58|Name=' +
                    name +
                    at(100)
            )
        }
        if (this.#chance(60)) {
            records.push(
                '|RECORD=15|XSize=90|YSize=60' + at(80, 20),
                '|RECORD=16|Side=0|DistanceFromTop=2|OwnerIndex=' +
                    (records.length + (this.#chance(50) ? 0 : -1)) +
                    '|Name=' +
                    name
            )
        }

        for (const record of [
            '|RECORD=25|Text=' + name + at(20),
            '|RECORD=25|Text=' + this.#pick(NAMES) + at(40),
            '|RECORD=17|Style=4|ShowNetName=T|Text=' + name + at(0),
            '|RECORD=18|Style=3|Width=60|Height=10|Name=' + name + at(0),
            '|RECORD=29|Color=128' + at(60),
            '|RECORD=27|LocationCount=2|X1=' +
                (x + 60) +
                '|Y1=' +
                y +
                '|X2=' +
                (x + 60) +
                '|Y2=' +
                (y + 50),
            // A directive without its second coordinate has no place.
            '|RECORD=43|Name=DIFFPAIR|Location.X=' + x
        ]) {
            if (this.#chance(45)) records.push(record)
        }
    }

    /**
     * Writes the fields of a shape that several record types can read.
     * @returns {string}
     */
    #shape() {
        return (
            this.#corners() +
            this.#points(2 + this.#next(3)) +
            this.#style() +
            '|Text=mark|FontID=1'
        )
    }

    /**
     * Writes one record that has no owner.
     * @returns {string}
     */
    #freeRecord() {
        const index = this.#chance(50) ? '|IndexInSheet=' + this.#next(80) : ''
        const name = this.#pick(NAMES)
        const round =
            this.#point('Location') +
            '|Radius=' +
            (5 + this.#next(40)) +
            '|SecondaryRadius=' +
            (5 + this.#next(20)) +
            '|StartAngle=' +
            this.#next(360) +
            '|EndAngle=' +
            this.#next(400) +
            this.#style()
        const area = this.#corners() + this.#style()

        return this.#pick([
            () => '|RECORD=3|Symbol=' + this.#next(20) + '|Size=18' + round,
            () => '|RECORD=4' + this.#label('Fake note ' + this.#next(9)),
            () => '|RECORD=4' + this.#label('Page 1') + '|Name=Title',
            () => '|RECORD=5' + this.#points(4) + this.#style(),
            () => '|RECORD=6' + this.#points(3) + this.#style(),
            () => '|RECORD=7' + this.#points(4) + this.#style(),
            () => '|RECORD=8' + round,
            () => '|RECORD=9' + round,
            () => '|RECORD=10|CornerXRadius=5|CornerYRadius=5' + area,
            () => '|RECORD=11' + round,
            () => '|RECORD=12' + round,
            () => '|RECORD=13' + area,
            () => '|RECORD=14' + area,
            () =>
                '|RECORD=17|Style=' +
                this.#next(11) +
                (this.#chance(30) ? '|IsCrossSheetConnector=T' : '') +
                '|ShowNetName=T' +
                this.#label(name),
            () =>
                '|RECORD=18|Width=60|Height=10|IOType=' +
                this.#next(4) +
                '|Style=' +
                this.#next(8) +
                '|Name=' +
                name +
                this.#point('Location') +
                this.#style(),
            () => '|RECORD=22|Symbol=0|IsActive=T' + this.#point('Location'),
            () => '|RECORD=25' + this.#label(name),
            () => '|RECORD=26' + this.#points(2) + this.#style(),
            () => '|RECORD=27' + this.#points(2) + this.#style(),
            () => '|RECORD=27' + this.#points(4) + this.#style(),
            () =>
                '|RECORD=28|Alignment=1|WordWrap=T|TextMargin=4|Text=a~1b' +
                area,
            () => '|RECORD=29|Color=128' + this.#point('Location'),
            () =>
                '|RECORD=30|FileName=fake.png|EmbedImage=' +
                this.#pick(['T', 'F']) +
                area,
            () => '|RECORD=37' + area,
            () =>
                '|RECORD=43|Name=' +
                this.#pick(['DIFFPAIR', 'PCB Rule']) +
                '|Orientation=1' +
                this.#point('Location'),
            () => '|RECORD=209|Text=callout' + area,
            () => '|RECORD=210|Name=PROBE' + this.#point('Location'),
            () => '|RECORD=211' + area,
            () => '|RECORD=218' + this.#points(2) + this.#style(),
            () => '|RECORD=225' + this.#points(4) + area,
            () =>
                '|RECORD=' +
                this.#pick([6, 7, 99, 225]) +
                this.#listedRectangle() +
                this.#style(),
            () =>
                '|RECORD=226|Text=open|URL=https://example.invalid/fake' +
                this.#label('open')
        ])().replace(/^(\|RECORD=\d+)/u, '$1' + index)
    }

    /**
     * Adds a record with records of its own: a sheet symbol, a harness
     * connector, a code symbol, a template or a rule.
     * @param {string[]} records Records so far.
     * @returns {void}
     */
    #addGroup(records) {
        const owner = '|OwnerIndex=' + records.length
        const box =
            this.#point('Location') + '|XSize=90|YSize=60' + this.#style()
        const name = this.#pick(NAMES)

        records.push(
            ...this.#pick([
                () => [
                    '|RECORD=15|UniqueID=SHEET' +
                        records.length +
                        '|IndexInSheet=' +
                        records.length +
                        this.#pick(['', '|Name=REPEAT(CH, 1, 2)']) +
                        box,
                    '|RECORD=16|Side=1|DistanceFromTop=2|IOType=2' +
                        '|HarnessType=FAKE' +
                        owner +
                        '|Name=' +
                        name,
                    '|RECORD=32' +
                        owner +
                        this.#label(this.#pick(['Stage', 'REPEAT(CH,1,2)'])),
                    '|RECORD=33' + owner + this.#label('Stage.SchDoc')
                ],
                () => [
                    '|RECORD=215|PrimaryConnectionPosition=20' + box,
                    '|RECORD=216|Side=0|DistanceFromTop=1' +
                        owner +
                        '|Name=' +
                        name,
                    '|RECORD=217' + owner + this.#label('FAKE_GROUP')
                ],
                () => [
                    '|RECORD=220' + box,
                    '|RECORD=221|Side=0|DataType=logic|DataIdentifier=BUS' +
                        owner +
                        '|Name=' +
                        name,
                    '|RECORD=222' + owner + this.#label('Fake block'),
                    '|RECORD=223' + owner + this.#label('Fake source')
                ],
                () => [
                    '|RECORD=39|Name=Fake frame|FileName=fake.SchDot',
                    '|RECORD=13' + owner + this.#corners() + this.#style(),
                    '|RECORD=4' + owner + this.#label('=Title')
                ],
                () => [
                    '|RECORD=43|Name=FAKE_RULE' + this.#point('Location'),
                    '|RECORD=41' +
                        owner +
                        this.#label('Fake class') +
                        '|Name=ClassName'
                ]
            ])()
        )
    }
}
