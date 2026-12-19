// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { OleCompoundDocumentWriter } from '../../src/core/ole/OleCompoundDocumentWriter.mjs'

const STREAM_HEADER =
    '|HEADER=Protel for Windows - Schematic Capture Binary File Version 5.0'
const SHEET_RECORD =
    '|RECORD=31|CustomX=400|CustomY=300|VisibleGridSize=10|SnapGridSize=5' +
    '|UseCustomSheet=T' +
    '|BorderOn=F|TitleBlockOn=F|CustomMarginWidth=10|CustomXZones=6' +
    '|CustomYZones=4|FontIdCount=1|Size1=10|FontName1=Times New Roman' +
    '|Bold1=F|Rotation1=0'

/**
 * Builds fake schematic containers whose streams use native record framing.
 */
export class SchematicNativeStreamTestFactory {
    /**
     * Returns the header record that opens a native schematic stream.
     * @returns {string}
     */
    static get streamHeader() {
        return STREAM_HEADER
    }

    /**
     * Returns one fake sheet record.
     * @returns {string}
     */
    static get sheetRecord() {
        return SHEET_RECORD
    }

    /**
     * Builds one compound document from named streams of frames.
     * @param {Record<string, (string | { frameType: number, bytes: Uint8Array })[]>} streams Frames by stream name.
     * @returns {ArrayBuffer}
     */
    static document(streams) {
        const bytes = OleCompoundDocumentWriter.write({
            streams: new Map(
                Object.entries(streams).map(([name, frames]) => [
                    name,
                    SchematicNativeStreamTestFactory.#streamBytes(frames)
                ])
            )
        })

        return bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
        )
    }

    /**
     * Builds the records of one placed part the way a native stream orders
     * them: the part, its pin and designator, then its model list with a
     * nested model, the model's map list and parameter list, and two
     * parameters of that parameter list.
     * @param {number} objectNumber Native object number of the part record.
     * @param {string} label Fake designator text.
     * @param {number} x Part x position.
     * @returns {string[]}
     */
    static partRecords(objectNumber, label, x) {
        const modelList = objectNumber + 3
        const model = objectNumber + 4
        const modelParameters = objectNumber + 6

        return [
            '|RECORD=1|LibReference=BOX_' +
                label +
                '|PartCount=2|DisplayModeCount=1|OwnerPartId=-1' +
                '|Location.X=' +
                x +
                '|Location.Y=120|CurrentPartId=1|UniqueID=UID' +
                label,
            '|RECORD=2|OwnerIndex=' +
                objectNumber +
                '|OwnerPartId=1|PinConglomerate=58|PinLength=20|Location.X=' +
                (x + 20) +
                '|Location.Y=120|Name=SIG_' +
                label +
                '|Designator=1',
            '|RECORD=34|OwnerIndex=' +
                objectNumber +
                '|IndexInSheet=-1|OwnerPartId=-1|Location.X=' +
                x +
                '|Location.Y=140|Color=8388608|FontID=1|Text=' +
                label +
                '|Name=Designator',
            '|RECORD=44|OwnerIndex=' + objectNumber,
            '|RECORD=45|OwnerIndex=' +
                modelList +
                '|IndexInSheet=-1|ModelName=SHAPE_' +
                label +
                '|ModelType=PCBLIB|DatafileCount=0|IsCurrent=T',
            '|RECORD=46|OwnerIndex=' + model,
            '|RECORD=48|OwnerIndex=' + model,
            '|RECORD=41|OwnerIndex=' +
                modelParameters +
                '|IndexInSheet=-1|OwnerPartId=-1|Name=KIND_' +
                label +
                '|Text=ALPHA|IsHidden=T',
            '|RECORD=41|OwnerIndex=' +
                modelParameters +
                '|IndexInSheet=-1|OwnerPartId=-1|Name=MAP_' +
                label +
                '|Text=BETA|IsHidden=T'
        ]
    }

    /**
     * Measures how many levels one nested hierarchy projection spans.
     * @param {{ children?: object[] }[]} nodes Hierarchy nodes of one level.
     * @returns {number}
     */
    static hierarchyLevels(nodes) {
        let levels = 0
        let level = nodes || []

        while (level.length) {
            levels += 1
            level = level.flatMap((node) => node.children || [])
        }

        return levels
    }

    /**
     * Encodes frames into one native length-prefixed stream.
     * @param {(string | { frameType: number, bytes: Uint8Array })[]} frames Text records or raw frames.
     * @returns {Uint8Array}
     */
    static #streamBytes(frames) {
        const chunks = frames.map((frame) =>
            SchematicNativeStreamTestFactory.#frameBytes(frame)
        )
        const bytes = new Uint8Array(
            chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
        )
        let offset = 0

        for (const chunk of chunks) {
            bytes.set(chunk, offset)
            offset += chunk.byteLength
        }

        return bytes
    }

    /**
     * Encodes one length-prefixed native frame.
     * @param {string | { frameType: number, bytes: Uint8Array }} frame Text record or raw frame.
     * @returns {Uint8Array}
     */
    static #frameBytes(frame) {
        const payload =
            typeof frame === 'string'
                ? new TextEncoder().encode(frame + '\0')
                : frame.bytes
        const bytes = new Uint8Array(4 + payload.byteLength)

        new DataView(bytes.buffer).setUint16(0, payload.byteLength, true)
        bytes[3] = typeof frame === 'string' ? 0 : frame.frameType
        bytes.set(payload, 4)

        return bytes
    }
}
