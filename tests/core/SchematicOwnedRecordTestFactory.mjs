// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { Parser } from '../../src/convergence/Parser.mjs'
import { AltiumParser } from '../../src/core/altium/AltiumParser.mjs'
import { SchematicNativeStreamTestFactory } from './SchematicNativeStreamTestFactory.mjs'

const FILE_NAME = 'owned-records.SchDoc'

/**
 * Builds fake schematic records that own other records, and reads the fake
 * documents made of them through the canonical and the historical parser.
 */
export class SchematicOwnedRecordTestFactory {
    /**
     * Spells every field name of one record in upper case, the way some
     * native streams store them, and keeps the field values.
     * @param {string} record Record text.
     * @returns {string}
     */
    static upperCased(record) {
        return record
            .split('|')
            .map((field) => {
                const separator = field.indexOf('=')

                return separator < 0
                    ? field
                    : field.slice(0, separator).toUpperCase() +
                          field.slice(separator)
            })
            .join('|')
    }

    /**
     * Builds one fake compound document. The primary stream opens with its
     * header and the sheet, which is native object zero.
     * @param {string[]} records Records of the primary stream after the sheet.
     * @param {string[]} [auxiliaryRecords] Records of the auxiliary stream after its header.
     * @returns {ArrayBuffer}
     */
    static document(records, auxiliaryRecords) {
        return SchematicNativeStreamTestFactory.document({
            FileHeader: [
                SchematicNativeStreamTestFactory.streamHeader,
                SchematicNativeStreamTestFactory.sheetRecord,
                ...records
            ],
            ...(auxiliaryRecords
                ? {
                      Additional: [
                          SchematicNativeStreamTestFactory.streamHeader,
                          ...auxiliaryRecords
                      ]
                  }
                : {})
        })
    }

    /**
     * Builds the record text of a schematic that is not stored as a
     * compound document.
     * @param {string[]} records Records after the sheet.
     * @returns {string}
     */
    static recordText(records) {
        return (
            '|HEADER=Schematic Document' +
            SchematicNativeStreamTestFactory.sheetRecord +
            records.join('')
        )
    }

    /**
     * Parses one fake schematic through the canonical parser.
     * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
     * @param {string} [fileName] Fake file name of the schematic.
     * @returns {Record<string, any>} Canonical document with its native model.
     */
    static parse(data, fileName = FILE_NAME) {
        return Parser.parse(
            { fileName, data },
            { extensions: ['altium.native-model'] }
        )
    }

    /**
     * Parses one fake schematic and returns its native schematic model.
     * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
     * @returns {Record<string, any>} Native schematic model.
     */
    static schematic(data) {
        return SchematicOwnedRecordTestFactory.parse(data).extensions.altium
            .native.schematic
    }

    /**
     * Parses one fake schematic through the preserved historical parser.
     * @param {ArrayBuffer | string} data Fake schematic bytes or record text.
     * @param {string} [fileName] Fake file name of the schematic.
     * @returns {Record<string, any>} Historical document model.
     */
    static historicalDocument(data, fileName = FILE_NAME) {
        return AltiumParser.parseArrayBuffer(
            fileName,
            typeof data === 'string'
                ? new TextEncoder().encode(data).buffer
                : data
        )
    }

    /**
     * Builds one fake part record without owned records.
     * @param {number} indexInSheet Drawing order of the part.
     * @param {string} label Fake part label.
     * @param {number} x Part x position.
     * @returns {string}
     */
    static part(indexInSheet, label, x) {
        return (
            '|RECORD=1|IndexInSheet=' +
            indexInSheet +
            '|LibReference=BOX_' +
            label +
            '|PartCount=2|DisplayModeCount=1|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=120|CurrentPartId=1|UniqueID=UID' +
            label
        )
    }

    /**
     * Builds one fake placed part followed by the designator it owns.
     * @param {number} objectNumber Native object number of the part record.
     * @param {string} designator Designator text.
     * @param {number} x Part x position.
     * @param {{ library?: string, uniqueId?: string, partCount?: number, partId?: number }} [options] Library component, unique id, stated part count and number of the placed part.
     * @returns {string[]}
     */
    static designatedPart(objectNumber, designator, x, options = {}) {
        const {
            library = 'BOX',
            uniqueId = 'UID' + objectNumber,
            partCount = 2,
            partId = 1
        } = options

        return [
            '|RECORD=1|LibReference=' +
                library +
                '|PartCount=' +
                partCount +
                '|DisplayModeCount=1|OwnerPartId=-1|Location.X=' +
                x +
                '|Location.Y=120|CurrentPartId=' +
                partId +
                (uniqueId ? '|UniqueID=' + uniqueId : ''),
            '|RECORD=34|OwnerIndex=' +
                objectNumber +
                '|IndexInSheet=-1|OwnerPartId=-1|Location.X=' +
                x +
                '|Location.Y=140|Color=8388608|FontID=1|Text=' +
                designator +
                '|Name=Designator'
        ]
    }

