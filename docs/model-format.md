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

Schematic documents include recovered `schematic` data with sheet metadata,
primitives, wires, labels, power ports, sheet symbols, images, net metadata, and
component ownership hints. Coordinates remain in recovered document units until
the SVG renderer maps them into SVG space.

A native schematic record stores a number as a whole count of
hundred-thousandths of a document unit. It writes the whole units in the named
field and the remainder in a companion field whose name ends in `_Frac`, such
as `Location.X` and `Location.X_Frac`. Both parts carry the sign of the
number, and a part that is zero is not written, so a number below one unit
consists of its companion alone. The canonical SchDoc import reads every
number of every record together with its companion, without regard to the
letter case of the field names: positions, corners, sizes, radii, polyline
and polygon vertices, pin lengths, port widths, text margins, grids, margins,
and the custom sheet size. A sheet that is drawn off the grid of whole units
therefore lies at its true place in `schematic`, in the canonical
`document.model`, and in the SVG drawing, and a sheet entry ends on the end
of its wire.

The number read is the exact decimal that the two fields state, for example
`285.43307` for `285` and `43307`. It is neither rounded nor moved onto a
grid, so records that state the same number yield the same value. A point
that a read model derives by arithmetic, such as the end of a pin, of a port,
or of a sheet entry, can miss the stated number by the rounding error of that
sum. The net builder bridges that error with the tolerance it has always
used. Two points are one point when they differ by at most 0.01 document
units on each axis, which is a thousand times the resolution of a document
and a tenth of a mil. An object lies on a wire when some point of the wire is
one point with it in this sense, however long the wire is. Points that
coincide in the document therefore share a net, and points that the document
places apart stay apart, also when their whole units agree. The historical
net builder is stricter beside a long wire: it compares the cross product of
the wire segment and the offset of the point with 0.01, which allows a
sideways offset of 0.01 divided by the length of the segment. The canonical
import adds the objects that this leaves out, and joins a wire that ends at a
junction with the wire under it by the same rule. A wire end that is shorter
than one unit keeps its stored length; read in whole units it had no length
and was drawn on to the next aligned pin or wire.

The companions are joined in a working copy of the record text before the
historical parser reads it. A field that a record carries more than once
keeps its companion, a pair whose values are not both integers is left alone,
and `DistanceFromTop_Frac1` is no such companion and keeps its own meaning.
The copy only counts when the parser read it record by record as the document
with its numbers joined. In any other case, and for a document without
fraction companions, the stored bytes are parsed as before and yield the same
model and the same drawing as before. The sidecars that describe the document
keep describing it: `schematic.ownership.records[].fields` holds the fields
of each record as the record writes them, whole field and companion apart,
and `schematic.nativeStreams` holds the checksums of the stored streams.
Schematic libraries and the historical `AltiumParser` of the extension entry
point are unchanged: that parser completes only the positions and radii of
arcs, ellipses, pies, and IEEE symbols and the distances of sheet entries, and
reads every other number in whole units.

`schematic.recordTypes` summarizes the native schematic `RECORD` ids seen in
the document. Each entry includes the numeric `recordType`, stable `name`,
semantic `family`, parser `supported` flag, and observed `count`. Bezier and
pie-chart primitives are exposed as first-class `schematic.beziers` and
`schematic.pies` arrays for deterministic SVG rendering. Rounded rectangles are
exposed through `schematic.roundedRectangles`, and IEEE drawing symbols are
exposed through `schematic.ieeeSymbols` with a stable `symbolName`. The registry
also names schematic families such as notes, compile masks, harness records, and
blankets so consumers can inspect supported parser coverage without stringly
typed local maps. Hyperlink records are exposed as first-class
`schematic.hyperlinks` entries with URL, display text, location, font/color, and
owner/source metadata.

`schematic.qa.fieldCoverage` provides a parser-development coverage sidecar for
additive native fields that are not in the toolkit's current schematic field
catalog. It groups unrecognized field names by record type and stable record
keys without emitting top-level diagnostics. Known schematic fields are matched
case-insensitively, so uppercase native keys do not inflate the unrecognized
field counts. A fraction companion that was joined into its number is part of
that field and is not listed.

Record-28 text frames are preserved both as drawable note text and as a
read-only `schematic.textFrames` contract with frame rectangle, alignment,
border width, fill/border state, font, margin, and render-order metadata.
Polyline records preserve authored endpoint marker kind and size on the first
and last rendered segment when present.

