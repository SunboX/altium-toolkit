// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { SchematicNativeStreamTestFactory } from './core/SchematicNativeStreamTestFactory.mjs'
import { SchematicOwnedRecordTestFactory } from './core/SchematicOwnedRecordTestFactory.mjs'

const Streams = SchematicNativeStreamTestFactory
const Records = SchematicOwnedRecordTestFactory

// The part spans the native objects one to nine; its model parameter list is
// object seven, which is also what the drawing order of the first parameter
// set and of the template lead the historical owner lookup to.
const PARAMETER_SET_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    Records.parameterSet(6, 'RULES_A', 200),
    Records.parameter(10, 'DifferentialPair', 'True'),
    Records.parameter(10, 'ClassName', 'LANES'),
    Records.parameterSet(7, 'RULES_B', 260)
]
const TEMPLATE_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    '|RECORD=39|IndexInSheet=4|OwnerPartId=-1|UniqueID=FRAME1',
    '|RECORD=13|OwnerIndex=10|OwnerPartId=-1|Location.X=10|Location.Y=10' +
        '|Corner.X=390|Corner.Y=10|LineWidth=1|Color=0',
    '|RECORD=4|OwnerIndex=10|OwnerPartId=-1|Location.X=300|Location.Y=20' +
        '|Color=0|FontID=1|Text=FRAME_NOTE',
    '|RECORD=14|OwnerIndex=10|OwnerPartId=-1|Location.X=280|Location.Y=10' +
        '|Corner.X=390|Corner.Y=40|LineWidth=1|Color=0|AreaColor=16777215'
]
// The second code symbol carries the drawing order that equals the native
// object number of the first one.
const CODE_SYMBOL_RECORDS = [
    ...Streams.partRecords(1, 'A', 100),
    Records.codeSymbol(12, 40),
    Records.codeEntry(10, 20, 'IN_A', 1),
    Records.codeTitle(10, 21, 'BLOCK_A'),
    Records.codeSymbol(10, 240),
    Records.codeEntry(13, 22, 'IN_B', 2),
    Records.codeTitle(13, 23, 'BLOCK_B'),
    '|RECORD=221|IndexInSheet=24|OwnerPartId=-1|Side=0|DistanceFromTop=1' +
        '|Name=IN_FREE|IOType=2|Color=128|AreaColor=14745599|TextColor=128'
]
// Records whose owner indexes store the drawing order of their owner. None
// of these numbers addresses an earlier native object.
const DRAWING_ORDER_RECORDS = [
    Records.part(20, 'F', 80),
    '|RECORD=44|IndexInSheet=30|OwnerIndex=20',
    '|RECORD=45|IndexInSheet=31|OwnerIndex=30|ModelName=SHAPE_F' +
        '|ModelType=PCB|IsCurrent=T|DatafileCount=1' +
        '|ModelDatafileEntity0=SHAPES|ModelDatafileKind0=PCBLib',
    '|RECORD=47|OwnerIndex=31|DesIntf=A1|DesImpCount=1|DesImp0=1',
    '|RECORD=48|OwnerIndex=31|Name=GRADE|Text=FINE',
    Records.parameterSet(40, 'RULES_F', 200),
    '|RECORD=41|OwnerIndex=40|Name=ClassName|Text=LANES',
    '|RECORD=39|IndexInSheet=50|UniqueID=FRAME2',
    '|RECORD=13|OwnerIndex=50|Location.X=10|Location.Y=10|Corner.X=390' +
        '|Corner.Y=10|LineWidth=1|Color=0',
    '|RECORD=215|IndexInSheet=60|Location.X=220|Location.Y=200|XSize=60' +
        '|YSize=40|Color=15254943|AreaColor=15911604',
    '|RECORD=216|OwnerIndex=60|Name=LANE_F|Side=0|DistanceFromTop=1',
    '|RECORD=217|OwnerIndex=60|Location.X=230|Location.Y=210|Text=BUS_F',
    Records.codeSymbol(70, 40),
    Records.codeEntry(70, 71, 'IN_F', 1),
    Records.codeTitle(70, 72, 'BLOCK_F'),
    '|RECORD=15|IndexInSheet=80|Location.X=100|Location.Y=250|XSize=80' +
        '|YSize=60|Color=128|AreaColor=8454016|Name=Repeat(CHAN,1,2)' +
        '|FileName=lane.SchDoc',
    Records.sheetEntry(80, 'Repeat(DATA)', 2, '|HarnessType=BUS_X')
]
const OWNED_READ_MODELS = [
    'directiveSemantics',
    'template',
    'harnesses',
    'implementations',
    'bindings',
    'codeSymbols',
    'repeatedChannels',
    'sheetSymbols',
    'sheetEntries',
    'nets',
    'connectivityQa'
]

