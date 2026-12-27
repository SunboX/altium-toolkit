// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicSvgRenderer as LegacySchematicSvgRenderer } from '../ui/SchematicSvgRenderer.mjs'
import { SchematicProjectParameterResolver } from '../core/altium/SchematicProjectParameterResolver.mjs'
import { AltiumSchematicImageNormalizer } from './AltiumSchematicImageNormalizer.mjs'
import { AltiumSchematicNativeFooterOwnerAligner } from './AltiumSchematicNativeFooterOwnerAligner.mjs'
import { AltiumSchematicFidelityNormalizer } from './AltiumSchematicFidelityNormalizer.mjs'
import { AltiumSchematicHarnessFonts } from './AltiumSchematicHarnessFonts.mjs'
import { AltiumSchematicPinLabelNormalizer } from './AltiumSchematicPinLabelNormalizer.mjs'
import { AltiumSchematicPinNormalizer } from './AltiumSchematicPinNormalizer.mjs'
import { AltiumSchematicPowerPortDirectionNormalizer } from './AltiumSchematicPowerPortDirectionNormalizer.mjs'
import { AltiumSchematicSheetEntryFonts } from './AltiumSchematicSheetEntryFonts.mjs'
import { AltiumSchematicShownPartNormalizer } from './AltiumSchematicShownPartNormalizer.mjs'
import { AltiumSchematicTextBaselineNormalizer } from './AltiumSchematicTextBaselineNormalizer.mjs'
import { AltiumSchematicTextPlacementNormalizer } from './AltiumSchematicTextPlacementNormalizer.mjs'
import { SchematicSheetEntryRenderer } from './SchematicSheetEntryRenderer.mjs'
import { SchematicHarnessRenderer } from './SchematicHarnessRenderer.mjs'
import { SchematicPinLabelRenderer } from './SchematicPinLabelRenderer.mjs'
import { SchematicPowerPortShapeRenderer } from './SchematicPowerPortShapeRenderer.mjs'
import { SchematicSheetBorderRenderer } from './SchematicSheetBorderRenderer.mjs'
import { SvgXmlCharacters } from './SvgXmlCharacters.mjs'

const METADATA_END = '</metadata>'

/**
 * Renders native Altium schematic models through the preserved historical
 * renderer while applying convergence-owned visibility semantics.
 */
export class SchematicSvgRenderer {
    static #frozenRenderDocuments = new WeakMap()