`schematic.directiveSemantics` exposes first-class schematic directives beside
their drawable geometry. It groups No ERC markers, parameter sets,
differential-pair directives, compile masks, and blankets. Parameter sets carry
owner-linked child parameter rows and a `parameterMap`, which lets consumers
distinguish hidden directive metadata from visible sheet text.

`schematic.ownership` is a read-only sidecar built from raw record
`OwnerIndex` and `IndexInSheet` values. It exposes stable record keys,
`childrenByParentKey`, `parentsByChildKey`, `recordsByIndexInSheet`, and a
nested `hierarchy` projection so consumers can inspect component, sheet-symbol,
and directive children without reimplementing owner-index lookup rules.

The canonical SchDoc import resolves every `OwnerIndex` as a native object
number. Objects are numbered in serialization order, starting at zero with the
record that follows the stream header, and the numbering continues through the
auxiliary record stream. A frame without a readable record keeps its number. An
owner number flagged with `OwnerIndexAdditionalList` counts the objects of the
record's own stream; the flag is read without regard to letter case. An owner
index that addresses no earlier object links through the `IndexInSheet` value
of an earlier record instead, so a parent always precedes its children. The
nested `hierarchy` covers 64 levels below its roots. A node on the last level
lists no children and reports how many it owns in `truncatedChildCount`;
`childrenByParentKey` and `parentsByChildKey` stay complete.

Sheet entries follow the same numbering. When every sheet entry that carries
an owner index addresses an earlier sheet symbol by its native object number,
`schematic.sheetEntries` places each entry on that symbol, and every net lists
the entries that end on its wires in `nets[].sheetEntries`. Native field names
are read without regard to letter case, so a stream that spells them in upper
case resolves the same way. A document in which a sheet entry addresses any
other record does not number its objects natively and keeps the sheet entries
of the historical lookup, which matches an owner index against record
positions and `IndexInSheet` values.

A sheet entry row carries the connection point on the outline of its sheet
symbol in `x` and `y`, the `side` of the symbol it sits on, the signal
`direction`, the stored arrow `style`, and a `harnessType` when it belongs to
a signal harness. The schematic renderer draws the body and the name of the
entry from these fields inside the sheet symbol; `docs/api.md` describes the
shapes. The row does not keep the font of the name. The renderer reads it from
the `TextFontID` field of the sheet entry record in `schematic.ownership` and
pairs that record with the row through the owner index, the name, and the
drawing order both carry.

A harness connector row in `schematic.harnesses.connectors` carries the `side`
on which the connector opens its brace. It is the side the connector record
stores as `HarnessConnectorSide`: `left` for the code 0 and for a record
without the field, then `right`, `top`, and `bottom`. The signal harness
attaches on that side at `primaryConnectionPosition`, which counts from the
top edge of a left or right connector and from the left edge of a top or
bottom one. The entries of the connector store a `side` of their own. The
connector side is read from the record of the connector alone, so it does not
depend on how the schematic is stored or numbered. The historical parser reads
every connector as a left one.

The other owner-linked read models follow the same numbering when the record
streams of the compound document were read frame by frame. Each of them
changes only where the records of its own family all address an earlier record
of the kind that owns them. Otherwise it keeps the result of the historical
lookup, as does every schematic that is not stored as a compound document.

- `schematic.directiveSemantics.parameterSets` carry the parameters that
  address the set, and `differentialPairs` follows from them.
- `schematic.template.ownedRecordKeys` and `ownedGraphics` list the records
  that address the first template record.
- `schematic.harnesses.connectors` carry the entries and the type label that
  address the connector, and `bundleLinks` repeat their names. The harness
  findings of `schematic.connectivityQa` are derived from these connectors and
  from the placed sheet entries.
- `schematic.codeSymbols` links every entry and text to the code symbol it
  addresses.
- `schematic.implementations` names the part of every model in
  `ownerComponentKey` through the model list between them, and lists the map
  definers and parameters of the lists the model owns. `schematic.bindings`
  classifies each part by the models linked that way.
- `schematic.sheetSymbols[].name` and `fileName` come from the sheet name and
  file name records that the symbol owns, unless the symbol record carries its
  own. Both records stay in `schematic.texts` as the labels the sheet draws.
  The canonical `schematic_sheet_symbol` takes `name` and `source_file_name`
  from them and keeps the numbered fallback name only for a symbol without a
  name.
