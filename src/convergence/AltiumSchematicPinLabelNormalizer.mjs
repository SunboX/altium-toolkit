// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicConnectivityQaBuilder } from '../core/altium/SchematicConnectivityQaBuilder.mjs'
import { SchematicTextRunParser } from '../core/altium/SchematicTextRunParser.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicPartOwners } from './AltiumSchematicPartOwners.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { getField, parseNumericField } = ParserUtils
const PIN_RECORD = '2'
// `PinConglomerate` packs the side of a pin and what the native editor shows
// of it into one number. The lowest two bits count the quarter turns of the
// pin, the next one hides it, and the two above show its name and its number.
const SIDES = Object.freeze(['right', 'top', 'left', 'bottom'])
const HIDES_PIN = 4
const LABEL_MODES = Object.freeze([
    'hidden',
    'name-only',
    'number-only',
    'name-and-number'
])
// Findings about the pins close the finding list of the historical
// connectivity report, and their counters close its summary.
const PIN_FINDING_CODE = 'schematic.pin.'
const PIN_COUNTERS = Object.freeze([
    'hiddenPinLabelCount',
    'powerElectricalAmbiguityCount',
    'pinEndpointSymbolCount'
])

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
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic

        if (
            !Array.isArray(schematic?.pins) ||
            !Array.isArray(schematic.ownership?.records)
        ) {
            return documentModel
        }

        const labelModeOf =
            AltiumSchematicPinLabelNormalizer.#labelModeReader(schematic)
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
                  schematic:
                      AltiumSchematicPinLabelNormalizer.#withPinFindings(
                          labelled
                      )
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
     * the labels they show. Those of the display mode the part is shown in
     * lie on each other, so the labels of all of them are seen.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {(pin: Record<string, any>) => string | undefined} Label mode by pin row, undefined for a pin without a record.
     */
    static #labelModeReader(schematic) {
        const records = AltiumSchematicPinLabelNormalizer.#recordsByIdentity(
            schematic.ownership.records
        )
        let owners = null

        return (pin) => {
            const own = AltiumSchematicPinLabelNormalizer.#recordsOf(
                pin,
                records
            )

            if (own.every((record) => record.labels === own[0].labels)) {
                return LABEL_MODES[own[0]?.labels]
            }

            owners ??= AltiumSchematicPartOwners.of(schematic)
            const displayMode =
                Number(
                    owners.field(
                        owners.partOf(pin.ownerIndex, PIN_RECORD),
                        'DisplayMode'
                    )
                ) || 0
            const shown = own.filter(
                (record) => record.displayMode === displayMode
            )

            return LABEL_MODES[
                (shown.length ? shown : own).reduce(
                    (labels, record) => labels | record.labels,
                    0
                )
            ]
        }
    }

    /**
     * Groups the pin records under the identity a pin row keeps of them.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Map<string, { designator: string, displayMode: number, labels: number }[]>} Number, display mode, and label bits of the pin records by row identity.
     */
    static #recordsByIdentity(records) {
        const recordsByIdentity = new Map()

        for (const record of records) {
            if (
                AltiumSchematicNativeOwnership.recordType(record) !== PIN_RECORD
            ) {
                continue
            }

            const fields = AltiumSchematicRecordFields.view(record.fields)
            const conglomerate = parseNumericField(fields, 'PinConglomerate')

            if (!Number.isInteger(conglomerate)) continue

            const identity = AltiumSchematicPinLabelNormalizer.#identity({
                ownerIndex: getField(fields, 'OwnerIndex'),
                x: parseNumericField(fields, 'Location.X'),
                y: parseNumericField(fields, 'Location.Y'),
                length: parseNumericField(fields, 'PinLength'),
                orientation: SIDES[conglomerate & 3],
                name: SchematicTextRunParser.parseOptionalOverlineRuns(
                    getField(fields, 'Name')
                ).text
            })

            if (!recordsByIdentity.has(identity)) {
                recordsByIdentity.set(identity, [])
            }

            recordsByIdentity.get(identity).push({
                designator: getField(fields, 'Designator'),
                displayMode:
                    parseNumericField(fields, 'OwnerPartDisplayMode') ?? 0,
                labels: conglomerate & HIDES_PIN ? 0 : (conglomerate >> 3) & 3
            })
        }

        return recordsByIdentity
    }

    /**
     * Lists the records that one pin row can have been read from. The
     * historical parser fills in a number that a record leaves out, so a row
     * whose number no record has belongs to the records without a number.
     * @param {Record<string, any>} pin Pin row.
     * @param {Map<string, { designator: string, displayMode: number, labels: number }[]>} recordsByIdentity Pin records by row identity.
     * @returns {{ designator: string, displayMode: number, labels: number }[]}
     */
    static #recordsOf(pin, recordsByIdentity) {
        const records =
            recordsByIdentity.get(
                AltiumSchematicPinLabelNormalizer.#identity(pin)
            ) ?? []
        const numbered = records.filter(
            (record) => record.designator === String(pin.designator ?? '')
        )

        return numbered.length
            ? numbered
            : records.filter((record) => !record.designator)
    }

    /**
     * Builds the identity a pin row and its record have in common: what the
     * historical parser copies from the record and never changes. That parser
     * reads coordinates and lengths without their decimals, so only the whole
     * units count.
     * @param {{ ownerIndex?: string, x?: number | null, y?: number | null, length?: number | null, orientation?: string, name?: string }} pin Pin row, or the fields of a record named like those of a row.
     * @returns {string}
     */
    static #identity(pin) {
        return JSON.stringify([
            String(pin.ownerIndex ?? ''),
            Math.trunc(pin.x),
            Math.trunc(pin.y),
            Math.trunc(pin.length),
            pin.orientation,
            String(pin.name ?? '')
        ])
    }

    /**
     * Brings the connectivity report in step with the labels of the pins.
     * The historical report builder derives the findings about the pins
     * again; all other findings and counters of the report are kept.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {Record<string, any>} Original model when it carries no report, or a view with the new one.
     */
    static #withPinFindings(schematic) {
        const report = schematic.connectivityQa

        if (!Array.isArray(report?.findings) || !report.summary) {
            return schematic
        }

        const current = SchematicConnectivityQaBuilder.build({
            pins: schematic.pins
        })
        const isPinFinding = (finding) =>
            String(finding?.code || '').startsWith(PIN_FINDING_CODE)
        const findings = [
            ...report.findings.filter((finding) => !isPinFinding(finding)),
            ...current.findings.filter(isPinFinding)
        ]

        return {
            ...schematic,
            connectivityQa: {
                ...report,
                summary: Object.fromEntries([
                    ...Object.entries({
                        ...report.summary,
                        findingCount: findings.length
                    }).filter(([counter]) => !PIN_COUNTERS.includes(counter)),
                    ...PIN_COUNTERS.filter(
                        (counter) => counter in current.summary
                    ).map((counter) => [counter, current.summary[counter]])
                ]),
                findings
            }
        }
    }
}

Object.freeze(AltiumSchematicPinLabelNormalizer.prototype)
Object.freeze(AltiumSchematicPinLabelNormalizer)