/**
 * Lists the parameter names of every parameter set of one schematic.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {[string, string[]][]} Set name and parameter names per set.
 */
function parameterSets(schematic) {
    return schematic.directiveSemantics.parameterSets.map((parameterSet) => [
        parameterSet.name,
        parameterSet.parameters.map((parameter) => parameter.name)
    ])
}

/**
 * Lists which code symbol owns every code entry and code text.
 * @param {Record<string, any>} schematic Schematic model.
 * @returns {Record<string, string | undefined>} Owner symbol key by entry name or text.
 */
function codeOwners(schematic) {
    return Object.fromEntries(
        [...schematic.codeSymbols.entries, ...schematic.codeSymbols.texts].map(
            (row) => [row.name || row.text, row.ownerSymbolKey]
        )
    )
}

/**
 * Verifies a parameter set carries the parameters that address it as a
 * native object number, where the historical lookup hands every set the
 * parameters of the record its drawing order happens to name.
 */
test('canonical parser hands parameter sets the parameters they own', () => {
    const data = Records.document(PARAMETER_SET_RECORDS)
    const { directiveSemantics } = Records.schematic(data)
    const [first, second] = directiveSemantics.parameterSets

    assert.deepEqual(first.parameters, [
        {
            name: 'DifferentialPair',
            value: 'True',
            isHidden: true,
            ownerIndex: '10'
        },
        { name: 'ClassName', value: 'LANES', isHidden: true, ownerIndex: '10' }
    ])
    assert.deepEqual(first.parameterMap, {
        DifferentialPair: 'True',
        ClassName: 'LANES'
    })
    assert.equal(first.isDifferentialPair, true)
    assert.equal(first.differentialPairClassName, 'LANES')
    assert.deepEqual(second.parameters, [])
    assert.equal(second.isDifferentialPair, false)
    assert.deepEqual(directiveSemantics.differentialPairs, [first])
    assert.deepEqual(
        parameterSets(Records.historicalDocument(data).schematic),
        [
            ['RULES_A', ['KIND_A', 'MAP_A']],
            ['RULES_B', ['KIND_A', 'MAP_A']]
        ]
    )
})

/**
 * Verifies the parameter sets of a stream that spells its field names in
 * upper case resolve the same way.
 */
test('canonical parser reads parameter set owners under any field spelling', () => {
    assert.deepEqual(
        Records.schematic(
            Records.document(PARAMETER_SET_RECORDS.map(Records.upperCased))
        ).directiveSemantics,
        Records.schematic(Records.document(PARAMETER_SET_RECORDS))
            .directiveSemantics
    )
})

/**
 * Verifies parameter sets keep the historical parameters in a document
 * whose owner indexes address an earlier object of the wrong kind: its
 * sheet entry names the drawing order of its sheet symbol.
 */
test('canonical parser keeps parameter sets of a document that links by drawing order', () => {
    const data = Records.document([
        Records.part(1, 'A', 300),
        Records.sheetSymbol(1, 100, 250),
        Records.sheetEntry(1, 'PORT_A', 2),
        Records.parameterSet(2, 'RULES_D', 200),
        Records.parameter(2, 'ClassName', 'LANES')
    ])
    const schematic = Records.schematic(data)

    assert.deepEqual(parameterSets(schematic), [['RULES_D', ['ClassName']]])
    assert.deepEqual(
        schematic.directiveSemantics,
        Records.historicalDocument(data).schematic.directiveSemantics
    )
})

/**
 * Verifies the template sidecar lists the records that address the template
 * record as a native object number, grouped by primitive family.
 */
