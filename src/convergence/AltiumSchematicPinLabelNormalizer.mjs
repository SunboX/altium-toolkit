// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicPinRecords } from './AltiumSchematicPinRecords.mjs'

// The position flags of each label independently select the font and colour.
// The low bits describe position and rotation, not the font.
const CUSTOM_FONT = 0x10
const SHOW_NAME = 1
const SHOW_NUMBER = 2

/**
 * Gives every pin the labels its record shows. The preserved historical
 * parser does not read them. It guesses from the number, the names, and the
 * sides of the pins of a part, and from the power port on a pin, whether the
 * pins show their name and their number.
 */
export class AltiumSchematicPinLabelNormalizer {
    /**
     * Returns a structurally shared document view whose pins name in
     * `labelMode` the labels that their record shows, in the pin list and in
     * the pin lists of the nets. The connectivity report describes the pins
     * with these labels as well. A pin whose record the model does not carry
     * keeps its labels.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @param {AltiumSchematicPinRecords} [pinRecords] Pin records of the document where they are read already.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel, pinRecords) {
        const schematic = documentModel?.schematic

        if (
            !Array.isArray(schematic?.pins) ||
            !Array.isArray(schematic.ownership?.records)
        ) {
            return documentModel
        }

        const labelled = AltiumSchematicPinLabelNormalizer.withPins(
            schematic,
            AltiumSchematicPinLabelNormalizer.#labelReader(
                pinRecords ?? AltiumSchematicPinRecords.of(schematic)
            )
        )

        return labelled === schematic
            ? documentModel
            : {
                  ...documentModel,
                  schematic: {
                      ...labelled,
                      ...AltiumSchematicConnectivityReport.ofPins(labelled)
                  }
              }
    }

    /**
     * Returns a structurally shared schematic view with changed pin rows. A
     * net lists a row of the model itself or a copy of it. A row that both
     * list is changed once, so they share the new row as well.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {(pin: Record<string, any>) => Record<string, any>} change Returns the new row for a pin row, or the row itself to keep it.
     * @returns {Record<string, any>} Original model when every row is kept, or a view with the new rows.
     */
    static withPins(schematic, change) {
        const changes = new Map()
        const changed = (pins) => {
            for (const pin of pins) {
                if (!changes.has(pin)) changes.set(pin, change(pin))
            }

            return pins.some((pin) => changes.get(pin) !== pin)
                ? pins.map((pin) => changes.get(pin))
                : pins
        }
        const pins = changed(schematic.pins)
        const nets = Array.isArray(schematic.nets) ? schematic.nets : []
        const changedNets = nets.map((net) => {
            if (!Array.isArray(net?.pins)) return net

            const netPins = changed(net.pins)

            return netPins === net.pins ? net : { ...net, pins: netPins }
        })
        const keepsNets = changedNets.every((net, index) => net === nets[index])

        if (pins === schematic.pins && keepsNets) return schematic

        return {
            ...schematic,
            pins,
            ...(keepsNets ? {} : { nets: changedNets })
        }
    }

    /**
     * Builds the function that reads the labels and their fonts from the
     * record of the pin. Several records of a part can differ in nothing but
     * the labels they show. Those that the native editor shows lie on each
     * other, so the labels of all of them are seen. A row that the editor
     * does not show has the labels of its visible records.
     * @param {AltiumSchematicPinRecords} pinRecords Pin records.
     * @returns {(pin: Record<string, any>) => Record<string, any>} Pin with its visible labels and font references.
     */
    static #labelReader(pinRecords) {
        const recordsByKey = new Map()

        for (const record of pinRecords.list) {
            if (!recordsByKey.has(record.key)) recordsByKey.set(record.key, [])
            recordsByKey.get(record.key).push(record)
        }

        return (pin) => {
            const key = AltiumSchematicPinRecords.keysOf(pin).find((one) =>
                recordsByKey.has(one)
            )
            const own = recordsByKey.get(key)
            if (!own) return pin

            let seen = own
            if (own.length > 1 || own[0].isHidden) {
                const shown = own.filter((record) => pinRecords.isShown(record))
                seen = shown.length
                    ? shown
                    : own.filter((record) => !record.isHidden)
            }

            // Coincident pins can supply the two labels in separate records.
            const name = seen.find((record) => record.labels & SHOW_NAME)
            const number = seen.find((record) => record.labels & SHOW_NUMBER)
            const labelMode = AltiumSchematicPinRecords.labelMode(
                (name ? SHOW_NAME : 0) | (number ? SHOW_NUMBER : 0)
            )
            const nameStyle = AltiumSchematicPinLabelNormalizer.#font(
                name?.fields,
                'Name'
            )
            const numberStyle = AltiumSchematicPinLabelNormalizer.#font(
                number?.fields,
                'Designator'
            )

            if (pin.labelMode === labelMode && !nameStyle && !numberStyle) {
                return pin
            }

            const settings = { labelMode, ...nameStyle, ...numberStyle }
            return Object.keys(settings).every(
                (key) => pin[key] === settings[key]
            )
                ? pin
                : { ...pin, ...settings }
        }
    }

    /**
     * Reads the enabled font and text colour for just one of the pin labels.
     * @param {Record<string, string | string[]> | undefined} fields Pin record.
     * @param {'Name' | 'Designator'} label Stored label prefix.
     * @returns {Record<string, number | string> | undefined} Optional pin fields.
     */
    static #font(fields, label) {
        if (!fields) return undefined

        const flags = ParserUtils.parseNumericField(
            fields,
            'Pin' + label + '_PositionConglomerate'
        )
        if (!(flags & CUSTOM_FONT)) return undefined

        const prefix = label.toLowerCase()
        const id = Number(ParserUtils.getField(fields, label + '_CustomFontID'))
        const color = ParserUtils.toColor(fields[label + '_CustomColor'], '')
        return {
            ...(Number.isSafeInteger(id) && id > 0
                ? { [prefix + 'FontId']: id }
                : {}),
            ...(color ? { [prefix + 'Color']: color } : {})
        }
    }
}

Object.freeze(AltiumSchematicPinLabelNormalizer.prototype)
Object.freeze(AltiumSchematicPinLabelNormalizer)
