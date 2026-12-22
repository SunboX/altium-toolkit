// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumNativeDocumentReader } from './AltiumNativeDocumentReader.mjs'
import { AltiumPcbAsciiBoard } from './AltiumPcbAsciiBoard.mjs'
import { AltiumPcbComponentComments } from './AltiumPcbComponentComments.mjs'
import { AltiumPcbCopperLayers } from './AltiumPcbCopperLayers.mjs'
import { AltiumPcbDrawingLayers } from './AltiumPcbDrawingLayers.mjs'
import { AltiumPcbFillCorners } from './AltiumPcbFillCorners.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { AltiumPcbOutlineExtremes } from './AltiumPcbOutlineExtremes.mjs'
import { AltiumPcbPadNames } from './AltiumPcbPadNames.mjs'
import { AltiumPcbRegionRecords } from './AltiumPcbRegionRecords.mjs'
import { AltiumPcbShortRecords } from './AltiumPcbShortRecords.mjs'
import { AltiumPcbStoredOutline } from './AltiumPcbStoredOutline.mjs'
import { AltiumPcbTextDesignators } from './AltiumPcbTextDesignators.mjs'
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

/** Reads native MODEL headers alongside the historical PCB extraction. */
export class AltiumPcbBodyRecordReader {
    /**
     * Parses a document, retaining board-body ownership before PCB indexing.
     * @param {string} fileName Source filename.
     * @param {ArrayBuffer} buffer Document bytes.
     * @param {Function} [report] Active document phase observer.
     * @returns {object} Native document.
     */
    static parseDocument(fileName, buffer, report) {
        const isBoard = /\.pcbdoc$/i.test(fileName)
        const textStreams = isBoard ? AltiumPcbAsciiBoard.streams(buffer) : null
        if (
            !textStreams &&
            !(isBoard && PcbStreamExtractor.isCompoundDocument(buffer))
        ) {
            const document = AltiumNativeDocumentReader.read(fileName, buffer)
            AltiumPcbComponentComments.apply(document.pcb?.components)
            return document
        }
        const streams =
            textStreams ||
            AltiumPcbBodyRecordReader.#compoundStreams(buffer, report)
        report?.('decode')
        const extraction = AltiumPcbShortRecords.extract(streams)
        AltiumPcbStackThickness.normalizeLayers(extraction.records)
        AltiumPcbOutlineExtremes.apply(extraction.records)
        const regionWarnings = AltiumPcbRegionRecords.applyToBoard(
            streams,
            extraction
        )
        const bodies = AltiumPcbBodyRecordReader.read(streams)
        if (bodies) extraction.embeddedModels.componentBodies = bodies
        const texts = AltiumPcbTextRecords.read(streams, extraction)
        if (texts) extraction.binaryPrimitives.texts = texts
        const namedByText = AltiumPcbTextDesignators.apply(
            extraction.records,
            texts
        )
        AltiumPcbPadNames.apply(
            extraction.binaryPrimitives.pads,
            extraction.rawRecords
        )
        AltiumPcbFillCorners.apply(
            extraction.binaryPrimitives.fills,
            extraction.rawRecords
        )
        AltiumPcbKeepouts.apply(
            extraction.binaryPrimitives,
            extraction.rawRecords
        )
        AltiumPcbBodyRecordReader.#normalizePrimitiveOwners(
            extraction.binaryPrimitives,
            report
        )
        // The streams of a text board stand in for the file, which holds no
        // binary records that a report could show.
        if (textStreams) {
            extraction.rawRecords = []
            extraction.nativeStreams = null
        }
        report?.('index')
        const outline = AltiumPcbStoredOutline.read(extraction.records)
        const document = PcbModelParser.parse(
            fileName,
            outline?.records || extraction.records,
            extraction
        )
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
     * Reads all streams of a compound document.
     * @param {ArrayBuffer} buffer Document bytes.
     * @param {Function} [report] Active document phase observer.
     * @returns {Map<string, Uint8Array>} Streams by their names.
     */
    static #compoundStreams(buffer, report) {
        const compound = OleCompoundDocument.fromArrayBuffer(buffer)
        const streams = new Map()
        const names = compound.listStreams()
        report?.('streams', 0, names.length)
        for (const name of names) {
            streams.set(name, compound.getStream(name))
            report?.('streams', streams.size, names.length)
        }

        return streams
    }

    /**
     * Omits absent optional links before numeric ownership and routing indexes
     * are built. The binary decoder represents Altium's no-owner value as null.
     * @param {Record<string, object[]>} collections Freshly decoded primitives.
     * @param {Function} [report] Active document phase observer.
     */
    static #normalizePrimitiveOwners(collections, report) {
        const groups = Object.values(collections)
        const total = report
            ? groups.reduce((sum, group) => sum + group.length, 0)
            : 0
        let completed = 0
        report?.('records', 0, total)
        for (const primitives of groups) {
            for (const primitive of primitives) {
                for (const key of [
                    'componentIndex',
                    'netIndex',
                    'polygonIndex',
                    'ownerIndex'
                ]) {
                    if (primitive[key] === null) delete primitive[key]
                }
                if (
                    report &&
                    (++completed % 1024 === 0 || completed === total)
                ) {
                    report('records', completed, total)
                }
            }
        }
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
