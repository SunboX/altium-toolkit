// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { AltiumLayoutParser } from '../core/altium/AltiumLayoutParser.mjs'
import { AltiumSchematicArcAngleNormalizer } from '../core/altium/AltiumSchematicArcAngleNormalizer.mjs'
import { AltiumSchematicFreeGraphicStrokeNormalizer } from '../core/altium/AltiumSchematicFreeGraphicStrokeNormalizer.mjs'
import { AltiumSchematicPackedImageResolver } from '../core/altium/AltiumSchematicPackedImageResolver.mjs'
import { AltiumSchematicSheetBoundsNormalizer } from '../core/altium/AltiumSchematicSheetBoundsNormalizer.mjs'
import { NormalizedModelSchema } from '../core/altium/NormalizedModelSchema.mjs'
import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicBindingProvenanceParser } from '../core/altium/SchematicBindingProvenanceParser.mjs'
import { SchematicBusEntryParser } from '../core/altium/SchematicBusEntryParser.mjs'
import { SchematicCodeSymbolParser } from '../core/altium/SchematicCodeSymbolParser.mjs'
import { SchematicComponentOwnerTextResolver } from '../core/altium/SchematicComponentOwnerTextResolver.mjs'
import { SchematicComponentTextResolver } from '../core/altium/SchematicComponentTextResolver.mjs'
import { SchematicCrossSheetConnectorParser } from '../core/altium/SchematicCrossSheetConnectorParser.mjs'
import { SchematicDirectiveParser } from '../core/altium/SchematicDirectiveParser.mjs'
import { SchematicDisplayModeCatalogParser } from '../core/altium/SchematicDisplayModeCatalogParser.mjs'
import { SchematicHarnessParser } from '../core/altium/SchematicHarnessParser.mjs'
import { SchematicHyperlinkParser } from '../core/altium/SchematicHyperlinkParser.mjs'
import { SchematicImageDiagnosticsBuilder } from '../core/altium/SchematicImageDiagnosticsBuilder.mjs'
import { SchematicImageParser } from '../core/altium/SchematicImageParser.mjs'
import { SchematicImplementationParser } from '../core/altium/SchematicImplementationParser.mjs'
import { SchematicPinParser } from '../core/altium/SchematicPinParser.mjs'
import { SchematicQaReportBuilder } from '../core/altium/SchematicQaReportBuilder.mjs'
import { SchematicRecordTypeRegistry } from '../core/altium/SchematicRecordTypeRegistry.mjs'
import { SchematicRepeatedChannelParser } from '../core/altium/SchematicRepeatedChannelParser.mjs'
import { SchematicSheetParser } from '../core/altium/SchematicSheetParser.mjs'
import { SchematicSheetStyleResolver } from '../core/altium/SchematicSheetStyleResolver.mjs'
import { SchematicTemplateParser } from '../core/altium/SchematicTemplateParser.mjs'
import { SchematicTextParser } from '../core/altium/SchematicTextParser.mjs'
import { SchematicThumbnailParser } from '../core/altium/SchematicThumbnailParser.mjs'
import { AltiumRecordReader } from './AltiumRecordReader.mjs'
import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicHiddenDesignators } from './AltiumSchematicHiddenDesignators.mjs'
import { AltiumSchematicHistoricalSelection } from './AltiumSchematicHistoricalSelection.mjs'
import { AltiumSchematicOwnershipRows } from './AltiumSchematicOwnershipRows.mjs'
import { AltiumSchematicRecordRows } from './AltiumSchematicRecordRows.mjs'
import { AltiumSchematicStatedRecords } from './AltiumSchematicStatedRecords.mjs'
import { AltiumSchematicStreamReader } from './AltiumSchematicStreamReader.mjs'

const {
    getDisplayText,
    getField,
    parseBoolean,
    parseNumericField,
    stripExtension
} = ParserUtils
const PART_RECORD = '1'
const SHEET_RECORD = '31'
const DIRECTIVE_RECORD = '43'
const NO_ERC_RECORD = '22'
const IMAGE_RECORD = '30'
// Shares of the time that the steps of reading a sheet take. Images get a
// part of the time after the records are known.
const STREAM_SHARE = 0.24
const RECORD_SHARE = 0.04
const DRAWING_SHARE = 0.34
const SIDECAR_SHARE = 0.04
const COMPONENT_SHARE = 0.03
const OBJECT_SHARE = 0.17
// How much longer a byte of an image takes than a byte of a record.
const IMAGE_DURATION = 3.5
// Compares names that end in numbers by their value.
const BY_NUMBER = Object.freeze({ numeric: true })

