// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { SchematicSvgUtils } from './SchematicSvgUtils.mjs'
import { SchematicColorResolver } from './SchematicColorResolver.mjs'
import { SchematicSheetZoneRenderer } from './SchematicSheetZoneRenderer.mjs'

const {
    basename,
    buildCurrentDateValue,
    createSvgText,
    formatNumber,
    projectSchematicY
} = SchematicSvgUtils

// The built-in title block has a fixed size in schematic units on every
// paper format. Only a smaller drawing area needs to shrink it.
const STANDARD_WIDTH = 350
const STANDARD_HEIGHT = 80
const STANDARD_DIVIDERS = [
    [0, 30, STANDARD_WIDTH, 30],
    [0, 60, STANDARD_WIDTH, 60],
    [0, 70, STANDARD_WIDTH, 70],
    [50, 30, 50, 60],
    [250, 30, 250, 60],
    [200, 60, 200, STANDARD_HEIGHT]
]

/**
 * Renders synthesized sheet border, zones, and title-block chrome.
 */
export class SchematicSheetChromeRenderer {
    /**
     * Builds page border and title-block chrome from sheet metadata.
     * @param {number} width
     * @param {number} height
     * @param {{ borderOn?: boolean, titleBlockOn?: boolean, marginWidth?: number, paperSize?: string, sourceWidth?: number, xZones?: number, yZones?: number, titleBlock?: { title?: string, revision?: string, documentNumber?: string, sheetNumber?: string, sheetTotal?: string, date?: string, drawnBy?: string, footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number }>> } }} sheet
     * @param {string | undefined} fileName
     * @returns {string}
     */
    static buildMarkup(width, height, sheet, fileName) {
        const margin = Math.max(Number(sheet?.marginWidth || 20), 10)
        let markup = SchematicSheetZoneRenderer.buildMarkup(
            width,
            height,
            margin,
            sheet
        )

        if (sheet?.borderOn) {
            markup +=
                '<rect class="sheet-frame" x="' +
                formatNumber(margin) +
                '" y="' +
                formatNumber(margin) +
                '" width="' +
                formatNumber(Math.max(width - margin * 2, 10)) +
                '" height="' +
                formatNumber(Math.max(height - margin * 2, 10)) +
                '" />'
        }

        if (!sheet?.titleBlockOn) {
            return markup
        }

        const titleBlock = sheet?.titleBlock || {}
        const resolvedTitleBlock =
            SchematicSheetChromeRenderer.#resolveRenderedTitleBlock(
                width,
                sheet,
                titleBlock
            )
        const renderedFileName = basename(fileName)
        const renderedDate = resolvedTitleBlock.date || buildCurrentDateValue()

