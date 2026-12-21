// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { AltiumRecordFieldView } from './AltiumRecordFieldView.mjs'
import { AltiumSchematicConnectivityReport } from './AltiumSchematicConnectivityReport.mjs'
import { AltiumSchematicFractionCompanions } from './AltiumSchematicFractionCompanions.mjs'
import { AltiumSchematicHistoricalSelection } from './AltiumSchematicHistoricalSelection.mjs'
import { AltiumSchematicPartOwners } from './AltiumSchematicPartOwners.mjs'
import { AltiumSchematicRecordRows } from './AltiumSchematicRecordRows.mjs'
import { AltiumSchematicSheetFormat } from './AltiumSchematicSheetFormat.mjs'
import { AltiumSchematicSheetSizeInput } from './AltiumSchematicSheetSizeInput.mjs'

const { getField, parseNumericField } = ParserUtils
// Row lists of the model that hold what the records of a part draw.
const ROW_KINDS = Object.freeze([
    'lines',
    'polygons',
    'rectangles',
    'roundedRectangles',
    'regions',
    'ellipses',
    'arcs',
    'beziers',
    'pies',
    'ieeeSymbols',
    'texts',
    'textFrames',
    'pins'
])

/**
 * Shows every placed part of a schematic in the part and the display mode
 * that its record names: its body, its texts and its pins, and so its nets.
 * A symbol of several parts or modes stores the objects of all of them. The
 * preserved historical parser takes the first mode after the normal one when
 * a part stores none or the normal one, leaves out every object with a mode
 * when another object of the part names none, and lets a later part take the
 * owner of an earlier one when it matches parts to owners by place. The rule
 * is simple instead: a missing field means 0, on the part and on its objects,
 * a mode that the symbol does not have means the first one, and an object
 * under a negative part id belongs to the placed part as a whole.
 *
 * For every owner whose records the parser and the rule draw differently,
 * the stage builds the rows of the whole sheet from its records twice with
 * the functions of the parser: once with the parser's own choice, which has
 * to give the rows of that owner in the model exactly, and once with the
 * rule. Only an owner whose rows it can build again in this way gets the
 * rows of the rule, so a model that a later stage has changed, or one that
 * this stage has already shown, stays as it is.
 */
export class AltiumSchematicShownPartNormalizer {
    /**
     * Ownership rows of the schematics in which every part already shows
     * what its record names, with the number of their parts. Which owners
     * need the rows of the rule follows from the records alone where the
     * owner indexes are native object numbers, so every later view of such a
     * schematic, such as the one that the facade draws, is left as it is at
     * once.
     * @type {WeakMap<object[], number>}
     */
    static #settled = new WeakMap()

    /**
     * Returns a structurally shared document view in which every placed part
     * shows the part and the display mode that its record names.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const records = schematic?.ownership?.records

        if (
            !Array.isArray(records) ||
            !Array.isArray(schematic.components) ||
            !schematic.components.length ||
            !ROW_KINDS.every(
                (kind) =>
                    schematic[kind] === undefined ||
                    Array.isArray(schematic[kind])
            )
        ) {
            return documentModel
        }
        if (
            AltiumSchematicShownPartNormalizer.#settled.get(records) ===
            schematic.components.length
        ) {
            return documentModel
        }

        const owners = AltiumSchematicPartOwners.of(schematic)

        for (const selection of AltiumSchematicShownPartNormalizer.#selections(
            records
        )) {
            // Every reading chooses the same records, but for the places
            // by which the parser matches parts to owners.
            const affected = AltiumSchematicShownPartNormalizer.#affected(
                selection,
                owners
            )
            if (!affected.size) {
                if (owners.isNative) {
                    AltiumSchematicShownPartNormalizer.#settled.set(
                        records,
                        schematic.components.length
                    )
                }
                return documentModel
            }

            const shown = AltiumSchematicShownPartNormalizer.#shown(
                schematic,
                selection,
                owners,
                affected
            )

            if (shown) return { ...documentModel, ...shown(documentModel) }
        }

        return documentModel
    }

    /**
     * Gives the choices that the historical parser may have made, one by one.
     * The reader of the schematic knows its choice; for any other model, it
     * follows from the ways the records may have been read.
     * @param {Record<string, any>[]} records Ownership rows in file order.
     * @returns {Generator<AltiumSchematicHistoricalSelection>}
     */
    static *#selections(records) {
        const made = AltiumSchematicHistoricalSelection.take(records)
        if (made) yield made

