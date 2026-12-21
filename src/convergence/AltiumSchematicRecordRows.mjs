// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumLayoutParser } from '../core/altium/AltiumLayoutParser.mjs'
import { AltiumSchematicArcAngleNormalizer } from '../core/altium/AltiumSchematicArcAngleNormalizer.mjs'
import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicAnnotationParser } from '../core/altium/SchematicAnnotationParser.mjs'
import { SchematicBusEntryParser } from '../core/altium/SchematicBusEntryParser.mjs'
import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { SchematicCrossSheetConnectorParser } from '../core/altium/SchematicCrossSheetConnectorParser.mjs'
import { SchematicJunctionParser } from '../core/altium/SchematicJunctionParser.mjs'
import { SchematicNetlistBuilder } from '../core/altium/SchematicNetlistBuilder.mjs'
import { SchematicPinParser } from '../core/altium/SchematicPinParser.mjs'
import { SchematicPrimitiveParser } from '../core/altium/SchematicPrimitiveParser.mjs'
import { SchematicSheetParser } from '../core/altium/SchematicSheetParser.mjs'
import { SchematicStandaloneCalloutNormalizer } from '../core/altium/SchematicStandaloneCalloutNormalizer.mjs'
import { SchematicTextParser } from '../core/altium/SchematicTextParser.mjs'
import { SchematicTextPostProcessor } from '../core/altium/SchematicTextPostProcessor.mjs'
import { SchematicWireNormalizer } from '../core/altium/SchematicWireNormalizer.mjs'
import { AltiumSchematicSinglePinPowerNames } from './AltiumSchematicSinglePinPowerNames.mjs'

const {
    getDisplayText,
    getField,
    parseBoolean,
    parseNumericField,
    parseSchematicLineWidth,
    toColor
} = ParserUtils
const Primitives = SchematicPrimitiveParser
const { isDisplayModeSelectablePrimitive, resolveOwnerIndexes } =
    SchematicComponentOwnerTextResolver
const PART_RECORD = '1'
const SHEET_RECORD = '31'
const WHOLE_PART = '-1'
// Record types that never draw a line of their own: regions, images and
// sheet templates.
const NO_LINE_TYPES = new Set(['211', '30', '37'])
// Polylines and wires, buses and polygons draw one line per segment.
const POLYLINE_TYPES = new Set(['26', '27', '6'])
const BUS = '26'
const POLYGON = '7'
const RECTANGLE_TYPES = new Set(['14', '225'])
const ROUNDED_RECTANGLE = '10'
const IEEE_SYMBOL = '3'
const ARC_TYPES = new Set(['11', '12'])
const BEZIER = '5'
const PIE = '9'
const ELLIPSE = '8'
const REGION = '211'
const PIN = '2'
const PORT = '18'
// Component kind of a part whose numbered pin ends stay visible.
const NET_TIE_KIND = 4
// How close a synthesized annotation may come to a stored text of the same
// words before it counts as that text.
const ANNOTATION_REACH = Object.freeze({ x: 80, y: 20 })

/**
 * Builds the drawing rows and the nets of a schematic from its records the
 * way the historical parser builds them, for any choice of the records that
 * are drawn. The parser draws what its own choice lets through; this builds
 * the rows that it would have built with another choice, with the same
 * functions, in the same order and from the same context.
 */
export class AltiumSchematicRecordRows {
    /**
     * Builds every row kind that records of placed parts produce, the pins
     * and the nets.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records the way the historical parser reads them, in file order.
     * @param {(record: { fields: Record<string, string | string[]>, recordIndex: number }) => boolean} draws Tells whether a record is drawn.
     * @param {Map<string, string>} activeParts Part id by owner index, for the letters of designators.
     * @param {{ designator?: string }[]} components Placed parts of the model, in the order of their records.
     * @returns {{ lineCount: number, rows: Record<string, Record<string, any>[]>, ports: Record<string, any>[], junctions: Record<string, any>[], nets: Record<string, any>[] }} Row lists by model key, ports, junctions, nets and the number of lines before standalone callouts.
     */
    static build(records, draws, activeParts, components) {
        const { lineCount, rows, ports, junctions } =
            AltiumSchematicRecordRows.drawing(records, draws, activeParts)
        const nets = AltiumSchematicRecordRows.nets(
            records,
            {
                lines: rows.lines,
                texts: rows.texts,
                pins: rows.pins,
                ports,
                junctions
            },
            components
        )

        AltiumSchematicArcAngleNormalizer.normalize({
            schematic: { arcs: rows.arcs }
        })

        return { lineCount, rows, ports, junctions, nets }
    }

