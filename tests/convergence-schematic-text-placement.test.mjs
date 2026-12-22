// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { AltiumSchematicTextPlacementNormalizer } from '../src/convergence/AltiumSchematicTextPlacementNormalizer.mjs'
import { SchematicSvgRenderer } from '../src/convergence/SchematicSvgRenderer.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Records = SchematicOwnedRecordTestFactory
const FREE_TEXT = '4'
const NET_LABEL = '25'
const DESIGNATOR = '34'
const PARAMETER = '41'
// The part of a text that lies on its stored point, by the stored
// justification from 0 to 8: for a text as stored, and for a text that is
// turned by 180 degrees and drawn upright.
const CELLS = [
    { stored: ['start', undefined], halfTurned: ['end', 'top'] },
    { stored: ['middle', undefined], halfTurned: ['middle', 'top'] },
    { stored: ['end', undefined], halfTurned: ['start', 'top'] },
    { stored: ['start', 'middle'], halfTurned: ['end', 'middle'] },
    { stored: ['middle', 'middle'], halfTurned: ['middle', 'middle'] },
    { stored: ['end', 'middle'], halfTurned: ['start', 'middle'] },
    { stored: ['start', 'top'], halfTurned: ['end', undefined] },
    { stored: ['middle', 'top'], halfTurned: ['middle', undefined] },
    { stored: ['end', 'top'], halfTurned: ['start', undefined] }
]

/**
 * Builds one fake text record.
 * @param {string} recordType Native record type.
 * @param {string} text Shown text.
 * @param {number} x Stored x.
 * @param {number} y Stored y.
 * @param {string} [fields] Further fields.
 * @returns {string}
 */
function textRecord(recordType, text, x, y, fields = '') {
    return (
        '|RECORD=' +
        recordType +
        '|OwnerPartId=-1|Color=8388608|FontID=1|Location.X=' +
        x +
        '|Location.Y=' +
        y +
        '|Text=' +
        text +
        fields
    )
}

/**
 * Builds the records of one fake part with a body of 60 by 40 units and
 * three pins of 10 units, two on its left and one on its right side.
 * @param {number} objectNumber Native object number of the part record.
 * @param {number} x Left edge of the body.
 * @param {number} y Bottom edge of the body.
 * @returns {string[]}
 */
function part(objectNumber, x, y) {
    const owned = '|OwnerIndex=' + objectNumber + '|OwnerPartId=1'
    const pin = (conglomerate, pinX, pinY, number) =>
        '|RECORD=2' +
        owned +
        '|PinConglomerate=' +
        conglomerate +
        '|PinLength=10|Location.X=' +
        pinX +
        '|Location.Y=' +
        pinY +
        '|Name=P' +
        number +
        '|Designator=' +
        number

    return [
        '|RECORD=1|LibReference=BOX|PartCount=2|DisplayModeCount=1' +
            '|OwnerPartId=-1|CurrentPartId=1|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|UniqueID=BOX' +
            objectNumber,
        '|RECORD=14' +
            owned +
            '|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|Corner.X=' +
            (x + 60) +
            '|Corner.Y=' +
            (y + 40) +
            '|Color=128|AreaColor=11599871|IsSolid=T',
        pin(58, x, y + 30, 10),
        pin(58, x, y + 10, 11),
        pin(56, x + 60, y + 20, 12)
    ]
}

/**
 * Builds one fake wire record.
 * @param {number} x1 Start x.
 * @param {number} x2 End x.
 * @param {number} y Height.
 * @returns {string}
 */
function wire(x1, x2, y) {
    return (
        '|RECORD=27|OwnerPartId=-1|LineWidth=1|Color=8388608|LocationCount=2' +
        '|X1=' +
        x1 +
        '|Y1=' +
        y +
        '|X2=' +
        x2 +
        '|Y2=' +
        y
    )
}

/**
 * Reads the placement of every text of one native schematic model.
 * @param {Record<string, any>} schematic Native schematic model.
 * @returns {Record<string, [number, number, string, string | undefined]>} Point and anchors by text.
 */