    /**
     * Renders one native Altium schematic document as SVG markup.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @param {Record<string, any>} [options] Historical renderer options, `includeSemanticMetadata: false` for a drawing without the semantic sidecar, and `repairLegacyModel: false` for a model of the current parser, which has settled its rows already.
     * @param {'source' | 'empty'} [options.drawingSheet='source'] Draw the border, zones and title block requested by the sheet, or leave out those generated elements.
     * @returns {string} Rendered SVG panel markup.
     */
    static render(documentModel, options = {}) {
        const projectParameters = options.projectParameters
        const isSettled = options.repairLegacyModel === false
        // A model of the historical parser can show a part in another part
        // or display mode of its symbol than its record names. It gets the
        // rows of the named one before anything else changes its rows.
        const shown = isSettled
            ? documentModel
            : AltiumSchematicShownPartNormalizer.normalize(documentModel)
        const projectResolved = projectParameters
            ? SchematicProjectParameterResolver.applyToDocumentModel(
                  shown,
                  projectParameters,
                  { replaceText: true }
              )
            : shown
        const normalized =
            AltiumSchematicImageNormalizer.normalize(projectResolved)
        // A model of the historical parser still holds the places, the
        // directions, and the pin labels that parser chose, and misses the
        // pins it left out, so the stored ones are settled for the drawing
        // as well.
        const settled = isSettled
            ? normalized
            : AltiumSchematicPinNormalizer.normalize(
                  AltiumSchematicPowerPortDirectionNormalizer.normalize(
                      AltiumSchematicTextPlacementNormalizer.normalize(
                          normalized
                      )
                  )
              )
        const fidelityNormalized =
            AltiumSchematicFidelityNormalizer.normalize(settled)
        const aligned =
            AltiumSchematicNativeFooterOwnerAligner.align(fidelityNormalized)
        const renderDocument =
            SchematicSvgRenderer.#visibilityAwareDocument(aligned)
        const legacyOptions = projectParameters
            ? Object.fromEntries(
                  Object.entries(options).filter(
                      ([name]) => name !== 'projectParameters'
                  )
              )
            : options
        const historicalMarkup = LegacySchematicSvgRenderer.render(
            AltiumSchematicTextBaselineNormalizer.normalize(
                SchematicSvgRenderer.#withoutPinLabels(
                    SchematicSvgRenderer.#withoutSheetEntries(renderDocument)
                )
            ),
            legacyOptions
        )
        const markup = SchematicSheetBorderRenderer.apply(
            options.includeSemanticMetadata === false
                ? SchematicSvgRenderer.#withoutSemanticMetadata(
                      historicalMarkup
                  )
                : historicalMarkup,
            renderDocument?.schematic,
            options.drawingSheet
        )
        const contentHeight = SchematicSvgRenderer.#contentHeight(
            renderDocument?.schematic?.sheet
        )
        const redrawn = SchematicPowerPortShapeRenderer.apply(
            SchematicPinLabelRenderer.apply(
                markup,
                renderDocument?.schematic,
                contentHeight
            ),
            renderDocument?.schematic,
            contentHeight
        )

        return SvgXmlCharacters.clean(
            SchematicSvgRenderer.#injectSheetEntryMarkup(
                SchematicSvgRenderer.#injectHarnessMarkup(
                    redrawn,
                    renderDocument
                ),
                renderDocument
            )
        )
    }

    /**
     * Cuts out the semantic sidecar, which the historical renderer always
     * writes. Its text is escaped and holds no tag.
     * @param {string} markup Historical renderer markup.
     * @returns {string}
     */
    static #withoutSemanticMetadata(markup) {
        const start = markup.indexOf('<metadata id="schematic-semantic-')
        const end = markup.indexOf(METADATA_END, start)

        return start < 0 || end < 0
            ? markup
            : markup.slice(0, start) + markup.slice(end + METADATA_END.length)
    }

    /**
     * Builds a shallow render view whose pins show no label. The historical
     * renderer moves and leaves out the labels of a pin by the symbol and
     * the texts around it, so it draws the pins alone.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or view without pin labels.
     */
    static #withoutPinLabels(documentModel) {
        const schematic = documentModel?.schematic
        if (!Array.isArray(schematic?.pins)) return documentModel

        return {
            ...documentModel,
            schematic: AltiumSchematicPinLabelNormalizer.withPins(
                schematic,
                (pin) =>
                    pin.labelMode === 'hidden'
                        ? pin
                        : { ...pin, labelMode: 'hidden' }
            )
        }
    }

    /**
     * Builds a shallow render view without sheet entries. The historical
     * renderer draws a sheet entry outside its sheet symbol, so it leaves
     * their group empty for the entries drawn inside the symbol.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Original document or view without sheet entries.
     */
    static #withoutSheetEntries(documentModel) {
        const schematic = documentModel?.schematic
        if (!schematic?.sheetEntries?.length) return documentModel

        return {
            ...documentModel,
            schematic: { ...schematic, sheetEntries: [] }
        }
    }

    /**
     * Fills the sheet entry group of the preserved SVG hierarchy with the
     * entries drawn inside their sheet symbol.
     * @param {string} markup Historical schematic SVG markup.
     * @param {Record<string, any>} documentModel Fidelity-normalized document.
     * @returns {string} SVG markup with sheet entries.
     */
    static #injectSheetEntryMarkup(markup, documentModel) {
        const schematic = documentModel?.schematic
        const entryMarkup = SchematicSheetEntryRenderer.buildMarkup(
            schematic?.sheetEntries,
            SchematicSvgRenderer.#contentHeight(schematic?.sheet),
            {
                sheet: schematic?.sheet,
                fonts: AltiumSchematicSheetEntryFonts.byEntry(schematic)
            }
        )
        if (!entryMarkup) return markup

        const group = '<g class="schematic-sheet-entries">'
        // A replacer function keeps entry names from being read as
        // replacement patterns.
        return markup.replace(
            group + '</g>',
            () => group + entryMarkup + '</g>'
        )
    }

    /**
     * Resolves the height the historical renderer projects the Y
     * coordinates of sheet content with. It takes the height of a bordered
     * sheet without a paper name for the extent of the area inside the frame
     * and draws its content one margin lower to add the top zone band. Every
     * sheet that its record describes has a paper name.
     * @param {Record<string, any> | undefined} sheet Sheet metadata.
     * @returns {number} Projection height of sheet content.
     */
    static #contentHeight(sheet) {
        const width = Math.max(Number(sheet?.width || 1000), 100)
        const height = Math.max(Number(sheet?.height || 700), 100)
        const margin = Math.max(Number(sheet?.marginWidth || 20), 10)
        const storesInnerFrame =
            Boolean(sheet?.borderOn) &&
            !sheet?.paperSize &&
            width === Number(sheet?.sourceWidth || 0) &&
            height === Number(sheet?.sourceHeight || 0) &&
            height > margin * 2

        return storesInnerFrame ? height + margin : height
    }

    /**
     * Inserts first-class harness markup into the preserved SVG hierarchy,
     * projected with the height of the rest of the sheet content.
     * @param {string} markup Historical schematic SVG markup.
     * @param {Record<string, any>} documentModel Fidelity-normalized document.
     * @returns {string} SVG markup with harness primitives.
     */
    static #injectHarnessMarkup(markup, documentModel) {
        if (markup.includes('class="schematic-harnesses"')) return markup

        const schematic = documentModel?.schematic
        const harnessMarkup = SchematicHarnessRenderer.buildMarkup(
            schematic?.harnesses,
            SchematicSvgRenderer.#contentHeight(schematic?.sheet),
            {
                sheet: schematic?.sheet,
                fonts: AltiumSchematicHarnessFonts.byText(schematic)
            }
        )
        if (!harnessMarkup) return markup

        const marker = '<g class="schematic-images">'
        // A replacer function keeps harness names from being read as
        // replacement patterns.
        return markup.replace(
            marker,
            () =>
                '<g class="schematic-harnesses">' +
                harnessMarkup +
                '</g>' +
                marker
        )
    }

    /**
     * Builds a shallow render view that prevents hidden source designators from
     * being synthesized as fallback labels by the historical renderer.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @returns {Record<string, any>} Visibility-aware render document.
     */
    static #visibilityAwareDocument(documentModel) {
        const components = documentModel?.schematic?.components
        if (!Array.isArray(components)) return documentModel

        const cached =
            SchematicSvgRenderer.#frozenRenderDocuments.get(documentModel)
        if (cached) return cached

        const firstHiddenIndex = components.findIndex(
            (component) => component?.schematicDesignatorVisible === false
        )
        const renderDocument =
            firstHiddenIndex < 0
                ? documentModel
                : SchematicSvgRenderer.#withoutHiddenDesignators(
                      documentModel,
                      components,
                      firstHiddenIndex
                  )

        if (
            SchematicSvgRenderer.#hasImmutableVisibilityInputs(
                documentModel,
                components
            )
        ) {
            SchematicSvgRenderer.#frozenRenderDocuments.set(
                documentModel,
                renderDocument
            )
        }
        return renderDocument
    }

    /**
     * Returns true only when every container and row that controls the
     * visibility rewrite is immutable for the lifetime of a cache entry.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @param {Record<string, any>[]} components Native schematic components.
     * @returns {boolean} Whether the visibility-aware view can be cached.
     */
    static #hasImmutableVisibilityInputs(documentModel, components) {
        if (
            !Object.isFrozen(documentModel) ||
            !Object.isFrozen(documentModel.schematic) ||
            !Object.isFrozen(components)
        ) {
            return false
        }
        for (const component of components) {
            if (
                !component ||
                typeof component !== 'object' ||
                !Object.isFrozen(component)
            ) {
                return false
            }
        }
        return true
    }

    /**
     * Copies only the document path and component rows affected by hidden
     * designator visibility, leaving every other native object shared.
     * @param {Record<string, any>} documentModel Native renderer document.
     * @param {Record<string, any>[]} components Native schematic components.
     * @param {number} firstHiddenIndex First component requiring adaptation.
     * @returns {Record<string, any>} Render-only native document view.
     */
    static #withoutHiddenDesignators(
        documentModel,
        components,
        firstHiddenIndex
    ) {
        const renderComponents = components.slice()
        for (
            let index = firstHiddenIndex;
            index < renderComponents.length;
            index += 1
        ) {
            const component = renderComponents[index]
            if (component?.schematicDesignatorVisible === false) {
                renderComponents[index] = { ...component, designator: '' }
            }
        }

        return {
            ...documentModel,
            schematic: {
                ...documentModel.schematic,
                components: renderComponents
            }
        }
    }
}
