// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumArialLetters } from './AltiumArialLetters.mjs'
import { AltiumByteWriter } from './AltiumByteWriter.mjs'
import { AltiumFootprintMasks } from './AltiumFootprintMasks.mjs'
import { AltiumFootprintRegions } from './AltiumFootprintRegions.mjs'
import { AltiumKeepoutTargets } from './AltiumKeepoutTargets.mjs'
import { AltiumLibraryLayers } from './AltiumLibraryLayers.mjs'
import { AltiumPcbFillCorners } from './AltiumPcbFillCorners.mjs'
import { AltiumStrokeLetters } from './AltiumStrokeLetters.mjs'

const OBJECTS = Object.freeze({
    arc: 1,
    pad: 2,
    track: 4,
    text: 5,
    fill: 6
})

const LAYERS = Object.freeze({ top: 1, overlay: 33, multi: 74 })
const SHAPES = Object.freeze({ round: 1, rectangle: 2, octagon: 3 })

/** Shape of a pad with rounded corners, stated besides the usual shape. */
const ROUNDED_RECTANGLE = 9

/** Shape of a hole that is longer than wide. */
const SLOT = 2

/** Layers that a pad states a shape for: all of them, and those inside. */
const PAD_LAYERS = Object.freeze({ all: 32, inner: 29 })

/** Settings for planes and masks that Altium Designer gives a new pad, in mil. */
const PAD_RULES = Object.freeze({
    conductorWidth: 10,
    conductors: 4,
    airGap: 10,
    planeExpansion: 20,
    planeClearance: 20,
    pasteExpansion: 0,
    solderExpansion: 4
})

/** The value that says that a mask follows the rules of the board. */
const FROM_RULES = 1

/** The value that says that a mask reaches as far as the pad states. */
const AS_STATED = 2

/** Width of a stroke if a drawing states none, in mil. */
const DEFAULT_STROKE = 10

/** The value that says that a text has a TrueType font. */
const TRUE_TYPE = 1

/** Font of a text that needs a TrueType font and states none. */
const DEFAULT_FONT = 'Arial'

/** Letters in the field for the name of a font, with the zero behind them. */
const FONT_NAME_LENGTH = 32

/** The value that says that a text starts at its lower left corner. */
const LOWER_LEFT = 3

/** Height of a bar code that Altium Designer gives every text, in mil. */
const BAR_CODE_HEIGHT = 210

/**
 * Builds the records of the pads and drawings of a footprint. Places count in
 * mil around the origin of the footprint, with `y` counting up.
 */