- The canonical `schematic_sheet_symbol` carries `show_label: false` when the
  sheet presents the label of the symbol itself, so the shared renderer does
  not generate a second one in the center of the symbol. The label is the
  name of the symbol, or the file name of its child sheet where the symbol has
  no name. The record of that kind which the symbol owns presents it: drawn,
  it is a `schematic_text` at its authored position, and hidden, the source
  shows no label at all. A symbol that owns no such record keeps the generated
  label, and so does every symbol of a document in which a sheet name or file
  name record does not address an earlier sheet symbol.
- `schematic.repeatedChannels` reads a repeat declaration from the sheet name
  record that a symbol owns, and expands the sheet entries of that symbol.

A parameter set or a template can own records of any kind. These two read
models therefore only change in a document in which every owner index
addresses an earlier object and every record with a single kind of owner
addresses a record of that kind.

A record that is flagged with `OwnerIndexAdditionalList` and stores no owner
index belongs to the first object of its stream, because a field whose value
is zero is not written. The read models above and the schematic renderer
resolve it that way. `schematic.ownership` links such a record to that object
when the record streams of the compound document were read frame by frame.
Its entry in `parentsByChildKey` then carries the `parentKey` alone, because
the record stores no owner index to repeat. In any other schematic the
records do not tell their streams apart, and the record stays a root of the
sidecar.

The schematic read models name their rows by keys that the historical parsers
build from the `IndexInSheet` value of a record or else from its record index,
such as `schematic-implementation-6` or `record-9`. The canonical SchDoc
import makes every such key name one row. The records whose rows carry a key
with one prefix are numbered among themselves, and the key keeps its form,
the prefix followed by the number of the record:

- A record that stores no `IndexInSheet`, or a negative value in its place,
  has no drawing order and is named by its record index. Native streams store
  `-1` for most owned records, so the models of a part are named
  `schematic-implementation-<record index>`.
- A drawing order names the first record in serialization order that carries
  it. A later record with the same drawing order is named by its record
  index.
- A number names one record only. A record whose drawing order is the record
  index that names another record is named by its own record index instead.

The rule covers these keys:

- `schematic-component-`: `componentKey` in `schematic.bindings.components`,
  `schematic.implementations.components` and
  `schematic.displayModes.components`.
- `schematic-implementation-`: `key` in
  `schematic.implementations.implementations`.
- `schematic-implementation-list-`: the model list a model names in
  `ownerListKey`.
- `schematic-code-symbol-`, `schematic-code-entry-`, `schematic-code-text-`
  and `schematic-code-marker-`: `key` in the lists of `schematic.codeSymbols`.
- `repeated-channel-`: `key` in `schematic.repeatedChannels.rooms`.
- `schematic-hyperlink-`: `key` in `schematic.hyperlinks`.
- `cross-sheet-connector-`: `key` in
  `schematic.crossSheetConnectors.connectors`.
- `harness-connector-`: `key` in `schematic.harnesses.connectors`.
- `record-`: every `recordId` of the lists in `schematic.directiveSemantics`,
  of `schematic.template.identity`, and of the code symbols, code markers,
  cross-sheet connectors and harness connectors. A `recordId` names one record
  of the whole document, so these lists share their numbers.

Every reference follows the row it names: `ownerComponentKey`, `ownerListKey`
and `ownerSymbolKey`, the key lists `implementationKeys`, `entryKeys` and
`textKeys`, `connectorKey` in `schematic.harnesses.bundleLinks` and in the
harness findings of `schematic.connectivityQa`, and the connector keys in
`nets[].crossSheetConnectors`. Where several records carried the key a row
stores for its owner, the row stays with the one of them that lists it among
the rows it owns, or else with the one that owns its record by native object
number, or else with the one that keeps the key, or else with the first of
them. `schematic.bindings` then classifies each part by the models that name
it alone, and `schematic.implementations.components` lists the parts that a
model names.

A document in which every key names one row already, and no keyed record
stores a negative `IndexInSheet`, keeps its keys. The stored values stay
readable: `schematic.ownership.records[].indexInSheet` and the `indexInSheet`
field of a row are not changed, and `recordKey` names the record of a row as
before.

`schematic.codeSymbols` is an optional read-only sidecar for auxiliary
code-symbol style records. It preserves block geometry, entry pins, title/source
text rows, routine and memory metadata, and marker points without affecting
schematic SVG rendering or netlist merging.

Schematic project parameters and special strings can be resolved without
mutating source parser models through `SchematicProjectParameterResolver`.
The resolver supports dot-prefixed project parameters, equals-prefixed template
fields, and simple quoted-literal concatenation expressions. Schematic SVG
rendering accepts `projectParameters` and uses the resolver for visible sheet
text and title-block fields. `ProjectLoader` applies the same resolution to the
canonical CircuitJSON model and to an explicitly retained `altium.native-model`
extension before either is returned.

