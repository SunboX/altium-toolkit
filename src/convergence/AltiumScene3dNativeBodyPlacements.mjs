// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Places owned Altium primitives in their authored board frame. Model.2D
 * coordinates already include the footprint's board position and rotation.
 */
export class AltiumScene3dNativeBodyPlacements {
    /**
     * Separates fully specified placements before the legacy inference passes.
     * @param {object} documentModel Parsed PCB.
     * @param {object} options Scene and registry options.
     * @param {Function} buildScene Board and inferred-geometry builder.
     * @returns {object}
     */
    static build(documentModel, options, buildScene) {
        const pcb = documentModel?.pcb
        if (!pcb?.componentBodies?.length)
            return buildScene(documentModel, options)

        const owners = new Map(
            (pcb.components || []).map((owner) => [owner.componentIndex, owner])
        )
        const native = []
        const remaining = []
        let completed = 0
        const report = options.onProgress
        for (const body of pcb.componentBodies) {
            if (report && completed % 16 === 0)
                report({
                    stage: 'bodies',
                    completed,
                    total: pcb.componentBodies.length
                })
            ++completed
            const owner = Number.isInteger(body.componentIndex)
                ? owners.get(body.componentIndex)
                : null
            if (body.projectionSide) {
                const model =
                    body.staticGeometry?.status === 'complete' && !body.embedded
                        ? null
                        : options.modelRegistry?.resolveComponentBodyModel?.(
                              body
                          )
                if (model || body.staticGeometry?.status === 'complete') {
                    native.push({ body, owner, model })
                    continue
                }
            }
            remaining.push(body)
        }
        report?.({
            stage: 'bodies',
            completed,
            total: pcb.componentBodies.length
        })
        if (!native.length) return buildScene(documentModel, options)

        const scene = buildScene(
            {
                ...documentModel,
                pcb: { ...pcb, componentBodies: remaining }
            },
            options
        )
        // Bodies of repeated parts share one model, and it stays one object.
        const placedModels = new Map()
        const placedModel = (model) => {
            if (!placedModels.has(model)) {
                placedModels.set(model, {
                    ...model,
                    preserveSourceOrigin: true
                })
            }
            return placedModels.get(model)
        }
        completed = 0
        for (const { body, owner, model } of native) {
            if (report && completed % 16 === 0)
                report({ stage: 'placements', completed, total: native.length })
            ++completed
            const bottom = body.projectionSide === 'bottom'
            const sign = bottom ? -1 : 1
            const position = body.positionMil
            const placement = {
                ...(owner?.componentKey
                    ? { componentKey: owner.componentKey }
                    : {}),
                designator:
                    owner?.designator ||
                    body.identifier ||
                    body.name ||
                    body.modelId,
                mountSide: body.projectionSide,
                bodyPositionMil: { ...position },
                positionMil: {
                    x: position.x - scene.board.centerX,
                    y: position.y - scene.board.centerY,
                    z: (sign * scene.board.thicknessMil) / 2
                }
            }
            if (body.bodyOpacity > 0 && body.bodyOpacity < 1)
                placement.bodyOpacity = body.bodyOpacity
            if (model) {
                // Y was mirrored by the PCB normalizer. The embedded STEP
                // wrapper reflects Y after applying its Z-Y-X local rotations.
                // Both tilt axes are local to the model. The mounting rig
                // flips the completed rotation onto the projection side.
                const rotation = body.modelRotationDeg
                const yaw = rotation.z - sign * body.rotationDeg
                scene.externalPlacements.push({
                    ...placement,
                    rotationDeg: 0,
                    bodyRotationDeg: body.rotationDeg,
                    externalModel: placedModel(model),
                    sourceFrameScale: { x: 1, y: -1, z: 1 },
                    modelTransform: {
                        rotationDeg: {
                            x: -rotation.x,
                            y: -rotation.y,
                            z: yaw
                        },
                        dzMil: body.dzMil
                    },
                    projection: model.boundsMil
                        ? { source: 'model-bounds', boundsMil: model.boundsMil }
                        : { source: 'model-anchor' }
                })
            } else {
                const geometry = body.staticGeometry
                const height = geometry.heightMil ?? 2 * geometry.radiusMil
                placement.positionMil.z +=
                    sign * (geometry.standoffHeightMil + height / 2)
                scene.staticBodyPlacements.push({
                    ...placement,
                    rotationDeg: 0,
                    selectionKey:
                        placement.componentKey || placement.designator,
                    sourceIdentityKey: body.modelId,
                    ownerLocked: true,
                    mountSideLocked: true,
                    bodyColor: body.bodyColor,
                    geometry: geometry.verticesMil
                        ? {
                              ...geometry,
                              verticesMil: geometry.verticesMil.map(
                                  (vertex) => ({
                                      x: vertex.x - position.x,
                                      y: sign * (vertex.y - position.y)
                                  })
                              )
                          }
                        : geometry
                })
            }
        }
        report?.({ stage: 'placements', completed, total: native.length })
        return scene
    }
}
