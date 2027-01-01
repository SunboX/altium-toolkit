<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Model Format

The public parser returns one Circuit JSON element array per parsed native
document. Circuit JSON is the serialized model contract. The returned array
also carries non-serialized renderer-compatibility fields that preserve the
previous ECAD Forge parser model for renderers and migration code.

## Circuit JSON Fields

Every parser result is an array of elements with a `type` field. The adapter
emits Circuit JSON elements for source project metadata, source components,
ports, nets, schematic symbols, schematic lines, schematic text, PCB boards,
PCB components, PCB pads, PCB traces, and PCB vias where those structures are
available in the source document. Altium Toolkit sidecar contracts that do not
map to upstream Circuit JSON element families are serialized as custom
`altium_toolkit_*` elements. Each sidecar element includes a stable
`altium_toolkit_sidecar_id`, a `source_document` identity block, the sidecar
`schema`, and the original normalized sidecar object in `payload`.

Current custom sidecar element types include PCB layer stacks, rigid-flex
topology, PCB review metadata, placed-footprint extraction manifests, PCB
library parity reports, project OutJob digests, project document graphs,
BOM/PnP reconciliation reports, Draftsman image payloads, Draftsman board-view
metadata, contract-gate reports, and host-capability diagnostics.

Use `CircuitJsonModelSchema.isModel(result)` to validate that a value is a
Circuit JSON array. `JSON.stringify(result)` serializes only the Circuit JSON
elements, including custom `altium_toolkit_*` sidecar elements; compatibility
fields are intentionally omitted from serialized JSON.

## Source Export Bundle

`SourceComponentBundleNormalizer` produces the exporter input contract used by
the source bundle, `.SchLib`, and `.PcbLib` writers:

- `id` and `name`: stable component identity
- `metadata`: provider metadata copied into deterministic plain-object form
- `symbol`: schematic symbol name, pins, primitives, and raw source object
- `footprint`: PCB footprint name, primitive families, and raw source object
- `models`: model id, file name, format, bytes/text, and optional source URL
- `sourceJson`: the original raw response retained for reproducible exports
- `diagnostics`: warnings for incomplete source data

`SourceBundleExporter.export()` serializes the original source response and a
manifest that lists included model assets. It does not fetch network resources;
callers provide already-normalized model bytes or use `SourceComponentClient`
before exporting.

## Renderer Compatibility Fields

PCB SVG viewBox measurement, region and interaction bounds, native overlay
bounds, and copper layer selection use iterative extrema calculations. Their
call-stack usage does not grow with the number of coordinates or primitives;
no sampling or primitive-count cap is applied by these calculations. Region
bounds retain valid outer and hole points, while layer rules and viewBox
padding remain unchanged.

For compatibility, `AltiumParser.parseArrayBuffer()` attaches the previous
renderer model fields directly to the Circuit JSON array. Integrations that need
the object form can call
`AltiumParser.parseArrayBufferToRendererModel(fileName, arrayBuffer)` or
`CircuitJsonModelAdapter.toRendererModel(circuitJson)`.

The common parser and schematic renderer expose a convergence-only view of
historical embedded image rows. A parser-generated RGBA PNG recovered from a
32-bit BMP is marked `diagnosticState: 'unusable-embedded-payload'` only when
its decoded alpha coverage is strictly below one percent. Its placement,
source MIME type, file name, and aspect metadata remain intact while drawable
payload fields are cleared so the established missing-image placeholder is
rendered. Native PNG, JPEG, GIF, SVG, and WebP payloads, malformed or unknown
PNG encodings, and images at or above the threshold are not rewritten. The
retained historical parser model itself remains unchanged.

## Common Fields

- `schema`: normalized model schema id, currently
  `urn:altium-toolkit:normalized-model:a1`
- `kind`: `schematic`, `pcb`, `schematic-library`, `pcb-library`, `project`,
  `integrated-library`, or `design-bundle`
- `fileType`: `SchDoc`, `PcbDoc`, `PCBDwf`, `SchLib`, `PcbLib`, `PrjPcb`,
  `PrjScr`, `IntLib`, or `ProjectDesignBundle`
- `fileName`: original file name passed to the parser
- `diagnostics`: parser warnings and recovery notes. Each diagnostic carries a
  machine-readable `code`, `severity`, and `message`; entries may also carry
  source stream, storage, record-index, field, and context metadata.
- `bom`: grouped component metadata where available

## Schema Contracts

The legacy renderer compatibility contract is published as a JSON Schema at
[`docs/schemas/altium_toolkit/normalized_model_a1.schema.json`](schemas/altium_toolkit/normalized_model_a1.schema.json).
Compatibility fields expose the same id through the top-level `schema` field,
and consumers can compare it with `NormalizedModelSchema.CURRENT_SCHEMA_ID`.
The serialized parser return value follows the Circuit JSON element-array
convention.

## Parser Utility Reports

`ParserFieldCoverageReportBuilder.build()` emits
`altium-toolkit.parser-field-coverage.a1` reports. Rows are grouped by parser
domain and primitive family, with observed native fields split into mapped,
missing, and unsupported sets. The report also carries a compact matrix with
per-family coverage status and mapped-field ratios. Source field matching is
case-insensitive while observed field names preserve their original spelling.
It is intended for fixture coverage and parser QA; it does not mutate parser
output or require native source files in tests.

`ParameterRecordInventoryBuilder.build()` emits
`altium-toolkit.parameter-record-inventory.a1` reports. Rows expose raw keys,
normalized keys, values, delimiter type, backtick nesting level, duplicate
occurrence numbers, UTF-8 key markers, and simple boolean/integer/number hints.
Duplicate-key rollups include first and last values so consumers can audit
parser policies without changing parsed model output.
`ParameterCollection.parse()` provides the corresponding local read helper for
duplicate-preserving, case-insensitive string, integer, number, boolean, code,
and coordinate-style parameter access.

`ParserValueVerificationReportBuilder.build()` emits
`altium-toolkit.parser-value-verification.a1` reports for curated fixture
manifests. Each assertion targets one explicit model path and expected value,
then reports pass, missing-path, or mismatch status. This complements field
coverage by checking recovered values rather than only field presence.

`ParserDiagnosticNormalizer.buildReport()` emits
`altium-toolkit.parser-diagnostics.a1` reports from string, `Error`, or object
diagnostics. The normalized envelope uses stable codes, `info`/`warning`/`error`
severities, messages, and optional source-stream, storage, record-index, field,
typed error-kind, field, and context keys.

`GeometryBoundsReportBuilder.build()` emits
`altium-toolkit.geometry-bounds.a1` reports from parsed schematic and PCB
document models. Rows identify document, domain, primitive family, primitive
index, status, and rounded axis-aligned bounds; the summary carries the union
bounds and missing-bounds count for QA tooling.

`FixtureCoverageMatrixBuilder.build()` emits
`altium-toolkit.fixture-coverage-matrix.a1` reports from synthetic fixture
manifests. Coverage rows and contract rows list fixture keys, required flags,
and missing gaps, while the policy section records the manifest asset policy
and native-asset count.

