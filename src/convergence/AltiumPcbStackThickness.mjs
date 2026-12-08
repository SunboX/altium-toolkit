// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Reads the physical span between the outer faces of both copper foils. */
export class AltiumPcbStackThickness {
    /**
     * Normalizes native V9 dimension aliases before layer-stack extraction.
     * @param {object[]} records Extracted board records.
     */
    static normalizeLayers(records) {
        for (const { sourceStream, fields } of records) {
            if (sourceStream !== 'Board6/Data') continue
            for (const [key, value] of Object.entries(fields)) {
                const match =
                    /^(V9_STACK_LAYER\d+)_(COPTHICK|DIELHEIGHT)$/.exec(key)
                if (!match) continue
                const suffix =
                    match[2] === 'COPTHICK'
                        ? 'COPPERTHICKNESS'
                        : 'DIELECTRICTHICKNESS'
                const mil = AltiumPcbStackThickness.#toMil(value)
                if (mil !== null)
                    fields[match[1] + '_' + suffix] ??= String(mil)
            }
        }
    }

    /** Converts an Altium physical dimension to mils. */
    static #toMil(value) {
        const match =
            /^([+\-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mil|mm|um|in)?$/i.exec(
                String(value).trim()
            )
        if (!match) return null
        const units = { mil: 1, mm: 1000 / 25.4, um: 1 / 25.4, in: 1000 }
        return Number(match[1]) * units[(match[2] || 'mil').toLowerCase()]
    }

    /** Returns the thickness for a complete single stack with both outer foils. */
    static fromPcb(pcb) {
        if (!pcb?.layers || pcb.layerSubstacks?.length > 1) return undefined
        const top = pcb.layers.findIndex((layer) => layer.legacyLayerId === 1)
        const bottom = pcb.layers.findIndex(
            (layer) => layer.legacyLayerId === 32
        )
        if (top < 0 || bottom <= top + 1) return undefined
        let thickness = 0
        for (const layer of pcb.layers.slice(top, bottom + 1)) {
            const value = layer.copperThicknessMil ?? layer.thicknessMil
            if (!Number.isFinite(value) || value <= 0) return undefined
            thickness += value
        }
        return thickness
    }
}