        for (const reading of AltiumSchematicShownPartNormalizer.#readings(
            records
        )) {
            yield AltiumSchematicHistoricalSelection.of(reading)
        }
    }

    /**
     * Gives the ways the historical parser may have read the records, one by
     * one: with the decimals of numbers joined or as stored, and with the
     * sheet record as the input stage stated it or as stored. Readings that
     * read alike come once.
     * @param {Record<string, any>[]} records Ownership rows in file order.
     * @returns {Generator<{ fields: Record<string, string | string[]>, recordIndex: number }[]>}
     */
    static *#readings(records) {
        const stored = records.map((record) => record.fields || {})
        const merged = stored.map((fields) =>
            AltiumSchematicFractionCompanions.merge(fields)
        )
        const sheet = records.findIndex(
            AltiumSchematicSheetFormat.isSheetRecord
        )
        const stated =
            sheet < 0
                ? null
                : AltiumSchematicSheetSizeInput.statedFields(stored[sheet])
        const read = (fields, sheetFields) =>
            records.map((record, index) => ({
                fields: AltiumRecordFieldView.of(
                    index === sheet && sheetFields ? sheetFields : fields[index]
                ),
                recordIndex: record.recordIndex ?? index
            }))
        const joins = merged.some((fields, index) => fields !== stored[index])

        if (stated) {
            yield read(merged, AltiumSchematicFractionCompanions.merge(stated))
        }
        yield read(merged, null)
        if (!joins) return

        yield read(stored, null)
        if (stated) yield read(stored, stated)
    }

    /**
     * Finds the owners whose records the historical parser and the rule draw
     * differently, among the records that draw something.
     * @param {AltiumSchematicHistoricalSelection} selection Historical choice.
     * @param {AltiumSchematicPartOwners} owners Placed parts by owner index.
     * @returns {Map<string, number>} Part position of every affected owner.
     */
    static #affected(selection, owners) {
        const parts = new Map()

        for (const { fields } of selection.records) {
            const ownerIndex = getField(fields, 'OwnerIndex')
            if (!ownerIndex || parts.has(ownerIndex)) continue

            const part = owners.partOf(ownerIndex, getField(fields, 'RECORD'))
            if (part === undefined) continue

            if (
                AltiumSchematicShownPartNormalizer.#shows(
                    owners,
                    part,
                    fields
                ) !== selection.draws(fields) &&
                AltiumSchematicRecordRows.isDrawing(fields)
            ) {
                parts.set(ownerIndex, part)
            }
        }

        return parts
    }

    /**
     * Builds the rows of the rule for the affected owners whose rows the
     * parser's own choice builds again, under one reading.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {AltiumSchematicHistoricalSelection} selection Historical choice.
     * @param {AltiumSchematicPartOwners} owners Placed parts by owner index.
     * @param {Map<string, number>} parts Part position of every affected owner.
     * @returns {((documentModel: Record<string, any>) => Record<string, any>) | null} Change of the document, or null when no owner is built again.
     */
    static #shown(schematic, selection, owners, parts) {
        const reading = selection.records
        const before = AltiumSchematicRecordRows.build(
            reading,
            (record) => selection.draws(record.fields),
            selection.activeParts,
            schematic.components
        )
        const shown = new Map(
            [...parts].filter(([ownerIndex]) =>
                ROW_KINDS.every(
                    (kind) =>
                        AltiumSchematicShownPartNormalizer.#rowsText(
                            schematic[kind],
                            ownerIndex
                        ) ===
                        AltiumSchematicShownPartNormalizer.#rowsText(
                            before.rows[kind],
                            ownerIndex
                        )
                )
            )
        )

        if (!shown.size) return null

        const after = AltiumSchematicRecordRows.build(
            reading,
            (record) => {
                const ownerIndex = getField(record.fields, 'OwnerIndex')
                const part = shown.has(ownerIndex)
                    ? owners.partOf(
                          ownerIndex,
                          getField(record.fields, 'RECORD')
                      )
                    : undefined

                return part === undefined
                    ? selection.draws(record.fields)
                    : AltiumSchematicShownPartNormalizer.#shows(
                          owners,
                          part,
                          record.fields
                      )
            },
            AltiumSchematicShownPartNormalizer.#activeParts(
                selection.activeParts,
                shown,
                owners
            ),
            schematic.components
        )

        return (documentModel) =>
            AltiumSchematicShownPartNormalizer.#document(
                documentModel,
                reading,
                before,
                after,
                shown
            )
    }

    /**
     * Applies the rows of the rule to the document: whole lists where the
     * model holds exactly what the parser's choice builds, and otherwise
     * the rows of the shown owners in place of their old rows.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} reading Records as read.
     * @param {Record<string, any>} before Rows of the parser's choice.
     * @param {Record<string, any>} after Rows of the rule.
     * @param {Map<string, number>} shown Owners that get the rows of the rule.
     * @returns {{ summary?: Record<string, any>, schematic: Record<string, any> }}
     */
    static #document(documentModel, reading, before, after, shown) {
        const { schematic, summary } = documentModel
        const next = { ...schematic }

        for (const kind of ROW_KINDS) {
            if (schematic[kind] === undefined) continue

            next[kind] =
                AltiumSchematicShownPartNormalizer.#text(schematic[kind]) ===
                AltiumSchematicShownPartNormalizer.#text(before.rows[kind])
                    ? after.rows[kind]
                    : AltiumSchematicShownPartNormalizer.#spliced(
                          schematic[kind],
                          after.rows[kind],
                          shown
                      )
        }

        Object.assign(
            next,
            AltiumSchematicShownPartNormalizer.#nets(schematic, next, reading)
        )

        const connected = {
            ...next,
            ...AltiumSchematicConnectivityReport.of(next)
        }

        return {
            ...(summary
                ? {
                      summary: AltiumSchematicShownPartNormalizer.#summary(
                          summary,
                          schematic,
                          next
                      )
                  }
                : {}),
            schematic: {
                ...connected,
                ...AltiumSchematicConnectivityReport.ofPins(connected)
            }
        }
    }

    /**
     * Replaces the rows of the shown owners in one row list, in place of
     * their first old row, or at the end for an owner that had none.
     * @param {Record<string, any>[]} rows Rows of the model.
     * @param {Record<string, any>[]} built Rows of the rule.
     * @param {Map<string, number>} shown Owners that get the rows of the rule.
     * @returns {Record<string, any>[]}
     */
    static #spliced(rows, built, shown) {
        const owner = (row) => String(row?.ownerIndex ?? '')
        const pending = new Map()

        for (const row of built) {
            if (!shown.has(owner(row))) continue
            if (!pending.has(owner(row))) pending.set(owner(row), [])
            pending.get(owner(row)).push(row)
        }

        const result = []

        for (const row of rows) {
            const ownerIndex = owner(row)

            if (!shown.has(ownerIndex)) {
                result.push(row)
            } else if (pending.has(ownerIndex)) {
                result.push(...pending.get(ownerIndex))
                pending.delete(ownerIndex)
            }
        }

        for (const owned of pending.values()) result.push(...owned)

        return result
    }

    /**
     * Gives the nets and the pin rows of the rule. Where the model holds the
     * nets that its own rows give, the nets are built again from the rows
     * of the rule, the way the historical parser builds them; otherwise the
     * pins that no longer have a row leave their nets, and the stage that
     * connects objects by their place puts the new ones on theirs.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Record<string, any>} next Schematic with the rows of the rule.
     * @param {{ fields: Record<string, string | string[]>, recordIndex: number }[]} reading Records as read.
     * @returns {{ nets: Record<string, any>[] | undefined, pins: Record<string, any>[] }}
     */
    static #nets(schematic, next, reading) {
        if (!Array.isArray(schematic.nets) || !Array.isArray(next.pins)) {
            return { nets: schematic.nets, pins: next.pins }
        }

        const build = (rows) =>
            AltiumSchematicRecordRows.nets(
                reading,
                {
                    lines: rows.lines || [],
                    texts: rows.texts || [],
                    pins: rows.pins,
                    ports: schematic.ports || [],
                    junctions: schematic.junctions || []
                },
                schematic.components
            )
        const copies = (pins) => pins.map((pin) => ({ ...pin }))

        if (
            AltiumSchematicShownPartNormalizer.#text(
                build({ ...schematic, pins: copies(schematic.pins || []) })
            ) === AltiumSchematicShownPartNormalizer.#text(schematic.nets)
        ) {
            const pins = copies(next.pins)

            return { nets: build({ ...next, pins }), pins }
        }

        const kept = new Set(
            next.pins.map((pin) =>
                AltiumSchematicShownPartNormalizer.#pinKey(pin)
            )
        )

        return {
            pins: next.pins,
            nets: schematic.nets.map((net) => {
                const netPins = (net.pins || []).filter((pin) =>
                    kept.has(AltiumSchematicShownPartNormalizer.#pinKey(pin))
                )

                return netPins.length === (net.pins || []).length
                    ? net
                    : { ...net, pins: netPins }
            })
        }
    }

    /**
     * Moves the line and text counts of the summary by the rows that the
     * rule adds or removes.
     * @param {Record<string, any>} summary Document summary.
     * @param {Record<string, any>} schematic Schematic before.
     * @param {Record<string, any>} next Schematic after.
     * @returns {Record<string, any>}
     */
    static #summary(summary, schematic, next) {
        const moved = (kind) =>
            (next[kind]?.length ?? 0) - (schematic[kind]?.length ?? 0)

        return {
            ...summary,
            ...(Number.isFinite(summary.lineCount)
                ? { lineCount: summary.lineCount + moved('lines') }
                : {}),
            ...(Number.isFinite(summary.textCount)
                ? { textCount: summary.textCount + moved('texts') }
                : {})
        }
    }

    /**
     * Gives the part that the letter of a designator names: the part that
     * the record of a shown owner names, where the parser letters it at all.
     * @param {Map<string, string>} activeParts Part id by owner index of the parser.
     * @param {Map<string, number>} shown Owners that get the rows of the rule.
     * @param {AltiumSchematicPartOwners} owners Placed parts by owner index.
     * @returns {Map<string, string>}
     */
    static #activeParts(activeParts, shown, owners) {
        const parts = new Map(activeParts)

        for (const [ownerIndex, part] of shown) {
            const currentPartId = Number(owners.field(part, 'CurrentPartId'))

            if (parts.has(ownerIndex) && currentPartId > 0) {
                parts.set(ownerIndex, String(currentPartId))
            }
        }

        return parts
    }

    /**
     * Tells whether a placed part shows the object of one record, by the
     * rule.
     * @param {AltiumSchematicPartOwners} owners Placed parts by owner index.
     * @param {number} part Part position.
     * @param {Record<string, string | string[]>} fields Fields of the record.
     * @returns {boolean}
     */
    static #shows(owners, part, fields) {
        return owners.shows(part, {
            ownerPartId: parseNumericField(fields, 'OwnerPartId') ?? 0,
            ownerPartDisplayMode:
                parseNumericField(fields, 'OwnerPartDisplayMode') ?? 0
        })
    }

    /**
     * Identifies a pin of a net by its row.
     * @param {Record<string, any>} pin Pin row or pin of a net.
     * @returns {string}
     */
    static #pinKey(pin) {
        return JSON.stringify([
            String(pin?.ownerIndex ?? ''),
            String(pin?.designator ?? ''),
            String(pin?.name ?? ''),
            pin?.x,
            pin?.y
        ])
    }

    /**
     * Writes the rows of one owner as text, to compare them.
     * @param {Record<string, any>[] | undefined} rows Row list.
     * @param {string} ownerIndex Owner index.
     * @returns {string}
     */
    static #rowsText(rows, ownerIndex) {
        return AltiumSchematicShownPartNormalizer.#text(
            (rows || []).filter(
                (row) => String(row?.ownerIndex ?? '') === ownerIndex
            )
        )
    }

    /**
     * Writes rows as text, to compare them.
     * @param {unknown} rows Rows.
     * @returns {string}
     */
    static #text(rows) {
        return JSON.stringify(rows ?? [])
    }
}

Object.freeze(AltiumSchematicShownPartNormalizer.prototype)
Object.freeze(AltiumSchematicShownPartNormalizer)
