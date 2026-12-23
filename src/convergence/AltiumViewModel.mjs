// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Reports about a document, its raw records, and tables that only repeat the
// owners of its records. No drawing, 3D view, bill of materials, or exporter
// reads them.
const LEFT_OUT = Object.freeze({
    pcb: Object.freeze([
        'rawRecords',
        'componentPrimitives',
        'routeAnalysis',
        'maskPaste',
        'reviewMetadata',
        'footprintExtractionManifest',
        'bomProfile',
        'embeddedModelIntegrity',
        'ownership'
    ]),
    schematic: Object.freeze([
        'qa',
        'implementations',
        'directiveSemantics',
        'imageDiagnostics',
        'ownership.hierarchy',
        'ownership.recordsByRecordIndex',
        'ownership.recordsByIndexInSheet',
        'ownership.childrenByParentKey',
        'ownership.parentsByChildKey'
    ])
})

/**
 * Native model for viewers: everything that is drawn, listed, or exported,
 * without the reports. It is smaller to send and to keep.
 */
export class AltiumViewModel {
    /** Extension id that selects this model. */
    static EXTENSION_ID = 'altium.view-model'

    /**
     * Takes the reports out of a native model.
     * @param {Record<string, any>} native Native model.
     * @returns {{ native: Record<string, any>, omitted: string[] }} Smaller model and the parts it lacks.
     */
    static reduce(native) {
        const omitted = []
        const reduced = { ...native }
        for (const [section, paths] of Object.entries(LEFT_OUT)) {
            if (!native?.[section]) continue
            omitted.push(...paths.map((path) => `${section}.${path}`))
            reduced[section] = AltiumViewModel.#without(native[section], paths)
        }
        return { native: reduced, omitted }
    }

    /**
     * Copies one section without some of its fields.
     * @param {Record<string, any>} section Section of the native model.
     * @param {readonly string[]} paths Names of fields, or a field and a name in it.
     * @returns {Record<string, any>} Copy without them.
     */
    static #without(section, paths) {
        return Object.fromEntries(
            Object.entries(section)
                .filter(([name]) => !paths.includes(name))
                .map(([name, value]) => {
                    const nested = paths
                        .filter((path) => path.startsWith(`${name}.`))
                        .map((path) => path.slice(name.length + 1))
                    return nested.length && value && typeof value === 'object'
                        ? [name, AltiumViewModel.#without(value, nested)]
                        : [name, value]
                })
        )
    }
}

Object.freeze(AltiumViewModel.prototype)
Object.freeze(AltiumViewModel)
