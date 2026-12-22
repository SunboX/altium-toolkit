// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const CONNECT_STYLES = new Map([
    ['RELIEF', 1],
    ['DIRECT', 2]
])
const MASK_MODES = new Map([
    ['NONE', 0],
    ['RULE', 1],
    ['MANUAL', 2]
])
// Shrinks every pad to nothing. The binary format states a pad without a
// paste opening this way.
const NO_PASTE = -999990000

/**
 * Reads the values that rules give to a pad or a via: mask openings and the
 * connection to planes. A board stores them with each object.
 */
export class AltiumPcbAsciiPadCache {
    /**
     * Reads the values of one record. Lengths are in ten-thousandths of a mil.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @returns {{ connectStyle: number, conductorWidth: number, conductors: number, airGap: number, reliefExpansion: number, planeClearance: number, pasteExpansion: number, solderExpansion: number, pasteMode: number, solderMode: number, valid: number[] }}
     */
    static read(record) {
        return {
            connectStyle:
                CONNECT_STYLES.get(record.text('CCS').toUpperCase()) ?? 0,
            conductorWidth: record.length('CCW'),
            conductors: record.number('CEN'),
            airGap: record.length('CAG'),
            reliefExpansion: record.length('CPR'),
            planeClearance: record.length('CPC'),
            pasteExpansion:
                record.has('PASTEMASKENABLED') &&
                !record.flag('PASTEMASKENABLED')
                    ? NO_PASTE
                    : AltiumPcbAsciiPadCache.#expansion(
                          record,
                          'CPE',
                          'PASTEMASKEXPANSION'
                      ),
            solderExpansion: AltiumPcbAsciiPadCache.#expansion(
                record,
                'CSE',
                'SOLDERMASKEXPANSION'
            ),
            pasteMode: AltiumPcbAsciiPadCache.#mode(
                record,
                'CPEV',
                'PASTEMASKEXPANSIONMODE'
            ),
            solderMode: AltiumPcbAsciiPadCache.#mode(
                record,
                'CSEV',
                'SOLDERMASKEXPANSIONMODE'
            ),
            valid: ['CCSV', 'CCWV', 'CENV', 'CAGV', 'CPRV'].map((name) =>
                record.number(name)
            )
        }
    }

    /**
     * Reads the growth of a mask opening beyond the copper.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {string} cached Name of the value in force.
     * @param {string} prefix Name in front of the value that a person has set.
     * @returns {number}
     */
    static #expansion(record, cached, prefix) {
        return record.length(cached, record.length(prefix + '_MANUAL'))
    }

    /**
     * Reads where the growth of a mask opening comes from.
     * @param {import('./AltiumPcbAsciiRecord.mjs').AltiumPcbAsciiRecord} record Source record.
     * @param {string} cached Name of the numeric field.
     * @param {string} named Name of the field in words.
     * @returns {number}
     */
    static #mode(record, cached, named) {
        return (
            MASK_MODES.get(record.text(named).toUpperCase()) ??
            record.number(cached)
        )
    }
}

Object.freeze(AltiumPcbAsciiPadCache.prototype)
Object.freeze(AltiumPcbAsciiPadCache)
