// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { DocumentResult, ToolkitAsset } from 'circuitjson-toolkit/parser'

import { AltiumPcbBodyRecordReader } from './AltiumPcbBodyRecordReader.mjs'
import { AltiumPcbTrackProjection } from './AltiumPcbTrackProjection.mjs'
import { CircuitJsonModelAdapter } from '../core/circuit-json/CircuitJsonModelAdapter.mjs'
import { CircuitJsonSchematicImageProjection } from '../core/circuit-json/CircuitJsonSchematicImageProjection.mjs'
import { AltiumCircuitJsonProjection } from './AltiumCircuitJsonProjection.mjs'
import { AltiumOleInputTailNormalizer } from './AltiumOleInputTailNormalizer.mjs'
import { AltiumSchematicComponentNameNormalizer } from './AltiumSchematicComponentNameNormalizer.mjs'
import { AltiumSchematicContactNetNormalizer } from './AltiumSchematicContactNetNormalizer.mjs'
import { AltiumSchematicImageNormalizer } from './AltiumSchematicImageNormalizer.mjs'
import { AltiumSchematicNativeOwnership } from './AltiumSchematicNativeOwnership.mjs'
import { AltiumSchematicNetLabelNormalizer } from './AltiumSchematicNetLabelNormalizer.mjs'
import { AltiumSchematicOwnedReadModelNormalizer } from './AltiumSchematicOwnedReadModelNormalizer.mjs'
import { AltiumSchematicOwnershipNormalizer } from './AltiumSchematicOwnershipNormalizer.mjs'
import { AltiumSchematicPinNormalizer } from './AltiumSchematicPinNormalizer.mjs'
import { AltiumSchematicPowerPortDirectionNormalizer } from './AltiumSchematicPowerPortDirectionNormalizer.mjs'
import { AltiumSchematicReadModelKeyNormalizer } from './AltiumSchematicReadModelKeyNormalizer.mjs'
import { AltiumSchematicSheetEntryNormalizer } from './AltiumSchematicSheetEntryNormalizer.mjs'
import { AltiumSchematicSheetSizeNormalizer } from './AltiumSchematicSheetSizeNormalizer.mjs'
import { AltiumSchematicShownPartNormalizer } from './AltiumSchematicShownPartNormalizer.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'
import { AltiumSourceRecords } from './AltiumSourceRecords.mjs'
import { AltiumViewModel } from './AltiumViewModel.mjs'
import { ParserInput } from './ParserInput.mjs'

/**
 * Converts one native parse into a canonical CircuitJSON document envelope.
 */
export class AltiumDocumentBuilder {
    /**
     * Runs the native parser and CircuitJSON adapter exactly once.
     * @param {{ input: { fileName: string, data: string | ArrayBuffer | Uint8Array } }} normalized Normalized request.
     * @param {Function} [report] Active document phase observer.
     * @param {(native: Record<string, any>) => void} [onNative] Gets the native model before its CircuitJSON elements are made.
     * @returns {{ native: Record<string, any>, model: object[], nativeSidecarCount: number }} Decoded source data.
     * @throws {import('circuitjson-toolkit/parser').ToolkitError} `ERR_FORMAT_UNRECOGNIZED` when not one Altium record could be read.
     */
    static decode(normalized, report, onNative) {
        report?.('decode')
        const { fileName } = normalized.input
        const buffer = AltiumOleInputTailNormalizer.normalize(
            ParserInput.arrayBuffer(normalized.input.data)
        )
        const isView = AltiumDocumentBuilder.#isView(normalized.options)
        const parsed = AltiumDocumentBuilder.#parseNative(
            fileName,
            buffer,
            report,
            { isView }
        )
        AltiumSourceRecords.assertRead(fileName, buffer, parsed)