`RawDataPreservationReportBuilder.build()` emits
`altium-toolkit.raw-data-preservation.a1` reports. It summarizes preserved raw
primitive records, unknown records, and opaque schematic/library records by
count, parse state, support state, and byte length without repeating the base64
payloads already carried by parser models. When parser roots include
`nativeStreams`, the report adds native-stream counts and byte totals without
folding those stream bytes into the raw-record payload total.

`UnsupportedFeatureReportBuilder.build()` emits
`altium-toolkit.unsupported-features.a1` reports. It collects unsupported
schematic record type summaries, unsupported or unparsed raw records, opaque
preserved records, and unsupported diagnostics so parser coverage gaps can be
reviewed separately from general raw-data preservation.

`NativeStreamInventoryBuilder.buildFromStreams()` emits
`altium-toolkit.native-stream-inventory.a1` reports for OLE stream maps. Parser
roots expose the same metadata under `schematic.nativeStreams`,
`pcb.nativeStreams`, `schematicLibrary.nativeStreams`, and
`pcbLibrary.nativeStreams` when the source file was parsed from a compound
document. Rows include stream path, storage, leaf name, byte length, checksum,
known/unknown classification, and consumed status.

`EmbeddedAssetReportBuilder.build()` emits
`altium-toolkit.embedded-assets.a1` reports that normalize schematic images,
embedded file inventories, PCB font/model payloads, and integrated-library
source entries into one stable asset table.
`LibraryCompatibilityReportBuilder.build()` emits
`altium-toolkit.library.compatibility.a1` reports for schematic-library pin
roles and edge markers, hidden-pin hints, symbol bounds, field-placement risk
rows, footprint bounds, pad diagnostics, custom pad outline diagnostics, and
package-key suggestions with pin-one rotation hints for missing model
references. The report is read-only and is also composed into library QA when
it emits issues.
`LibraryDiffReportBuilder.build()` emits `altium-toolkit.library.diff.a1`
reports comparing parsed symbol and footprint libraries by item name, counts,
and parameter values.
`LibraryInspectionReportBuilder.build()` emits
`altium-toolkit.library.inspection.a1` reports that combine library inventory
rows with duplicate, stale-link, missing-model, lint, and merge-plan QA
summaries.

`PcbNetMembershipReportBuilder.build()` emits
`altium-toolkit.pcb.net-membership.a1` reports that count observed copper
ownership by net across pads, tracks, arcs, vias, fills, regions, and polygons.
Declared-but-empty nets, observed-but-undeclared nets, unowned primitives, and
possible unrouted pad-only nets are split into deterministic lists.
`PcbClassReportBuilder.build()` emits
`altium-toolkit.pcb.class-report.a1` reports that summarize PCB classes by
kind, enabled state, member resolution, empty classes, and unresolved members.
`PcbDimensionReportBuilder.build()` emits
`altium-toolkit.pcb.dimensions.a1` reports that classify recovered PCB
dimensions as renderable or unresolved from reference geometry and summarize
dimension kinds. `PcbRuleImpactReportBuilder.build()` emits
`altium-toolkit.pcb.rule-impact.a1` reports that group design rules by enabled
state, affected primitive families, scope predicates, manufacturing category,
and length-valued constraints.
`PcbFabricationReadinessReportBuilder.build()` emits
`altium-toolkit.pcb.fabrication-readiness.a1` reports that summarize pad/via
fabrication review items such as non-simple pad stack modes, local pad
offsets, slotted and non-plated holes, mask overrides, thermal relief, via
spans, via protection, and microvia-like geometry.
`PcbInspectionReportBuilder.build()` emits `altium-toolkit.pcb.inspection.a1`
reports that compose board statistics, primitive counts, design-rule counts,
diagnostics, net membership, class membership, dimension QA, rule-impact,
review metadata, fabrication-readiness, and route-analysis summaries into one
inspection artifact.

`PcbLayerGroups` provides stable layer-group names, deterministic display
colors, and draw priorities for legacy PCB layer ids. `AltiumUnits` provides
deterministic mil, millimeter, inch, and raw coordinate conversions for report
output.

## Schematic Fields

Schematic documents include recovered `schematic` data.
[`schematic-model-format.md`](schematic-model-format.md) describes its fields,
its read models and nets, and the canonical model of a schematic.

## PCB Fields

PCB documents include recovered `pcb` data with board outline geometry,
component placements, layer metadata, primitive detail, copper, pads, vias,
fills, arcs, embedded model references, model body placement metadata,
`embeddedFonts`, and `rawRecords`. Embedded font entries include the recovered
family/style, source stream, self-contained base64 payload, TrueType/OpenType
format hint, MIME type, byte counts, and basic sfnt metrics such as
units-per-em, ascent, descent, cell height, cap height, average advance width,
and weight class. Decoded TrueType PCB text primitives may reference these
metrics through `embeddedFontIndex` and `fontMetrics`. `fontName` and `fontFamily`
hold the name of a font up to its end. In the file, the rest of a longer name can stand
behind it, which hid the font of such a text up to 1.4.104. `textOffsetMil` states how
far the letters of a text keep away from the edges of its area. Raw record entries expose
the registry id, source stream, primitive family/type, byte offsets, byte
counts, parse status, encoding style, and a base64 payload for unsupported or
partially decoded primitive stream data.

Barcode PCB text records preserve their barcode kind, render mode, authored
full size, margins, minimum bar width, show-text flag, and inverted state. SVG
rendering uses those fields to emit deterministic vector barcode groups with
semantic data attributes.

`pcb.mechanicalLayerPairs` lists paired mechanical layer ids and display names.
`pcb.layerFlipMetadata.mechanicalFlipMap` gives the bidirectional layer-id map
needed when bottom-side components or footprints are mirrored between paired
mechanical overlays.

PCB printable and sidecar property streams are decoded as UTF-8 first, with
Windows-1252 and GB18030 fallbacks for legacy text-backed properties.

Component-owned PCB primitives are exposed directly from native Altium owner
indexes. `pcb.componentPrimitives[componentIndex]` returns the grouped pads,
tracks, arcs, fills, vias, regions, texts, and component bodies linked to that
component; missing sparse component indexes are represented as `null`. The
compatibility list `pcb.componentPrimitiveGroups` carries the same group objects
in placement order. Board-owned or net-owned primitives without a native
`componentIndex` are intentionally left out of these component groups.
`pcb.ownership` is the broader primitive ownership sidecar. It groups public
primitive keys by component index, net index, and polygon index, while
`primitiveOwners` records the component/net/polygon owner for each decoded
primitive where that metadata exists.

The canonical PcbDoc import preserves index zero as a valid link. An unassigned
binary link contributes no ownership or net membership. Native tracks include
drawing strokes on overlay and mechanical layers. Those strokes remain available
to the renderer and do not generate electrical traces in CircuitJSON.

