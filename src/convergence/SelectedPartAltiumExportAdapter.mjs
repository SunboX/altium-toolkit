// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SelectedPartAltiumExportAdapter as LegacyAdapter } from '../core/altium/SelectedPartAltiumExportAdapter.mjs'
import { SourceBundleExporter } from '../core/altium/SourceBundleExporter.mjs'
import { AltiumPcbLibExporter } from './AltiumPcbLibExporter.mjs'
import { AltiumSchLibExporter } from './AltiumSchLibExporter.mjs'

const LIBRARY_TYPE = 'application/octet-stream'

/** Layers of the overlay, where Altium Designer shows its own designator. */
const OVERLAYS = new Set([33, 34])

/**
 * Exports a selected part as libraries that Altium Designer opens.
 */
export class SelectedPartAltiumExportAdapter {
    /**
     * Exports one selected part to Altium library entries.
     * @param {object} selectedPart Selected part data.
     * @param {{ models?: object[], partName?: string, libraryBasePath?: string, sourceBasePath?: string }} [options] Export options.
     * @returns {{ bundle: object, entries: { path: string, bytes: Uint8Array, contentType: string }[] }}
     */
    static export(selectedPart, options = {}) {
        const partName = String(
            options.partName ||
                selectedPart?.footprint?.name ||
                selectedPart?.symbol?.name ||
                selectedPart?.designator ||
                'selected-part'
        ).replace(/[\\/:\u0000-\u001f]/gu, '_')
        const bundle = SelectedPartAltiumExportAdapter.buildBundle(
            selectedPart,
            options.models,
            partName
        )
        const library = SelectedPartAltiumExportAdapter.#folder(
            options.libraryBasePath || 'altium'
        )
        const source = SelectedPartAltiumExportAdapter.#folder(
            options.sourceBasePath || 'source'
        )
        const sources = SourceBundleExporter.export(bundle, {
            includeModels: true
        }).entries.map((entry) => ({
            ...entry,
            path:
                entry.path === 'manifest.json'
                    ? source + 'manifest.json'
                    : entry.path
        }))
        return {
            bundle,
            entries: [
                {
                    path: library + partName + '.SchLib',
                    bytes: AltiumSchLibExporter.export([bundle]),
                    contentType: LIBRARY_TYPE
                },
                {
                    path: library + partName + '.PcbLib',
                    bytes: AltiumPcbLibExporter.export([bundle]),
                    contentType: LIBRARY_TYPE
                },
                ...sources
            ]
        }
    }

    /**
     * Converts selected-part data to a component bundle.
     * @param {object} selectedPart Selected part data.
     * @param {object[]} [models] Model assets.
     * @param {string} [partName] Name of the part.
     * @returns {object}
     */
    static buildBundle(selectedPart, models = [], partName = '') {
        const bundle = LegacyAdapter.buildBundle(selectedPart, models, partName)
        const list = (value) => (Array.isArray(value) ? value : [])
        const role = SelectedPartAltiumExportAdapter.#roles(selectedPart)
        return {
            ...bundle,
            metadata: {
                ...bundle.metadata,
                designator: selectedPart?.designator || '',
                description:
                    selectedPart?.symbol?.description ||
                    selectedPart?.description ||
                    ''
            },
            symbol: {
                ...bundle.symbol,
                primitives: [
                    ...SelectedPartAltiumExportAdapter.#areasFirst(
                        bundle.symbol.primitives
                    ),
                    ...list(selectedPart?.symbol?.texts).map((text) => ({
                        ...text,
                        type: 'text',
                        role: role(text)
                    }))
                ]
            },
            footprint: {
                ...bundle.footprint,
                regions: list(selectedPart?.footprint?.regions),
                texts: bundle.footprint.texts.flatMap((text) =>
                    SelectedPartAltiumExportAdapter.#footprintText(
                        text,
                        role(text)
                    )
                )
            }
        }
    }

    /**
     * Sorts drawings that come as one list for every kind. Areas hide what is
     * below them, so the body comes first, then all other areas, then lines.
     * @param {object[]} primitives Drawings of a symbol.
     * @returns {object[]}
     */
    static #areasFirst(primitives) {
        const rank = ({ type, filled, fillColor, fillStyle }) => {
            const isBox = type === 'rectangle'
            if (!(filled ?? isBox)) return 2
            const isBody =
                fillStyle === 'body' || (isBox && !fillStyle && !fillColor)
            return isBody ? 0 : 1
        }
        return [...primitives].sort((one, other) => rank(one) - rank(other))
    }

    /**
     * Tells which texts show the designator or the value of the part. A library
     * holds places for them, because every placed part has its own.
     * @param {object} selectedPart Selected part data.
     * @returns {(text: object) => 'designator' | 'comment' | undefined}
     */
    static #roles(selectedPart) {
        const designator = String(selectedPart?.designator || '')
        const value = String(selectedPart?.symbol?.value || '')
        return (text) => {
            const shown = String(text?.text ?? '')
            if (shown && shown === designator) return 'designator'
            return shown && shown === value ? 'comment' : undefined
        }
    }

    /**
     * Turns a text of a placed part into the text of its footprint. Altium
     * Designer adds the designator on the overlay itself.
     * @param {object} text Text of the placed part.
     * @param {'designator' | 'comment' | undefined} role What the text shows.
     * @returns {object[]}
     */
    static #footprintText(text, role) {
        if (!role) return [text]
        const place = { ...text, shownText: text.text }
        if (role === 'comment') return [{ ...place, text: '.Comment' }]
        return OVERLAYS.has(text.layerId)
            ? []
            : [{ ...place, text: '.Designator' }]
    }

    /**
     * Returns a path without outer slashes, ready to put a name behind it.
     * @param {unknown} path Path of a folder.
     * @returns {string}
     */
    static #folder(path) {
        const clean = String(path).replace(/^\/+|\/+$/gu, '')
        return clean ? clean + '/' : ''
    }
}
