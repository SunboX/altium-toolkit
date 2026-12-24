// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// What the list of the streams of a sheet tells about them. A drawing needs
// their names only: they tell how the owners of the records are counted.
const SHEET_STREAM_FACTS = [
    'schema',
    'summary.knownStreamCount',
    'summary.unknownStreamCount',
    'summary.consumedStreamCount',
    'summary.unconsumedStreamCount',
    'summary.emptyStreamCount',
    'summary.byteCount',
    'streams.source',
    'streams.sourceStorage',
    'streams.leafName',
    'streams.byteLength',
    'streams.consumed',
    'streams.classification',
    'streams.checksum'
].map((name) => `schematic.nativeStreams.${name}`)

// Reports about a document with their numbers in the summary, its raw records,
// catalogs of what its symbols could show or are linked to, and tables that
// only repeat the owners of its records. No drawing, 3D view, bill of
// materials, or exporter reads them.
const LEFT_OUT = Object.freeze({
    pcb: Object.freeze([
        'summary.routeReviewGroupCount',
        'summary.boardAssemblyViewCount',
        'summary.extractableFootprintCount',
        'summary.routedNetCount',
        'summary.routedLengthMil',
        'summary.rawRecordCount',
        'pcb.rawRecords',
        'pcb.nativeStreams',
        'pcb.componentPrimitives',
        'pcb.routeAnalysis',
        'pcb.maskPaste',
        'pcb.pads.effectiveMaskPaste',
        'pcb.vias.effectiveMaskPaste',
        'pcb.reviewMetadata',
        'pcb.footprintExtractionManifest',
        'pcb.bomProfile',
        'pcb.embeddedModelIntegrity',
        'pcb.ownership'
    ]),
    schematic: Object.freeze([
        'schematic.qa',
        'schematic.connectivityQa',
        'schematic.implementations',
        'schematic.bindings',
        'schematic.codeSymbols',
        'schematic.displayModes',
        'schematic.directiveSemantics',
        'schematic.imageDiagnostics',
        ...SHEET_STREAM_FACTS,
        'schematic.ownership.hierarchy',
        'schematic.ownership.recordsByRecordIndex',
        'schematic.ownership.recordsByIndexInSheet',
        'schematic.ownership.childrenByParentKey',
        'schematic.ownership.parentsByChildKey'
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
        const omitted = Object.entries(LEFT_OUT)
            .filter(([section]) => native?.[section])
            .flatMap(([, paths]) => paths)

        return { native: AltiumViewModel.#without(native, omitted), omitted }
    }

    /**
     * Copies a model or one of its sections without some of its fields.
     * @param {Record<string, any>} fields Model or section.
     * @param {readonly string[]} paths Names of fields, or of the sections that hold them and their names.
     * @returns {Record<string, any>} Copy without them.
     */
    static #without(fields, paths) {
        return Object.fromEntries(
            Object.entries(fields)
                .filter(([name]) => !paths.includes(name))
                .map(([name, value]) => {
                    const nested = paths
                        .filter((path) => path.startsWith(`${name}.`))
                        .map((path) => path.slice(name.length + 1))
                    // Rows of lists never got such fields.
                    const isSection =
                        nested.length &&
                        value &&
                        typeof value === 'object' &&
                        !Array.isArray(value)

                    return [
                        name,
                        isSection
                            ? AltiumViewModel.#without(value, nested)
                            : value
                    ]
                })
        )
    }
}

Object.freeze(AltiumViewModel.prototype)
Object.freeze(AltiumViewModel)