    /**
     * Builds every row kind that records of placed parts produce, and the
     * pins, with the angles of arcs as they are stored.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records the way the historical parser reads them, in file order.
     * @param {(record: { fields: Record<string, string | string[]>, recordIndex: number }) => boolean} draws Tells whether a record is drawn.
     * @param {Map<string, string>} activeParts Part id by owner index, for the letters of designators.
     * @returns {{ lineCount: number, rows: Record<string, Record<string, any>[]>, ports: Record<string, any>[], junctions: Record<string, any>[], drawn: { fields: Record<string, string | string[]> }[], textRecords: { fields: Record<string, string | string[]> }[], fonts: Record<string, any> }} Row lists by model key, ports, junctions, the number of lines before standalone callouts, and what they were built from: the drawn records, all records with a text, and the fonts of the sheet.
     */
    static drawing(records, draws, activeParts) {
        const componentRecords = []
        const drawn = []
        const textRecords = []
        const drawnTextRecords = []
        let sheetRecord

        for (const record of records) {
            const type = getField(record.fields, 'RECORD')
            const isDrawn = draws(record)

            if (type === PART_RECORD) componentRecords.push(record)
            if (type === SHEET_RECORD) sheetRecord ??= record
            if (isDrawn) drawn.push(record)
            if (AltiumSchematicRecordRows.#hasDisplayText(record.fields)) {
                textRecords.push(record)
                if (isDrawn) drawnTextRecords.push(record)
            }
        }

        const kinds = AltiumSchematicRecordRows.#classify(drawn)
        const fonts = SchematicTextParser.extractSchematicFonts(
            sheetRecord?.fields
        )
        const parts = AltiumSchematicRecordRows.#pins(
            records,
            drawn,
            componentRecords,
            kinds
        )
        const geometry = AltiumSchematicRecordRows.#geometry(kinds, parts)
        const texts = AltiumSchematicRecordRows.#texts({
            records,
            textRecords: drawnTextRecords,
            allTextRecords: textRecords,
            sheetRecord,
            fonts,
            activeParts,
            pins: parts.pins,
            geometry
        })

        return {
            lineCount: geometry.lines.length,
            rows: {
                lines: texts.lines,
                polygons: geometry.polygons,
                rectangles: geometry.rectangles,
                roundedRectangles: geometry.roundedRectangles,
                regions: geometry.regions,
                ellipses: geometry.ellipses,
                arcs: geometry.arcs,
                beziers: geometry.beziers,
                pies: geometry.pies,
                ieeeSymbols: geometry.ieeeSymbols,
                texts: texts.texts,
                textFrames: SchematicTextParser.extractSchematicTextFrames(
                    texts.texts
                ),
                pins: parts.pins
            },
            ports: geometry.ports,
            junctions: parts.junctions,
            drawn,
            textRecords,
            fonts
        }
    }

    /**
     * Tells whether a record gives a row once it is drawn.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @returns {boolean}
     */
    static isDrawing(fields) {
        return (
            AltiumSchematicRecordRows.#hasDisplayText(fields) ||
            Object.values(
                AltiumSchematicRecordRows.#classify([{ fields }])
            ).some((records) => records.length > 0)
        )
    }

    /**
     * Sorts the drawn records into the row kinds the historical parser builds
     * from them, in file order.
     * @param {{ fields: Record<string, string | string[]> }[]} drawn Drawn records.
     * @returns {Record<string, { fields: Record<string, string | string[]> }[]>}
     */
    static #classify(drawn) {
        const kinds = {
            line: [],
            region: [],
            rectangle: [],
            roundedRectangle: [],
            ieeeSymbol: [],
            arc: [],
            bezier: [],
            pie: [],
            ellipse: [],
            polyline: [],
            polygon: [],
            pin: [],
            port: []
        }
        const pair = AltiumSchematicRecordRows.#hasPair
        const radius = (fields) =>
            pair(fields, 'Location') &&
            parseNumericField(fields, 'Radius') !== null

        for (const record of drawn) {
            const { fields } = record
            const type = getField(fields, 'RECORD')
            const spans = pair(fields, 'Location') && pair(fields, 'Corner')
            // A record of another type is a rectangle by its listed points,
            // which has to state both of its corners as well.
            const isRectangle =
                RECTANGLE_TYPES.has(type) ||
                (spans && Primitives.isListedRectangleRecord(fields))
            const isRounded = type === ROUNDED_RECTANGLE
            const isIeee = type === IEEE_SYMBOL

            if (
                spans &&
                !NO_LINE_TYPES.has(type) &&
                !isRectangle &&
                !isRounded &&
                !isIeee &&
                !AltiumSchematicRecordRows.#hasDisplayText(fields)
            ) {
                kinds.line.push(record)
            }
            if (type === REGION && spans) kinds.region.push(record)
            if (
                isRectangle &&
                (spans || Primitives.isPointListedRectangleRecord(fields))
            ) {
                kinds.rectangle.push(record)
            }
            if (isRounded && spans) kinds.roundedRectangle.push(record)
            if (isIeee && pair(fields, 'Location'))
                kinds.ieeeSymbol.push(record)
            if (ARC_TYPES.has(type) && radius(fields)) kinds.arc.push(record)
            if (type === BEZIER) kinds.bezier.push(record)
            if (type === PIE && radius(fields)) kinds.pie.push(record)
            if (type === ELLIPSE && radius(fields)) kinds.ellipse.push(record)
            if (POLYLINE_TYPES.has(type)) kinds.polyline.push(record)
            if (type === POLYGON) kinds.polygon.push(record)
            if (type === PIN) kinds.pin.push(record)
            if (type === PORT) kinds.port.push(record)
        }

        return kinds
    }

    /**
     * Builds the pins and the junctions, which the lines need before their
     * collapsed ends are restored.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]> }[]} drawn Drawn records.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} componentRecords Records of the placed parts.
     * @param {Record<string, { fields: Record<string, string | string[]> }[]>} kinds Drawn records by row kind.
     * @returns {{ pins: Record<string, any>[], junctions: Record<string, any>[] }}
     */
    static #pins(records, drawn, componentRecords, kinds) {
        const ownerDrawnInternalPinOwners = new Set()
        const numericEndpointLabelOwners = new Set()

        for (const { fields } of drawn) {
            const ownerIndex = getField(fields, 'OwnerIndex')
            const ownerPartId = getField(fields, 'OwnerPartId')

            if (
                ownerIndex &&
                ownerPartId &&
                ownerPartId !== WHOLE_PART &&
                parseBoolean(fields.IsNotAccesible) &&
                isDisplayModeSelectablePrimitive(fields)
            ) {
                ownerDrawnInternalPinOwners.add(ownerIndex)
            }
        }
        for (const record of componentRecords) {
            if (
                parseNumericField(record.fields, 'ComponentKind') !==
                NET_TIE_KIND
            ) {
                continue
            }

            for (const ownerIndex of resolveOwnerIndexes(record, records)) {
                numericEndpointLabelOwners.add(ownerIndex)
            }
        }

        return {
            pins: SchematicPinParser.parseSchematicPins(kinds.pin, {
                ownerDrawnInternalPinOwners,
                numericEndpointLabelOwners
            }),
            junctions: SchematicJunctionParser.parseSchematicJunctions(records)
        }
    }

    /**
     * Builds the lines and every other drawing row of the drawn records.
     * @param {Record<string, { fields: Record<string, string | string[]> }[]>} kinds Drawn records by row kind.
     * @param {{ pins: Record<string, any>[], junctions: Record<string, any>[] }} parts Pins and junctions.
     * @returns {Record<string, Record<string, any>[]>}
     */
    static #geometry(kinds, { pins, junctions }) {
        let lines = SchematicWireNormalizer.extendCollapsedPolylineEndpoints(
            AltiumSchematicRecordRows.#lines(kinds),
            pins,
            junctions
        )
        let polygons = Primitives.parseSchematicPolygons(kinds.polygon)

        ;({ lines, polygons } =
            SchematicWireNormalizer.normalizeStandaloneCalloutArrowheads(
                lines,
                polygons
            ))

        const arcs = Primitives.parseSchematicArcs(kinds.arc)
        const ellipses = Primitives.parseSchematicEllipses(kinds.ellipse)

        return {
            lines,
            polygons,
            arcs,
            ellipses,
            beziers: Primitives.parseSchematicBeziers(kinds.bezier),
            pies: Primitives.parseSchematicPies(kinds.pie),
            rectangles: Primitives.inferMissingOwnerRectangleRenderOrders(
                kinds.rectangle,
                Primitives.parseSchematicRectangles(kinds.rectangle),
                lines,
                polygons,
                ellipses,
                arcs
            ),
            regions: Primitives.parseSchematicRegions(kinds.region),
            roundedRectangles: Primitives.parseSchematicRoundedRectangles(
                kinds.roundedRectangle
            ),
            ieeeSymbols: Primitives.parseSchematicIeeeSymbols(kinds.ieeeSymbol),
            ports: SchematicPinParser.parseSchematicPorts(kinds.port, lines)
        }
    }

    /**
     * Builds one line row per straight record and per segment of a polyline
     * or polygon.
     * @param {Record<string, { fields: Record<string, string | string[]> }[]>} kinds Drawn records by row kind.
     * @returns {Record<string, any>[]}
     */
    static #lines(kinds) {
        const order = (fields, index) =>
            parseNumericField(fields, 'IndexInSheet') ?? index
        const owner = (fields) => getField(fields, 'OwnerIndex') || undefined

        return [
            ...kinds.line.map(({ fields }, index) => ({
                x1: parseNumericField(fields, 'Location.X') || 0,
                y1: parseNumericField(fields, 'Location.Y') || 0,
                x2: parseNumericField(fields, 'Corner.X') || 0,
                y2: parseNumericField(fields, 'Corner.Y') || 0,
                color: toColor(fields.Color, '#a44a1b'),
                width: parseSchematicLineWidth(fields),
                lineStyle: parseNumericField(fields, 'LineStyle') || 0,
                recordType: getField(fields, 'RECORD') || undefined,
                renderOrder: order(fields, index),
                ownerIndex: owner(fields)
            })),
            ...kinds.polyline.flatMap(({ fields }, index) =>
                SchematicPinParser.parseSchematicPolyline(fields, {
                    isBus: getField(fields, 'RECORD') === BUS,
                    recordType: getField(fields, 'RECORD') || undefined
                }).map((line, segmentIndex) => ({
                    ...line,
                    renderOrder: order(fields, index) + segmentIndex / 100,
                    ownerIndex: owner(fields)
                }))
            ),
            ...kinds.polygon.flatMap(({ fields }, index) =>
                SchematicPinParser.parseSchematicPolygon(fields).map(
                    (line, segmentIndex) => ({
                        ...line,
                        recordType: getField(fields, 'RECORD') || undefined,
                        renderOrder: order(fields, index) + segmentIndex / 100,
                        ownerIndex: owner(fields)
                    })
                )
            )
        ]
    }

    /**
     * Builds the text rows: the drawn texts, their callouts, the letters of
     * designators, the synthesized annotations, and their anchors beside the
     * bodies of their owners.
     * @param {Record<string, any>} context Records, sheet, fonts, pins and drawing rows.
     * @returns {{ texts: Record<string, any>[], lines: Record<string, any>[] }} Text rows and the lines after standalone callouts.
     */
    static #texts({
        records,
        textRecords,
        allTextRecords,
        sheetRecord,
        fonts,
        activeParts,
        pins,
        geometry
    }) {
        const metadata =
            SchematicTextParser.extractSchematicMetadata(allTextRecords)
        const ownerMetadata =
            SchematicTextParser.extractSchematicOwnerMetadata(allTextRecords)
        const sheet = AltiumSchematicRecordRows.#sheet(sheetRecord)
        const callouts = SchematicStandaloneCalloutNormalizer.normalize(
            geometry.lines,
            textRecords
                .map((record) =>
                    SchematicTextParser.normalizeSchematicTextRecord(
                        record.fields,
                        metadata,
                        sheet,
                        fonts,
                        ownerMetadata
                    )
                )
                .filter(Boolean)
        )
        const texts = SchematicTextPostProcessor.decorateMultipartDesignators(
            SchematicTextPostProcessor.dropDuplicatePortLabels(
                callouts.texts,
                geometry.ports
            ),
            activeParts
        )

        texts.push(
            ...SchematicAnnotationParser.buildSchematicSyntheticTexts(
                records,
                pins,
                fonts
            ).filter(
                (synthetic) =>
                    !texts.some(
                        (text) =>
                            text.text === synthetic.text &&
                            Math.abs(text.x - synthetic.x) <=
                                ANNOTATION_REACH.x &&
                            Math.abs(text.y - synthetic.y) <= ANNOTATION_REACH.y
                    )
            )
        )

        return {
            lines: callouts.lines,
            texts: SchematicTextPostProcessor.anchorWireLabelsNearDesignators(
                SchematicTextPostProcessor.anchorComponentTextsFromOwnerBounds(
                    texts,
                    callouts.lines,
                    pins,
                    geometry.ports,
                    {
                        rectangles: geometry.rectangles,
                        roundedRectangles: geometry.roundedRectangles,
                        ellipses: geometry.ellipses,
                        arcs: geometry.arcs,
                        pies: geometry.pies
                    }
                ),
                callouts.lines,
                pins,
                geometry.ports
            )
        }
    }

    /**
     * Reads what the text rows need of the sheet, the way the historical
     * parser reads it before it fits the sheet to the drawing: its width,
     * from a standard format or the stored size, and whether it has a title
     * block.
     * @param {{ fields: Record<string, string | string[]> } | undefined} sheetRecord Sheet record.
     * @returns {{ width: number, titleBlockOn: boolean }}
     */
    static #sheet(sheetRecord) {
        const fields = sheetRecord?.fields
        const width = parseNumericField(fields, 'CustomX') || 1500
        const height = parseNumericField(fields, 'CustomY') || 950
        const page = AltiumLayoutParser.resolveSchematicTemplatePageSize(
            fields,
            width,
            height
        )

        return {
            width: page?.width || width,
            titleBlockOn: parseBoolean(fields?.TitleBlockOn)
        }
    }

    /**
     * Builds the nets from the wires and what touches them, the way the
     * historical parser does, and hides the names of the single pins that a
     * power object names. The pins of the nets are copies of the pin rows;
     * a hidden name is set in both.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records the way the historical parser reads them, in file order.
     * @param {Record<string, Record<string, any>[]>} rows Lines, texts, pins, ports and junctions; the pin rows change in place.
     * @param {{ designator?: string }[]} components Placed parts, in the order of their records.
     * @returns {Record<string, any>[]}
     */
    static nets(records, rows, components) {
        return AltiumSchematicRecordRows.netlist(
            records,
            {
                ...rows,
                crossSheetConnectors:
                    SchematicCrossSheetConnectorParser.parse(records)
                        ?.connectors || [],
                busEntries:
                    SchematicBusEntryParser.parseSchematicBusEntries(records),
                sheetEntries: SchematicSheetParser.parse(records).sheetEntries
            },
            components
        ).nets
    }

    /**
     * Builds the nets from the wires and all the objects that can touch
     * them, and says what the historical net builder has to remark.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records the way the historical parser reads them, in file order.
     * @param {Record<string, Record<string, any>[]>} objects Lines, texts, pins, ports, junctions, cross-sheet connectors, bus entries and sheet entries; the pin rows change in place.
     * @param {{ designator?: string }[]} components Placed parts, in the order of their records.
     * @returns {{ nets: Record<string, any>[], diagnostics: Record<string, any>[] }}
     */
    static netlist(records, objects, components) {
        const { nets, diagnostics } = SchematicNetlistBuilder.build({
            ...objects,
            componentDesignatorsByOwnerIndex:
                AltiumSchematicRecordRows.#designatorsByOwnerIndex(
                    records,
                    records.filter(
                        (record) =>
                            getField(record.fields, 'RECORD') === PART_RECORD
                    ),
                    components
                )
        })

        AltiumSchematicSinglePinPowerNames.suppress(
            objects.pins,
            nets,
            objects.texts
        )

        return { nets, diagnostics }
    }

    /**
     * Maps the owner indexes of the placed parts to their designators.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} componentRecords Records of the placed parts.
     * @param {{ designator?: string }[]} components Placed parts, in the order of their records.
     * @returns {Map<string, string>}
     */
    static #designatorsByOwnerIndex(records, componentRecords, components) {
        const designators = new Map()

        for (const [index, record] of componentRecords.entries()) {
            const designator = String(
                components[index]?.designator || ''
            ).trim()
            if (!designator) continue

            for (const ownerIndex of resolveOwnerIndexes(record, records)) {
                const key = String(ownerIndex || '').trim()
                if (key && !designators.has(key))
                    designators.set(key, designator)
            }
        }

        return designators
    }

    /**
     * Tells whether a record shows a text.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @returns {boolean}
     */
    static #hasDisplayText(fields) {
        return Boolean(getDisplayText(fields))
    }

    /**
     * Tells whether a record stores both coordinates of a point.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @param {string} prefix Name of the point.
     * @returns {boolean}
     */
    static #hasPair(fields, prefix) {
        return (
            parseNumericField(fields, prefix + '.X') !== null &&
            parseNumericField(fields, prefix + '.Y') !== null
        )
    }
}

Object.freeze(AltiumSchematicRecordRows.prototype)
Object.freeze(AltiumSchematicRecordRows)