Component annotations may also include `uniqueId`, `parameters`, and
`parameterSource` when the PCB contains `PrimitiveParameters/Data` entries keyed
by the component primitive ID. Modern Texts6 designator records are resolved
through `WideStrings6/Data` when Altium stores the display string in that table;
when such a Texts6 designator differs from `SOURCEDESIGNATOR`, the public
component uses the displayed designator and preserves the original value in
`baseDesignator` with `displayDesignator` and `designatorSource` metadata.
A part that was placed on the board by hand states no `SOURCEDESIGNATOR`. It
takes the text that is flagged as its designator, and `designatorSource` is
`Texts6/Data`. Only a part without such a text, or whose name another part holds
already, stays out of `components`. These parts can lie beside the board and do
not take part in the recovery of the board outline.
Component-owned Texts6 comment/value records are marked with `role: 'comment'`
and `isComment`; unresolved annotation slots are additionally marked with
`isPlaceholder`.

Component rows may include schematic and library provenance in
`component.provenance`: channel offsets, source unique-id and hierarchy
segments, source library references, footprint descriptions, annotation
autoposition values, and pin/part swapping flags. This metadata is read-only
and is carried before any project-level schematic compilation is attempted.

Pick-and-place coordinates are exposed as `pnp` at the model root and mirrored
under `pcb.pickPlace`. The default `positionMode` is `altium-pick-place`, which
uses the center of component-owned pad anchors when available and falls back to
the component origin. `pnp.modes.componentOrigin.entries` exposes the same
components using authored component-origin coordinates. Entries preserve the
authored component rotation while using the normalized PCB coordinate frame.

`pcb.statistics` provides a deterministic board QA summary for regression
diffs and reports. It includes outline dimensions and centroid, drill and slot
counts, plated/non-plated hole counts, primitive-width histograms, and a
layer-stack summary with per-layer primitive counts. When stack metadata is
available, layer entries also carry material, copper thickness/weight,
dielectric thickness, dielectric constant, and dissipation factor, plus
aggregate material and role counts. The `planning` section summarizes keepout
regions, room-related rules and names, board-region flex/rigid counts, locked
3D regions, bending-line counts, and board-region layer-stack usage.
Native panel and placement streams are exposed as `pcb.embeddedBoards` and
`pcb.rooms` when present. Embedded-board rows preserve source document path,
placement layer, rotation, mirroring, array counts and spacing, unique id, and
selected policy flags. Room rows preserve name, unique id, members, and simple
bounds when available.

Decoded pads of boards and library footprints carry their `name` as the record
states it, such as `1`, `01`, or `A1`. An empty `name` says that the pad has none.
The field is absent only where the record of the pad cannot be told.

In the Circuit JSON rows of a board, a `source_port` stands for a pin of a part:

- `name` and `port_hints` hold the name of the pad, and so do the `port_hints` of
  the `pcb_smtpad` or `pcb_plated_hole`. `pin_number` is present only for plain
  numbers, since `01` or `1E2` would name another pin when read as a number.
- Pads of one part that share a name share one `source_port`. Each has a
  `pcb_port` of its own.
- A pad without a name has a `source_port` of its own. The `port_hints` of both
  are empty, which tells it apart from a pad whose name is not known, and there is
  no `pin_number`. The `name` of the port, such as `Pad 12`, counts the pads of the
  file and is no pin number.
- `layer` and `layers` name the copper layer of the pad: `top`, `bottom`, or for a
  pad on an inner layer its place in the stack, such as `inner2`. A pad on all
  layers without a hole has a `pcb_smtpad` on each of them with the shape that it
  has there. They share one `pcb_port`, which lists all layers.
- Pads that belong to no part name no component.

`pcb.copperLayerIds` lists the numbers of the copper layers from the top to the
bottom as the board record chains them. It is absent when the board does not
tell. The place of an inner layer then follows from its number.

`num_layers` of the `pcb_board` counts these copper layers, planes included, and
also those below the sixth inner one. Without the chain it counts the copper
layers in `pcb.layers`, and without both it is 2. `summary.layerCount` of the
native model counts every entry of the stack, so also dielectrics, solder mask,
paste, and overlays.

`altium_copper_layer_ids` of the `pcb_board` lists the numbers that these copper
layers have in Altium, from the top to the bottom, such as `[1, 2, 39, 3, 32]`.
Rows name inner layers by their place, which differs from the number as soon as a
plane or a layer out of turn lies above. The entry at place `n` is the layer that
rows call `inner<n>` or state as `In<n>.Cu`. Boards without inner layers, and
boards that do not tell their stack, leave it out.

Tracks, vias, and copper texts of parts name inner layers in the same way:

- A `pcb_trace` on an inner layer states its place, such as `inner2`, at every
  point of its `route`. A track on all layers has a `pcb_trace` on each of them
  with the same `source_trace_id`.
- A `pcb_trace` of a track that belongs to a part has the `pcb_component_id` of
  the part, so that its footprint keeps the copper line.
- Altium stores planes inverted, so a track on a plane is a gap in its copper and
  has no `pcb_trace`. The native `tracks` keep it.
- A track that is marked as a keepout is no copper on any layer and has no
  `pcb_trace`. The native `tracks` keep it with `isKeepout`.
- `layers` of a `pcb_via` names the two layers at its ends, the upper one first:
  `top` and `bottom`, or for a blind or buried via such as `inner4` and `bottom`.
- Circuit JSON knows eight inner layers. Everything below the eighth is stated as
  `inner8` too. Rows and points of a `route` on these layers name the exact one as
  `source_layer`, such as `In12.Cu`, and vias, ports, and keepouts list all of
  theirs as `source_layers`, as in the rows of `kicad-toolkit`. The native model
  keeps the numbers of all layers.
- An arc on copper that belongs to a part is a `pcb_trace` as well. It states its
  `shape`, `arc` or `circle`, with `start`, `mid`, and `end` or with `center` and
  `radius`, and its `route` follows the curve.
- A fill or a region on copper that belongs to a part is a `pcb_copper_pour` with
  its corners as `points`. The outline and its holes are one closed line. Both
  kinds of rows name the part, one row for each layer, and their net.
- Arcs, fills, and regions on copper that belong to no part have no Circuit JSON
  rows. The native `arcs`, `fills`, and `regions` state their layer by its number.

Altium draws keepouts with the tools for copper. Tracks, arcs, fills, and regions
that keep others away from a copper layer have `isKeepout: true` in the native
model of boards and of footprint libraries. They are no copper:

- `PcbSvgRenderer` draws them above the copper as `path` elements of the class
  `pcb-keepout`, filled lightly with a dashed edge like the keepouts of KiCad
  boards. The path is the area that the object covers, so a track has its width
  and its round ends. `data-primitive` is `keepout`, the `data-layer-*`
  attributes name the layer, and there is no net and no part. Keepouts of the
  other side also have the class `pcb-keepout--opposite` and are weaker. Drawings
  of a single layer hold the keepouts of this layer.