Native component records retain `schematicDesignatorVisible`. The
`SchematicSvgRenderer` convergence facade uses that structural field to
suppress only hidden fallback labels while preserving the caller-owned native
model. It delegates SVG generation to the pinned historical renderer, apart
from signal harnesses and sheet entries, which it draws itself.

`schematic.renderDiagnostics` is an optional structured sidecar for rendering
fallback decisions. Font-family fallbacks are emitted with code
`schematic.font.family-fallback`, the raw source family, resolved deterministic
family, and matching top-level warning diagnostic.

The normalized schematic net model is single-sheet. `schematic.nets` is built
from the wires, labels, ports, pins, junctions, bus entries, and sheet entries
present in the parsed `.SchDoc`. Nets with explicit labels keep those labels as
their canonical `name`; unnamed nets keep their stable `UnknownNetN` name and
may add `autoName`, `autoNameSource`, and `aliasCandidates` from connected
component pins for display/search use. Project-level hierarchy, repeated
channels, variants, and cross-sheet compilation metadata are preserved through
the `.PrjPcb` parser, but this schema does not currently emit a compiled
multi-sheet design netlist.

Objects are connected by their place. The canonical SchDoc import puts an
object on the net of the wire that runs through one of its connection points,
and puts objects on one net whose connection points lie on one another, with
or without a wire. The connection points are the electrical end of a pin, the
place of a power port, off-sheet connector, net label, or sheet entry, and
either end of a port. The rule looks at the place and not at the kinds that
meet there, so a power port on a pin end, two pin ends of different parts, and
a port on a sheet entry are connected alike. Two points are one place when
they differ by at most 0.01 document units on each axis, the tolerance with
which wire ends meet, and a wire runs through a place when some point of the
wire is that place. Objects that are merely close to one another or to a wire
stay apart.

- A net without a wire takes at least two such objects, and one of them must be
  something other than a net label. A net label names the net of the object it
  lies on.
- A junction joins the wires at its place. Wires that cross at a junction are
  one net, and the objects at the crossing belong to it. Wires that cross
  without a junction stay different nets, and nothing is added where they
  cross.
- A junction or a bus entry on an object without a wire is listed with the net
  but makes none by itself, and neither does a No ERC marker.
- A port is one object with two ends and carries its net from one to the other,
  whichever way its arrow points. A wire at either end gives the port its net,
  wires at both ends are one net, and objects at one end join the net of the
  wire at the other end. Two ports that touch join the nets of their wires.
- Nothing is connected at a place on a bus, also not by a junction, because the
  wires that leave a bus at one point are different nets.
- Nothing is added to a line that is drawn on the sheet and is not a wire. The
  historical net builder takes such a line for a wire, and what it has found on
  one stays as it is.

A net that consists of contacts alone has an empty `segments` list. It gets
its name like a net of wires: from its power ports, its off-sheet connectors,
and its net labels in this order, or else the next free `UnknownNetN` with the
aliases of its pins. A net whose power ports agree on one name joins the net
that already carries that power port name. The nets of wires keep their place
and their number in `schematic.nets`, where the first of several nets that a
port or a junction joins takes in the others, and the nets without a wire
follow in the order of their place on the sheet. The historical `AltiumParser`
of the extension entry point is unchanged: it forms nets from wires alone,
joins wires at a junction only when one of them ends there, and takes one end
of a port, chosen by its arrow, for the only connection point.

In the canonical SchDoc import, every CircuitJSON `source_port` of a pin names
the component that owns the pin record as its `source_component_id`, whether or
not the pin is on a net. The owner index of the pin is read as a native object
number. Documents whose pins are not numbered that way, and records recovered
from text, use the historical owner lookup. A pin whose owner cannot be
resolved has no `source_component_id`. It stays on the sheet with its
`schematic_port`, and no component is created for it.

`schematic.connectivityQa` reports read-only connectivity findings, including
implicit generated net names, dangling labels, orphan ports, unconnected pins,
ambiguous junctions, and un-junctioned tee contacts where one wire endpoint
touches another wire interior without an authored junction. Harness-specific
findings flag sheet entries whose local harness type cannot be resolved,
harness entries without linked signal-harness geometry, and connector type-label
mismatches. Pin interpretation findings flag hidden name/number labels,
endpoint symbol markers, and power-like pin names whose recovered electrical
type is not a power pin. In the canonical SchDoc import the findings follow the
nets with their contacts: a pin, port, or label that a net lists is not reported
as unconnected, orphan, or dangling, whether a wire or a contact put it there.
The finding for the generated name of a net without wires has a `segmentCount`
of 0.