        return AltiumSchematicNativeOwnership.sharing(
            parsed.schematic?.ownership?.records,
            () => {
                const native = AltiumDocumentBuilder.#normalize(parsed, isView)
                onNative?.(native)
                return AltiumDocumentBuilder.#project(native, report)
            }
        )
    }

    /**
     * Settles what a schematic shows and how its objects are linked, one
     * stage after the other.
     * @param {Record<string, any>} parsed Native renderer model as it was read.
     * @param {boolean} isView Whether only viewers get the model.
     * @returns {Record<string, any>} Native renderer model.
     */
    static #normalize(parsed, isView) {
        return [
            AltiumSchematicShownPartNormalizer,
            AltiumSchematicImageNormalizer,
            // It only fills the tables that viewers do not get.
            ...(isView ? [] : [AltiumSchematicOwnershipNormalizer]),
            AltiumSchematicComponentNameNormalizer,
            AltiumSchematicTextPlacementNormalizer,
            AltiumSchematicPowerPortDirectionNormalizer,
            AltiumSchematicPinNormalizer,
            AltiumSchematicNetLabelNormalizer,
            AltiumSchematicSheetEntryNormalizer,
            AltiumSchematicContactNetNormalizer,
            AltiumSchematicOwnedReadModelNormalizer,
            AltiumSchematicReadModelKeyNormalizer
        ].reduce((document, stage) => stage.normalize(document), parsed)
    }

    /**
     * Projects a native model to CircuitJSON.
     * @param {Record<string, any>} native Native renderer model.
     * @param {Function} [report] Active document phase observer.
     * @returns {{ native: Record<string, any>, model: object[], nativeSidecarCount: number }} Decoded source data.
     */
    static #project(native, report) {
        report?.('adapt')
        const adapted = CircuitJsonModelAdapter.fromRendererModel(
            AltiumPcbTrackProjection.withFirstTrack(native)
        )
        report?.('project')
        const projected = AltiumCircuitJsonProjection.project(adapted, native)
        const model = []
        const stride = Math.max(1, Math.ceil(projected.length / 100))
        report?.('elements', 0, projected.length)
        for (const [index, element] of projected.entries()) {
            if (!String(element?.type || '').startsWith('altium_toolkit_'))
                model.push(element)
            const done = index + 1
            if (report && (done % stride === 0 || done === projected.length))
                report('elements', done, projected.length)
        }
        return {
            native,
            model,
            nativeSidecarCount: projected.length - model.length
        }
    }

    /**
     * Reads the native document, a schematic on the sheet that its record
     * describes.
     * @param {string} fileName Source file name.
     * @param {ArrayBuffer} buffer Document bytes.
     * @param {Function | undefined} report Active document phase observer.
     * @param {{ isView: boolean }} options Whether only viewers get the model.
     * @returns {Record<string, any>} Native renderer model.
     */
    static #parseNative(fileName, buffer, report, options) {
        return AltiumSchematicSheetSizeNormalizer.normalize(
            AltiumPcbBodyRecordReader.parseDocument(
                fileName,
                buffer,
                report,
                options
            )
        )
    }

    /**
     * Parses and validates one normalized request exactly once.
     * @param {{ input: { fileName: string, data: string | ArrayBuffer | Uint8Array, assets: object[] }, sourceReference: object, options: Record<string, any> }} normalized Normalized request.
     * @param {{ native: Record<string, any>, model: object[], nativeSidecarCount: number } | null} [decoded] Previously decoded source data.
     * @param {Function} [report] Active document phase observer.
     * @param {(native: Record<string, any>) => void} [onNative] Gets the native model before its CircuitJSON elements are made.
     * @returns {Record<string, any>} Canonical immutable document.
     */
    static build(normalized, decoded = null, report, onNative) {
        const prepared =
            decoded ||
            AltiumDocumentBuilder.decode(normalized, report, onNative)
        report?.('validate')
        const { model, native } = prepared
        const extension = AltiumDocumentBuilder.#extension(
            native,
            normalized.options
        )
        const runtime = {
            isTransferred: normalized.options.transferResult === true,
            ...(normalized.options.retainSource === 'reference'
                ? { sourceReference: normalized.sourceReference }
                : {})
        }
        return DocumentResult.createValidatedOwned(
            {
                model,
                source: {
                    format: 'altium',
                    fileName: normalized.input.fileName,
                    fileType: ParserInput.suffix(normalized.input.fileName)
                },
                extensions: extension ? { altium: extension } : {},
                assets: AltiumDocumentBuilder.#assets(
                    normalized.input.assets,
                    normalized.options.decodeAssets,
                    native
                ),
                diagnostics: [
                    ...(native.diagnostics || []),
                    ...CircuitJsonSchematicImageProjection.diagnostics(native)
                ],
                statistics: {
                    elementCount: model.length,
                    nativeSidecarCount: prepared.nativeSidecarCount,
                    nativeKind: String(native.kind || '')
                }
            },
            runtime
        )
    }

    /**
     * Selects source-native extension facts according to common options.
     * @param {Record<string, any>} native Native renderer model.
     * @param {Record<string, any>} options Common options.
     * @returns {Record<string, any> | null} Extension payload or null.
     */
    static #extension(native, options) {
        if (
            options.extensions === 'none' ||
            (Array.isArray(options.extensions) && !options.extensions.length)
        ) {
            return null
        }
        const includeNative = AltiumDocumentBuilder.#isNative(options)
        const view = AltiumDocumentBuilder.#isView(options)
            ? AltiumViewModel.reduce(native)
            : null
        const completeness =
            options.extensions === 'full'
                ? 'full'
                : options.extensions === 'metadata'
                  ? 'metadata'
                  : 'canonical'
        const projectContext = AltiumDocumentBuilder.#projectContext(native)
        const metadata = {
            $meta: {
                schema: 'ecad-toolkit.extension.v1',
                completeness,
                included: [
                    'altium.summary',
                    ...(projectContext ? ['altium.project-context'] : []),
                    ...(includeNative ? ['altium.native-model'] : []),
                    ...(view ? [AltiumViewModel.EXTENSION_ID] : [])
                ],
                omitted: view?.omitted || []
            },
            kind: String(native.kind || ''),
            fileType: String(native.fileType || ''),
            summary: (view?.native || native).summary || {},
            ...(projectContext ? { projectContext } : {})
        }
        if (view) return { ...metadata, native: view.native }
        return includeNative ? { ...metadata, native } : metadata
    }

    /**
     * Tells whether a request asks for the complete native model.
     * @param {Record<string, any>} [options] Common options.
     * @returns {boolean}
     */
    static #isNative(options) {
        return Boolean(
            options?.extensions === 'full' ||
            options?.preserveRaw ||
            (Array.isArray(options?.extensions) &&
                options.extensions.includes('altium.native-model'))
        )
    }

    /**
     * Tells whether a request asks for the native model of viewers. The
     * complete one stands for it when a request asks for both.
     * @param {Record<string, any>} [options] Common options.
     * @returns {boolean}
     */
    static #isView(options) {
        return (
            !AltiumDocumentBuilder.#isNative(options) &&
            Array.isArray(options?.extensions) &&
            options.extensions.includes(AltiumViewModel.EXTENSION_ID)
        )
    }

    /**
     * Selects compact project facts required to resolve canonical schematics.
     * @param {Record<string, any>} native Native renderer model.
     * @returns {{ parameters: Record<string, string>, documents: string[] } | null} Project facts.
     */
    static #projectContext(native) {
        if (native?.kind !== 'project' || !native.project) return null
        const parameters = Object.fromEntries(
            (native.project.parameters?.list || []).map((parameter) => [
                String(parameter?.name || ''),
                String(parameter?.value || '')
            ])
        )
        const documents = (native.project.documents || []).map((document) =>
            String(document?.normalizedPath || document?.path || '')
        )
        return { parameters, documents }
    }

    /**
     * Applies the common asset decode policy without sharing caller buffers.
     * @param {object[]} assets Caller-supplied assets.
     * @param {string} mode Decode mode.
     * @param {Record<string, unknown>} native Native renderer model.
     * @returns {object[]} Canonical asset records.
     */
    static #assets(assets, mode, native) {
        return [
            ...ToolkitAsset.prepareAll(assets, { mode }),
            ...ToolkitAsset.prepareAll(
                CircuitJsonSchematicImageProjection.assets(native),
                { mode }
            )
        ]
    }
}

Object.freeze(AltiumDocumentBuilder.prototype)
Object.freeze(AltiumDocumentBuilder)