- `PcbScene3dBuilder` leaves them out of the scene.
- `PcbInteractionIndex` of the extensions does not list them, so they are nothing
  to select.

Objects on the keepout layer itself are drawn as before.

![The same invented board before and after, seen from the top: keepouts were drawn like copper and are now dashed areas](images/altium-keepouts-v1.4.68.png)

The picture shows an invented board in ECAD Forge 1.13.116 with version 1.4.66 of
this library on the left and 1.4.68 on the right, taken on 2026-12-22.

`PcbInteractionIndex` of the extensions puts tracks, pads, texts, and areas on the
side of their layer number, whatever the board calls the layer:

- The outer copper layers and their silkscreen, paste, and solder mask belong to
  one side, as in the drawing.
- Inner copper layers, planes, and drilled pads can be selected from both sides.
- The number of a mechanical layer tells no side. Its items are on the side that
  its name states (`Top Assembly`), and otherwise on both.

Before 1.4.85 only the name counted. On boards with own layer names a hit on one
side could return a pad of a part on the other one. Components always followed
the side that they are placed on.

`layerKeys` of these items hold the name of their layer, as the list of layers
states it, so that a page can pass over the items of hidden layers. Before 1.4.101
vias stated no layer, and poured areas stated the word of the file, such as `TOP`
or `MID1`.

An arc runs from its first to its last angle against the clock, however far that
is. Coordinates of the native model count Y down, so `startAngle` and `endAngle`
of the `arcs` get smaller along the way: from 0 to -270 degrees is three quarters
of a circle, and from 0 to 90 degrees as well. Equal angles are a full circle.

- `PcbSvgRenderer` draws every arc along this way, on both sides of a board and on
  single layers, also arcs of half a circle and more.
- Contours of regions, polygons, and the outline of the board follow their arcs
  from either end. A contour of regions leaves out the straight line from the end
  of an arc to the next corner if there is one, and the drawing adds it. Two
  arcs are enough for a contour.
- `PcbScene3dBuilder` states the way as a signed `sweepAngle` in degrees wherever
  the difference of the angles does not tell it. Arcs of half a circle and more in
  contours are divided into parts of up to a quarter.
- The native model and the Circuit JSON rows keep the arcs as they are stored.

![The same invented board before and after, seen from the top: arcs of more than half a circle and round corners took the shorter or the wrong way and now follow their stored way](images/altium-arcs-v1.4.69.png)

The picture shows an invented board drawn by version 1.4.68 of this library on the
left and 1.4.69 on the right with the styles of ECAD Forge, taken on 2026-12-22.

The size of a board includes the arcs of its outline. `widthMil`, `heightMil`,
`minX`, and `minY` of `pcb.boardOutline`, the size in the summary and the
statistics, the `pcb_board` row, and the board of the 3D scene state the same one.
An arc that reaches beyond all corners of the outline is divided where it reaches
farthest, so `boardOutline.segments` holds a corner there. Outlines whose arcs stay
between the corners, such as round corners and notches, keep their stored segments.
The `outline` of the `pcb_board` row follows the arcs with points between their
corners, at most 0.1 mil away from them. It has more points than the native outline
has segments then.

`pcb.boardOutline` is the outline that the file states, with all its corners and
arcs, whenever it encloses an area and its arcs meet their corners. Only boards
without such an outline get one that is recovered from the lines of a mechanical
layer, and `diagnostics` says so. Up to version 1.4.80 the recovery also replaced
stored outlines: it traced those with many corners or long arcs on a grid, which
filled narrow slots and made the board a little larger, and it took a frame on a
mechanical layer for the board.

![The same invented board before and after, seen from the top: its narrow slots were filled and its round edges had steps, and now it has its stored outline](images/altium-stored-outline-v1.4.83.png)

The picture shows an invented board in ECAD Forge with version 1.4.80 of this library
on the left and 1.4.83 on the right, taken on 2026-12-22.

![The same invented half round board before and after in the 3D view, seen from the top: its center was taken from the straight edge and is now the middle of the board](images/altium-outline-size-v1.4.75.png)

The picture shows an invented board of 2000 by 1000 mil in ECAD Forge 1.13.124 with
version 1.4.69 of this library on the left, which stated a height of 0 mil, and
1.4.75 on the right, taken on 2026-12-22.

Lines, arcs, fills, and regions that belong to a part and lie on a layer without
copper are the drawing of its footprint. Each one is a row with the
`pcb_component_id` of the part. The layer decides about the type:

| Layer                                          | Line                        | Arc                         | Full circle                 | Fill                        | Region, turned fill         |
| ---------------------------------------------- | --------------------------- | --------------------------- | --------------------------- | --------------------------- | --------------------------- |
| Overlay                                        | `pcb_silkscreen_line`       | `pcb_silkscreen_path`       | `pcb_silkscreen_circle`     | `pcb_silkscreen_rect`       | `pcb_silkscreen_path`       |
| Mechanical, for a courtyard                    | `pcb_courtyard_outline`     | `pcb_courtyard_outline`     | `pcb_courtyard_circle`      | `pcb_courtyard_rect`        | `pcb_courtyard_polygon`     |
| Mechanical, solder mask, paste, and all others | `pcb_fabrication_note_path` | `pcb_fabrication_note_path` | `pcb_fabrication_note_path` | `pcb_fabrication_note_rect` | `pcb_fabrication_note_path` |

- A mechanical layer is one for a courtyard or an assembly drawing if the board
  states this kind for it. `pcb.mechanicalLayerKinds` of the native model lists
  the stated kinds by layer number. `source_layer` is then `F.CrtYd`, `B.CrtYd`,
  `F.Fab`, or `B.Fab`, and `User.1` to `User.16` for other mechanical layers.
- An arc lists the corners of a line that stands for it. `shape` is `arc` or
  `circle`, and `start`, `mid`, and `end`, or `center` and `radius`, describe it
  exactly.
- Filled areas have `fill: true` and `stroke_width: 0`. Their `shape` is
  `polygon` where the row lists corners. These corners are those of the turned
  area, so no row states an angle. A hole of a region hangs on the outline by a
  cut without width.
- Cutouts of the board and cavities are no drawings, and keepouts have rows of
  their own, see below. Lines and areas
  that belong to no part have no rows either. The native model keeps all of them.

Keepouts of parts have a `pcb_keepout`, so that an exported footprint keeps them.
These are the tracks, arcs, fills, and regions of a part that are marked as
keepouts on a copper layer, and everything it draws on the keepout layer.

- `pcb_component_id` names the part. Keepouts without a part have no row; the
  native model keeps them.
- `layers` lists the copper layers from the top to the bottom. An object on the
  keepout layer or on the multi-layer counts for all of them.
- The row covers the area of the object with its round ends. `center`, `width`,
  and `height` state a rectangle or the box around another outline, which then
  has `legacy_shape: 'polygon'` and its corners as `points`.
