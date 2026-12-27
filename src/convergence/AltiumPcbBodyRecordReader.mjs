// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { AltiumNativeDocumentReader } from './AltiumNativeDocumentReader.mjs'
import { AltiumPcbAsciiBoard } from './AltiumPcbAsciiBoard.mjs'
import { AltiumPcbComponentComments } from './AltiumPcbComponentComments.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDrawingLayers } from './AltiumPcbDrawingLayers.mjs'
import { AltiumPcbFillCorners } from './AltiumPcbFillCorners.mjs'
import { AltiumPcbHeldPrimitives } from './AltiumPcbHeldPrimitives.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { AltiumPcbOutlineExtremes } from './AltiumPcbOutlineExtremes.mjs'
import { AltiumPcbOwnerLinks } from './AltiumPcbOwnerLinks.mjs'
import { AltiumPcbPadNames } from './AltiumPcbPadNames.mjs'
import { AltiumPcbRegionRecords } from './AltiumPcbRegionRecords.mjs'
import { AltiumPcbShortRecords } from './AltiumPcbShortRecords.mjs'
import { AltiumPcbStoredOutline } from './AltiumPcbStoredOutline.mjs'
import { AltiumPcbTextDesignators } from './AltiumPcbTextDesignators.mjs'
import { AltiumPcbTextFonts } from './AltiumPcbTextFonts.mjs'
import { AltiumPcbTextRecords } from './AltiumPcbTextRecords.mjs'
import { AltiumPcbStackThickness } from './AltiumPcbStackThickness.mjs'
import { AltiumRecordReader } from './AltiumRecordReader.mjs'
import { PcbEmbeddedModelExtractor } from '../core/altium/PcbEmbeddedModelExtractor.mjs'
import { PcbModelParser } from '../core/altium/PcbModelParser.mjs'
import { PcbShapeBasedBodyGeometryParser } from '../core/altium/PcbShapeBasedBodyGeometryParser.mjs'
import { PcbStreamExtractor } from '../core/altium/PcbStreamExtractor.mjs'
import { PrintableTextDecoder } from '../core/altium/PrintableTextDecoder.mjs'
import { OleCompoundDocument } from '../core/ole/OleCompoundDocument.mjs'

const BODY_STREAM = 'ComponentBodies6/Data'
const SHAPE_STREAM = 'ShapeBasedComponentBodies6/Data'

/** Shares of the time that the steps of reading a board take. */
const STREAM_SHARE = 0.03
const DECODE_SHARE = 0.56
const OBJECT_SHARE = 0.1
const OWNER_SHARE = 0.05
const INDEX_SHARE = 0.14

