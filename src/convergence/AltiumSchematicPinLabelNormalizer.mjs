// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicPinRecords } from './AltiumSchematicPinRecords.mjs'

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

        const labelModeOf = AltiumSchematicPinLabelNormalizer.#labelModeReader(
            pinRecords ?? AltiumSchematicPinRecords.of(schematic)
        )
        const labelled = AltiumSchematicPinLabelNormalizer.withPins(
            schematic,
            (pin) => {
                const labelMode = labelModeOf(pin) ?? pin.labelMode

                return labelMode === pin.labelMode ? pin : { ...pin, labelMode }
            }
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
     * Builds the function that reads the label mode of a pin row from the
     * record of the pin. Several records of a part can differ in nothing but
     * the labels they show. Those that the native editor shows lie on each
     * other, so the labels of all of them are seen. A row that the editor
     * does not show has the labels of its visible records.
     * @param {AltiumSchematicPinRecords} pinRecords Pin records.
     * @returns {(pin: Record<string, any>) => string | undefined} Label mode by pin row, undefined for a pin without a record.
     */
    static #labelModeReader(pinRecords) {
        const recordsByKey = new Map()

        for (const record of pinRecords.list) {
            if (!recordsByKey.has(record.key)) recordsByKey.set(record.key, [])
            recordsByKey.get(record.key).push(record)
        }

        return (pin) => {
            const key = AltiumSchematicPinRecords.keysOf(pin).find((one) =>
                recordsByKey.has(one)
            )
            const own = recordsByKey.get(key) ?? []

            if (
                own.every(
                    (record) =>
                        !record.isHidden && record.labels === own[0].labels
                )
            ) {
                return AltiumSchematicPinRecords.labelMode(own[0]?.labels)
            }

            const shown = own.filter((record) => pinRecords.isShown(record))
            const seen = shown.length
                ? shown
                : own.filter((record) => !record.isHidden)

            return AltiumSchematicPinRecords.labelMode(
                seen.reduce((labels, record) => labels | record.labels, 0)
            )
        }
    }
}

Object.freeze(AltiumSchematicPinLabelNormalizer.prototype)
Object.freeze(AltiumSchematicPinLabelNormalizer)