- `keepout_targets` tells what has to stay away: `tracks`, `vias`, `pads`, and
  `copperpour`. Without a statement in the file it is all of them. `pads` counts
  when pads with and without a hole are kept away. `footprints` is always
  `false`, since Altium knows no such keepouts. One that allows everything has no
  row. Native tracks, arcs, and fills have `keepoutRestrictions`, the number in
  the file, when they allow something.
- Marked objects on layers without copper keep no copper away and have no row.

Altium allows pads on layers without copper as well. They connect nothing, so
they are neither a `pcb_smtpad` nor a pin, and have no port. The native `pads`
list all of them. The Circuit JSON rows follow the meaning of the layer:

| Layer                                          | Pad of a part                                | Pad without a part |
| ---------------------------------------------- | -------------------------------------------- | ------------------ |
| Paste                                          | `pcb_solder_paste`                           | `pcb_solder_paste` |
| Overlay                                        | `pcb_silkscreen_circle`, `_pill`, or `_rect` | `pcb_note_rect`    |
| Mechanical, solder mask, and every other layer | `pcb_fabrication_note_rect`                  | `pcb_note_rect`    |

`corner_radius` describes round pads where a type knows rectangles only. A layer
without a side takes the one of the part, and a note without a part names none.
The hole of such a pad is a `pcb_hole`. `source_layer` names the KiCad layer that
corresponds, as in the rows of texts.

Nets, texts, and 3D models of a board have rows too:

- `source_net_id` on pads and vias names their net, also where no track reaches
  them. Holes without copper have none. A `source_port` lists the nets of all its
  pads in `connected_source_net_ids`. Nets whose names differ only in characters
  that an id does not keep, such as `+5V` and `-5V`, have different ids.
- Texts of a part are `pcb_silkscreen_text`, `pcb_copper_text`, or, on all other
  layers, `pcb_fabrication_note_text`. `source_text_kind` marks its `reference` and
  its `value`. Texts of the board are `pcb_note_text`.
- `anchor_position` is the lower left corner of a text. A text in a frame stands
  at the point of the frame that holds it. `source_anchor_alignment` names this
  point exactly, as notes know only the corners and the center.
- `font_size` is the height that Altium states, `stroke_width` the pen of stroke
  fonts. `is_hidden` marks texts that the board does not show.
- `is_knockout` marks a text whose letters are holes in a filled area. An area with a
  size of its own holds the text as a frame does, and `source_frame_width` and
  `source_frame_height` state its size. Any other area reaches `knockout_padding`
  around the letters.
- `source_layer` names the corresponding KiCad layer, such as `F.SilkS`, as in the
  rows of `kicad-toolkit`. The place in the stack tells the name of inner layers,
  such as `In2.Cu`. The multi-layer has none.
- Altium stores planes inverted, so letters on a plane are gaps in its copper and no
  copper. KiCad has nothing like that, so `source_layer` is `Cmts.User`, the layer for
  comments. `altium_layer` states the number of the plane in Altium, such as `39`.
- `.Designator`, `.Comment`, and `.Layer_Name` are filled in from the part and the
  layer of the text. Other special strings stay as the board parser resolves
  them.
- A `cad_component` stands for each 3D body of a part whose file is in the board.
  `model_offset` and `model_rotation` tell how the model lies in the footprint, as
  KiCad counts it. Extruded bodies have no file and no row. The files themselves
  stay in the native model, where `AltiumPcbModelFiles` lists them.

As in the other rows of Altium boards, `y` points down and angles count
clockwise.

Texts of boards are read by the length that their record states, or from the
table of wide strings, so letters of all scripts survive.

Boards in Altium's text format state everything in text records such as
`|RECORD=Pad|NAME=1|X=100mil|…`. They lead to the same native rows and Circuit
JSON rows as binary boards:

- The records are written into the streams of a binary board in memory, which
  then go through the same readers. Nothing behind them knows two formats.
- Links to parts, nets, and polygons follow the `ID` of the linked record, not
  its place. A link to an unknown record is no link.
- Lengths may state `mil`, `in`, `mm`, or no unit, which means mils. Holes of
  regions and contours of poured regions count in ten-thousandths of a mil.
- The string of a text comes from its character codes in `WIDESTRING`, and
  otherwise from `TEXT`.
- `regions` holds contours with straight sides. Their arcs become polygons that
  stay within the `ARCRESOLUTION` of the record, or half a mil without one.
- Text boards name the 3D models of their parts, but do not contain them. Their
  `componentBodies` are therefore never `embedded`, and `embeddedModels` and
  `embeddedFonts` are empty.
- `rawRecords` is empty and `nativeStreams` is absent, since there are no binary
  records to show. Ids and signatures that only binary vias carry are absent too.

Decoded pad primitives preserve raw `padFlags` plus named tenting and testpoint
flags. Pad shape codes are kept as raw `shapeTop` / `shapeMid` / `shapeBottom`
values and mirrored through normalized `shape*Name` labels plus
`padShapeNames`. Extended pad records also expose named hole shapes, normalized
`holeGeometry` for round/square/slot drills, merged `middleLayerPads` entries
that combine middle-layer size and effective shape data, per-layer shape names,
pad-cache thermal-relief fields through `padCache`, corrected cache-validity
fields for plane/thermal/power relief, raw paste/solder mask modes, effective
mask expansions, and side-specific `hasTop*MaskOpening` /
`hasBottom*MaskOpening` booleans for renderers that need layer-accurate paste
and solder-mask decisions. Pad and via drill tolerances use
`positiveTolerance`, `negativeTolerance`, and grouped `holeTolerance`; unset
native sentinel values are omitted instead of exposed as numeric mil values.

The records of vias and fills grew with the versions of Altium. Earlier files
hold shorter ones, which are complete for their version:

- A via has 321 bytes or more today, and 203 in earlier files, where it ends
  behind the diameters of its layers. Fills have 50 bytes today, and 46 or 42 in
  earlier files.
- Place, size, layers, and links stand at the same place in all versions. A record
  that holds them is read, whatever its length: from 31 bytes for a via and from
  37 for a fill. Records of several lengths may follow each other.
- Fields that the version does not know are absent, as for any record without a
  value. The `layerCode` of a fill follows from its layer.
- `rawRecords` states the bytes, places, and lengths of the file.
- Footprints of libraries follow the same rules. Their records share one stream,
  so everything behind a short record depends on it.
- The historical `PcbBinaryPrimitiveParser.parseViaStream()` and
  `parseFillStream()` of `/extensions` are unchanged and still ask for the length
  of the later versions.

A fill record states two opposite corners and an angle, by which the fill turns
counter-clockwise around its center. The native `fills` of boards and footprints
state the result:

- `x1`, `y1`, `x2`, and `y2` are the box around the turned fill. For a fill that is
  turned by quarters, this is the fill itself.
- A fill at any other angle also lists its four corners in `points`, one side after
  the other. Drawings, 3D scenes, and exported footprint libraries use them.