/** Reads native MODEL headers alongside the historical PCB extraction. */
export class AltiumPcbBodyRecordReader {
    /**
     * Parses a document, retaining board-body ownership before PCB indexing.
     * @param {string} fileName Source filename.
     * @param {ArrayBuffer} buffer Document bytes.
     * @param {{ isView?: boolean }} [options] Whether the reports about a document may be missing, because viewers do not get them.
     * @returns {object} Native document.
     */
    static parseDocument(fileName, buffer, { isView = false } = {}) {
        const isBoard = /\.pcbdoc$/i.test(fileName)
        const textStreams = isBoard ? AltiumPcbAsciiBoard.streams(buffer) : null
        if (
            !textStreams &&
            !(isBoard && PcbStreamExtractor.isCompoundDocument(buffer))
        ) {
            const document = AltiumNativeDocumentReader.read(fileName, buffer, {
                isView,
                isStated: true
            })
            AltiumPcbComponentComments.apply(document.pcb?.components)
            return document
        }
        const streams =
            textStreams ||
            WorkProgress.part(
                STREAM_SHARE,
                () => AltiumPcbBodyRecordReader.#compoundStreams(buffer),
                'streams'
            )
        const extraction = WorkProgress.part(
            DECODE_SHARE,
            () => AltiumPcbShortRecords.extract(streams, { isView }),
            'decode'
        )
        const { regionWarnings, bodies, texts, namedByText } =
            WorkProgress.part(OBJECT_SHARE, () =>
                AltiumPcbBodyRecordReader.#completeObjects(streams, extraction)
            )
        WorkProgress.part(
            OWNER_SHARE,
            () => AltiumPcbOwnerLinks.normalize(extraction.binaryPrimitives),
            'records'
        )
        // The streams of a text board stand in for the file, which holds no
        // binary records that a report could show.
        if (textStreams) {
            extraction.rawRecords = []
            extraction.nativeStreams = null
        }
        const outline = AltiumPcbStoredOutline.read(extraction.records)
        const held = isView
            ? new AltiumPcbHeldPrimitives(extraction, {
                  hasOutline: Boolean(outline)
              })
            : null
        const document = WorkProgress.part(
            INDEX_SHARE,
            () =>
                PcbModelParser.parse(
                    fileName,
                    outline?.records || extraction.records,
                    held?.extraction || extraction
                ),
            'index'
        )
        held?.restore(document)
        outline?.restore(document)
        document.diagnostics.push(...regionWarnings)
        AltiumPcbFillCorners.followMirroredBoxes(document.pcb.fills)
        const copperLayerIds = AltiumPcbCopperLayers.read(extraction.records)
        if (copperLayerIds.length) document.pcb.copperLayerIds = copperLayerIds
        const layerKinds = AltiumPcbDrawingLayers.read(extraction.records)
        if (Object.keys(layerKinds).length) {
            document.pcb.mechanicalLayerKinds = layerKinds
        }
        if (textStreams) AltiumPcbAsciiBoard.describeSource(document)
        // The compatibility parser infers visibility for older text records.
        // For modern records the explicit role and owner flags take priority.
        if (texts) {
            document.pcb.texts.forEach((text, index) => {
                if (typeof texts[index].visible === 'boolean')
                    text.visible = texts[index].visible
            })
        }
        AltiumPcbTextDesignators.finish(document, namedByText)
        AltiumPcbComponentComments.apply(document.pcb.components, texts)
        if (bodies) {
            // Framed contour vertices are absolute PCB coordinates, even when
            // the authored model origin is far from the polygon's center.
            const { minY, heightMil } = document.pcb.boardOutline
            const mirrorY = 2 * minY + heightMil
            document.pcb.componentBodies.forEach((body, index) => {
                const vertices = bodies[index].staticGeometry?.verticesMil
                if (vertices) {
                    body.staticGeometry.verticesMil = vertices.map(
                        ({ x, y }) => ({ x, y: mirrorY - y })
                    )
                }
            })
        }
        return document
    }

    /**
     * Completes the objects of an extraction with what the historical
     * extractor does not read.
     * @param {Map<string, Uint8Array>} streams Streams by their names.
     * @param {Record<string, any>} extraction Extraction, whose objects change in place.
     * @returns {{ regionWarnings: object[], bodies: object[] | null, texts: object[] | null, namedByText: ReturnType<typeof AltiumPcbTextDesignators.apply> }} Warnings, and the objects that are needed again once the board is indexed.
     */
    static #completeObjects(streams, extraction) {
        const { records, rawRecords, binaryPrimitives } = extraction
        AltiumPcbStackThickness.normalizeLayers(records)
        AltiumPcbOutlineExtremes.apply(records)
        const regionWarnings = AltiumPcbRegionRecords.applyToBoard(
            streams,
            extraction
        )
        const bodies = AltiumPcbBodyRecordReader.read(streams)
        if (bodies) extraction.embeddedModels.componentBodies = bodies
        const texts = AltiumPcbTextRecords.read(streams, extraction)
        if (texts) binaryPrimitives.texts = texts
        AltiumPcbTextFonts.apply(binaryPrimitives.texts)
        const namedByText = AltiumPcbTextDesignators.apply(records, texts)
        AltiumPcbPadNames.apply(binaryPrimitives.pads, rawRecords)
        AltiumPcbFillCorners.apply(binaryPrimitives.fills, rawRecords)
        AltiumPcbKeepouts.apply(binaryPrimitives, rawRecords)