    /**
     * Builds one fake pin record with its electrical end 20 units right of
     * the given position.
     * @param {number} owner Owner index of the pin.
     * @param {string} number Pin number.
     * @param {number} x Pin x position.
     * @param {number} y Pin y position.
     * @param {number} [partId] Number of the part that shows the pin.
     * @returns {string}
     */
    static pin(owner, number, x, y, partId = 1) {
        return (
            '|RECORD=2|OwnerIndex=' +
            owner +
            '|OwnerPartId=' +
            partId +
            '|PinConglomerate=56|PinLength=20|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|Name=SIG_' +
            number +
            '|Designator=' +
            number
        )
    }

    /**
     * Builds one fake line record through the given points.
     * @param {string} recordType Record type: `6` draws a polyline, `27` a wire.
     * @param {number[][]} points Points as pairs of coordinates.
     * @param {string} [fields] Further fields, such as the owner and the drawing order.
     * @returns {string}
     */
    static path(recordType, points, fields = '') {
        return (
            '|RECORD=' +
            recordType +
            fields +
            '|LineWidth=1|Color=255|LocationCount=' +
            points.length +
            points
                .map(
                    ([x, y], index) =>
                        '|X' +
                        (index + 1) +
                        '=' +
                        x +
                        '|Y' +
                        (index + 1) +
                        '=' +
                        y
                )
                .join('')
        )
    }

    /**
     * Builds one fake net label record.
     * @param {number} indexInSheet Drawing order of the label.
     * @param {string} name Net name.
     * @param {number} x Label x position.
     * @param {number} y Label y position.
     * @returns {string}
     */
    static netLabel(indexInSheet, name, x, y) {
        return (
            '|RECORD=25|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|Color=128|FontID=1|Text=' +
            name
        )
    }

    /**
     * Builds one fake parameter record.
     * @param {number} owner Owner index of the parameter.
     * @param {string} name Parameter name.
     * @param {string} text Parameter value.
     * @returns {string}
     */
    static parameter(owner, name, text) {
        return (
            '|RECORD=41|OwnerIndex=' +
            owner +
            '|IndexInSheet=-1|OwnerPartId=-1|Name=' +
            name +
            '|Text=' +
            text +
            '|IsHidden=T'
        )
    }

    /**
     * Builds one fake parameter set record.
     * @param {number} indexInSheet Drawing order of the set.
     * @param {string} name Set name.
     * @param {number} x Set x position.
     * @returns {string}
     */
    static parameterSet(indexInSheet, name, x) {
        return (
            '|RECORD=43|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=200|Color=255|Name=' +
            name
        )
    }

    /**
     * Builds one fake sheet symbol record of 80 by 60 units.
     * @param {number} indexInSheet Drawing order of the symbol.
     * @param {number} x Left edge.
     * @param {number} y Top edge.
     * @returns {string}
     */
    static sheetSymbol(indexInSheet, x, y) {
        return (
            '|RECORD=15|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|XSize=80|YSize=60|Color=128|AreaColor=8454016|IsSolid=T' +
            '|UniqueID=BOX' +
            indexInSheet +
            '|SymbolType=Normal'
        )
    }

    /**
     * Builds one fake sheet entry record on the right edge of its symbol.
     * @param {number} owner Owner index of the entry.
     * @param {string} name Entry name.
     * @param {number} distance Distance from the top of the symbol in tens of units.
     * @param {string} [fields] Further fields.
     * @returns {string}
     */
    static sheetEntry(owner, name, distance, fields = '') {
        return (
            '|RECORD=16|OwnerIndex=' +
            owner +
            '|OwnerPartId=-1|Side=1|DistanceFromTop=' +
            distance +
            '|Color=128|AreaColor=8454143|TextColor=128|TextFontID=1' +
            '|TextStyle=Full|Name=' +
            name +
            '|IOType=1' +
            fields
        )
    }