- No field states the angle, because it is already applied. A reader that turned
  the box again would be wrong. `rawRecords` keeps the record of the file.
- The angle counts from the board, also for the fills of a part that is turned
  itself.
- As for all shapes, Y counts down in the rows of boards and up in those of
  footprint libraries.
- The footprint exporter also takes a fill with two corners and a `rotation` in
  degrees, which turns counter-clockwise around the center.

Decoded via primitives preserve stack mode, per-layer diameters, removed-pad
metadata, solder-mask-from-hole-edge flags, back solder-mask expansion,
`drillLayerPairType`, optional `propagationDelayPs`, and sidecar-linked
`viaProtection` metadata. `pcb.viaStructures` exposes the read-only sidecar
contract: `structures` describes IPC-4761-style protection definitions and
feature rows, `links` maps structure definitions to via primitive indexes, and
`byPrimitiveIndex` provides the same lookup in object form.
Linked via-protection records also add `drill` metadata to matching vias with
`holeKind`, `plating`, `renderState`, and `ipc4761Type`. Render states are
normalized as `open`, `covered`, `filled`, or `capped` for SVG and 3D
consumers.

PCB dimensions from `Dimensions6/Data` are exposed through `pcb.dimensions`.
Dimension entries preserve native kind codes and raw fields while adding a
normalized `kind` (`linear`, `angular`, `radial`, `diameter`, `datum`,
`baseline`, or `ordinate`), reference points, optional text location,
prefix/suffix, precision, measured value, angle value, and unit. PCB SVG output
renders dimensions with sufficient reference geometry as static mechanical
dimension primitives and includes them in the semantic sidecar.

`pcb.extendedPrimitiveInformation` exposes
`ExtendedPrimitiveInformation/Data` entries keyed by primitive index and, when
available, primitive object id. Matching decoded primitives receive an
`extendedPrimitiveInformation` object with raw paste and solder mask-expansion
modes, source labels, and manual expansion values.

`pcb.customPadShapes` exposes `CustomShapes/Data` entries keyed by anchor pad
primitive index. Matching normalized pads receive a `customShape` object whose
layer entries reference the normalized region, shape-region, arc, track, and
fill geometry that forms the custom pad shape.

`pcb.unions` exposes `UnionNames/Data` and `SmartUnions/Data` metadata.
Smart-union type ids are normalized to stable labels such as `via-stitching`,
`via-shielding`, `drill-table`, `length-tuning`, and `layer-stack-table`.
Primitive records referenced by smart unions receive `unionMemberships`.

Differential-pair records are exposed through `pcb.differentialPairs`.
`Classes6/Data` entries whose kind identifies differential-pair classes are
joined into `pcb.differentialPairClasses`; each pair lists `classNames`, and
each class lists resolved `pairNames` plus `unresolvedMembers` for members that
were present in the class table but absent from `DifferentialPairs6/Data`.

PCB text primitives preserve authored special-string expressions in `text`.
When parser callers supply project parameters through extraction context,
matched text records also expose `rawText`, `resolvedText`, and
`specialString` metadata. The resolver supports dot-prefixed project parameter
references and simple quoted-literal concatenation expressions.

PCB design rules preserve native rule-specific `constraints` as strings and add
typed views for common consumers. `ruleType` exposes a normalized rule kind and
category, `constraintValues` parses common numeric units such as mil, mm, inch,
degrees, percentages, and booleans, and `typedConstraints` maps common rule
fields to semantic names. Covered families include width, clearance, routing
topology/corners/priority, fanout, length, matched length, solder-mask sliver,
silkscreen clearances, component clearance, annular ring, vias-under-SMD,
testpoint style, and testpoint usage rules.

Regions of binary boards are read by the lengths and counts of their records:

- The length in front of a record leads to the next one, whatever it holds. A
  record whose counts exceed its length is left out. The warning
  `pcb.region.unreadable-record` then states how many of how many are missing,
  and the record stays in `rawRecords` with `parsed: false`.
- The facts of a region end with a zero byte, which their length may or may not
  count. The contour begins where its count of corners and those of the holes
  add up to the length of the record.
- Regions of footprints follow the same rules. A damaged one stays in
  `unknownRecords`.
- The historical `PcbBinaryPrimitiveParser.parseRegionStream()` of `/extensions`
  is unchanged and still ends at a contour with 256, 512, … corners.

Board-planning regions are decoded separately from copper regions through
`pcb.boardRegions`. These entries retain their contour geometry and now add
rigid-flex semantics from BoardRegions/Data properties: `objectKind`, `name`,
`layerStackId`, `substackIndex`, `substackName`, flex/rigid flags, `locked3d`,
`cavityHeight`, and typed `bendingLines`. Bend lines preserve the raw
semicolon-delimited payload while exposing angle, radius, fold index, endpoint
coordinates, and calculated affected width in mils. Board-level substack
metadata is exposed in `pcb.layerSubstacks`, and
`pcb.boardRegionContexts` provides a compact region-to-substack lookup for
callers that do not need the full geometry.

## PCB Library Fields

Schematic symbol libraries include recovered `schematicLibrary` data with a
library header, file-header metadata, section keys, stream names, ordered
`symbols`, lookup `indexes`, embedded file inventory, opaque native frames,
render manifest, and library QA report. Each symbol exposes source storage,
pins, parts, parameters, implementation rows, primitive summaries, and
referenced embedded assets where available. Pin rows preserve side-stream
metadata such as fractional location/length, descriptions, package length,
symbol line width, text placement, and pin-function hints when those streams are
present.
`schematicLibrary.indexes.symbolsByName` provides read-only symbol lookup and
search metadata, while `schematicLibrary.renderManifest` lists deterministic
symbol render outputs and embedded asset descriptors.

