// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Normalizes edge-facing footprint documentation glyphs so repeated mirrored
 * variants open toward the nearest board edge in the 2D PCB renderer.
 */
export class PcbEdgeFacingGlyphNormalizer {
    static #FULL_CIRCLE_EPSILON = 0.001
    static #EDGE_GLYPH_CONNECTION_TOLERANCE = 4
    static #EDGE_GLYPH_MIN_TRACK_COUNT = 5
    static #EDGE_GLYPH_TIP_TRACK_LENGTH_RATIO = 0.7
    static #EDGE_GLYPH_CENTER_TOLERANCE = 1.5
    static #SPATIAL_INDEX_MIN_CELL_SIZE = 32
    static #SPATIAL_INDEX_MAX_CELLS_PER_ITEM = 256

    /**
     * Normalizes repeated edge-facing documentation glyphs so their opening
     * stays on the board edge even when the authored primitive cluster is
     * mirrored inward.
     * @param {{ fills: { x1: number, y1: number, x2: number, y2: number, layerCode?: number, layerId?: number }[], tracks: { x1: number, y1: number, x2: number, y2: number, width: number, layerCode?: number, layerId?: number }[], arcs: { x: number, y: number, radius: number, startAngle: number, endAngle: number, width: number, layerCode?: number, layerId?: number }[], regions?: { points?: object[], holes?: object[][], layerCode?: number, layerId?: number }[] }} footprintPrimitives
     * @param {{ minX: number, minY: number, widthMil: number, heightMil: number }} outline
     * @param {{ preferMarkers?: boolean }} [options]
     * @returns {{ fills: { x1: number, y1: number, x2: number, y2: number, layerCode?: number, layerId?: number }[], tracks: { x1: number, y1: number, x2: number, y2: number, width: number, layerCode?: number, layerId?: number }[], arcs: { x: number, y: number, radius: number, startAngle: number, endAngle: number, width: number, layerCode?: number, layerId?: number }[], regions: { points?: object[], holes?: object[][], layerCode?: number, layerId?: number }[] }}
     */
    static normalize(footprintPrimitives, outline, options = {}) {
        const normalizedTracks = (footprintPrimitives?.tracks || []).map(
            (track) => ({ ...track })
        )
        const normalizedArcs = (footprintPrimitives?.arcs || []).map((arc) => ({
            ...arc
        }))
        const groups = PcbEdgeFacingGlyphNormalizer.#collectGroups(
            normalizedTracks,
            normalizedArcs
        )

        for (const group of groups) {
            const transform = PcbEdgeFacingGlyphNormalizer.#resolveTransform(
                group,
                normalizedTracks,
                normalizedArcs
            )

            if (!transform) {
                continue
            }