test('canonical parser lists the records a sheet template owns', () => {
    const data = Records.document(TEMPLATE_RECORDS)
    const { template } = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic.template

    assert.deepEqual(template.ownedRecordKeys, [
        'schematic-record-12',
        'schematic-record-13',
        'schematic-record-14'
    ])
    assert.deepEqual(template.ownedGraphics, {
        lines: ['schematic-record-12'],
        polygons: [],
        rectangles: ['schematic-record-14'],
        ellipses: [],
        arcs: [],
        texts: ['schematic-record-13'],
        images: []
    })
    assert.deepEqual(
        { ...template, ownedRecordKeys: [], ownedGraphics: {} },
        { ...historical, ownedRecordKeys: [], ownedGraphics: {} }
    )
    // The historical lookup takes the drawing order of the template for an
    // owner index and lists the model records of the part instead.
    assert.deepEqual(historical.ownedRecordKeys, [
        'schematic-record-6',
        'schematic-record-7',
        'schematic-record-8'
    ])
    assert.deepEqual(
        Records.schematic(
            Records.document(TEMPLATE_RECORDS.map(Records.upperCased))
        ).template,
        template
    )
})

/**
 * Verifies code entries and code texts sit on the code symbol that their
 * owner index addresses as a native object number, and that a code entry
 * without an owner stays in the read model.
 */
test('canonical parser hands code symbols the entries and texts they own', () => {
    const data = Records.document(CODE_SYMBOL_RECORDS)
    const { codeSymbols } = Records.schematic(data)
    const [first, second] = codeSymbols.symbols

    assert.equal(first.key, 'schematic-code-symbol-12')
    assert.deepEqual(first.entryKeys, ['schematic-code-entry-20'])
    assert.deepEqual(first.textKeys, ['schematic-code-text-21'])
    assert.equal(second.key, 'schematic-code-symbol-10')
    assert.deepEqual(second.entryKeys, ['schematic-code-entry-22'])
    assert.deepEqual(second.textKeys, ['schematic-code-text-23'])
    assert.deepEqual(
        codeSymbols.entries.map((entry) => [
            entry.name,
            entry.ownerSymbolKey,
            entry.ownerIndex,
            entry.x,
            entry.y
        ]),
        [
            ['IN_A', 'schematic-code-symbol-12', '10', 40, 185],
            ['IN_B', 'schematic-code-symbol-10', '13', 240, 175],
            ['IN_FREE', undefined, undefined, undefined, undefined]
        ]
    )
    assert.deepEqual(codeSymbols.summary, {
        symbolCount: 2,
        entryCount: 3,
        textCount: 2,
        markerCount: 0
    })
    // The historical lookup resolves an owner index through the drawing
    // order of a symbol and crosses the two symbols.
    assert.deepEqual(codeOwners(Records.historicalDocument(data).schematic), {
        IN_A: 'schematic-code-symbol-10',
        IN_B: 'schematic-code-symbol-12',
        IN_FREE: undefined,
        BLOCK_A: 'schematic-code-symbol-10',
        BLOCK_B: 'schematic-code-symbol-12'
    })
    assert.deepEqual(
        Records.schematic(
            Records.document(CODE_SYMBOL_RECORDS.map(Records.upperCased))
        ).codeSymbols,
        codeSymbols
    )
})

/**
 * Verifies every owner-linked read model keeps the result of the historical
 * parser in a native record stream whose owner indexes store the drawing
 * order of the owner instead of its native object number.
 */
test('canonical parser keeps the read models of records linked by drawing order', () => {
    const data = Records.document(DRAWING_ORDER_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic

    for (const readModel of OWNED_READ_MODELS) {
        assert.deepEqual(schematic[readModel], historical[readModel], readModel)
    }

    assert.deepEqual(parameterSets(schematic), [['RULES_F', ['ClassName']]])
    assert.equal(schematic.harnesses.connectors[0].typeLabel.text, 'BUS_F')
    assert.equal(schematic.repeatedChannels.rooms.length, 1)
    assert.equal(
        schematic.implementations.implementations[0].ownerComponentKey,
        'schematic-component-20'
    )
})

/**
 * Verifies the same records keep the result of the historical parser when
 * they are not stored in a compound document at all.
 */
test('canonical parser keeps the read models of plain record text', () => {
    const data = Records.recordText(DRAWING_ORDER_RECORDS)
    const schematic = Records.schematic(data)
    const historical = Records.historicalDocument(data).schematic

    for (const readModel of OWNED_READ_MODELS) {
        assert.deepEqual(schematic[readModel], historical[readModel], readModel)
    }

    assert.equal(schematic.codeSymbols.symbols[0].entryKeys.length, 1)
    assert.deepEqual(schematic.template.ownedRecordKeys.length, 1)
})