        return { regionWarnings, bodies, texts, namedByText }
    }

    /**
     * Reads all streams of a compound document.
     * @param {ArrayBuffer} buffer Document bytes.
     * @returns {Map<string, Uint8Array>} Streams by their names.
     */
    static #compoundStreams(buffer) {
        const compound = OleCompoundDocument.fromArrayBuffer(buffer)
        const streams = new Map()
        const names = compound.listStreams()
        for (const name of names) {
            streams.set(name, compound.getStream(name))
            WorkProgress.count(streams.size, names.length)
        }

        return streams
    }

    /**
     * Merges parallel body streams by full placement identity and multiplicity.
     * Unframed streams retain the legacy extraction.
     * @param {Map<string, Uint8Array>} streams PCB streams.
     * @returns {object[] | null} Native bodies or null for compatibility inputs.
     */
    static read(streams) {
        const merged = []
        const shapeCounts = new Map()
        for (const stream of [SHAPE_STREAM, BODY_STREAM]) {
            const bytes = streams.get(stream)
            if (!bytes?.length) continue
            const view = new DataView(
                bytes.buffer,
                bytes.byteOffset,
                bytes.byteLength
            )
            let offset = 0
            while (offset < bytes.length) {
                if (offset + 27 > bytes.length || bytes[offset] !== 12)
                    return null
                const end = offset + 5 + view.getUint32(offset + 1, true)
                const textStart = offset + 27
                const textEnd = textStart + view.getUint32(offset + 23, true)
                if (textEnd > end || end > bytes.length || textEnd <= textStart)
                    return null
                const payload = bytes.subarray(textStart, textEnd)
                const terminator = payload.indexOf(0)
                const fields =
                    terminator < 0 ? payload : payload.subarray(0, terminator)
                const record = PcbEmbeddedModelExtractor.extractFromStreams(
                    new Map([[BODY_STREAM, fields]])
                ).componentBodies[0]
                // A framed primitive may carry only mechanical metadata. Its
                // validated length still locates the next body and its owner.
                if (!record) {
                    offset = end
                    continue
                }
                const props = AltiumRecordReader.readRecord(
                    PrintableTextDecoder.decodeBytes(fields)
                ).fields
                const owner = view.getUint16(offset + 12, true)
                if (owner !== 0xffff) record.componentIndex = owner
                if (
                    props.BODYPROJECTION === '0' ||
                    props.BODYPROJECTION === '1'
                ) {
                    record.projectionSide =
                        props.BODYPROJECTION === '1' ? 'bottom' : 'top'
                }
                record.sourceStream = stream
                const key = JSON.stringify([
                    owner,
                    record.projectionSide,
                    record.modelId,
                    record.checksum,
                    record.positionMil,
                    record.rotationDeg,
                    record.modelRotationDeg,
                    record.dzMil
                ])
                const copies = shapeCounts.get(key) || 0
                if (stream === BODY_STREAM && copies) {
                    shapeCounts.set(key, copies - 1)
                } else {
                    if (stream === SHAPE_STREAM)
                        shapeCounts.set(key, copies + 1)
                    if (!record.embedded) {
                        const vertexStart =
                            terminator < 0
                                ? textEnd
                                : textStart + terminator + 1
                        const vertices = AltiumPcbBodyRecordReader.#vertices(
                            view,
                            vertexStart,
                            end,
                            stream === SHAPE_STREAM
                        )
                        record.staticGeometry =
                            PcbShapeBasedBodyGeometryParser.buildStaticGeometry(
                                props,
                                vertices
                            )
                    }
                    merged.push(record)
                }
                offset = end
            }
        }
        return merged.length ? merged : null
    }

    /** Reads absolute board vertices from a bounded legacy or shape-based contour. */
    static #vertices(view, offset, end, shapeBased) {
        if (offset + 4 > end) return []
        const count = view.getUint32(offset, true)
        const stride = shapeBased ? 37 : 16
        const start = offset + 4
        if (count < 3 || start + count * stride > end) return []
        const vertices = []
        for (let i = 0; i < count; i++) {
            const p = start + i * stride
            const x = shapeBased
                ? view.getInt32(p + 1, true)
                : view.getFloat64(p, true)
            const y = shapeBased
                ? view.getInt32(p + 5, true)
                : view.getFloat64(p + 8, true)
            if (!Number.isFinite(x) || !Number.isFinite(y)) return []
            vertices.push({ x: x / 10000, y: y / 10000 })
        }
        return vertices
    }
}