Embedded schematic images preserve the raw record geometry and expose
browser-facing payload metadata. When an embedded stream contains a native
PNG/JPEG/GIF/SVG/WebP payload alongside a preview, `mimeType` and `dataBase64`
refer to the native payload while `sourceMimeType` records the preview format.
Alpha-bearing 32-bit BMP previews are converted to PNG and marked with
`hasAlpha` so SVG renderers can display transparency deterministically.
`schematic.imageDiagnostics` reports embedded payload counts, external image
references, missing embedded payloads, unsupported MIME states, converted
preview/native payloads, and alpha-bearing images without attempting any file
system lookups.

The canonical `document.model` projects native rectangles, rounded rectangles,
circles/ellipses, arcs, Beziers, polygons, text frames, optional tables, and
hierarchical sheet symbols onto the shared `schematic_*` element contract.
Bezier curves use 24 segments and unequal ellipses use 48 points, matching the
KiCad projection. Child references are `schematic_sheet_symbol` elements with
`source_file_name`, not `schematic_sheet` page selectors. A sheet symbol whose
name is drawn or hidden by a record it owns carries `show_label: false`, as
described under the owner-linked read models above. Embedded image bytes
are decoded once into document assets with `kind: 'schematic-image'`; each
`schematic_image` carries only its `asset_id`, center/size, source name/path,
aspect policy, opacity/rotation when authored, and integer render order.
External or missing image payloads retain their source description and produce
a canonical diagnostic without a placeholder or network lookup.
Native record-27 wire segments are explicitly classified with
`sourceType: 'wire'` before common projection. Other lines remain graphical
artwork even if they contain net-like metadata. Replacing the historical
schematic trace projection does not remove `source_trace` rows referenced by
PCB traces in mixed models.

When a schematic OLE container exposes preview metadata, `schematic.thumbnails`
contains PNG thumbnail sidecars with `kind`, dimensions, `sourceStream`,
`pixelFormat`, `mimeType`, and `dataBase64` fields.

When a native framed schematic stream contains non-property frames,
`schematic.opaqueRecords` preserves compact metadata for those unmodelled
payloads. Each row carries source stream context, frame type, record index, byte
length, and base64 payload data for downstream read-only diagnostics.

## PCB Fields

PCB documents include recovered `pcb` data with board outline geometry,
component placements, layer metadata, primitive detail, copper, pads, vias,
fills, arcs, embedded model references, model body placement metadata,
`embeddedFonts`, and `rawRecords`. Embedded font entries include the recovered
family/style, source stream, self-contained base64 payload, TrueType/OpenType
format hint, MIME type, byte counts, and basic sfnt metrics such as
units-per-em, ascent, descent, cell height, cap height, average advance width,
and weight class. Decoded TrueType PCB text primitives may reference these
metrics through `embeddedFontIndex` and `fontMetrics`. Raw record entries expose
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

`PcbSvgRenderer.renderLayerSvgs(documentModel)` returns one layer descriptor and
SVG string per recovered display layer. Layer SVGs use the same PCB semantic
metadata sidecar as the composite SVG, with `view.kind` set to `layer`, a
single included layer id, and `layerSet.layerView` describing the exported
layer.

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

## PCB component values

The comment of a PCB component holds its value, such as `4k7` or `100nF`. The
canonical import reads it from the text that carries the native comment flag of
the component, or else from its `Comment` or `Value` parameter. The native
component keeps it as `comment`, and the CircuitJSON `source_component` carries
it as `display_value`. The import neither resolves an unfilled `Comment` slot
nor replaces a missing comment with the description or the footprint name; such
a component has an empty `display_value`. Whether the board shows the comment
does not matter. The native `bom` rows keep their description-based values.

Extended text records distinguish free strings from fixed-size frames and
identify the active border. In a single-line stroke string the auto-sized width
covers the glyph run and the pen and border on each end. Its 3D overlay carries
the centerline span and a board-relative rotation.

When calling `ProjectLoader.loadAsync`, pass `documentProgress: true` together with `onProgress` to receive intermediate project rows. The outer counts refer to completed documents. Each intermediate row identifies the active file in `detail` and reports its operation in `document.phase`. Operations with a measurable record count supply `document.completed` and `document.total`.
