// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ParserUtils } from '../core/altium/ParserUtils.mjs'
import { SchematicTextRunParser } from '../core/altium/SchematicTextRunParser.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicRecordFields } from './AltiumSchematicRecordFields.mjs'

const { getDisplayText, getField, parseBoolean, parseNumericField } =
    ParserUtils
const FREE_TEXT = '4'
const NET_LABEL = '25'
const COMPONENT_TEXTS = Object.freeze(['34', '41'])
const PLACED_RECORDS = Object.freeze([FREE_TEXT, NET_LABEL, ...COMPONENT_TEXTS])
// Orientation code of a text that is turned by 180 degrees.
const HALF_TURN = 2
// The native justification counts the cells of a grid of three columns and
// three rows, starting at the bottom left. The column and the row name the
// part of the text that lies on its stored point.
const COLUMN_ANCHORS = Object.freeze(['start', 'middle', 'end'])
const ROW_ANCHORS = Object.freeze([undefined, 'middle', 'top'])
// Member lists of a net that hold text rows of the model themselves.
const NET_TEXT_LISTS = Object.freeze(['labels', 'powerPorts'])

/**
 * Gives net labels, designators, parameters and free texts the place their
 * record stores. The preserved historical parser changes it by the objects
 * around a text: it moves a net label off a pin number and turns it to the
 * left in front of a designator, moves a designator away from its symbol,
 * and turns it to the side of the symbol it stands on. The native editor
 * draws every text at its stored point, whatever lies around it.
 */
export class AltiumSchematicTextPlacementNormalizer {
    /**
     * Returns a structurally shared document view whose texts lie where the
     * native editor draws them. The justification of a text names the part
     * of it that lies on the stored point. A text that is turned by 90 or
     * 270 degrees turns about that point together with its justification. A
     * text that is turned by 180 degrees is drawn upright on the opposite
     * side of the point, so its justification is read from the other end.
     * No text is drawn mirrored, so a text placed here carries no mirror
     * flag. A text whose record the model does not carry keeps its place.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or normalized view.
     */
    static normalize(documentModel) {
        const schematic = documentModel?.schematic
        const records = schematic?.ownership?.records

        if (!Array.isArray(schematic?.texts) || !Array.isArray(records)) {
            return documentModel
        }

        const placed = new Map()

        for (const [
            text,
            place
        ] of AltiumSchematicTextPlacementNormalizer.#pair(
            schematic.texts,
            AltiumSchematicTextPlacementNormalizer.#places(records)
        )) {
            if (AltiumSchematicTextPlacementNormalizer.#isAt(text, place)) {
                continue
            }

            placed.set(text, {
                ...text,
                x: place.x,
                y: place.y,
                anchor: place.anchor,
                verticalAnchor: place.verticalAnchor,
                isMirrored: undefined
            })
        }

        if (!placed.size) return documentModel