function placements(schematic) {
    return Object.fromEntries(
        schematic.texts.map((text) => [
            text.text,
            [text.x, text.y, text.anchor, text.verticalAnchor]
        ])
    )
}

/**
 * Lists the drawn texts of one rendered schematic.
 * @param {string} markup SVG markup.
 * @returns {string[]} Opening tag and content of every text.
 */
function drawnTexts(markup) {
    return (markup.match(/<text class="schematic-label".*?<\/text>/gu) || [])
        .map((text) => text.replace(/ data-[a-z-]+="[^"]*"/gu, ''))
        .sort()
}

/**
 * Verifies a net label keeps its stored point and reads to the right of it,
 * even when it starts at a pin number or stands in front of a designator,
 * and that its net lists the same row.
 */
test('canonical parser keeps net labels where their record stores them', () => {
    const schematic = Records.schematic(
        Records.document([
            ...part(1, 60, 200),
            textRecord(DESIGNATOR, 'BOX1', 60, 250, '|OwnerIndex=1'),
            wire(130, 180, 220),
            textRecord(NET_LABEL, 'AT_PIN', 130, 220),
            ...part(9, 240, 80),
            textRecord(
                DESIGNATOR,
                'BOX2',
                240,
                130,
                '|OwnerIndex=9|Name=Designator'
            ),
            wire(180, 220, 130),
            textRecord(NET_LABEL, 'BEFORE_BOX', 180, 130)
        ])
    )
    const labels = placements(schematic)

    assert.deepEqual(labels.AT_PIN, [130, 220, 'start', undefined])
    assert.deepEqual(labels.BEFORE_BOX, [180, 130, 'start', undefined])
    assert.deepEqual(
        schematic.nets
            .flatMap((net) => net.labels)
            .map((label) => [label.text, schematic.texts.includes(label)])
            .sort(),
        [
            ['AT_PIN', true],
            ['BEFORE_BOX', true]
        ]
    )
})

/**
 * Verifies a designator is neither moved off the body it stands on nor
 * turned to the side of the body.
 */
test('canonical parser keeps designators where their record stores them', () => {
    const name = '|Name=Designator'
    const labels = placements(
        Records.schematic(
            Records.document([
                ...part(1, 60, 200),
                textRecord(
                    DESIGNATOR,
                    'ABOVE',
                    80,
                    241,
                    '|OwnerIndex=1' + name
                ),
                ...part(7, 60, 100),
                textRecord(DESIGNATOR, 'LEFT', 58, 118, '|OwnerIndex=7' + name),
                ...part(13, 240, 100),
                textRecord(
                    DESIGNATOR,
                    'RIGHT',
                    304,
                    118,
                    '|OwnerIndex=13|Justification=2' + name
                )
            ])
        )
    )

    assert.deepEqual(labels.ABOVE, [80, 241, 'start', undefined])
    assert.deepEqual(labels.LEFT, [58, 118, 'start', undefined])
    assert.deepEqual(labels.RIGHT, [304, 118, 'end', undefined])
})

/**
 * Verifies which part of a text lies on its stored point in all four
 * orientations, and that the mirror flag of a record changes nothing.
 */
test('canonical parser anchors texts by their justification and orientation', () => {
    for (const recordType of [FREE_TEXT, NET_LABEL, DESIGNATOR, PARAMETER]) {
        for (const orientation of [0, 1, 2, 3]) {
            for (const [justification, cell] of CELLS.entries()) {
                const rows = ['', '|IsMirrored=T'].map((mirrored) => {
                    const fields =
                        '|Name=LABEL|Orientation=' +
                        orientation +
                        '|Justification=' +
                        justification +
                        mirrored

                    return Records.schematic(
                        Records.document([
                            ...part(1, 60, 200),
                            textRecord(
                                recordType,
                                'CASE',
                                200,
                                150,
                                recordType === DESIGNATOR ||
                                    recordType === PARAMETER
                                    ? '|OwnerIndex=1' + fields
                                    : fields
                            )
                        ])
                    ).texts.find((text) => text.text === 'CASE')
                })
                const label =
                    'record ' +
                    recordType +
                    ', orientation ' +
                    orientation +
                    ', justification ' +
                    justification

                for (const row of rows) {
                    assert.deepEqual(
                        [row.x, row.y, row.anchor, row.verticalAnchor],
                        [
                            200,
                            150,
                            ...(orientation === 2
                                ? cell.halfTurned
                                : cell.stored)
                        ],
                        label
                    )
                }
                if (recordType !== FREE_TEXT || orientation === 2) {
                    assert.equal(rows[1].isMirrored, undefined, label)
                    assert.equal(rows[1].rotation, rows[0].rotation, label)
                }
            }
        }
    }
})

/**
 * Verifies the rows of a sheet name the part of a text that lies on its
 * stored point. Readers of rows center a text that states no height.
 */
test('rows of texts state the height of their justification', () => {
    const alignments = [
        ['bottom_left', 'top_right'],
        ['bottom_center', 'top_center'],
        ['bottom_right', 'top_left'],
        ['left', 'right'],
        ['center', 'center'],
        ['right', 'left'],
        ['top_left', 'bottom_right'],
        ['top_center', 'bottom_center'],
        ['top_right', 'bottom_left']
    ]
    const rows = Records.parse(
        Records.document(
            alignments.flatMap((_, justification) =>
                [0, 2].map((orientation) =>
                    textRecord(
                        FREE_TEXT,
                        'T' + justification + orientation,
                        200,
                        10 * justification,
                        '|Orientation=' +
                            orientation +
                            '|Justification=' +
                            justification
                    )
                )
            )
        )
    ).model.filter((row) => row.type === 'schematic_text')

    assert.deepEqual(
        alignments.map((_, justification) =>
            [0, 2].map(
                (orientation) =>
                    rows.find(
                        ({ text }) => text === 'T' + justification + orientation
                    )?.anchor
            )
        ),
        alignments
    )
})

/**
 * Verifies a turned text reads upwards or downwards by its orientation
 * alone, starts at the height of its stored point in both cases, and stands
 * beside the point with the descent of its font.
 */
test('convergence renderer turns texts about their stored point', () => {
    const upwards = { fields: '|Orientation=1', turn: -90 }
    const downwards = { fields: '|Orientation=3', turn: 90 }
    const cases = [
        [DESIGNATOR, 'UPWARDS', 200, '|OwnerIndex=1', upwards, 198.06],
        [PARAMETER, 'DOWNWARDS', 240, '|OwnerIndex=1', downwards, 241.94],
        [NET_LABEL, 'ALONG', 280, '', downwards, 281.94]
    ]

    for (const mirrored of ['', '|IsMirrored=T']) {
        const markup = SchematicSvgRenderer.render({
            schematic: Records.schematic(
                Records.document([
                    ...part(1, 60, 200),
                    ...cases.map(([recordType, text, x, owner, { fields }]) =>
                        textRecord(
                            recordType,
                            text,
                            x,
                            150,
                            owner + fields + mirrored
                        )
                    )
                ])
            )
        })

        for (const [, text, , , { turn }, x] of cases) {
            const [drawn] = drawnTexts(markup).filter((row) =>
                row.includes('>' + text + '<')
            )

            assert.ok(drawn.includes(`x="${x}" y="150"`), drawn)
            assert.ok(drawn.includes('text-anchor="start"'), drawn)
            assert.ok(drawn.includes(`rotate(${turn} ${x} 150)`), drawn)
        }
    }
})

/**
 * Verifies a moved text finds its own record among records that look alike:
 * another designator and a hidden one on the way it was moved, and equal net
 * labels in one row.
 */
test('canonical parser pairs every text with its own record', () => {
    const name = '|Name=Designator'
    const schematic = Records.schematic(
        Records.document([
            ...part(1, 60, 200),
            textRecord(DESIGNATOR, 'MOVED', 80, 241, '|OwnerIndex=1' + name),
            textRecord(
                DESIGNATOR,
                'UNSEEN',
                80,
                242,
                '|OwnerIndex=1|IsHidden=T' + name
            ),
            ...part(8, 200, 100),
            textRecord(
                DESIGNATOR,
                'BETWEEN',
                80,
                243,
                '|OwnerIndex=8|Justification=1' + name
            ),
            textRecord(DESIGNATOR, 'BOX2', 300, 60, '|OwnerIndex=8' + name),
            wire(220, 250, 60),
            textRecord(NET_LABEL, 'TWIN', 220, 60),
            wire(260, 280, 60),
            textRecord(NET_LABEL, 'TWIN', 260, 60, '|Justification=1')
        ])
    )
    const labels = placements(schematic)

    assert.deepEqual(labels.MOVED, [80, 241, 'start', undefined])
    assert.deepEqual(labels.BETWEEN, [80, 243, 'middle', undefined])
    assert.equal(labels.UNSEEN, undefined)
    assert.deepEqual(
        schematic.texts
            .filter((text) => text.text === 'TWIN')
            .map((text) => [text.x, text.anchor]),
        [
            [220, 'start'],
            [260, 'middle']
        ]
    )
})

/**
 * Verifies a text that shows the value of a parameter, and a designator that
 * carries the letter of its part, still find their record.
 */
test('canonical parser places texts that differ from their record', () => {
    const labels = placements(
        Records.schematic(
            Records.document([
                textRecord(
                    PARAMETER,
                    'LINE_1',
                    10,
                    10,
                    '|Name=NetName|IsHidden=T'
                ),
                wire(180, 220, 130),
                textRecord(NET_LABEL, '=NetName', 180, 130),
                ...part(4, 240, 100),
                textRecord(
                    DESIGNATOR,
                    'BOX1',
                    238,
                    130,
                    '|OwnerIndex=4|Name=Designator'
                ),
                textRecord(FREE_TEXT, '=NetName', 100, 60, '|Orientation=2')
            ])
        )
    )

    assert.deepEqual(labels.BOX1, [238, 130, 'start', undefined])
    assert.deepEqual(labels.LINE_1, [100, 60, 'end', 'top'])
})

/**
 * Verifies the drawing is the same for a model of the canonical and of the
 * historical parser, which still moves the texts.
 */
test('convergence renderer places the texts of historical models as stored', () => {
    const data = Records.document([
        ...part(1, 60, 200),
        textRecord(
            DESIGNATOR,
            'BOX1',
            80,
            241,
            '|OwnerIndex=1|Name=Designator'
        ),
        ...part(7, 240, 100),
        textRecord(
            DESIGNATOR,
            'BOX2',
            238,
            130,
            '|OwnerIndex=7|Name=Designator'
        ),
        wire(180, 220, 130),
        textRecord(NET_LABEL, 'BEFORE_BOX', 180, 130)
    ])
    const historical = Records.historicalDocument(data)
    const before = structuredClone(historical.schematic.texts)
    const drawn = drawnTexts(SchematicSvgRenderer.render(historical))

    assert.deepEqual(
        drawn,
        drawnTexts(
            SchematicSvgRenderer.render({ schematic: Records.schematic(data) })
        )
    )
    assert.match(drawn.join('\n'), /x="80" y="57.06"[^>]*>BOX1</u)
    assert.match(
        drawn.join('\n'),
        /x="180" y="168.06"[^>]*text-anchor="start"[^>]*>BEFORE_BOX</u
    )
    assert.deepEqual(historical.schematic.texts, before)
})

/**
 * Verifies a model is returned as it is when there is nothing to place: no
 * schematic, no texts, no records, or texts that already lie as stored.
 */
test('text placement returns a model with nothing to place unchanged', () => {
    const text = { recordType: NET_LABEL, text: 'A', x: 4, y: 2, anchor: 'end' }
    const placed = {
        schematic: Records.schematic(
            Records.document([
                wire(180, 220, 130),
                textRecord(NET_LABEL, 'PLAIN', 180, 130)
            ])
        )
    }

    for (const model of [
        undefined,
        {},
        { schematic: {} },
        { schematic: { texts: [text] } },
        { schematic: { texts: [text], ownership: { records: [] } } },
        { schematic: { ownership: { records: [] } } },
        placed
    ]) {
        assert.equal(
            AltiumSchematicTextPlacementNormalizer.normalize(model),
            model
        )
    }
})