PCB footprint libraries include recovered `pcbLibrary` data with library header
properties, optional SectionKeys mappings, ComponentParamsTOC entries, and an
ordered `footprints` list. Each footprint exposes its source storage name,
parameters, component metadata, primitive order, unknown record markers, and
decoded pads, tracks, arcs, vias, fills, texts, and regions. Each footprint also
preserves raw mixed-format primitive records with the same registry metadata
shape used by PcbDoc raw records. Library-level `embeddedFonts` uses the same
payload and metric shape as PCB documents. Library-level `embeddedModels` and
`componentBodies` preserve embedded 3D payloads and body references when
present. When declared footprint names cannot be resolved to storage names,
`pcbLibrary.storageDiagnostics.missingFootprints` lists the declared name,
attempted storage candidates, and reason. Shape-based component bodies may
include `staticGeometry` for
extruded-polygon, cone, cylinder, and sphere bodies, with dimensions and
vertices expressed in mils when native evidence is available.
`pcbLibrary.indexes.footprintsByName` provides read-only footprint lookup and
search metadata, including source storage, primitive counts, pad/text counts,
and keyword tokens from footprint and component parameters. Footprint entries
may also preserve implementation rows, component-model rows, and pin display
mode metadata when those records are available from extraction.
Footprints carry the same advanced field shapes as PCB documents when available:
extended mask/paste sidecars attached to primitives, custom pad shape geometry,
barcode text metadata, embedded model references, and projection diagnostics for
component bodies. `pcbLibrary.renderManifest` exposes stable footprint SVG keys,
per-layer SVG keys, layer descriptors, and embedded asset descriptors. Asset
descriptors may include native format, wrapper type, byte size, checksum, and
structured diagnostics when extraction supplied that metadata.
`LibraryRenderManifestBuilder.buildSchematicExtractionManifest()` adds a
read-only database-library audit plan for placed schematic symbols, including
preserved versus stripped parameter names and stripped implementation keys.
`LibraryRenderManifestBuilder.buildSchematicTemplateExtractionManifest()`
summarizes template identity, owned records, fonts, title-block fields, and
missing template parameters without generating template files.
`LibraryCatalogArtifactBuilder.build()` emits
`altium-toolkit.library.catalog.a1` artifacts for parsed schematic and PCB
libraries. The artifact includes deterministic entries, QA issue badges,
search-index rows, preview SVG keys from render manifests, and a static HTML
catalog string with no server or runtime interaction. `LibrarySearchIndex`
provides exact, keyword, and fuzzy symbol/footprint lookup helpers over parsed
library read models.

## Project Fields

PCB projects include recovered `project` data from `.PrjPcb` files. The parser
preserves raw INI sections while also exposing normalized document entries,
document groups, project parameters, project variants, configurations, and
output groups. Reachable schematic documents follow the durable project
metadata convention used by Altium: schematic stubs with only `DocumentPath` and
`DocumentUniqueId` remain listed, but richer schematic document entries are
preferred in `project.documentGroups.reachableSchematics`.
`project.classGeneration` preserves `[PrjClassGen]` policies and any
per-document class-generation options, including differential-pair class and
room-transfer policy flags when present.

Project parsing is metadata-only. It does not load referenced schematics or
emit a compiled multi-sheet netlist; consumers that need a design-wide netlist
should combine project metadata with separately parsed schematic documents.

`ProjectAnnotationParser` parses read-only annotation mapping files into
`annotations.mappings`, `bySourceDesignator`, and `byCompiledDesignator`.
`ProjectDesignBundleBuilder.build({ projectModel, documentModels,
annotationModels })` composes already parsed project, schematic, PCB, and
annotation models into a `design-bundle` payload. The bundle exposes `project`,
`variants`, `sheets`, `components`, `schematic_hierarchy`,
`schematicHierarchyReport`, `pnp`, `nets`, `annotations`, and `indexes` so
multi-document consumers can use one normalized JSON object above
single-document parser output. `ProjectHierarchyReportBuilder.build()` emits
the richer hierarchy report directly from parsed project and schematic models,
including child sheet links, missing sheets, cycles, repeated references,
roots, and sheet-entry names. Passing `variantName` adds
`effectiveVariant`, which applies DNP rows, alternate fitted rows, parameter
overrides, and annotation designator mappings to BOM, PnP, component, and net
views without mutating the source parser models. `ProjectNetlistExporter` emits
deterministic wirelist and JSON netlist contracts from the normalized bundle or
effective variant view. The wirelist remains a compact line-oriented
`component.pin` view. The JSON netlist also carries aliases, auto-named flags,
schematic source sheets, graphical source elements, terminal endpoints,
hierarchy paths, and PCB net-table provenance when the bundle includes those
details. Alias lists include explicit schematic labels and additive unnamed-net
alias candidates when present.

## SVG And 3D Contracts

`PcbScene3dBuilder` states the angle of every pad in board axes, on the bottom as
on the top and as all other details of a scene. pcb-scene3d-viewer needs 1.3.27
for that: earlier versions turned the bottom face the wrong way, so scenes up to
1.4.73 stated reversed angles for pads on the bottom layer.

`scene.detail.maskOpenings` holds the tracks, arcs, fills, and regions on both solder mask
layers, of the board itself and of its parts. These layers are inverted, so each of them
opens the mask. An entry has its `side`, its `points` in the axes of the scene, `isFilled`
for areas, and the `width` of lines. Keepouts and cutouts are left out. Boards without
such a drawing do not have the field. pcb-scene3d-viewer shows these openings since 2.2.32.

`scene.detail.maskTexts` holds the texts on both solder mask layers, with the fields of
`scene.detail.copperTexts`. Their letters open the mask, and inverted texts open the area
around their letters. Boards without such a text do not have the field. pcb-scene3d-viewer
shows these openings since 2.2.33.

`scene.detail.copperTexts` holds the texts on both outer copper layers, with the fields
of the texts on the silkscreen: `text`, `x`, `y`, `rotation`, `rotationFrame: 'board'`,
`mirrored`, `sizeX`, `sizeY`, `thickness`, the font, `layerId`, and `side`. `x` and `y`
are the point that holds the text, `hAlign` and `vAlign` say how the text lies around it.
A text without a frame starts at its place on its first baseline (`left`, `baseline`). A
text frame holds its text at one of nine points.

Texts in a stroke font are stated line by line, on the silkscreen as on the copper. `x`
and `y` are the place of the first stroke and of the feet of the letters, always with
`left` and `baseline`, and `strokeSpanMil` is the distance from the middle of the first
stroke to the middle of the last one. That is how Altium Designer draws them: a plain text
starts exactly at its place, a text frame keeps its letters one pen width away from its
edges and breaks lines that are too wide for it, and lines are 1.2 times the height with a
pen on both ends apart. The widths come from the grid of the font. The one that the file
states only counts for letters whose width is not known, since files keep the old one when
a text changes. Inner layers cannot be seen and stay
out, as do hidden and empty texts. pcb-scene3d-viewer draws all of them from 1.3.34 on,
earlier versions only the ones in the stroke font.

`PcbSvgRenderer.render()` draws the texts on the copper of the shown side in the group
`pcb-copper-texts`, in the color of the copper and below pads and vias. Boards whose
overlay has its usual name showed them only in the view of a single layer before.

`PcbSvgRenderer` states the font, size, weight, and slant of a text in a TrueType font as
attributes. They come from the file and from the font inside it. In CSS, every rule wins
over an attribute, so a style sheet must not set the font and the size of `.pcb-text`
without a condition. The weight also stands in the style of the text, which wins over such
rules. Texts in a stroke font and barcodes state none, since their letters are lines.
Board drawings hold a text in a stroke font as one `<path class="pcb-text pcb-text--stroke">`
with the strokes that Altium Designer draws, as wide as the pen of the file, and its
characters as `<title>`. The color is the attribute `stroke`, so a style sheet may set it. A
text that has letters without a known shape stays a `<text>` in the size of the others. The
supplied style sheet draws such letters bold. All letters follow each other by their widths alone,
since Altium Designer does not move single pairs of letters together.

