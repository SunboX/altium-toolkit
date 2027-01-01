// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { AltiumExtensionResolver } from './AltiumExtensionResolver.mjs'
import { AltiumPcbArcSweep } from './AltiumPcbArcSweep.mjs'
import { AltiumPcbContourArcs } from './AltiumPcbContourArcs.mjs'
import { AltiumPcbKeepouts } from './AltiumPcbKeepouts.mjs'
import { AltiumPcbStackThickness } from './AltiumPcbStackThickness.mjs'
import { PcbScene3dBuilder as HistoricalPcbScene3dBuilder } from '../ui/PcbScene3dBuilder.mjs'
import { AltiumScene3dHoleAngles } from './AltiumScene3dHoleAngles.mjs'
import { AltiumScene3dMaskOpenings } from './AltiumScene3dMaskOpenings.mjs'
import { AltiumScene3dNativeBodyPlacements } from './AltiumScene3dNativeBodyPlacements.mjs'
import { AltiumScene3dTexts } from './AltiumScene3dTexts.mjs'
import { AltiumScene3dVrmlUnits } from './AltiumScene3dVrmlUnits.mjs'
import { PcbPlainTextPlaces } from './PcbPlainTextPlaces.mjs'
import { AltiumScene3dBottomPadRotationAdapter } from '../ui/AltiumScene3dBottomPadRotationAdapter.mjs'
import { AltiumScene3dGeometricOwnerRecovery } from '../ui/AltiumScene3dGeometricOwnerRecovery.mjs'

const NEGATIVE_SOURCE_Z_DOMINANCE_RATIO = 0.8
const POSITION_EPSILON_MIL = 1e-6

/**
 * Adds signed-source model orientation correction around the preserved native
 * scene builder.
 */
export class PcbScene3dBuilder {
    /**
     * Builds a scene and preserves structurally negative-Z source half-turns.
     * Keepouts on copper layers are no copper and stay out of the scene.
     * Arcs whose angles do not tell their way state it as `sweepAngle`.
     * Pads and their holes turn in board axes on both sides.
     * Texts on the outer copper layers stand in `detail.copperTexts`, and what
     * the solder mask layers draw and write in `detail.maskOpenings` and in
     * `detail.maskTexts`.
     * Inverted texts in outline fonts state their filled area. Plain ones
     * start with the visible edge of their first letter, and lines in stroke
     * fonts with the middle of their first stroke.
     * @param {object} document Canonical document or native Altium model.
     * @param {object} [options] Native scene-builder options.
     * @returns {object}
     */
    static build(document, options = {}) {
        const documentModel = PcbPlainTextPlaces.apply(
            PcbScene3dBuilder.#sceneDocument(document)
        )
        const scene = AltiumScene3dNativeBodyPlacements.build(
            AltiumPcbKeepouts.replaceOnCopper(documentModel, () => []),
            {
                ...options,
                boardThicknessMil:
                    options.boardThicknessMil ??
                    AltiumPcbStackThickness.fromPcb(documentModel?.pcb)
            },
            PcbScene3dBuilder.#buildInferredScene
        )
        const silk = scene.detail?.silkscreen
        PcbScene3dBuilder.#stateArcs(scene)
        for (const side of [silk?.top, silk?.bottom]) {
            if (!side?.texts) continue
            side.texts = side.texts.flatMap((text) =>
                AltiumScene3dTexts.state(text, documentModel.pcb.embeddedFonts)
            )
        }
        if (scene.detail) {
            scene.detail.pads = AltiumScene3dHoleAngles.state(scene.detail.pads)
            // The native builder knows the texts of the overlays only.
            scene.detail.copperTexts = AltiumScene3dTexts.copper(
                documentModel?.pcb
            )
            Object.assign(
                scene.detail,
                AltiumScene3dMaskOpenings.detail(documentModel?.pcb),
                AltiumScene3dTexts.maskDetail(documentModel?.pcb)
            )
        }
        return AltiumScene3dVrmlUnits.apply(scene)
    }

    /**
     * Supply keys before ownership is resolved, while the component order
     * still agrees with the document. The displayed designators never change.
     * @param {object} document Canonical document or native Altium model.
     * @returns {object} Native document, with a copy of each repeated part.
     */
    static #sceneDocument(document) {
        const native = AltiumExtensionResolver.nativeModel(document) || document
        const parts = native?.pcb?.components
        if (!Array.isArray(parts)) return native