            if (transform.kind === 'arc-half-flip') {
                group.arcIndexes.forEach((arcIndex) => {
                    normalizedArcs[arcIndex] =
                        PcbEdgeFacingGlyphNormalizer.#flipArcHalf(
                            normalizedArcs[arcIndex]
                        )
                })
                continue
            }
        }

        return {
            fills: footprintPrimitives?.fills || [],
            tracks: normalizedTracks,
            arcs: normalizedArcs,
            regions: footprintPrimitives?.regions || []
        }
    }

    /**
     * Normalizes glyphs using only the nearest board edge so 3D silkscreen
     * detail does not overreact to nearby circular markers on other features.
     * @param {{ fills: { x1: number, y1: number, x2: number, y2: number, layerCode?: number, layerId?: number }[], tracks: { x1: number, y1: number, x2: number, y2: number, width: number, layerCode?: number, layerId?: number }[], arcs: { x: number, y: number, radius: number, startAngle: number, endAngle: number, width: number, layerCode?: number, layerId?: number }[], regions?: { points?: object[], holes?: object[][], layerCode?: number, layerId?: number }[] }} footprintPrimitives
     * @param {{ minX: number, minY: number, widthMil: number, heightMil: number }} outline
     * @returns {{ fills: { x1: number, y1: number, x2: number, y2: number, layerCode?: number, layerId?: number }[], tracks: { x1: number, y1: number, x2: number, y2: number, width: number, layerCode?: number, layerId?: number }[], arcs: { x: number, y: number, radius: number, startAngle: number, endAngle: number, width: number, layerCode?: number, layerId?: number }[], regions: { points?: object[], holes?: object[][], layerCode?: number, layerId?: number }[] }}
     */
    static normalizeForBoardEdge(footprintPrimitives, outline) {
        return PcbEdgeFacingGlyphNormalizer.normalize(
            footprintPrimitives,
            outline
        )
    }

    /**
     * Collects connected non-circular footprint glyph groups that could need
     * edge-facing orientation cleanup. Only groups around the head of a glyph
     * do, so the search starts there and leaves all other artwork alone.
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number }[]} tracks
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number }[]} arcs
     * @returns {{ trackIndexes: number[], arcIndexes: number[], minX: number, maxX: number, minY: number, maxY: number }[]}
     */
    static #collectGroups(tracks, arcs) {
        const heads = PcbEdgeFacingGlyphNormalizer.#collectHeads(tracks, arcs)
        if (!heads.size) {
            return []
        }

        const arcItems = arcs
            .map((arc, arcIndex) => ({
                kind: 'arc',
                arcIndex,
                arc,
                bounds: PcbEdgeFacingGlyphNormalizer.#buildArcBounds(arc)
            }))
            .filter(
                (item) =>
                    !PcbEdgeFacingGlyphNormalizer.#isFullCircleArc(item.arc)
            )
        const items = [
            ...tracks.map((track, trackIndex) => ({
                kind: 'track',
                trackIndex,
                bounds: PcbEdgeFacingGlyphNormalizer.#buildTrackBounds(track)
            })),
            ...arcItems
        ]
        const spatialIndex =
            PcbEdgeFacingGlyphNormalizer.#buildSpatialIndex(items)
        const reached = new Uint8Array(items.length)
        const visited = new Uint8Array(items.length)
        const groups = []

        for (let index = tracks.length; index < items.length; index += 1) {
            if (reached[index] || !heads.has(items[index].arcIndex)) {
                continue
            }

            // The first item of a group decides the order of its tracks, and
            // that order decides between tracks of the same length.
            const members = PcbEdgeFacingGlyphNormalizer.#collectConnected(
                index,
                items,
                spatialIndex,
                reached,
                true
            ).sort((left, right) => left - right)
            for (const member of members) {
                if (visited[member]) {
                    continue
                }

                groups.push(
                    PcbEdgeFacingGlyphNormalizer.#buildGroup(
                        PcbEdgeFacingGlyphNormalizer.#collectConnected(
                            member,
                            items,
                            spatialIndex,
                            visited,
                            false
                        ),
                        items
                    )
                )
            }
        }

        return groups
    }

    /**
     * Finds the arcs that can be the head of a glyph: half circles with a long
     * track that starts at their center. No other arc is ever turned.
     * @param {{ x1: number, y1: number, x2: number, y2: number }[]} tracks
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number }[]} arcs
     * @returns {Set<number>} Indexes of the arcs.
     */
    static #collectHeads(tracks, arcs) {
        const heads = new Set()
        if (
            tracks.length <
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_MIN_TRACK_COUNT
        ) {
            return heads
        }

        // The exact distance is checked for every arc within this reach. Its
        // limits are rounded, so it has to be a little longer.
        const reach =
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_CENTER_TOLERANCE + 1e-6
        const candidates = arcs
            .map((arc, arcIndex) => ({ arc, arcIndex, x: Number(arc.x || 0) }))
            .filter(
                ({ arc, x }) =>
                    Number.isFinite(x) &&
                    PcbEdgeFacingGlyphNormalizer.#isHalfCircleArc(arc)
            )
            .sort((left, right) => left.x - right.x)
        const centers = Float64Array.from(candidates, ({ x }) => x)

        for (const track of candidates.length ? tracks : []) {
            for (const x of [Number(track.x1), Number(track.x2)]) {
                let index = PcbEdgeFacingGlyphNormalizer.#firstNotBelow(
                    centers,
                    x - reach
                )
                for (; centers[index] <= x + reach; index += 1) {
                    const { arc, arcIndex } = candidates[index]
                    if (
                        !heads.has(arcIndex) &&
                        PcbEdgeFacingGlyphNormalizer.#isTipTrack(track, arc)
                    ) {
                        heads.add(arcIndex)
                    }
                }
            }
        }

        return heads
    }

    /**
     * Finds the first of ascending numbers that is not below a limit.
     * @param {Float64Array} numbers Ascending numbers.
     * @param {number} limit Lowest wanted number.
     * @returns {number} Index, or the count of numbers without one.
     */
    static #firstNotBelow(numbers, limit) {
        let low = 0
        let high = numbers.length
        while (low < high) {
            const middle = (low + high) >> 1
            if (numbers[middle] < limit) low = middle + 1
            else high = middle
        }
        return low
    }

    /**
     * Collects all items that touch one item directly or through others.
     * @param {number} start Index of the first item.
     * @param {{ bounds: { minX: number, maxX: number, minY: number, maxY: number } }[]} items
     * @param {{ cellSize: number, cells: Map<string, number[]>, overflowIndexes: number[], marks: Uint32Array, mark: number }} spatialIndex
     * @param {Uint8Array} visited Marks of the items found so far.
     * @param {boolean} bothWays Whether items beside the cells of a very large item count too, as they do in the other direction.
     * @returns {number[]} Item indexes in the order of the search.
     */
    static #collectConnected(start, items, spatialIndex, visited, bothWays) {
        const members = []
        const queue = [start]
        visited[start] = 1

        while (queue.length) {
            const currentIndex = queue.pop()
            const { bounds } = items[currentIndex]
            const candidates =
                bothWays && spatialIndex.overflowIndexes.includes(currentIndex)
                    ? items.keys()
                    : PcbEdgeFacingGlyphNormalizer.#collectCandidateIndexes(
                          bounds,
                          spatialIndex
                      )
            members.push(currentIndex)

            for (const nextIndex of candidates) {
                if (
                    !visited[nextIndex] &&
                    PcbEdgeFacingGlyphNormalizer.#boundsIntersect(
                        bounds,
                        items[nextIndex].bounds
                    )
                ) {
                    visited[nextIndex] = 1
                    queue.push(nextIndex)
                }
            }
        }

        return members
    }

    /**
     * Builds the description of one connected group.
     * @param {number[]} members Item indexes of the group.
     * @param {{ kind: string, trackIndex?: number, arcIndex?: number, bounds: { minX: number, maxX: number, minY: number, maxY: number } }[]} items
     * @returns {{ trackIndexes: number[], arcIndexes: number[], minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #buildGroup(members, items) {
        const group = {
            trackIndexes: [],
            arcIndexes: [],
            minX: Number.POSITIVE_INFINITY,
            maxX: Number.NEGATIVE_INFINITY,
            minY: Number.POSITIVE_INFINITY,
            maxY: Number.NEGATIVE_INFINITY
        }
        for (const member of members) {
            const { kind, trackIndex, arcIndex, bounds } = items[member]
            if (kind === 'track') {
                group.trackIndexes.push(trackIndex)
            } else {
                group.arcIndexes.push(arcIndex)
            }
            group.minX = Math.min(group.minX, bounds.minX)
            group.maxX = Math.max(group.maxX, bounds.maxX)
            group.minY = Math.min(group.minY, bounds.minY)
            group.maxY = Math.max(group.maxY, bounds.maxY)
        }
        return group
    }

    /**
     * Builds a spatial lookup for candidate bounds intersections.
     * @param {{ bounds: { minX: number, maxX: number, minY: number, maxY: number } }[]} items
     * @returns {{ cellSize: number, cells: Map<string, number[]>, overflowIndexes: number[], marks: Uint32Array, mark: number }}
     */
    static #buildSpatialIndex(items) {
        const cellSize =
            PcbEdgeFacingGlyphNormalizer.#resolveSpatialCellSize(items)
        const cells = new Map()
        const overflowIndexes = []

        items.forEach((item, index) => {
            const range = PcbEdgeFacingGlyphNormalizer.#resolveCellRange(
                item.bounds,
                cellSize
            )
            const cellCount =
                (range.maxX - range.minX + 1) * (range.maxY - range.minY + 1)

            if (
                cellCount >
                PcbEdgeFacingGlyphNormalizer.#SPATIAL_INDEX_MAX_CELLS_PER_ITEM
            ) {
                overflowIndexes.push(index)
                return
            }

            for (let cellX = range.minX; cellX <= range.maxX; cellX += 1) {
                for (let cellY = range.minY; cellY <= range.maxY; cellY += 1) {
                    const key = PcbEdgeFacingGlyphNormalizer.#cellKey(
                        cellX,
                        cellY
                    )
                    const bucket = cells.get(key)

                    if (bucket) {
                        bucket.push(index)
                    } else {
                        cells.set(key, [index])
                    }
                }
            }
        })

        return {
            cellSize,
            cells,
            overflowIndexes,
            marks: new Uint32Array(items.length),
            mark: 0
        }
    }

    /**
     * Collects unique candidate item indexes that could intersect one bounds box.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds
     * @param {{ cellSize: number, cells: Map<string, number[]>, overflowIndexes: number[], marks: Uint32Array, mark: number }} spatialIndex
     * @returns {number[]}
     */
    static #collectCandidateIndexes(bounds, spatialIndex) {
        const candidates = []
        const range = PcbEdgeFacingGlyphNormalizer.#resolveCellRange(
            bounds,
            spatialIndex.cellSize
        )

        spatialIndex.mark += 1
        if (spatialIndex.mark >= 0xffffffff) {
            spatialIndex.marks.fill(0)
            spatialIndex.mark = 1
        }

        const appendCandidate = (index) => {
            if (spatialIndex.marks[index] === spatialIndex.mark) {
                return
            }

            spatialIndex.marks[index] = spatialIndex.mark
            candidates.push(index)
        }

        for (let cellX = range.minX; cellX <= range.maxX; cellX += 1) {
            for (let cellY = range.minY; cellY <= range.maxY; cellY += 1) {
                const bucket = spatialIndex.cells.get(
                    PcbEdgeFacingGlyphNormalizer.#cellKey(cellX, cellY)
                )

                if (bucket) {
                    bucket.forEach(appendCandidate)
                }
            }
        }

        spatialIndex.overflowIndexes.forEach(appendCandidate)
        return candidates
    }

    /**
     * Resolves a spatial cell size from typical primitive bounds spans.
     * @param {{ bounds: { minX: number, maxX: number, minY: number, maxY: number } }[]} items
     * @returns {number}
     */
    static #resolveSpatialCellSize(items) {
        const spans = items
            .map((item) =>
                Math.max(
                    Number(item.bounds.maxX) - Number(item.bounds.minX),
                    Number(item.bounds.maxY) - Number(item.bounds.minY),
                    0
                )
            )
            .filter((span) => Number.isFinite(span))
            .sort((left, right) => left - right)
        const medianSpan = spans[Math.floor(spans.length / 2)] || 0

        return Math.max(
            medianSpan * 4,
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_CONNECTION_TOLERANCE * 8,
            PcbEdgeFacingGlyphNormalizer.#SPATIAL_INDEX_MIN_CELL_SIZE
        )
    }

    /**
     * Resolves the inclusive grid-cell range for one bounds box.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds
     * @param {number} cellSize
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #resolveCellRange(bounds, cellSize) {
        return {
            minX: Math.floor(Number(bounds.minX) / cellSize),
            maxX: Math.floor(Number(bounds.maxX) / cellSize),
            minY: Math.floor(Number(bounds.minY) / cellSize),
            maxY: Math.floor(Number(bounds.maxY) / cellSize)
        }
    }

    /**
     * Builds one deterministic spatial index key.
     * @param {number} cellX
     * @param {number} cellY
     * @returns {string}
     */
    static #cellKey(cellX, cellY) {
        return `${cellX}:${cellY}`
    }

    /**
     * Resolves whether one connected screw glyph needs its semicircular head
     * moved onto the same side as the screw tip while keeping the authored
     * shaft geometry unchanged.
     * @param {{ trackIndexes: number[], arcIndexes: number[], minX: number, maxX: number, minY: number, maxY: number }} group
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number, layerCode?: number, layerId?: number }[]} tracks
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number }[]} arcs
     * @returns {{ kind: 'arc-half-flip' } | null}
     */
    static #resolveTransform(group, tracks, arcs) {
        if (
            group.trackIndexes.length <
                PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_MIN_TRACK_COUNT ||
            group.arcIndexes.length !== 1
        ) {
            return null
        }

        const arc = arcs[group.arcIndexes[0]]
        if (!PcbEdgeFacingGlyphNormalizer.#isHalfCircleArc(arc)) {
            return null
        }
        const tipSide = PcbEdgeFacingGlyphNormalizer.#resolveTipSide(
            group,
            tracks,
            arc
        )
        if (!tipSide) {
            return null
        }
        const currentHeadSide =
            PcbEdgeFacingGlyphNormalizer.#resolveSemicircleSide(arc)
        const desiredHeadSide = tipSide

        if (!currentHeadSide || currentHeadSide === desiredHeadSide) {
            return null
        }

        return { kind: 'arc-half-flip' }
    }

    /**
     * Moves one semicircular screw head onto the opposite circle half while
     * preserving its authored endpoints and center position.
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number, layerCode?: number, layerId?: number }} arc
     * @returns {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number, layerCode?: number, layerId?: number }}
     */
    static #flipArcHalf(arc) {
        const endAngle = Number(arc.endAngle || 0)
        const rawDelta = endAngle - Number(arc.startAngle || 0)

        return {
            ...arc,
            endAngle:
                rawDelta > PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON
                    ? endAngle - 360
                    : endAngle + 360
        }
    }

    /**
     * Resolves which side one screw tip points toward from the two longest
     * tracks meeting at the head center.
     * @param {{ trackIndexes: number[] }} group
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number, layerCode?: number, layerId?: number }[]} tracks
     * @param {{ x: number, y: number, radius: number }} arc
     * @returns {'left' | 'right' | 'top' | 'bottom' | null}
     */
    static #resolveTipSide(group, tracks, arc) {
        const tipVectors = group.trackIndexes
            .map((trackIndex) =>
                PcbEdgeFacingGlyphNormalizer.#resolveTipVector(
                    tracks[trackIndex],
                    Number(arc.x || 0),
                    Number(arc.y || 0)
                )
            )
            .filter((vector) =>
                PcbEdgeFacingGlyphNormalizer.#isTipVector(vector, arc)
            )
            .sort((left, right) => right.length - left.length)
            .slice(0, 2)

        if (!tipVectors.length) {
            return null
        }

        const averageVector = tipVectors.reduce(
            (sum, vector) => ({
                x: sum.x + vector.x,
                y: sum.y + vector.y
            }),
            { x: 0, y: 0 }
        )

        if (
            Math.abs(averageVector.x) <=
                PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON &&
            Math.abs(averageVector.y) <=
                PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON
        ) {
            return null
        }

        if (Math.abs(averageVector.x) >= Math.abs(averageVector.y)) {
            return averageVector.x >= 0 ? 'right' : 'left'
        }

        return averageVector.y >= 0 ? 'bottom' : 'top'
    }

    /**
     * Checks whether a track runs from the center of an arc far enough to be
     * the tip of a glyph.
     * @param {{ x1: number, y1: number, x2: number, y2: number }} track
     * @param {{ x: number, y: number, radius: number }} arc
     * @returns {boolean}
     */
    static #isTipTrack(track, arc) {
        return PcbEdgeFacingGlyphNormalizer.#isTipVector(
            PcbEdgeFacingGlyphNormalizer.#resolveTipVector(
                track,
                Number(arc.x || 0),
                Number(arc.y || 0)
            ),
            arc
        )
    }

    /**
     * Checks whether a vector from the center of an arc is long enough to be
     * the tip of a glyph.
     * @param {{ length: number } | null} vector
     * @param {{ radius: number }} arc
     * @returns {boolean}
     */
    static #isTipVector(vector, arc) {
        return (
            Boolean(vector) &&
            vector.length >=
                Math.max(
                    Number(arc.radius || 0) *
                        PcbEdgeFacingGlyphNormalizer
                            .#EDGE_GLYPH_TIP_TRACK_LENGTH_RATIO,
                    18
                )
        )
    }

    /**
     * Resolves one tip vector from a center-connected screw track.
     * @param {{ x1: number, y1: number, x2: number, y2: number }} track
     * @param {number} centerX
     * @param {number} centerY
     * @returns {{ x: number, y: number, length: number } | null}
     */
    static #resolveTipVector(track, centerX, centerY) {
        if (!track) {
            return null
        }

        const firstPoint = {
            x: Number(track.x1),
            y: Number(track.y1)
        }
        const secondPoint = {
            x: Number(track.x2),
            y: Number(track.y2)
        }
        const firstDistance = Math.hypot(
            firstPoint.x - centerX,
            firstPoint.y - centerY
        )
        const secondDistance = Math.hypot(
            secondPoint.x - centerX,
            secondPoint.y - centerY
        )
        const minimumDistance =
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_CENTER_TOLERANCE

        if (
            firstDistance > minimumDistance &&
            secondDistance > minimumDistance
        ) {
            return null
        }

        const farPoint =
            firstDistance > secondDistance ? firstPoint : secondPoint

        return {
            x: farPoint.x - centerX,
            y: farPoint.y - centerY,
            length: Math.hypot(farPoint.x - centerX, farPoint.y - centerY)
        }
    }

    /**
     * Checks whether an arc covers half a circle.
     * @param {{ startAngle: number, endAngle: number }} arc
     * @returns {boolean}
     */
    static #isHalfCircleArc(arc) {
        const delta = PcbEdgeFacingGlyphNormalizer.#resolveSweepDelta(
            Number(arc.startAngle || 0),
            Number(arc.endAngle || 0)
        )

        return (
            Math.abs(Math.abs(delta) - 180) <=
            PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON
        )
    }

    /**
     * Resolves which circle half one semicircular screw head currently occupies.
     * @param {{ startAngle: number, endAngle: number }} arc
     * @returns {'left' | 'right' | 'top' | 'bottom' | null}
     */
    static #resolveSemicircleSide(arc) {
        if (!PcbEdgeFacingGlyphNormalizer.#isHalfCircleArc(arc)) {
            return null
        }

        const delta = PcbEdgeFacingGlyphNormalizer.#resolveSweepDelta(
            Number(arc.startAngle || 0),
            Number(arc.endAngle || 0)
        )
        const midpointAngle =
            (Number(arc.startAngle || 0) + delta / 2) * (Math.PI / 180)
        const x = Math.cos(midpointAngle)
        const y = Math.sin(midpointAngle)

        if (Math.abs(x) >= Math.abs(y)) {
            return x >= 0 ? 'right' : 'left'
        }

        return y >= 0 ? 'bottom' : 'top'
    }

    /**
     * Returns one stroke-aware bounds envelope for a documentation track.
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number }} track
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #buildTrackBounds(track) {
        const halfWidth =
            Math.max(Number(track.width || 0), 1) / 2 +
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_CONNECTION_TOLERANCE

        return {
            minX: Math.min(Number(track.x1), Number(track.x2)) - halfWidth,
            maxX: Math.max(Number(track.x1), Number(track.x2)) + halfWidth,
            minY: Math.min(Number(track.y1), Number(track.y2)) - halfWidth,
            maxY: Math.max(Number(track.y1), Number(track.y2)) + halfWidth
        }
    }

    /**
     * Returns one stroke-aware bounds envelope for a documentation arc.
     * @param {{ x: number, y: number, radius: number, width?: number }} arc
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #buildArcBounds(arc) {
        const radius =
            Math.max(Number(arc.radius || 0), 0) +
            Math.max(Number(arc.width || 0), 1) / 2 +
            PcbEdgeFacingGlyphNormalizer.#EDGE_GLYPH_CONNECTION_TOLERANCE

        return {
            minX: Number(arc.x) - radius,
            maxX: Number(arc.x) + radius,
            minY: Number(arc.y) - radius,
            maxY: Number(arc.y) + radius
        }
    }

    /**
     * Returns true when two stroke-aware primitive envelopes overlap.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} left
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} right
     * @returns {boolean}
     */
    static #boundsIntersect(left, right) {
        return !(
            left.maxX < right.minX ||
            left.minX > right.maxX ||
            left.maxY < right.minY ||
            left.minY > right.maxY
        )
    }

    /**
     * Returns true when one documentation arc is effectively a full circle.
     * @param {{ startAngle: number, endAngle: number }} arc
     * @returns {boolean}
     */
    static #isFullCircleArc(arc) {
        const delta = Number(arc.endAngle || 0) - Number(arc.startAngle || 0)

        return (
            Math.abs(delta) <=
                PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON ||
            Math.abs(delta) >=
                360 - PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON
        )
    }

    /**
     * Resolves one arc sweep delta onto the short wrapped direction used by
     * the PCB renderers.
     * @param {number} startAngle
     * @param {number} endAngle
     * @returns {number}
     */
    static #resolveSweepDelta(startAngle, endAngle) {
        const rawDelta = Number(endAngle || 0) - Number(startAngle || 0)
        let normalizedDelta = ((rawDelta + 540) % 360) - 180

        if (
            Math.abs(normalizedDelta + 180) <=
                PcbEdgeFacingGlyphNormalizer.#FULL_CIRCLE_EPSILON &&
            rawDelta > 0
        ) {
            normalizedDelta = 180
        }

        return normalizedDelta
    }
}
