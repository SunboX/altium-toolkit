// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from '../core/circuit-json/CircuitJsonModelAdapterPrimitives.mjs'
import { AltiumExtensionResolver } from './AltiumExtensionResolver.mjs'

/**
 * Lists the 3D model files that a board file carries, under the names that the
 * `cad_component` rows of the board state.
 */
export class AltiumPcbModelFiles {
    /**
     * Lists the STEP files of a document. The native model keeps files as text,
     * which only this format survives unharmed.
     * @param {object} document Canonical or native document.
     * @returns {{ name: string, relativePath: string, format: 'step', text: string }[]}
     */
    static list(document) {
        const native = AltiumExtensionResolver.nativeModel(document) || document
        const models = Primitives.array(native?.pcb?.embeddedModels)
        const names = AltiumPcbModelFiles.names(models)

        return models.flatMap((model) => {
            const key = AltiumPcbModelFiles.key(model.id, model.checksum)
            const name = names.get(key)
            if (!name || model.format !== 'step' || !model.payloadText) {
                return []
            }
            // A file that is stored twice has one name.
            names.delete(key)

            return [
                {
                    name,
                    relativePath: name,
                    format: 'step',
                    text: model.payloadText
                }
            ]
        })
    }

    /**
     * Names the files of all models. Models with different content need
     * different names, because a row finds its model by the name.
     * @param {Record<string, any>[]} models Native models.
     * @returns {Map<string, string>} File names by key.
     */
    static names(models) {
        const used = new Set()
        const names = new Map()

        for (const model of models) {
            const key = AltiumPcbModelFiles.key(model.id, model.checksum)
            const name = AltiumPcbModelFiles.fileName(model.name)
            if (!name || names.has(key)) continue

            const [, stem, ending] = /^(.*?)(\.[^.]*)?$/su.exec(name)
            let distinct = name
            for (
                let ordinal = 2;
                used.has(distinct.toLowerCase());
                ordinal += 1
            ) {
                distinct = stem + '_' + ordinal + (ending || '')
            }
            used.add(distinct.toLowerCase())
            names.set(key, distinct)
        }

        return names
    }

    /**
     * Names one model by what its bodies refer to.
     * @param {unknown} id Model id.
     * @param {unknown} checksum Checksum of the file.
     * @returns {string}
     */
    static key(id, checksum) {
        return JSON.stringify([String(id ?? ''), String(checksum ?? '')])
    }

    /**
     * Reads the file name out of a path.
     * @param {unknown} value Name or path of a model.
     * @returns {string}
     */
    static fileName(value) {
        return Primitives.string(
            String(value ?? '')
                .split(/[\\/]/u)
                .at(-1),
            ''
        )
    }
}

Object.freeze(AltiumPcbModelFiles.prototype)
Object.freeze(AltiumPcbModelFiles)
