// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumPcbShapes } from './AltiumPcbShapes.mjs'

const MIL_PER_MM = 1000 / 25.4

/** Sides of the solder mask layers by their Altium number. */
const SIDES = new Map([
    [37, 'top'],
    [38, 'bottom']
])

/**
 * States what a board draws on its solder mask layers. These layers are stored
 * inverted, so every line and area there is an opening of the mask.
 */
export class AltiumScene3dMaskOpenings {
    /**
     * Builds the field of a scene detail. Places are those of the native board.
     * @param {Record<string, any> | null | undefined} pcb Native board.
     * @returns {{ maskOpenings?: { side: 'top' | 'bottom', points: { x: number, y: number }[], isFilled: boolean, width: number }[] }} Outlines in mil that are filled, or lines with a width. Nothing for boards without such a drawing.
     */
    static detail(pcb) {
        const build = (objects, shapeOf) =>
            (Array.isArray(objects) ? objects : []).flatMap((object) => {
                const side = SIDES.get(
                    Number(object?.layerId ?? object?.layerCode)
                )
                if (!side || object.isKeepout) return []
                const shape = shapeOf(object)
                return shape
                    ? [AltiumScene3dMaskOpenings.#opening(shape, side)]
                    : []
            })
        const maskOpenings = [
            ...build(pcb?.tracks, AltiumPcbShapes.line),
            ...build(pcb?.arcs, AltiumPcbShapes.arc),
            ...build(pcb?.fills, AltiumPcbShapes.fill),
            ...build(pcb?.regions, AltiumPcbShapes.region)
        ]
        return maskOpenings.length ? { maskOpenings } : {}
    }

    /**
     * Builds one opening.
     * @param {import('./AltiumPcbShapes.mjs').Shape} shape Shape in millimeters.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {{ side: 'top' | 'bottom', points: { x: number, y: number }[], isFilled: boolean, width: number }}
     */
    static #opening({ kind, style, place, corners }, side) {
        const points =
            kind === 'rect'
                ? AltiumScene3dMaskOpenings.#rectangle(place)
                : corners
        return {
            side,
            points: points.map(({ x, y }) => ({
                x: x * MIL_PER_MM,
                y: y * MIL_PER_MM
            })),
            isFilled: style.fill === true,
            width: style.stroke_width * MIL_PER_MM
        }
    }

    /**
     * Lists the corners of a rectangle.
     * @param {{ center: { x: number, y: number }, width: number, height: number }} place Rectangle.
     * @returns {{ x: number, y: number }[]}
     */
    static #rectangle({ center: { x, y }, width, height }) {
        const [dx, dy] = [width / 2, height / 2]
        return [
            { x: x - dx, y: y - dy },
            { x: x + dx, y: y - dy },
            { x: x + dx, y: y + dy },
            { x: x - dx, y: y + dy }
        ]
    }
}

Object.freeze(AltiumScene3dMaskOpenings.prototype)
Object.freeze(AltiumScene3dMaskOpenings)