        const seen = new Set()
        const repeated = new Set()
        for (const part of parts) {
            const name = String(part?.designator || '').trim()
            if (name && seen.has(name)) repeated.add(name)
            seen.add(name)
        }
        if (!repeated.size) return native
        const keys = AltiumExtensionResolver.componentKeys(document)
        const components = parts.map((part, index) =>
            repeated.has(String(part?.designator || '').trim())
                ? { ...part, componentKey: keys[index] }
                : part
        )
        return { ...native, pcb: { ...native.pcb, components } }
    }

    /**
     * States the way of all arcs of a scene.
     * @param {Record<string, any>} scene Built scene.
     */
    static #stateArcs({ board, detail }) {
        const { top, bottom } = detail?.silkscreen ?? {}
        for (const owner of [detail, top, bottom]) {
            if (Array.isArray(owner?.arcs)) {
                owner.arcs = AltiumPcbArcSweep.state(owner.arcs)
            }
        }
        // Copper regions state theirs already.
        for (const side of [top, bottom]) {
            if (Array.isArray(side?.fills)) {
                side.fills = side.fills.map(AltiumPcbContourArcs.region)
            }
        }
        if (Array.isArray(board?.segments)) {
            board.segments = AltiumPcbContourArcs.segments(board.segments)
        }
        if (Array.isArray(detail?.polygons)) {
            detail.polygons = detail.polygons.map((polygon) =>
                Array.isArray(polygon?.segments)
                    ? {
                          ...polygon,
                          segments: AltiumPcbContourArcs.segments(
                              polygon.segments
                          )
                      }
                    : polygon
            )
        }
    }

    /** Builds board geometry and resolves placements missing native ownership. */
    static #buildInferredScene(documentModel, options) {
        // The native builder reverses the angles of bottom pads for viewers that
        // turned them the wrong way. Reversing them again restores the board
        // axes that all other details of the scene use.
        const scene = AltiumScene3dBottomPadRotationAdapter.apply(
            AltiumScene3dGeometricOwnerRecovery.apply(
                HistoricalPcbScene3dBuilder.build(documentModel, options),
                documentModel
            )
        )
        if (!Array.isArray(scene?.externalPlacements)) {
            return scene
        }

        return {
            ...scene,
            externalPlacements: scene.externalPlacements.map((placement) =>
                PcbScene3dBuilder.#normalizePlacement(
                    placement,
                    documentModel?.pcb?.componentBodies,
                    documentModel?.pcb?.components
                )
            )
        }
    }

    /**
     * Preserves one bottom placement half-turn when its source geometry is
     * predominantly below the authored origin.
     * @param {object} placement Built external placement.
     * @param {object[] | undefined} componentBodies Source component bodies.
     * @param {object[] | undefined} components Source PCB components.
     * @returns {object}
     */
    static #normalizePlacement(placement, componentBodies, components) {
        const componentBody = PcbScene3dBuilder.#resolveComponentBody(
            placement,
            componentBodies
        )
        const normalizedPlacement =
            PcbScene3dBuilder.#normalizeRecoveredOwnerVerticalOffset(
                placement,
                componentBody,
                components
            )

        if (
            String(normalizedPlacement?.mountSide || '').toLowerCase() !==
                'bottom' ||
            !PcbScene3dBuilder.#isDominantlyNegativeSourceZ(
                normalizedPlacement?.externalModel?.sourceBoundsMil
            )
        ) {
            return normalizedPlacement
        }

        if (
            PcbScene3dBuilder.#normalizeAngle(
                componentBody?.modelRotationDeg?.x ??
                    normalizedPlacement?.externalModel?.transform?.rotationDeg
                        ?.x
            ) !== 180
        ) {
            return normalizedPlacement
        }

        return {
            ...normalizedPlacement,
            modelTransform: {
                ...(normalizedPlacement.modelTransform || {}),
                rotationDeg: {
                    ...(normalizedPlacement.modelTransform?.rotationDeg || {}),
                    x: -180
                }
            }
        }
    }

    /**
     * Applies owned-package seating after a later adapter recovered the owner.
     * @param {object} placement Built external placement.
     * @param {object | null} componentBody Resolved source component body.
     * @param {object[] | undefined} components Source PCB components.
     * @returns {object}
     */
    static #normalizeRecoveredOwnerVerticalOffset(
        placement,
        componentBody,
        components
    ) {
        if (
            !PcbScene3dBuilder.#hasResolvedOwner(placement, components) ||
            !PcbScene3dBuilder.#hasZeroAuthoredStandoff(componentBody) ||
            !PcbScene3dBuilder.#retainsPositiveSourceOffset(
                placement,
                componentBody
            )
        ) {
            return placement
        }

        return {
            ...placement,
            modelTransform: {
                ...(placement.modelTransform || {}),
                dzMil: 0
            }
        }
    }

    /**
     * Checks whether the final placement designator resolves a source owner.
     * @param {object} placement Built external placement.
     * @param {object[] | undefined} components Source PCB components.
     * @returns {boolean}
     */
    static #hasResolvedOwner(placement, components) {
        const designator = String(placement?.designator || '')
        return (
            designator.length > 0 &&
            (Array.isArray(components) ? components : []).some(
                (component) =>
                    String(component?.designator || '') === designator
            )
        )
    }

    /**
     * Checks whether the source explicitly authors zero model standoff.
     * @param {object | null} componentBody Resolved source component body.
     * @returns {boolean}
     */
    static #hasZeroAuthoredStandoff(componentBody) {
        const sourceStandoff = componentBody?.standoffHeightMil
        if (
            sourceStandoff === null ||
            sourceStandoff === undefined ||
            sourceStandoff === ''
        ) {
            return false
        }

        const standoff = Number(sourceStandoff)
        return (
            Number.isFinite(standoff) &&
            Math.abs(standoff) <= POSITION_EPSILON_MIL
        )
    }

    /**
     * Checks whether the final placement still carries the positive source Z.
     * @param {object} placement Built external placement.
     * @param {object | null} componentBody Resolved source component body.
     * @returns {boolean}
     */
    static #retainsPositiveSourceOffset(placement, componentBody) {
        const sourceOffset = Number(componentBody?.dzMil)
        const placementOffset = Number(placement?.modelTransform?.dzMil)

        return (
            Number.isFinite(sourceOffset) &&
            sourceOffset > 0 &&
            Number.isFinite(placementOffset) &&
            Math.abs(placementOffset - sourceOffset) <= POSITION_EPSILON_MIL
        )
    }

    /**
     * Resolves the source body associated with one built placement.
     * @param {object} placement Built external placement.
     * @param {object[] | undefined} componentBodies Source component bodies.
     * @returns {object | null}
     */
    static #resolveComponentBody(placement, componentBodies) {
        const bodyPosition = placement?.bodyPositionMil || {}
        const modelName = String(placement?.externalModel?.name || '')

        return (
            (Array.isArray(componentBodies) ? componentBodies : []).find(
                (componentBody) =>
                    String(componentBody?.name || '') === modelName &&
                    PcbScene3dBuilder.#positionsMatch(
                        componentBody?.positionMil,
                        bodyPosition
                    )
            ) || null
        )
    }

    /**
     * Checks whether two model positions represent the same authored anchor.
     * @param {{ x?: number, y?: number } | undefined} left Left position.
     * @param {{ x?: number, y?: number } | undefined} right Right position.
     * @returns {boolean}
     */
    static #positionsMatch(left, right) {
        return (
            Math.abs(Number(left?.x) - Number(right?.x)) <=
                POSITION_EPSILON_MIL &&
            Math.abs(Number(left?.y) - Number(right?.y)) <= POSITION_EPSILON_MIL
        )
    }

    /**
     * Checks whether at least four fifths of the source Z span lies below the
     * authored origin.
     * @param {{ minZ?: number, maxZ?: number } | null | undefined} sourceBoundsMil Signed source-model bounds.
     * @returns {boolean}
     */
    static #isDominantlyNegativeSourceZ(sourceBoundsMil) {
        const minZ = Number(sourceBoundsMil?.minZ)
        const maxZ = Number(sourceBoundsMil?.maxZ)
        if (!Number.isFinite(minZ) || !Number.isFinite(maxZ) || maxZ <= minZ) {
            return false
        }

        const negativeSpan = Math.max(0, Math.min(0, maxZ) - minZ)
        return negativeSpan / (maxZ - minZ) >= NEGATIVE_SOURCE_Z_DOMINANCE_RATIO
    }

    /**
     * Normalizes one angle into the positive 0-359 degree range.
     * @param {unknown} angle Source angle.
     * @returns {number}
     */
    static #normalizeAngle(angle) {
        const numericAngle = Number(angle || 0)
        const normalized = numericAngle % 360

        return normalized < 0 ? normalized + 360 : normalized
    }
}