        return {
            ...documentModel,
            schematic: AltiumSchematicTextPlacementNormalizer.withTexts(
                schematic,
                placed
            )
        }
    }

    /**
     * Returns a structurally shared schematic view with other rows in place
     * of some of its texts. A net lists the rows of its net labels and power
     * ports themselves, so it lists the new rows as well.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {Map<Record<string, any>, Record<string, any>>} replacements New text row by the row it replaces.
     * @returns {Record<string, any>}
     */
    static withTexts(schematic, replacements) {
        const replaced = (rows) =>
            rows.map((row) => replacements.get(row) ?? row)
        const replacedIn = (net) => {
            const lists = NET_TEXT_LISTS.filter((list) =>
                net?.[list]?.some((row) => replacements.has(row))
            )

            return lists.length
                ? {
                      ...net,
                      ...Object.fromEntries(
                          lists.map((list) => [list, replaced(net[list])])
                      )
                  }
                : net
        }

        return {
            ...schematic,
            texts: replaced(schematic.texts),
            ...(Array.isArray(schematic.nets)
                ? { nets: schematic.nets.map(replacedIn) }
                : {})
        }
    }

    /**
     * Reads the place every visible text record stores, under the identity
     * a text row keeps of its record.
     * @param {Record<string, any>[]} records Ownership rows in serialization order.
     * @returns {Map<string, Record<string, any>[]>} Places in serialization order by row identity.
     */
    static #places(records) {
        const places = new Map()

        for (const record of records) {
            const place = AltiumSchematicTextPlacementNormalizer.#place(record)
            if (!place) continue

            const identity =
                AltiumSchematicTextPlacementNormalizer.#identity(place)

            if (!places.has(identity)) places.set(identity, [])
            places.get(identity).push(place)
        }

        return places
    }

    /**
     * Reads the place one record stores.
     * @param {Record<string, any>} record Ownership row.
     * @returns {{ recordType: string, renderOrder: number, sourceOrientation: number, name: string, text: string | undefined, x: number, y: number, anchor: 'start' | 'middle' | 'end', verticalAnchor: 'middle' | 'top' | undefined } | null} Place, or null for a record that is not drawn or that the historical parser places as stored.
     */
    static #place(record) {
        const recordType = AltiumSchematicNativeOwnership.recordType(record)

        if (!PLACED_RECORDS.includes(recordType)) return null

        const fields = AltiumSchematicRecordFields.view(record.fields)
        const x = parseNumericField(fields, 'Location.X')
        const y = parseNumericField(fields, 'Location.Y')
        const sourceOrientation = parseNumericField(fields, 'Orientation') ?? 0
        const isHalfTurned = sourceOrientation === HALF_TURN

        if (
            x === null ||
            y === null ||
            parseBoolean(fields.IsHidden) ||
            // The historical parser leaves every other free text in place.
            (recordType === FREE_TEXT && !isHalfTurned)
        ) {
            return null
        }

        const text = getDisplayText(fields).trim()
        const isShownAsStored =
            !COMPONENT_TEXTS.includes(recordType) && !text.startsWith('=')
        const justification =
            parseNumericField(fields, 'Justification') ??
            parseNumericField(fields, 'Alignment')
        const cell = Number.isInteger(justification)
            ? ((justification % 9) + 9) % 9
            : 0
        const column = cell % 3
        const row = Math.floor(cell / 3)

        return {
            recordType,
            renderOrder: parseNumericField(fields, 'IndexInSheet') ?? 0,
            sourceOrientation,
            name: getField(fields, 'Name'),
            // A text that names a parameter shows the value of it instead, and
            // a designator also the letter of its part.
            text: isShownAsStored
                ? SchematicTextRunParser.parseOptionalOverlineRuns(text).text
                : undefined,
            x,
            y,
            anchor: COLUMN_ANCHORS[isHalfTurned ? 2 - column : column],
            verticalAnchor: ROW_ANCHORS[isHalfTurned ? 2 - row : row]
        }
    }

    /**
     * Pairs the text rows with the stored places. A row that already lies on
     * a stored point takes it before any row the historical parser moved.
     * That parser moves a net label only to the right and a component text
     * only upwards, so a moved row belongs to the nearest place on that way
     * that no other row has taken.
     * @param {Record<string, any>[]} texts Text rows.
     * @param {Map<string, Record<string, any>[]>} places Stored places by row identity.
     * @returns {Map<Record<string, any>, Record<string, any>>} Place by text row, without the rows whose record is not known.
     */
    static #pair(texts, places) {
        const pairs = new Map()

        for (const isMoved of [false, true]) {
            for (const text of texts) {
                if (pairs.has(text)) continue

                const place = AltiumSchematicTextPlacementNormalizer.#takePlace(
                    places,
                    text,
                    isMoved
                )

                if (place) pairs.set(text, place)
            }
        }

        return pairs
    }

    /**
     * Takes the place of one text row out of the stored places.
     * @param {Map<string, Record<string, any>[]>} places Stored places by row identity.
     * @param {Record<string, any>} text Text row.
     * @param {boolean} isMoved True to look for a row that was moved.
     * @returns {Record<string, any> | null} Place, or null when there is none.
     */
    static #takePlace(places, text, isMoved) {
        const candidates =
            places.get(
                AltiumSchematicTextPlacementNormalizer.#identity(text)
            ) ?? []
        const axis = String(text?.recordType) === NET_LABEL ? 'x' : 'y'
        let nearest = -1

        for (const [index, place] of candidates.entries()) {
            if (
                (place.text ?? text.text) === text.text &&
                (isMoved
                    ? place[axis] <= text[axis]
                    : place[axis] === text[axis]) &&
                (nearest < 0 || place[axis] > candidates[nearest][axis])
            ) {
                nearest = index
            }
        }

        return nearest < 0 ? null : candidates.splice(nearest, 1)[0]
    }

    /**
     * Builds the identity a text row and its record have in common: what
     * the historical parser copies from the record and never changes. The
     * coordinate it may have moved is left out.
     * @param {{ recordType?: string, renderOrder?: number, sourceOrientation?: number, name?: string, x?: number, y?: number } | undefined} row Text row or stored place.
     * @returns {string}
     */
    static #identity(row) {
        const recordType = String(row?.recordType ?? '')

        return JSON.stringify([
            recordType,
            Number(row?.renderOrder ?? 0),
            Number(row?.sourceOrientation ?? 0),
            String(row?.name ?? ''),
            recordType === NET_LABEL ? null : row?.x,
            COMPONENT_TEXTS.includes(recordType) ? null : row?.y
        ])
    }

    /**
     * Returns true when a text row already lies at its stored place.
     * @param {Record<string, any>} text Text row.
     * @param {Record<string, any>} place Stored place.
     * @returns {boolean}
     */
    static #isAt(text, place) {
        return (
            text.x === place.x &&
            text.y === place.y &&
            text.anchor === place.anchor &&
            (text.verticalAnchor || undefined) === place.verticalAnchor &&
            !text.isMirrored
        )
    }
}

Object.freeze(AltiumSchematicTextPlacementNormalizer.prototype)
Object.freeze(AltiumSchematicTextPlacementNormalizer)