    /**
     * Builds the fake record that stores the name of a sheet symbol.
     * @param {number} owner Owner index of the record.
     * @param {string} text Sheet symbol name.
     * @param {number} x Text x position.
     * @param {number} y Text y position.
     * @returns {string}
     */
    static sheetName(owner, text, x, y) {
        return SchematicOwnedRecordTestFactory.#sheetText(
            '32',
            owner,
            text,
            x,
            y
        )
    }

    /**
     * Builds the fake record that stores the child sheet file name of a
     * sheet symbol.
     * @param {number} owner Owner index of the record.
     * @param {string} text File name.
     * @param {number} x Text x position.
     * @param {number} y Text y position.
     * @returns {string}
     */
    static sheetFileName(owner, text, x, y) {
        return SchematicOwnedRecordTestFactory.#sheetText(
            '33',
            owner,
            text,
            x,
            y
        )
    }

    /**
     * Builds one fake harness connector record of 60 by 40 units.
     * @param {number} x Left edge.
     * @returns {string}
     */
    static harnessConnector(x) {
        return (
            '|RECORD=215|Location.X=' +
            x +
            '|Location.Y=200|XSize=60|YSize=40|Color=15254943' +
            '|AreaColor=15911604'
        )
    }

    /**
     * Builds one fake harness entry record of an auxiliary stream.
     * @param {number | null} owner Object number of the connector within the auxiliary stream; null stores none.
     * @param {string} name Entry name.
     * @param {number} distance Distance from the top of the connector in tens of units.
     * @param {string} [fields] Further fields.
     * @returns {string}
     */
    static harnessEntry(owner, name, distance, fields = '') {
        return (
            '|RECORD=216' +
            SchematicOwnedRecordTestFactory.#ownStreamOwner(owner) +
            '|Name=' +
            name +
            '|Side=0|DistanceFromTop=' +
            distance +
            '|Color=8388608|AreaColor=15911604|TextColor=8388608' +
            '|TextFontID=1|TextStyle=Full' +
            fields
        )
    }

    /**
     * Builds one fake harness type label record of an auxiliary stream.
     * @param {number | null} owner Object number of the connector within the auxiliary stream; null stores none.
     * @param {string} text Harness type.
     * @param {number} x Text x position.
     * @returns {string}
     */
    static harnessTypeLabel(owner, text, x) {
        return (
            '|RECORD=217' +
            SchematicOwnedRecordTestFactory.#ownStreamOwner(owner) +
            '|Location.X=' +
            x +
            '|Location.Y=210|Color=8388608|FontID=1|Text=' +
            text
        )
    }

    /**
     * Builds one fake code symbol record of 120 by 60 units.
     * @param {number} indexInSheet Drawing order of the symbol.
     * @param {number} x Left edge.
     * @returns {string}
     */
    static codeSymbol(indexInSheet, x) {
        return (
            '|RECORD=220|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=200|XSize=120|YSize=60|Color=128' +
            '|AreaColor=14745599|IsSolid=T|UniqueID=CODE' +
            indexInSheet
        )
    }

    /**
     * Builds one fake code entry record on the left edge of its symbol.
     * @param {number} owner Owner index of the entry.
     * @param {number} indexInSheet Drawing order of the entry.
     * @param {string} name Entry name.
     * @param {number} distance Distance from the top of the symbol in tens of units.
     * @returns {string}
     */
    static codeEntry(owner, indexInSheet, name, distance) {
        return (
            '|RECORD=221|OwnerIndex=' +
            owner +
            '|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Side=0|DistanceFromTop=' +
            distance +
            '|DistanceFromTop_Frac1=500000|Name=' +
            name +
            '|IOType=2|Color=128|AreaColor=14745599|TextColor=128'
        )
    }

    /**
     * Builds one fake code symbol title record.
     * @param {number} owner Owner index of the title.
     * @param {number} indexInSheet Drawing order of the title.
     * @param {string} text Title text.
     * @returns {string}
     */
    static codeTitle(owner, indexInSheet, text) {
        return (
            '|RECORD=222|OwnerIndex=' +
            owner +
            '|IndexInSheet=' +
            indexInSheet +
            '|OwnerPartId=-1|Location.X=40|Location.Y=205|FontID=1' +
            '|Color=128|Text=' +
            text
        )
    }

    /**
     * Builds one fake text record that a sheet symbol owns.
     * @param {string} recordType Record type of the text.
     * @param {number} owner Owner index of the record.
     * @param {string} text Text.
     * @param {number} x Text x position.
     * @param {number} y Text y position.
     * @returns {string}
     */
    static #sheetText(recordType, owner, text, x, y) {
        return (
            '|RECORD=' +
            recordType +
            '|OwnerIndex=' +
            owner +
            '|IndexInSheet=-1|OwnerPartId=-1|Location.X=' +
            x +
            '|Location.Y=' +
            y +
            '|Color=8388608|FontID=1|Text=' +
            text
        )
    }

    /**
     * Builds the owner fields of a record that is owned within its own
     * stream. A native stream stores no owner number for the first object.
     * @param {number | null} owner Object number within the stream; null stores none.
     * @returns {string}
     */
    static #ownStreamOwner(owner) {
        return (
            (owner === null ? '' : '|OwnerIndex=' + owner) +
            '|OwnerIndexAdditionalList=T'
        )
    }
}