`PcbSvgRenderer` draws an inverted text in a TrueType font as Altium Designer does, as a
filled area with the letters cut out of it. Altium Designer draws the letters of stroke
fonts as lines, even when their text is marked as inverted, and so does the renderer. Only
what is visible of the letters counts, not the room beside them:

- The area reaches `marginBorderWidth` around the letters and has square corners. The
  first letter starts at the place of the text, which lies on the baseline.
- An area with a size of its own (`useInvertedRectangle`, or `isFrame` for a text frame)
  has its lower left corner at the place of the text. It holds the letters at one of nine
  points, which `textboxRectJustification` counts by columns from the upper left (1) to
  the lower right (9). They keep `textOffsetMil` away from an edge that they are aligned
  to, in a text frame `textBorderMil`. An area that is too small grows to the right and
  up.
- The widths and edges of the letters are read from the font that comes with the board. A
  browser loads this font only after the first drawing, so areas that it measured did not
  fit and changed with the next drawing. Letters of other fonts are measured by the
  browser, in a page as well as in a worker, and estimated where there is none.
- The `<mask>` that cuts out the letters is named `pcb-text-knockout-` and the number of
  the text, on every layer. Two texts of one drawing could share a name up to 1.4.104, and
  then one of them showed the letters of the other.

The 3D scene states the same area for these texts, on the silkscreen and on copper, in
the field `invertedArea`. `x` and `y` are its upper left corner, counted in mils from the
place of the text to the right and down, before the text is mirrored and turned. `width`,
`height`, and `fontSize` are in mils as well. `lines` has the `text` of every line with
something to see, without blanks at its ends. `x` is the left edge of what is visible of
the letters, `width` its width, and `y` the baseline. So a viewer neither has to know the
rules above nor to measure letters. An inverted text frame on copper keeps its place in
`x` and `y` and has no alignment. pcb-scene3d-viewer uses the area from 2.2.13 on. Earlier
versions start the letters at the place of the text and lay the area around them, which is
wrong for every area with a size of its own.

`PcbSvgRenderer.renderLayerSvgs(documentModel)` returns one layer descriptor and
SVG string per recovered display layer. Layer SVGs use the same PCB semantic
metadata sidecar as the composite SVG, with `view.kind` set to `layer`, a
single included layer id, and `layerSet.layerView` describing the exported
layer. The composite SVG comes without its sidecar with
`includeSemanticMetadata: false`.

PCB documents expose `pcb.bomProfile` for PCB-only BOM grouping and parameter
alias normalization. `pcb.layerStackReadModel.fidelityReport` classifies
semantic layer-stack data, preserved native cache evidence, interchange-only
fields, and unsupported native-regeneration reasons. Draftsman digests preserve
typed font-style records, note geometry, note border/fill state, and picture
geometry when those fields are available in the container.

External model placements in the 3D scene description include a `projection`
diagnostic object. The `source` explains whether bounds came from an authored
projection override, resolved model bounds, nearby pad-span fallback,
procedural component fallback, or model-anchor fallback. The diagnostic does
not alter placement coordinates. Shape-based component bodies with complete
static geometry are exposed separately as `staticBodyPlacements`, using the
same board-centered coordinate convention as component and external-model
placements.

## Integrated Library Fields

Integrated libraries include recovered `integratedLibrary` data from `.IntLib`
compound documents. The parser preserves `Version.Txt`, cross-reference rows
from `LibCrossRef.Txt`, parameter records from `Parameters   .bin`, and bundled
source entries from schematic-symbol, PCB-footprint, and PCB-3D library
folders. Source entries expose their stream path, file name, file type, library
kind, compression wrapper, byte count, base64 payload, and printable payload
text when the recovered bytes are text-like. Child source payloads are
read-only; callers can parse extracted `.SchLib`, `.PcbLib`, or 3D library
payloads with separate workflows where applicable.
`integratedLibrary.indexes` adds source lookups by file name and source kind,
plus cross-reference indexes that group schematic symbol and PCB footprint
models by component.

## Compatibility Rule

Consumers should treat unknown fields as additive within the same schema id.
Parser fixes may add detail, but existing field names and shapes should stay
compatible unless a new schema id explicitly documents a model migration.
Focused machine-readable schemas are available under
`docs/schemas/altium_toolkit/` for the normalized root plus focused project,
netlist, SVG, PCB review, layer-stack, Draftsman, library, parser QA,
inspection, unsupported-feature, and CI/reporting contracts.

## Loaded net-name queries

The `LoadedDesignNetlistService` extension lists and searches declared names in
`schematic.nets` and `pcb.nets`, including named nets without component pins.
Names are trimmed, deduplicated, and sorted. Retained native document envelopes
use the same lookup. Missing net names still produce a missing-data error.

Net listing does not create schematic connectivity: `hasConnectivity`, component
pin queries, and extended-net traversal continue to use the schematic pin graph.

## Native PCB body placement

Binary PcbDoc model records expose their native `componentIndex` and
`projectionSide` in the canonical parser's native PCB extension. Their
board-space origins and signed model offsets determine placement, including
through-hole contacts. A length-framed primitive with no model reference is
skipped individually, preserving the placements on either side of it. Local STEP tilts use the same axes on both projection
planes. The mounting frame applies the underside flip after these rotations.
For a complete single layer stack, the 3D board spans
the outer faces of the top and bottom copper foils.

## PCB annotation visibility

Framed PCB texts with extended properties use the native comment and designator
flags to select their owner's `COMMENTON` or `NAMEON` setting. Ordinary text
keeps its authored layer and position. The `visible` field carries this result
to board renderers independently of the stroke font.

## Part numbers

The CircuitJSON `source_component` of a board part states the library entry that it
comes from in `library_reference`: `SOURCELIBREFERENCE` or else the footprint library.
The entry is no part number. A `manufacturer_part_number` is only present if a
parameter of the part states one, such as `MPN`, `Manufacturer Part Number`, or
`MFR_PN`. A value such as `=Order Code` stands for that parameter of the part. On a sheet the `symbol_name` of the `schematic_component` names the entry.

## PCB component values

The comment of a PCB component holds its value, such as `4k7` or `100nF`. The
canonical import reads it from the text that carries the native comment flag of
the component, or else from its `Comment` or `Value` parameter. The native
component keeps it as `comment`, and the CircuitJSON `source_component` carries
it as `display_value`. The components of the 3D scene description carry it as
`value`. The import neither resolves an unfilled `Comment` slot nor replaces a
missing comment with the description or the footprint name; such a component has
an empty `display_value` and an empty `value`. Whether the board shows the
comment does not matter. The native `bom` rows keep their description-based
values.

Extended text records distinguish free strings from fixed-size frames and
identify the active border. In a single-line stroke string the auto-sized width
covers the glyph run and the pen and border on each end. Its 3D overlay carries
the centerline span and a board-relative rotation.

`ProjectLoader.loadAsync()` with `documentProgress: true` also tells how far it is
inside of a document. The [API documentation](api.md#progress-within-a-document)
describes the rows.