/**
 * Reads a schematic into the model of the historical parser, with the
 * functions of that parser. The records are read once, straight from their
 * streams, and every record is asked once whether it is drawn and what it
 * draws. The historical parser reads the whole file as text before the
 * streams and again after them, and sorts the records anew for every kind of
 * object.
 */
export class AltiumSchematicDocumentReader {
    /**
     * Reads one schematic.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {{ isView?: boolean, isStated?: boolean }} [options] Whether the reports and catalogs may be missing, because viewers do not get them, and whether numbers are read with their decimals and the sheet in the size its record describes. The historical parser does neither.
     * @returns {Record<string, any>} Native renderer model.
     */
    static read(
        fileName,
        arrayBuffer,
        { isView = false, isStated = false } = {}
    ) {
        const streams = WorkProgress.part(STREAM_SHARE, () =>
            AltiumSchematicStreamReader.read(arrayBuffer, { isView })
        )
        const storedRecords = (
            streams?.records || AltiumRecordReader.read(arrayBuffer)
        ).map((record, recordIndex) => ({ ...record, recordIndex }))
        const records = WorkProgress.part(RECORD_SHARE, () =>
            isStated
                ? AltiumSchematicStatedRecords.of(storedRecords)
                : storedRecords
        )
        const { partRecords, sheetRecord, imageCount } =
            AltiumSchematicDocumentReader.#kinds(records)
        const imageShare = AltiumSchematicDocumentReader.#imageShare(
            storedRecords,
            imageCount,
            arrayBuffer
        )
        const others = 1 - imageShare
        const selection = new AltiumSchematicHistoricalSelection(
            records,
            partRecords
        )
        const drawing = WorkProgress.part(DRAWING_SHARE * others, () =>
            AltiumSchematicRecordRows.drawing(
                records,
                ({ fields }) => selection.draws(fields),
                selection.activeParts
            )
        )
        const sidecars = WorkProgress.part(SIDECAR_SHARE * others, () =>
            AltiumSchematicDocumentReader.#sidecars(records, isView)
        )
        const storedSheet = AltiumSchematicDocumentReader.#storedSheet(
            sheetRecord?.fields,
            drawing
        )
        const template = SchematicTemplateParser.parse(
            records,
            sheetRecord,
            storedSheet
        )
        const components = WorkProgress.part(COMPONENT_SHARE * others, () =>
            AltiumSchematicDocumentReader.#components(
                partRecords,
                records,
                drawing.rows.texts
            )
        )
        const objects = WorkProgress.part(OBJECT_SHARE * others, () =>
            AltiumSchematicDocumentReader.#objects(
                records,
                drawing,
                components,
                sidecars,
                isView
            )
        )
        const sheet = AltiumSchematicDocumentReader.#fittedSheet(
            storedSheet,
            drawing,
            components,
            objects.crosses
        )
        const files = WorkProgress.part(
            (1 - STREAM_SHARE - RECORD_SHARE) * imageShare,
            () =>
                AltiumSchematicDocumentReader.#files(
                    records,
                    arrayBuffer,
                    streams
                )
        )
        const ownership = AltiumSchematicOwnershipRows.of(storedRecords)
        const document = AltiumSchematicDocumentReader.#document(fileName, {
            records,
            ownership,
            sheetRecord,
            drawing,
            sidecars,
            template,
            components,
            objects,
            sheet,
            files,
            isView
        })

        AltiumSchematicHistoricalSelection.keep(ownership.records, selection)

        AltiumSchematicHiddenDesignators.mark(
            document.schematic.components,
            records
        )

        return AltiumSchematicDocumentReader.#finished(document, arrayBuffer)
    }

    /**
     * Picks the records that describe the sheet and its placed parts, and
     * counts the images.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @returns {{ partRecords: { fields: Record<string, string | string[]>, recordIndex: number }[], sheetRecord: { fields: Record<string, string | string[]> } | undefined, imageCount: number }}
     */
    static #kinds(records) {
        const partRecords = []
        let sheetRecord
        let imageCount = 0

        for (const record of records) {
            const type = getField(record.fields, 'RECORD')

            if (type === PART_RECORD) partRecords.push(record)
            else if (type === SHEET_RECORD) sheetRecord ??= record
            else if (type === IMAGE_RECORD) imageCount += 1
        }

        return { partRecords, sheetRecord, imageCount }
    }

    /**
     * Estimates how much of the time after the records are known goes into the
     * images. A document stores an image once and beside its records, but the
     * image is unpacked for every place that shows it.
     * @param {{ raw: string }[]} records Records in file order.
     * @param {number} imageCount Number of places that show an image.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {number} Share between 0 and 1.
     */
    static #imageShare(records, imageCount, arrayBuffer) {
        if (!imageCount) return 0

        const recordBytes = records.reduce(
            (sum, { raw }) => sum + raw.length,
            0
        )
        const imageBytes =
            Math.max(0, arrayBuffer.byteLength - recordBytes) *
            imageCount *
            IMAGE_DURATION

        return imageBytes / (imageBytes + recordBytes)
    }

    /**
     * Reads the facts of a schematic that are not drawn from their records.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {boolean} isView Whether only viewers get the model.
     * @returns {Record<string, any>} Facts by their key in the model, null for what the schematic does not have.
     */
    static #sidecars(records, isView) {
        const viewed = {
            harnesses: SchematicHarnessParser.parse(records),
            crossSheetConnectors:
                SchematicCrossSheetConnectorParser.parse(records),
            repeatedChannels: SchematicRepeatedChannelParser.parse(records)
        }
        if (isView) return viewed

        const implementations = SchematicImplementationParser.parse(records)

        return {
            ...viewed,
            implementations,
            codeSymbols: SchematicCodeSymbolParser.parse(records),
            displayModes: SchematicDisplayModeCatalogParser.parse(records),
            bindings: SchematicBindingProvenanceParser.parse(
                records,
                implementations
            )
        }
    }

    /**
     * Reads the sheet from its record.
     * @param {Record<string, string | string[]> | undefined} fields Fields of the sheet record.
     * @param {Record<string, any>} drawing Drawing rows with the text records and fonts they were built from.
     * @returns {Record<string, any>}
     */
    static #storedSheet(fields, { textRecords, fonts }) {
        const number = (name) => parseNumericField(fields, name)
        const width = number('CustomX') || 1500
        const height = number('CustomY') || 950
        const page = AltiumLayoutParser.resolveSchematicTemplatePageSize(
            fields,
            width,
            height
        )
        const sheetWidth = page?.width || width

        return {
            width: sheetWidth,
            height: page?.height || height,
            sourceWidth: page?.sourceWidth || width,
            sourceHeight: page?.sourceHeight || height,
            visibleGrid: number('VisibleGridSize') || 10,
            snapGrid: number('SnapGridSize') || 5,
            borderOn: parseBoolean(fields?.BorderOn),
            titleBlockOn: parseBoolean(fields?.TitleBlockOn),
            marginWidth: number('CustomMarginWidth') || 20,
            xZones: Math.max((number('CustomXZones') || 6) - 2, 1),
            yZones: Math.max(number('CustomYZones') || 4, 1),
            fonts,
            sheetStyle: number('SheetStyle') || 0,
            ...(page?.paperSize ? { paperSize: page.paperSize } : {}),
            titleBlock: SchematicTextParser.extractSchematicTitleBlock(
                textRecords,
                SchematicTextParser.extractSchematicMetadata(textRecords),
                sheetWidth,
                fonts
            )
        }
    }

    /**
     * Fits the sheet to what is drawn on it.
     * @param {Record<string, any>} sheet Sheet as it is stored.
     * @param {Record<string, any>} drawing Drawing rows.
     * @param {Record<string, any>[]} components Placed parts.
     * @param {Record<string, any>[]} crosses No-ERC marks.
     * @returns {Record<string, any>}
     */
    static #fittedSheet(sheet, drawing, components, crosses) {
        const { rows } = drawing
        const { sheetStyle, ...fitted } =
            AltiumLayoutParser.resolveSchematicSheetSize(
                sheet,
                drawing.textRecords,
                rows.lines,
                rows.texts,
                components,
                rows.pins,
                rows.rectangles,
                rows.regions,
                drawing.ports,
                crosses
            )

        fitted.xZones = SchematicSheetStyleResolver.resolveXZones({
            ...fitted,
            sheetStyle
        })
        fitted.yZones = SchematicSheetStyleResolver.resolveYZones({
            ...fitted,
            sheetStyle
        })

        return fitted
    }

    /**
     * Reads the placed parts with the designator and the value that their
     * texts show.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} partRecords Records of the placed parts.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {Record<string, any>[]} texts Text rows.
     * @returns {Record<string, any>[]}
     */
    static #components(partRecords, records, texts) {
        const recordsByOwner = new Map()

        for (const record of records) {
            const ownerIndex = getField(record.fields, 'OwnerIndex')
            if (!ownerIndex) continue

            const owned = recordsByOwner.get(ownerIndex)
            if (owned) owned.push(record)
            else recordsByOwner.set(ownerIndex, [record])
        }

        return partRecords.map((record) => {
            const { fields } = record
            const place = {
                x: parseNumericField(fields, 'Location.X') || 0,
                y: parseNumericField(fields, 'Location.Y') || 0,
                libReference:
                    getField(fields, 'LibReference') ||
                    getField(fields, 'DesignItemId')
            }
            const ownerTexts =
                SchematicComponentOwnerTextResolver.resolveOwnerTexts(
                    record,
                    records,
                    recordsByOwner
                )

            return {
                ...place,
                designator:
                    SchematicComponentTextResolver.resolveDesignator(
                        ownerTexts,
                        texts,
                        place
                    ) ?? 'U?',
                value: SchematicComponentTextResolver.resolveValue(
                    ownerTexts,
                    texts,
                    place
                ),
                uniqueId: getField(fields, 'UniqueID')
            }
        })
    }

    /**
     * Reads the objects between the parts, and the nets they form.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {Record<string, any>} drawing Drawing rows; the pin rows change in place.
     * @param {Record<string, any>[]} components Placed parts.
     * @param {Record<string, any>} sidecars Facts that are not drawn.
     * @param {boolean} isView Whether only viewers get the model.
     * @returns {Record<string, any>}
     */
    static #objects(records, drawing, components, sidecars, isView) {
        const { rows, ports, junctions, drawn } = drawing
        const directiveRecords = []
        const crossRecords = []

        for (const record of drawn) {
            const type = getField(record.fields, 'RECORD')

            if (type === NO_ERC_RECORD) crossRecords.push(record)
            if (type === DIRECTIVE_RECORD) directiveRecords.push(record)
        }

        const { sheetSymbols, sheetEntries } =
            SchematicSheetParser.parse(records)
        const busEntries =
            SchematicBusEntryParser.parseSchematicBusEntries(records)
        const { nets, diagnostics } = AltiumSchematicRecordRows.netlist(
            records,
            {
                lines: rows.lines,
                texts: rows.texts,
                pins: rows.pins,
                ports,
                junctions,
                crossSheetConnectors:
                    sidecars.crossSheetConnectors?.connectors || [],
                busEntries,
                sheetEntries
            },
            components
        )

        return {
            directives:
                SchematicDirectiveParser.parseSchematicDirectives(
                    directiveRecords
                ),
            directiveSemantics: isView
                ? null
                : SchematicDirectiveParser.parseDirectiveSemantics(records),
            crosses: SchematicPinParser.parseSchematicCrosses(crossRecords),
            sheetSymbols: sheetSymbols.map(
                ({ sourceRecordIndex, indexInSheet, ...sheetSymbol }) =>
                    sheetSymbol
            ),
            sheetEntries,
            busEntries,
            nets,
            netDiagnostics: diagnostics
        }
    }

    /**
     * Reads what a document stores beside its records: images, the preview
     * of the file, embedded files, and streams and frames of other content.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} records Records in file order.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @param {{ opaqueRecords: Record<string, any>[], nativeStreams: Record<string, any>, embeddedFiles: Record<string, any> } | null} streams Stream lists, or null for a file without streams.
     * @returns {Record<string, any>}
     */
    static #files(records, arrayBuffer, streams) {
        const images = SchematicImageParser.parseSchematicImages(
            records,
            arrayBuffer
        )
        const preview = SchematicThumbnailParser.parse(arrayBuffer)
        const embeddedFiles = streams?.embeddedFiles || null

        return {
            images: images.images,
            thumbnails: preview.thumbnails,
            embeddedFiles,
            nativeStreams: streams?.nativeStreams || null,
            opaqueRecords: streams?.opaqueRecords || [],
            diagnostics: [...images.diagnostics, ...preview.diagnostics],
            embeddedFileDiagnostics: (embeddedFiles?.diagnostics || []).map(
                ({ severity, code, message }) => ({
                    severity: severity === 'info' ? 'info' : 'warning',
                    code,
                    message
                })
            )
        }
    }

    /**
     * Puts the model of a schematic together.
     * @param {string} fileName Source file name.
     * @param {Record<string, any>} parts Everything that was read.
     * @returns {Record<string, any>}
     */
    static #document(fileName, parts) {
        const { records, drawing, components, objects, sheet, files } = parts
        const { rows, ports, junctions, textRecords } = drawing
        const { sidecars, template } = parts
        const fontReport = SchematicTextParser.extractSchematicFontDiagnostics(
            parts.sheetRecord?.fields
        )
        const recordTypes = SchematicRecordTypeRegistry.summarize(records)
        const hyperlinks = SchematicHyperlinkParser.parse(records, sheet)
        const bom = AltiumSchematicDocumentReader.#bom(components)
        const { embeddedFiles, nativeStreams, opaqueRecords } = files

        return NormalizedModelSchema.attach({
            kind: 'schematic',
            fileType: 'SchDoc',
            fileName,
            summary: {
                title:
                    AltiumSchematicDocumentReader.#title(textRecords) ||
                    stripExtension(fileName),
                componentCount: components.length,
                lineCount: drawing.lineCount,
                textCount: rows.texts.length,
                ...(hyperlinks.length
                    ? { hyperlinkCount: hyperlinks.length }
                    : {}),
                recordTypeCount: recordTypes.length,
                bomRowCount: bom.length,
                ...(nativeStreams?.summary?.streamCount
                    ? { nativeStreamCount: nativeStreams.summary.streamCount }
                    : {}),
                opaqueRecordCount: opaqueRecords.length
            },
            diagnostics: AltiumSchematicDocumentReader.#diagnostics(
                parts,
                fontReport
            ),
            schematic: {
                sheet,
                recordTypes,
                ...(fontReport.fontFallbacks.length
                    ? { renderDiagnostics: fontReport }
                    : {}),
                lines: rows.lines,
                polygons: rows.polygons,
                rectangles: rows.rectangles,
                roundedRectangles: rows.roundedRectangles,
                regions: rows.regions,
                ellipses: rows.ellipses,
                arcs: rows.arcs,
                beziers: rows.beziers,
                pies: rows.pies,
                ieeeSymbols: rows.ieeeSymbols,
                directives: objects.directives,
                ...AltiumSchematicDocumentReader.#present({
                    directiveSemantics: objects.directiveSemantics
                }),
                texts: rows.texts,
                textFrames: rows.textFrames,
                ...(hyperlinks.length ? { hyperlinks } : {}),
                components,
                pins: rows.pins,
                ports,
                crosses: objects.crosses,
                sheetSymbols: objects.sheetSymbols,
                sheetEntries: objects.sheetEntries,
                junctions,
                busEntries: objects.busEntries,
                images: files.images,
                ...(parts.isView
                    ? {}
                    : {
                          imageDiagnostics:
                              SchematicImageDiagnosticsBuilder.build({
                                  images: files.images
                              })
                      }),
                ...(files.thumbnails.length
                    ? { thumbnails: files.thumbnails }
                    : {}),
                nets: objects.nets,
                ownership: parts.ownership,
                ...AltiumSchematicDocumentReader.#present({
                    template,
                    harnesses: sidecars.harnesses,
                    implementations: sidecars.implementations,
                    codeSymbols: sidecars.codeSymbols,
                    displayModes: sidecars.displayModes,
                    bindings: sidecars.bindings,
                    crossSheetConnectors: sidecars.crossSheetConnectors,
                    repeatedChannels: sidecars.repeatedChannels,
                    embeddedFiles:
                        embeddedFiles?.files?.length ||
                        embeddedFiles?.diagnostics?.length
                            ? embeddedFiles
                            : null,
                    nativeStreams,
                    opaqueRecords: opaqueRecords.length ? opaqueRecords : null
                }),
                ...(parts.isView
                    ? {}
                    : AltiumSchematicDocumentReader.#reports(parts))
            },
            bom
        })
    }

    /**
     * Builds the reports about a schematic.
     * @param {Record<string, any>} parts Everything that was read.
     * @returns {{ qa: Record<string, any>, connectivityQa: Record<string, any> }}
     */
    static #reports({ records, sheet, drawing, objects, sidecars }) {
        const { rows, ports, junctions } = drawing

        return {
            qa: SchematicQaReportBuilder.build({
                records,
                sheet,
                lines: rows.lines,
                texts: rows.texts
            }),
            connectivityQa: AltiumSchematicConnectivityReport.build({
                nets: objects.nets,
                lines: rows.lines,
                texts: rows.texts,
                pins: rows.pins,
                ports,
                junctions,
                sheetEntries: objects.sheetEntries,
                harnesses: sidecars.harnesses
            })
        }
    }

    /**
     * Applies the last stages of the historical parser to a model.
     * @param {Record<string, any>} document Native renderer model.
     * @param {ArrayBuffer} arrayBuffer Document bytes.
     * @returns {Record<string, any>}
     */
    static #finished(document, arrayBuffer) {
        return AltiumSchematicPackedImageResolver.hydrate(
            AltiumSchematicFreeGraphicStrokeNormalizer.normalize(
                AltiumSchematicSheetBoundsNormalizer.normalize(
                    AltiumSchematicArcAngleNormalizer.normalize(document)
                )
            ),
            arrayBuffer
        )
    }

    /**
     * Lists what the parser has to say about a document.
     * @param {Record<string, any>} parts Everything that was read.
     * @param {{ fontFallbacks: Record<string, any>[] }} fontReport Report about the fonts of the sheet.
     * @returns {Record<string, any>[]}
     */
    static #diagnostics(parts, { fontFallbacks }) {
        const recovered = (count, what) => ({
            severity: 'info',
            message: 'Recovered ' + count + ' ' + what
        })

        return [
            recovered(parts.records.length, 'printable schematic records.'),
            recovered(parts.components.length, 'schematic components.'),
            recovered(
                parts.drawing.rows.lines.length,
                'drawable line segments.'
            ),
            ...(parts.sheetRecord
                ? []
                : [
                      {
                          severity: 'warning',
                          message:
                              'Sheet metadata record 31 was not found. Using fallback dimensions.'
                      }
                  ]),
            ...fontFallbacks.map((fallback) => ({
                severity: fallback.severity,
                code: fallback.code,
                fontId: fallback.fontId,
                sourceFamily: fallback.sourceFamily,
                resolvedFamily: fallback.resolvedFamily,
                message: fallback.message
            })),
            ...parts.files.diagnostics,
            ...parts.objects.netDiagnostics,
            ...parts.files.embeddedFileDiagnostics
        ]
    }

    /**
     * Reads the title of a sheet from the text of that name.
     * @param {{ fields: Record<string, string | string[]> }[]} textRecords Records with a text.
     * @returns {string} Title, or an empty string.
     */
    static #title(textRecords) {
        const record = textRecords.find(
            ({ fields }) => getField(fields, 'Name').toLowerCase() === 'title'
        )

        return record ? getDisplayText(record.fields) : ''
    }

    /**
     * Groups the placed parts of one source and value into the rows of a
     * parts list, in the order of their designators.
     * @param {Record<string, any>[]} components Placed parts.
     * @returns {{ designators: string[], quantity: number, pattern: string, source: string, value: string }[]}
     */
    static #bom(components) {
        const groups = new Map()
        const compare = (left, right) =>
            left.localeCompare(right, undefined, BY_NUMBER)

        for (const { designator, libReference, value } of components) {
            const row = {
                designators: [],
                quantity: 0,
                pattern: '',
                source: libReference,
                value: value || libReference
            }
            const key = [row.pattern, row.source, row.value].join('::')
            if (!groups.has(key)) groups.set(key, row)

            groups.get(key).designators.push(designator)
            groups.get(key).quantity += 1
        }

        const rows = [...groups.values()]
        for (const row of rows) row.designators.sort(compare)

        return rows.sort((left, right) =>
            compare(left.designators[0], right.designators[0])
        )
    }

    /**
     * Drops the entries of a section that a schematic does not have.
     * @param {Record<string, any>} section Entries by their key in the model.
     * @returns {Record<string, any>}
     */
    static #present(section) {
        return Object.fromEntries(
            Object.entries(section).filter(([, value]) => value)
        )
    }
}

Object.freeze(AltiumSchematicDocumentReader.prototype)
Object.freeze(AltiumSchematicDocumentReader)