export class AltiumFootprintRecords {
    /**
     * Builds all records of a footprint.
     * @param {object} footprint Normalized footprint.
     * @returns {{ records: Uint8Array[], texts: string[], layers: number[], masks: import('./AltiumFootprintMasks.mjs').MaskOpening[] }}
     */
    static build(footprint) {
        const texts = footprint.texts.filter((text) =>
            String(text.text ?? '').trim()
        )
        const regions = AltiumFootprintRegions.list(footprint)
        const before = [
            ...footprint.pads.map((pad) => AltiumFootprintRecords.#pad(pad)),
            ...footprint.tracks.map((track) =>
                AltiumFootprintRecords.#track(track)
            ),
            ...footprint.arcs
                .filter((arc) => arc.radius > 0)
                .map((arc) => AltiumFootprintRecords.#arc(arc)),
            ...footprint.fills.map((fill) => AltiumFootprintRecords.#fill(fill))
        ]
        return {
            records: [
                ...before,
                ...regions.map((region) =>
                    AltiumFootprintRegions.record(
                        region,
                        AltiumLibraryLayers.of(region, LAYERS.overlay)
                    )
                ),
                ...texts.map((text, index) =>
                    AltiumFootprintRecords.#text(text, index)
                )
            ],
            masks: AltiumFootprintMasks.list(regions, before.length),
            texts: texts.map((text) => String(text.text)),
            layers: [
                ...footprint.tracks,
                ...footprint.arcs,
                ...footprint.fills,
                ...regions,
                ...texts
            ].map((drawing) => AltiumLibraryLayers.of(drawing, LAYERS.overlay))
        }
    }

    /**
     * Finds the box around the pads and drawings of a footprint. Keepouts show
     * nothing, so they do not count.
     * @param {object} footprint Normalized footprint.
     * @returns {{ left: number, bottom: number, right: number, top: number } | null}
     */
    static box(footprint) {
        const { pads } = footprint
        const [tracks, arcs, fills, regions] = [
            footprint.tracks,
            footprint.arcs,
            footprint.fills,
            AltiumFootprintRegions.list(footprint)
        ].map((drawings) => drawings.filter(({ isKeepout }) => !isKeepout))
        const xs = []
        const ys = []
        const add = (x, y, reach = 0) => {
            xs.push(x - reach, x + reach)
            ys.push(y - reach, y + reach)
        }
        for (const pad of pads) {
            const reach = Math.max(
                AltiumFootprintRecords.#number(pad.width),
                AltiumFootprintRecords.#number(pad.height)
            )
            const offset = AltiumFootprintRecords.#turned(
                AltiumFootprintRecords.#copperOffset(pad),
                pad.rotation
            )
            add(pad.x + offset.x, pad.y + offset.y, reach / 2)
        }
        for (const { x1, y1, x2, y2 } of tracks) {
            add(x1, y1)
            add(x2, y2)
        }
        for (const fill of fills) {
            const corners = AltiumPcbFillCorners.corners(
                AltiumFootprintRecords.#rectangle(fill)
            )
            for (const { x, y } of corners) add(x, y)
        }
        for (const { points } of regions) {
            for (const { x, y } of points) add(x, y)
        }
        for (const { x, y, radius } of arcs) add(x, y, radius)
        const known = (values) => values.filter(Number.isFinite)
        if (!known(xs).length || !known(ys).length) return null
        return {
            left: Math.min(...known(xs)),
            bottom: Math.min(...known(ys)),
            right: Math.max(...known(xs)),
            top: Math.max(...known(ys))
        }
    }

    /**
     * Builds a pad. Its place is the one of its hole. The copper can lie beside
     * it, by `copperOffset` in the frame of the turned pad. The masks open over
     * it unless `solderMask` or `pasteMask` is `false`.
     * @param {object} pad Pad with its place in mil.
     * @returns {Uint8Array}
     */
    static #pad(pad) {
        const hole = AltiumFootprintRecords.#number(pad.holeDiameter)
        const layer = AltiumLibraryLayers.of(
            pad,
            hole > 0 ? LAYERS.multi : LAYERS.top
        )
        const width = AltiumFootprintRecords.#number(
            pad.width ?? pad.sizeTopX ?? pad.sizeMidX ?? pad.sizeBottomX,
            1
        )
        const height = AltiumFootprintRecords.#number(
            pad.height ?? pad.sizeTopY ?? pad.sizeMidY ?? pad.sizeBottomY,
            1
        )
        const corner = AltiumFootprintRecords.#cornerPercent(pad, width, height)
        const shape = corner
            ? SHAPES.round
            : AltiumFootprintRecords.#padShape(pad)
        const main = AltiumFootprintRecords.#head(layer).mil(pad.x).mil(pad.y)
        // Top, inner and bottom layers can differ. Here they are the same.
        for (let part = 0; part < 3; part += 1) main.mil(width).mil(height)
        // An opening that shrinks by more than the size of the pad is none.
        const closed = -Math.max(width, height)
        const [hasPaste, isFree] = [pad.pasteMask, pad.solderMask].map(
            (opening) => opening !== false
        )
        main.mil(hole)
            .u8(shape, shape, shape)
            .f64(AltiumFootprintRecords.#degrees(pad.rotation))
            .u8(pad.isPlated === false ? 0 : 1)
            .fill(7)
            .mil(PAD_RULES.conductorWidth)
            .i16(PAD_RULES.conductors)
            .mil(PAD_RULES.airGap)
            .mil(PAD_RULES.planeExpansion)
            .mil(PAD_RULES.planeClearance)
            .mil(hasPaste ? PAD_RULES.pasteExpansion : closed)
            .mil(isFree ? PAD_RULES.solderExpansion : closed)
            .fill(7)
            .u8(
                hasPaste ? FROM_RULES : AS_STATED,
                isFree ? FROM_RULES : AS_STATED
            )
            .fill(7)
        return new AltiumByteWriter()
            .u8(OBJECTS.pad)
            .textBlock(pad.number ?? pad.name ?? pad.designator ?? '')
            .block(Uint8Array.of(0))
            .textBlock('|&|0')
            .block(Uint8Array.of(0))
            .block(main.toBytes())
            .block(
                AltiumFootprintRecords.#padExtras(pad, {
                    width,
                    height,
                    hole,
                    shape,
                    corner
                })
            )
            .toBytes()
    }

    /**
     * Builds the part of a pad that only slots, rounded corners, and copper
     * beside its hole need.
     * @param {object} pad Pad with its place in mil.
     * @param {{ width: number, height: number, hole: number, shape: number, corner: number }} sizes Sizes of the pad.
     * @returns {Uint8Array | undefined}
     */
    static #padExtras(pad, { width, height, hole, shape, corner }) {
        const slot = AltiumFootprintRecords.#number(pad.holeLength)
        const isSlot = hole > 0 && slot > hole
        // Altium Designer moves the copper of drilled pads only.
        const offset = AltiumFootprintRecords.#copperOffset(hole > 0 ? pad : {})
        if (!isSlot && !corner && !offset.x && !offset.y) return undefined
        const extras = new AltiumByteWriter()
        const { all, inner } = PAD_LAYERS
        for (let index = 0; index < inner; index += 1) extras.mil(width)
        for (let index = 0; index < inner; index += 1) extras.mil(height)
        extras
            .fill(inner, shape)
            .u8(0, isSlot ? SLOT : 0)
            .mil(isSlot ? slot : 0)
            .f64(isSlot ? AltiumFootprintRecords.#degrees(pad.holeRotation) : 0)
        for (let index = 0; index < all; index += 1) extras.mil(offset.x)
        for (let index = 0; index < all; index += 1) extras.mil(offset.y)
        return extras
            .u8(corner ? 1 : 0)
            .fill(all, corner ? ROUNDED_RECTANGLE : shape)
            .fill(all, corner)
            .toBytes()
    }

    /**
     * Reads how far the copper of a pad lies beside its hole.
     * @param {object} pad Pad with its offset in mil.
     * @returns {{ x: number, y: number }}
     */
    static #copperOffset(pad) {
        return {
            x: AltiumFootprintRecords.#number(pad.copperOffset?.x),
            y: AltiumFootprintRecords.#number(pad.copperOffset?.y)
        }
    }

    /**
     * Turns a distance counter-clockwise.
     * @param {{ x: number, y: number }} distance Distance.
     * @param {unknown} rotation Angle in degrees.
     * @returns {{ x: number, y: number }}
     */
    static #turned({ x, y }, rotation) {
        const radians =
            (AltiumFootprintRecords.#number(rotation) * Math.PI) / 180
        const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
        return { x: x * cos - y * sin, y: x * sin + y * cos }
    }

    /**
     * Builds a track.
     * @param {object} track Track with both ends in mil.
     * @returns {Uint8Array}
     */
    static #track(track) {
        const layer = AltiumLibraryLayers.of(track, LAYERS.overlay)
        return AltiumFootprintRecords.#record(
            OBJECTS.track,
            AltiumFootprintRecords.#head(layer, track.isKeepout)
                .mil(track.x1)
                .mil(track.y1)
                .mil(track.x2)
                .mil(track.y2)
                .mil(track.width || DEFAULT_STROKE)
                .fill(8)
                .u32(AltiumLibraryLayers.long(layer))
                .u8(AltiumKeepoutTargets.restrictions(track))
                .fill(3)
        )
    }

    /**
     * Builds an arc that runs counter-clockwise.
     * @param {object} arc Arc with its center in mil.
     * @returns {Uint8Array}
     */
    static #arc(arc) {
        const layer = AltiumLibraryLayers.of(arc, LAYERS.overlay)
        return AltiumFootprintRecords.#record(
            OBJECTS.arc,
            AltiumFootprintRecords.#head(layer, arc.isKeepout)
                .mil(arc.x)
                .mil(arc.y)
                .mil(arc.radius)
                .f64(AltiumFootprintRecords.#number(arc.startAngle))
                .f64(AltiumFootprintRecords.#number(arc.endAngle, 360))
                .mil(arc.width || DEFAULT_STROKE)
                .fill(7)
                .u32(AltiumLibraryLayers.long(layer))
                .u8(AltiumKeepoutTargets.restrictions(arc))
                .fill(3)
        )
    }

    /**
     * Builds a filled rectangle.
     * @param {object} fill Rectangle with two corners in mil, or with all four corners when it lies at an angle.
     * @returns {Uint8Array}
     */
    static #fill(fill) {
        const layer = AltiumLibraryLayers.of(fill, LAYERS.overlay)
        const { x, y, width, height, rotation } =
            AltiumFootprintRecords.#rectangle(fill)
        return AltiumFootprintRecords.#record(
            OBJECTS.fill,
            AltiumFootprintRecords.#head(layer, fill.isKeepout)
                .mil(x - width / 2)
                .mil(y - height / 2)
                .mil(x + width / 2)
                .mil(y + height / 2)
                .f64(rotation)
                .fill(5)
                .u32(AltiumLibraryLayers.long(layer))
                .u8(AltiumKeepoutTargets.restrictions(fill))
                .fill(3)
        )
    }

    /**
     * Finds the sides and the angle of a fill, which turns around its center.
     * @param {object} fill Rectangle with two or four corners in mil.
     * @returns {{ x: number, y: number, width: number, height: number, rotation: number }}
     */
    static #rectangle(fill) {
        const [x1, y1, x2, y2] = [fill.x1, fill.y1, fill.x2, fill.y2].map(
            Number
        )
        const rectangle = AltiumPcbFillCorners.measure(fill) || {
            x: (x1 + x2) / 2,
            y: (y1 + y2) / 2,
            width: Math.abs(x2 - x1),
            height: Math.abs(y2 - y1),
            rotation: fill.rotation
        }

        return {
            ...rectangle,
            rotation: AltiumFootprintRecords.#degrees(rectangle.rotation)
        }
    }

    /**
     * Builds a text in the stroke font, or in the TrueType font that it states.
     * Altium Designer inverts the letters of TrueType fonts only, so an inverted
     * text without a font takes Arial.
     * @param {object} text Text with its place in mil.
     * @param {number} index Number of the text in the list of wide texts.
     * @returns {Uint8Array}
     */
    static #text(text, index) {
        const layer = AltiumLibraryLayers.of(text, LAYERS.overlay)
        const height = AltiumFootprintRecords.#textHeight(text)
        const frame = AltiumFootprintRecords.#textFrame(text)
        const place = AltiumFootprintRecords.#textCorner(text, height, frame)
        const isTrueType = AltiumFootprintRecords.#isTrueType(text)
        const body = AltiumFootprintRecords.#head(layer)
            .mil(place.x)
            .mil(place.y)
            .mil(height)
            .i16(1)
            .f64(AltiumFootprintRecords.#degrees(text.rotation))
            .u8(text.isMirrored ? 1 : 0)
            .mil(text.strokeWidth || height * 0.15)
            .fill(3)
            .u8(isTrueType ? TRUE_TYPE : 0)
            // The stroke font has neither of them.
            .u8(isTrueType && text.isBold ? 1 : 0)
            .u8(isTrueType && text.isItalic ? 1 : 0)
            .bytes(AltiumFootprintRecords.#fontName(text.fontName))
            .u8(text.isInverted ? 1 : 0)
            .mil(AltiumFootprintRecords.#textMargin(text, frame))
            .u32(index)
            .fill(4)
            .u8(frame ? 1 : 0)
            .mil(frame?.width)
            .mil(frame?.height)
            .u8(
                frame
                    ? AltiumFootprintRecords.#justification(text.anchor)
                    : LOWER_LEFT
            )
            // Settings of a bar code, which a text states in any case.
            .fill(8)
            .mil(BAR_CODE_HEIGHT)
            .fill(13)
            .u8(1, 0, 0)
            .bytes(AltiumFootprintRecords.#fontName())
            .u8(1)
        return new AltiumByteWriter()
            .bytes(AltiumFootprintRecords.#record(OBJECTS.text, body))
            .textBlock(text.text)
            .toBytes()
    }

    /**
     * Tells whether a text has a TrueType font.
     * @param {object} text Text with its place in mil.
     * @returns {boolean}
     */
    static #isTrueType(text) {
        return Boolean(text.isInverted || text.fontName)
    }

    /**
     * Writes the name of a font into its field, which ends with a zero.
     * @param {unknown} [name] Name of the font.
     * @returns {Uint8Array}
     */
    static #fontName(name) {
        const units = Array.from(
            { length: FONT_NAME_LENGTH - 1 },
            (_, index) => String(name || DEFAULT_FONT).charCodeAt(index) || 0
        )
        return new AltiumByteWriter()
            .u8(...units.flatMap((unit) => [unit & 0xff, unit >> 8]))
            .fill(2)
            .toBytes()
    }

    /**
     * Returns the height that a text states. The height of a text with a pen
     * is the one of its capital letters, which TrueType fonts do not state.
     * @param {object} text Text with its place in mil.
     * @returns {number}
     */
    static #textHeight(text) {
        const height = AltiumFootprintRecords.#number(text.height, 40)
        return AltiumFootprintRecords.#isTrueType(text) && text.strokeWidth > 0
            ? AltiumArialLetters.heightFor(height)
            : height
    }

    /**
     * Returns how far the filled area of an inverted text reaches around its
     * letters. Without a stated margin it is the one that KiCad takes.
     * @param {object} text Text with its place in mil.
     * @param {object | null} frame Frame with a size of its own, which needs no margin.
     * @returns {number}
     */
    static #textMargin(text, frame) {
        if (!text.isInverted || frame) return 0
        const margin = AltiumFootprintRecords.#number(text.margin, -1)
        return margin >= 0
            ? margin
            : AltiumFootprintRecords.#number(text.height, 40) / 9 +
                  AltiumFootprintRecords.#number(text.strokeWidth) / 2
    }

    /**
     * Returns the filled area of an inverted text that states its size.
     * @param {object} text Text with its place in mil.
     * @returns {{ width: number, height: number } | null}
     */
    static #textFrame(text) {
        const width = AltiumFootprintRecords.#number(text.frame?.width)
        const height = AltiumFootprintRecords.#number(text.frame?.height)
        return text.isInverted && width > 0 && height > 0
            ? { width, height }
            : null
    }

    /**
     * Returns the number of the point that holds a text in its frame. They
     * count down the left side, the middle, and the right side.
     * @param {{ x?: number, y?: number }} [anchor] Point from 0 at the lower left corner up to 1.
     * @returns {number}
     */
    static #justification({ x = 0, y = 0 } = {}) {
        return Math.round(x * 2) * 3 + Math.round((1 - y) * 2) + 1
    }

    /**
     * Finds the lower left corner of a text or of its frame, which Altium
     * Designer stores.
     * @param {object} text Text with its place in mil.
     * @param {number} height Height that the text states, in mil.
     * @param {{ width: number, height: number } | null} frame Frame with a size of its own.
     * @returns {{ x: number, y: number }}
     */
    static #textCorner(text, height, frame) {
        // A place for the comment takes the room of the comment itself.
        const shown = String(text.shownText ?? text.text)
        const size =
            frame ??
            (AltiumFootprintRecords.#isTrueType(text)
                ? {
                      width: AltiumArialLetters.width(shown, height, text),
                      height: AltiumArialLetters.capitalHeight(height)
                  }
                : { width: AltiumStrokeLetters.width(shown, height), height })
        const { x: right = 0, y: up = 0 } = text.anchor || {}
        const radians =
            (AltiumFootprintRecords.#number(text.rotation) * Math.PI) / 180
        const along = -right * size.width * (text.isMirrored ? -1 : 1)
        const across = -up * size.height
        return {
            x:
                AltiumFootprintRecords.#number(text.x) +
                along * Math.cos(radians) -
                across * Math.sin(radians),
            y:
                AltiumFootprintRecords.#number(text.y) +
                along * Math.sin(radians) +
                across * Math.cos(radians)
        }
    }

    /**
     * Starts the content of a record: layer, flags, and no owner.
     * @param {number} layer Number of the layer.
     * @param {boolean} [isKeepout] Whether the object keeps others away and is no copper.
     * @returns {AltiumByteWriter}
     */
    static #head(layer, isKeepout = false) {
        return new AltiumByteWriter()
            .u8(layer, 0x0c, AltiumKeepoutTargets.flag(isKeepout))
            .fill(10, 0xff)
    }

    /**
     * Joins the kind and the content of a record.
     * @param {number} kind Kind of the primitive.
     * @param {AltiumByteWriter} content Content of the record.
     * @returns {Uint8Array}
     */
    static #record(kind, content) {
        return new AltiumByteWriter()
            .u8(kind)
            .block(content.toBytes())
            .toBytes()
    }

    /**
     * Returns the rounding of the corners in percent of the half short side.
     * @param {object} pad Pad with its place in mil.
     * @param {number} width Width of the pad.
     * @param {number} height Height of the pad.
     * @returns {number}
     */
    static #cornerPercent(pad, width, height) {
        const radius = AltiumFootprintRecords.#number(pad.cornerRadius)
        const half = Math.min(width, height) / 2
        return radius > 0 && half > 0
            ? Math.max(1, Math.min(Math.round((radius / half) * 100), 100))
            : 0
    }

    /**
     * Returns the number of the shape of a pad.
     * @param {object} pad Pad with its shape.
     * @returns {number}
     */
    static #padShape(pad) {
        const shape = String(
            pad.shapeTopName || pad.shape || pad.padShape || ''
        ).toLowerCase()
        if (/round|circle|oval|pill/u.test(shape)) return SHAPES.round
        if (shape.includes('oct')) return SHAPES.octagon
        const number = Number(pad.shapeTop || pad.shapeMid || pad.shapeBottom)
        return Object.values(SHAPES).includes(number)
            ? number
            : SHAPES.rectangle
    }

    /**
     * Brings an angle into one turn.
     * @param {unknown} value Degrees.
     * @returns {number}
     */
    static #degrees(value) {
        return (((AltiumFootprintRecords.#number(value) % 360) + 360) % 360) + 0
    }

    /**
     * Reads a number.
     * @param {unknown} value Candidate.
     * @param {number} [fallback] Number if there is none.
     * @returns {number}
     */
    static #number(value, fallback = 0) {
        const number = Number(value ?? NaN)
        return Number.isFinite(number) ? number : fallback
    }
}

Object.freeze(AltiumFootprintRecords.prototype)
Object.freeze(AltiumFootprintRecords)