        if (
            SchematicSheetChromeRenderer.#shouldUseHintedStandardLayout(
                sheet,
                resolvedTitleBlock
            )
        ) {
            const layout =
                SchematicSheetChromeRenderer.#resolveSheetTitleBlockLayout(
                    width,
                    height,
                    margin,
                    resolvedTitleBlock
                )

            return (
                markup +
                SchematicSheetChromeRenderer.#buildHintedStandardTitleBlockMarkup(
                    layout,
                    sheet,
                    height,
                    resolvedTitleBlock,
                    renderedDate,
                    renderedFileName
                )
            )
        }

        return (
            markup +
            SchematicSheetChromeRenderer.#buildGenericTitleBlockMarkup(
                width,
                height,
                margin,
                sheet,
                resolvedTitleBlock,
                renderedDate,
                renderedFileName
            )
        )
    }

    /**
     * Resolves the synthesized title-block bounds, using recovered footer
     * value hints when the source file exposes them.
     * @param {number} width
     * @param {{ sourceWidth?: number }} sheet
     * @param {{ title?: string, revision?: string, documentNumber?: string, sheetNumber?: string, sheetTotal?: string, date?: string, drawnBy?: string, footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number }>> }} titleBlock
     * @returns {{ title?: string, revision?: string, documentNumber?: string, sheetNumber?: string, sheetTotal?: string, date?: string, drawnBy?: string, footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number }>> }}
     */
    static #resolveRenderedTitleBlock(width, sheet, titleBlock) {
        const footerHints = titleBlock?.footerHints
        const sourceWidth = Number(sheet?.sourceWidth || 0)

        if (!footerHints || !sourceWidth || width <= sourceWidth) {
            return titleBlock
        }

        const maxHintX = Math.max(
            ...Object.values(footerHints).map((hint) => Number(hint?.x || 0))
        )

        if (maxHintX > sourceWidth) {
            return titleBlock
        }

        const footerOffsetX = width - sourceWidth

        return {
            ...titleBlock,
            footerHints: Object.fromEntries(
                Object.entries(footerHints).map(([key, hint]) => [
                    key,
                    hint
                        ? {
                              ...hint,
                              x: Number(hint.x || 0) + footerOffsetX
                          }
                        : hint
                ])
            )
        }
    }

    /**
     * Resolves the synthesized title-block bounds, using recovered footer
     * value hints when the source file exposes them.
     * @param {number} width
     * @param {number} height
     * @param {number} margin
     * @param {{ footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number }>> }} titleBlock
     * @returns {{ x: number, y: number, width: number, height: number }}
     */
    static #resolveSheetTitleBlockLayout(width, height, margin, titleBlock) {
        const footerHints = Object.values(titleBlock.footerHints)

        const minX = Math.min(...footerHints.map((hint) => Number(hint.x || 0)))
        const maxY = Math.max(...footerHints.map((hint) => Number(hint.y || 0)))
        const x = Math.max(minX - 120, margin)
        const titleBlockWidth = Math.max(width - margin - x, 280)
        const topDocY = Math.max(maxY + 18, margin + 52)
        const titleBlockHeight = Math.max(topDocY - margin, 72)

        return {
            x,
            y: projectSchematicY(height, topDocY),
            width: titleBlockWidth,
            height: titleBlockHeight
        }
    }

    /**
     * Returns true when the recovered footer hints expose enough of the
     * standard footer to rebuild the corrected compact footer chrome.
     * @param {{ paperSize?: string } | undefined} sheet
     * @param {{ footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number }>> }} titleBlock
     * @returns {boolean}
     */
    static #shouldUseHintedStandardLayout(sheet, titleBlock) {
        const footerHints = titleBlock?.footerHints || {}

        return Boolean(
            footerHints.title &&
            footerHints.revision &&
            (footerHints.documentNumber ||
                footerHints.sheetNumber ||
                footerHints.sheetTotal)
        )
    }

    /**
     * Builds the corrected compact title-block chrome from recovered footer
     * hints.
     * @param {{ x: number, y: number, width: number, height: number }} layout
     * @param {{ paperSize?: string }} sheet
     * @param {number} sheetHeight
     * @param {{ title?: string, revision?: string, documentNumber?: string, sheetNumber?: string, sheetTotal?: string, footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision' | 'sheetNumber' | 'sheetTotal', { x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number }>> }} titleBlock
     * @param {string} renderedDate
     * @param {string} renderedFileName
     * @returns {string}
     */
    static #buildHintedStandardTitleBlockMarkup(
        layout,
        sheet,
        sheetHeight,
        titleBlock,
        renderedDate,
        renderedFileName
    ) {
        const x = layout.x
        const y = layout.y
        const titleBlockWidth = layout.width
        const titleBlockHeight = layout.height
        const titleLabelY = y + titleBlockHeight * 0.16
        const titleValueY = y + titleBlockHeight * 0.48
        const topRowBottomY = y + titleBlockHeight * 0.5
        const middleRowBottomY = y + titleBlockHeight * 0.75
        const footerRowDividerY = y + titleBlockHeight * 0.875
        const secondRowHeight = middleRowBottomY - topRowBottomY
        const footerTopRowHeight = footerRowDividerY - middleRowBottomY
        const footerBottomRowHeight = y + titleBlockHeight - footerRowDividerY
        const sectionLabelY = topRowBottomY + secondRowHeight * 0.25
        const sectionValueY = topRowBottomY + secondRowHeight * 0.625
        const paperSizeY = topRowBottomY + secondRowHeight * 0.75
        const footerDateY = middleRowBottomY + footerTopRowHeight * 0.65
        const footerFileY = footerRowDividerY + footerBottomRowHeight * 0.65
        const topDividerX = x + titleBlockWidth * 0.67
        const sizeDividerX = x + titleBlockWidth * 0.16
        const revisionDividerX = x + titleBlockWidth * 0.72
        const bottomRightDividerX = x + titleBlockWidth * 0.57
        const labelOptions =
            SchematicSheetChromeRenderer.#resolveTitleBlockLabelOptions(
                titleBlock
            )
        const footerValueOptions =
            SchematicSheetChromeRenderer.#resolveTitleBlockFooterValueOptions(
                titleBlock
            )
        const useLiteralSheetHints =
            String(sheet?.paperSize || '')
                .trim()
                .toUpperCase() === 'A3'
        const sheetTotalHint = useLiteralSheetHints
            ? titleBlock?.footerHints?.sheetTotal
            : undefined

        return (
            '<g class="sheet-title-block">' +
            '<rect x="' +
            formatNumber(x) +
            '" y="' +
            formatNumber(y) +
            '" width="' +
            formatNumber(titleBlockWidth) +
            '" height="' +
            formatNumber(titleBlockHeight) +
            '" />' +
            '<line x1="' +
            formatNumber(x) +
            '" y1="' +
            formatNumber(topRowBottomY) +
            '" x2="' +
            formatNumber(x + titleBlockWidth) +
            '" y2="' +
            formatNumber(topRowBottomY) +
            '" />' +
            '<line x1="' +
            formatNumber(x) +
            '" y1="' +
            formatNumber(middleRowBottomY) +
            '" x2="' +
            formatNumber(x + titleBlockWidth) +
            '" y2="' +
            formatNumber(middleRowBottomY) +
            '" />' +
            '<line x1="' +
            formatNumber(x) +
            '" y1="' +
            formatNumber(footerRowDividerY) +
            '" x2="' +
            formatNumber(x + titleBlockWidth) +
            '" y2="' +
            formatNumber(footerRowDividerY) +
            '" />' +
            '<line x1="' +
            formatNumber(topDividerX) +
            '" y1="' +
            formatNumber(y) +
            '" x2="' +
            formatNumber(topDividerX) +
            '" y2="' +
            formatNumber(topRowBottomY) +
            '" />' +
            '<line x1="' +
            formatNumber(sizeDividerX) +
            '" y1="' +
            formatNumber(topRowBottomY) +
            '" x2="' +
            formatNumber(sizeDividerX) +
            '" y2="' +
            formatNumber(middleRowBottomY) +
            '" />' +
            '<line x1="' +
            formatNumber(revisionDividerX) +
            '" y1="' +
            formatNumber(topRowBottomY) +
            '" x2="' +
            formatNumber(revisionDividerX) +
            '" y2="' +
            formatNumber(middleRowBottomY) +
            '" />' +
            '<line x1="' +
            formatNumber(bottomRightDividerX) +
            '" y1="' +
            formatNumber(middleRowBottomY) +
            '" x2="' +
            formatNumber(bottomRightDividerX) +
            '" y2="' +
            formatNumber(y + titleBlockHeight) +
            '" />' +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                x + titleBlockWidth * 0.03,
                titleLabelY,
                'Title',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                x + titleBlockWidth * 0.05,
                sectionLabelY,
                'Size',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                sizeDividerX + 12,
                sectionLabelY,
                'Number',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                revisionDividerX + 8,
                sectionLabelY,
                'Revision',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                x + 8,
                footerDateY,
                'Date:',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                x + 8,
                footerFileY,
                'File:',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                bottomRightDividerX + 8,
                footerDateY,
                'Sheet',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                sheetTotalHint
                    ? sheetTotalHint.x - 20
                    : bottomRightDividerX + titleBlockWidth * 0.28,
                footerDateY,
                'of',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                bottomRightDividerX + 8,
                footerFileY,
                'Drawn By:',
                labelOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockValueMarkup(
                x + titleBlockWidth * 0.31,
                titleValueY,
                titleBlock.title || '',
                'var(--schematic-default-ink-color)',
                titleBlock.footerHints?.title,
                sheetHeight,
                useLiteralSheetHints
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockValueMarkup(
                x + titleBlockWidth * 0.84,
                titleValueY,
                titleBlock.documentNumber || '',
                'var(--schematic-text-color)',
                titleBlock.footerHints?.documentNumber,
                sheetHeight,
                useLiteralSheetHints
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockValueMarkupWithResolvedY(
                x + titleBlockWidth * 0.93,
                sectionValueY,
                titleBlock.revision || '',
                'var(--schematic-default-ink-color)',
                titleBlock.footerHints?.revision,
                sheetHeight,
                useLiteralSheetHints
            ) +
            createSvgText(
                'sheet-title-value',
                x + titleBlockWidth * 0.08,
                paperSizeY,
                sheet?.paperSize || 'A4',
                'var(--schematic-text-color)',
                'middle',
                footerValueOptions
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockValueMarkupWithResolvedY(
                x + titleBlockWidth * 0.8,
                footerDateY,
                titleBlock.sheetNumber || '',
                'var(--schematic-default-ink-color)',
                useLiteralSheetHints
                    ? titleBlock.footerHints?.sheetNumber
                    : undefined,
                sheetHeight
            ) +
            SchematicSheetChromeRenderer.#buildTitleBlockValueMarkupWithResolvedY(
                x + titleBlockWidth * 0.88,
                footerDateY,
                titleBlock.sheetTotal || '',
                'var(--schematic-default-ink-color)',
                useLiteralSheetHints
                    ? titleBlock.footerHints?.sheetTotal
                    : undefined,
                sheetHeight
            ) +
            createSvgText(
                'sheet-title-value',
                x + titleBlockWidth * 0.24,
                footerDateY,
                renderedDate,
                'var(--schematic-text-color)',
                'start',
                footerValueOptions
            ) +
            createSvgText(
                'sheet-title-value',
                x + titleBlockWidth * 0.24,
                footerFileY,
                renderedFileName,
                'var(--schematic-text-color)',
                'start',
                footerValueOptions
            ) +
            createSvgText(
                'sheet-title-value',
                x + titleBlockWidth * 0.93,
                footerFileY,
                titleBlock.drawnBy || '',
                'var(--schematic-default-ink-color)',
                'middle',
                footerValueOptions
            ) +
            '</g>'
        )
    }

    /**
     * Draws the built-in title block at the bottom right of the frame. The
     * rows, columns and baselines are measured in native drawing units. A
     * single transform scales text and rules together on a small custom sheet.
     * @param {number} width Width of the sheet.
     * @param {number} height Height of the sheet.
     * @param {number} margin Distance from the frame to the paper edge.
     * @param {{ paperSize?: string }} sheet Paper name.
     * @param {Record<string, any>} titleBlock Title values and any individual field positions.
     * @param {string} renderedDate Date as printed.
     * @param {string} renderedFileName File name as printed.
     * @returns {string} Title block SVG.
     */
    static #buildGenericTitleBlockMarkup(
        width,
        height,
        margin,
        sheet,
        titleBlock,
        renderedDate,
        renderedFileName
    ) {
        const scale = Math.min(
            1,
            (width - 2 * margin) / STANDARD_WIDTH,
            (height - 2 * margin) / STANDARD_HEIGHT
        )
        if (!(scale > 0)) return ''

        const left = width - margin - STANDARD_WIDTH * scale
        const top = height - margin - STANDARD_HEIGHT * scale
        const x = scale < 1 ? 0 : left
        const y = scale < 1 ? 0 : top
        const transform =
            scale < 1
                ? ` transform="translate(${formatNumber(left)} ${formatNumber(top)}) scale(${scale})"`
                : ''
        const labels =
            SchematicSheetChromeRenderer.#resolveTitleBlockLabelOptions(
                titleBlock
            )
        const values =
            SchematicSheetChromeRenderer.#resolveTitleBlockFooterValueOptions(
                titleBlock
            )
        const rules = STANDARD_DIVIDERS.map(
            ([x1, y1, x2, y2]) =>
                `<line x1="${formatNumber(x + x1)}" y1="${formatNumber(y + y1)}" x2="${formatNumber(x + x2)}" y2="${formatNumber(y + y2)}" />`
        ).join('')
        const heading = [
            [5, 8, 'Title'],
            [5, 38, 'Size'],
            [55, 38, 'Number'],
            [255, 38, 'Revision'],
            [5, 68, 'Date:'],
            [5, 78, 'File:'],
            [205, 78, 'Drawn By:']
        ]
            .map(([dx, dy, text]) =>
                SchematicSheetChromeRenderer.#buildTitleBlockLabelMarkup(
                    x + dx,
                    y + dy,
                    text,
                    { ...labels, fontSize: 9 }
                )
            )
            .join('')

        const hints = titleBlock.footerHints || {}
        const fields = [
            [175, 23, titleBlock.title, hints.title],
            [150, 53, titleBlock.documentNumber, hints.documentNumber],
            [300, 53, titleBlock.revision, hints.revision]
        ]
            .map(([dx, dy, text, hint]) =>
                SchematicSheetChromeRenderer.#buildTitleBlockValueMarkup(
                    x + dx,
                    y + dy,
                    text || '',
                    'var(--schematic-default-ink-color)',
                    scale === 1 ? hint : undefined,
                    height
                )
            )
            .join('')

        const sheetNumber =
            SchematicSheetChromeRenderer.#buildSheetValue(titleBlock)
        const footer = [
            [10, 53, sheet?.paperSize || 'A4'],
            [50, 68, renderedDate],
            [50, 78, renderedFileName],
            [205, 68, sheetNumber],
            [260, 78, titleBlock.drawnBy || '']
        ]
            .map(([dx, dy, text]) =>
                createSvgText(
                    'sheet-title-value',
                    x + dx,
                    y + dy,
                    text,
                    'var(--schematic-text-color)',
                    'start',
                    { ...values, fontSize: 9 }
                )
            )
            .join('')

        return (
            `<g class="sheet-title-block"${transform}>` +
            `<rect x="${formatNumber(x)}" y="${formatNumber(y)}" width="${STANDARD_WIDTH}" height="${STANDARD_HEIGHT}" />` +
            rules +
            heading +
            fields +
            footer +
            '</g>'
        )
    }

    /**
     * Resolves serif label typography for corrected title-block labels.
     * @param {{ footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision', { fontFamily: string }>> }} titleBlock
     * @returns {{ fontSize: number, fontFamily: string, fontWeight: number }}
     */
    static #resolveTitleBlockLabelOptions(titleBlock) {
        return {
            fontSize: 10,
            fontFamily:
                titleBlock?.footerHints?.revision?.fontFamily ||
                titleBlock?.footerHints?.title?.fontFamily ||
                'Times New Roman',
            fontWeight: 400
        }
    }

    /**
     * Resolves default serif typography for synthesized footer values that do
     * not have their own recovered hint styling.
     * @param {{ footerHints?: Partial<Record<'title' | 'documentNumber' | 'revision', { fontFamily: string, fontStyle?: string }>> }} titleBlock
     * @returns {{ fontSize: number, fontFamily: string, fontWeight: number, fontStyle?: string }}
     */
    static #resolveTitleBlockFooterValueOptions(titleBlock) {
        return {
            fontSize: 10,
            fontFamily:
                titleBlock?.footerHints?.revision?.fontFamily ||
                titleBlock?.footerHints?.title?.fontFamily ||
                'Times New Roman',
            fontWeight: 400,
            fontStyle:
                titleBlock?.footerHints?.revision?.fontStyle ||
                titleBlock?.footerHints?.title?.fontStyle
        }
    }

    /**
     * Builds one title-block label with explicit typography so the SVG does
     * not inherit the viewer stylesheet sans-serif fallback.
     * @param {number} x
     * @param {number} y
     * @param {string} text
     * @param {{ fontSize: number, fontFamily: string, fontWeight: number, fontStyle?: string }} options
     * @returns {string}
     */
    static #buildTitleBlockLabelMarkup(x, y, text, options) {
        return createSvgText(
            'sheet-title-label',
            x,
            y,
            text,
            'var(--schematic-sheet-label-color)',
            'start',
            options
        )
    }
    /**
     * Builds one title-block value while preserving recovered X/color/font
     * hints and overriding the baseline to match the synthesized cell layout.
     * @param {number} fallbackX
     * @param {number} resolvedY
     * @param {string} text
     * @param {string} fallbackColor
     * @param {{ x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number, fontStyle?: string } | undefined} footerHint
     * @param {number} sheetHeight
     * @param {boolean} [preserveHintX=true]
     * @returns {string}
     */
    static #buildTitleBlockValueMarkupWithResolvedY(
        fallbackX,
        resolvedY,
        text,
        fallbackColor,
        footerHint,
        sheetHeight,
        preserveHintX = true
    ) {
        if (!footerHint) {
            return createSvgText(
                'sheet-title-value',
                fallbackX,
                resolvedY,
                text,
                fallbackColor,
                'middle'
            )
        }

        return createSvgText(
            'sheet-title-value',
            preserveHintX ? footerHint.x : fallbackX,
            resolvedY,
            text,
            SchematicColorResolver.resolveColor(
                footerHint.color,
                fallbackColor.replace(/^var\((.+)\)$/, '$1')
            ),
            'middle',
            {
                fontSize: footerHint.fontSize,
                fontFamily: footerHint.fontFamily,
                fontWeight: footerHint.fontWeight,
                fontStyle: footerHint.fontStyle
            }
        )
    }

    /**
     * Builds one title-block value, preferring recovered footer hint
     * placement, color, and typography when available.
     * @param {number} fallbackX
     * @param {number} fallbackY
     * @param {string} text
     * @param {string} fallbackColor
     * @param {{ x: number, y: number, color: string, fontSize: number, fontFamily: string, fontWeight: number, fontStyle?: string } | undefined} footerHint
     * @param {number} sheetHeight
     * @param {boolean} [preserveHintX=true]
     * @returns {string}
     */
    static #buildTitleBlockValueMarkup(
        fallbackX,
        fallbackY,
        text,
        fallbackColor,
        footerHint,
        sheetHeight,
        preserveHintX = true
    ) {
        if (!footerHint) {
            return createSvgText(
                'sheet-title-value',
                fallbackX,
                fallbackY,
                text,
                fallbackColor,
                'middle'
            )
        }

        return createSvgText(
            'sheet-title-value',
            preserveHintX ? footerHint.x : fallbackX,
            projectSchematicY(sheetHeight, footerHint.y),
            text,
            SchematicColorResolver.resolveColor(
                footerHint.color,
                fallbackColor.replace(/^var\((.+)\)$/, '$1')
            ),
            'middle',
            {
                fontSize: footerHint.fontSize,
                fontFamily: footerHint.fontFamily,
                fontWeight: footerHint.fontWeight,
                fontStyle: footerHint.fontStyle
            }
        )
    }

    /**
     * Formats the sheet numbering shown in the title block.
     * @param {{ sheetNumber?: string, sheetTotal?: string }} titleBlock
     * @returns {string}
     */
    static #buildSheetValue(titleBlock) {
        const sheetNumber = String(titleBlock?.sheetNumber || '').trim()
        const sheetTotal = String(titleBlock?.sheetTotal || '').trim()

        return ['Sheet', sheetNumber, 'of', sheetTotal]
            .filter(Boolean)
            .join(' ')
    }
}
