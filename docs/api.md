<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Canonical API

Version 1.2.0 exposes the same API contract as the other ECAD toolkits.
CircuitJSON is the shared immutable model. Common services accept a canonical
`DocumentResult`, its `model`, or a prepared `CircuitJsonDocumentContext` unless
the method documents a narrower input.

## Entrypoints

The root exports exactly these 18 shared classes:

- `Parser`, `ProjectLoader`, `CircuitJsonDocument`,
  `CircuitJsonDocumentContext`, `CircuitJsonIndexer`, and `CircuitJsonUnits`
- `PcbSvgRenderer`, `SchematicSvgRenderer`, and `BomTableRenderer`
- `PcbInteractionIndex` and `QueryService`
- `ManufacturingService` and `SimulationService`
- `PcbScene3dBuilder` and `PcbScene3dPreparator`
- `ToolkitCapabilities` and `ToolkitError`
- `SelfAdjustingComputation`

Specialized entrypoints are also available:

- `altium-toolkit/parser`
- `altium-toolkit/project`
- `altium-toolkit/renderers`
- `altium-toolkit/interaction`
- `altium-toolkit/query`
- `altium-toolkit/manufacturing`
- `altium-toolkit/simulation`
- `altium-toolkit/scene3d`
- `altium-toolkit/capabilities`
- `altium-toolkit/testing`
- `altium-toolkit/workers/parser.worker.mjs`
- `altium-toolkit/styles/renderers.css`
- `altium-toolkit/extensions`

Altium-only worker and style assets are retained under
`altium-toolkit/extensions/workers/altium-parser.worker.mjs` and
`altium-toolkit/extensions/styles/altium-renderers.css`.

`altium-toolkit/parser` exposes the exact shared parser key set, including
`CircuitJsonDocumentContext`, while its `Parser` implementation remains
Altium-owned.

## Parser

```js
import { Parser } from 'altium-toolkit/parser'

const document = Parser.parse({
    fileName: 'design.PcbDoc',
    data: arrayBuffer,
    assets: []
})
```

`Parser.parse(input, options?)` parses synchronously. `Parser.parseAsync()` adds
progress, cancellation, and worker execution. `Parser.tryParse()` returns
`{ ok: true, value }` or `{ ok: false, error, diagnostics }`, and
`Parser.supports()` performs bounded extension/data detection.

Common options are:

- `decodeAssets`: `'none'`, `'metadata'`, or `'full'`
- `extensions`: `'none'`, `'metadata'`, `'canonical'`, `'full'`, or a feature-id
  array such as `['altium.native-model']`, `['altium.view-model']`, or
  `['altium.project-context']`
- `preserveRaw`: include the complete native model without changing the common
  document fields
- `reports`: explicit report ids; unavailable eager reports fail visibly
- `retainSource`: `'none'` or `'reference'`
- `worker`: `false`, `true`, or `'auto'`
- `transferInput`: permission to transfer worker input buffers
- `transferResult`: `true` when the host parses in a worker of its own and sends
  the result to another context at once. The canonical model is validated and
  frozen as always, but the native extension stays open, because the receiver
  seals its copy. Do not keep such a result in the context that parsed it
- `signal` and `onProgress`: cancellation and ordered progress

Asset inputs are validated through the shared descriptor-safe CircuitJSON
boundary. Metadata mode measures payloads without copying them and returns
`data: null`; full mode creates one defensive snapshot that downstream envelope
construction reuses. Project archive byte limits include every attached asset
before any payload snapshot is allocated.

Every successful call returns the exact common envelope:

```js
{
    schema: 'ecad-toolkit.document.v1',
    id: 'document-...',
    modelSchema: { name: 'circuit-json', version: '0.0.446' },
    model: [],
    source: {
        format: 'altium',
        fileName: 'design.PcbDoc',
        fileType: 'pcbdoc'
    },
    extensions: { altium: { $meta: {}, summary: {} } },
    assets: [],
    diagnostics: [],
    statistics: {}
}
```

Default canonical mode keeps compact Altium `kind`, `fileType`, and `summary`
metadata. The complete recovered native read model remains available through
`extensions: 'full'`, `preserveRaw: true`, or the explicit
`altium.native-model` feature id. Common render/query/scene services operate on
`document.model` and do not require the full native extension.

Viewers can select `altium.view-model` instead. It is the native model with
everything that is drawn, listed, or exported, but without reports and repeated
tables: on boards `rawRecords`, `nativeStreams`, `componentPrimitives`,
`routeAnalysis`, `maskPaste`, `reviewMetadata`, `footprintExtractionManifest`,
`bomProfile`, `embeddedModelIntegrity`, `ownership`, the `effectiveMaskPaste` of
pads and vias, and the numbers of these reports in the `summary`; on sheets
`qa`, `connectivityQa`, `implementations`, `bindings`, `codeSymbols`,
`displayModes`, `directiveSemantics`, `imageDiagnostics`, everything but the
names in `nativeStreams`, and the lookup tables of `ownership`, whose `records`
stay. Messages with large boards get up to 40 percent smaller that way. These
reports are not even built, and only those source records of a board are read
that the model needs. That saves a fifth to almost half of the time that the
complete model of a large document takes. The result also lacks the message
that counts the source records, because it holds none. `$meta.omitted` names the
missing parts, and `AltiumExtensionResolver.nativeModel(document)` returns this
model like the complete one. If both ids are selected, the result holds the
complete model. `extensions: 'none'` or `extensions: []` returns exactly
`extensions: {}`.

The convergence builder transfers its newly decoded ordinary CircuitJSON and
native extension graphs into the shared owned-document validator. Eligible
graph nodes retain identity and are deeply frozen in place, avoiding a second
full defensive copy. This is an internal ownership optimization after source
decoding: raw caller data remains untrusted, and every public parser parameter,
validation rule, document field, and return shape is unchanged.

Native documents are read by maintained readers that return the native model of
the historical parser, with the same content and the same order of its fields.
A schematic in a compound document is read straight from its record streams.
Every record is read once and sorted once, and a field is found under any
spelling of its name without a search through the other fields. Plain record
text, a stream that does not divide into frames, and a compound document
without record streams are read as text. A board, a library, or a project goes
directly to the decoder of its kind. Only a file of unknown kind still takes
the way through the historical `AltiumParser` of the extension entry point,
which itself is unchanged and stays the reference for the readers.

Canonical `.SchDoc` models preserve native drawing order, ownership, geometry,
and style as shared `schematic_rect`, `schematic_circle`, `schematic_arc`,
`schematic_path`, `schematic_text`, `schematic_table`, and
`schematic_sheet_symbol` elements. Cubic Beziers use 24 segments, unequal
ellipses use 48 points, and elliptical arcs use 7.5-degree sampling. Embedded
schematic images are `schematic_image` elements linked by `asset_id` to
document `ToolkitAsset` payloads, so image bytes are decoded according to the
same `decodeAssets` policy as every other asset and are never copied into the
CircuitJSON row. Missing external image references retain their source metadata
and produce a diagnostic instead of a placeholder or network request.
The `anchor` of a `schematic_text` names the part of the text on its position,
such as `bottom_left`, the default of Altium. `left`, `center`, and `right` are
centered in height.
A `schematic_sheet_symbol` whose name, or whose child file name where it has
no name, is drawn or hidden by a record the symbol owns carries
`show_label: false`. The drawn `schematic_text` rows stay the label of such a
symbol, and the shared `SchematicSvgRenderer` of `circuitjson-toolkit` 1.4.8
or later generates no second, centered one; earlier versions ignore the field.
A sheet symbol stands for another sheet and is no component: it adds no
`source_component`, and the ports of its entries name the symbol through
`schematic_port.schematic_sheet_symbol_id` only.
At the Altium convergence boundary, native record-27 segments receive
`sourceType: 'wire'`. The common graphic builder emits electrical
`schematic_trace`/`source_trace` rows only for that explicit classification;
net-like fields on artwork do not reclassify it. Existing PCB source-trace
relations remain unchanged when schematic graphics are rebuilt.

Every canonical `.SchDoc` id names one element of its type, and every reference
names exactly one element. The parts of a multi-part component are separate
`schematic_component` rows with one `source_component`, and a `source_trace`
names the `source_net` its wire belongs to. Wires that share a net name are one
`source_net`, also through a wire that carries several names.
[`schematic-model-format.md`](schematic-model-format.md) describes how the ids
are formed.

The `schematic_port` of a pin names the part that draws it in
`schematic_component_id` and states the length of its line in `pin_length`. Its
`center` is the end at the body of the symbol; the outer end lies `pin_length`
away in the direction of `facing_direction`. The rows that name a part thereby
give the area it covers on the sheet, which native part records do not store.

Public failures are `ToolkitError` instances with stable `code`, `category`,
`format`, `source`, `details`, and `cause` fields. Worker and direct execution
return the same serialized result. `worker: 'auto'` falls back only when worker
construction is unavailable; validation, parser, protocol, cancellation, post,
and runtime failures remain visible.

A file of which not one Altium record can be read is no Altium document,
whatever its name says. Such a `.SchDoc`, `.PcbDoc`, `.SchLib`, `.PcbLib`,
`.PrjPcb`, or `.PrjScr` fails with `ERR_FORMAT_UNRECOGNIZED` in category
`unsupported` instead of opening as an empty sheet, board, library, or project.
`details.reason` is `git-lfs-pointer` for a Git LFS pointer, which a clone
without Git LFS or an archive of the repository holds in place of the file,
`empty` for a file without bytes, and `no-records` for any other content;
`details.byteLength` gives the size of the file. A pointer adds
`details.gitLfs` with the `oid` and `size` of the stored object, and its
message names the remedy. The decision follows what the native reader took from
the file: its record count, the streams that gave records, or the content of the
model. A sheet, board, or library that holds its header and sheet or board
record but nothing else still opens in both storage forms. Integrated libraries
keep failing while their container is read, and Draftsman drawings keep
warning with `draftsman.digest.unsupported-container`.

## Projects

```js
import { ProjectLoader } from 'altium-toolkit/project'

const project = await ProjectLoader.loadAsync(entries, {
    worker: 'auto',
    archiveLimits: { maxEntries: 512 },
    onProgress: ({ stage, completed, total }) =>
        console.log(stage, completed, total)
})
```

The `/project` subpath also forwards the common `ArchiveEntryPath`,
`ArchiveLimits`, `ProjectResult`, and `ZipArchiveInspector` utilities. ZIP
preflight can therefore use the same central-directory limits and path policy
as this and the other toolkit project loaders before any inflation step.

`load()`, `loadAsync()`, `tryLoad()`, and `supports()` use the same names and
shapes across the toolkit family. Entry paths are normalized and deduplicated;
entry count, source and attached-asset byte size, compression ratio, and archive
depth use shared hard ceilings that callers may tighten but cannot disable.
Supported documents may load partially, with per-entry errors returned as
project diagnostics. An entry that holds no Altium record is such an error: the
project opens the other entries and returns one `ERR_FORMAT_UNRECOGNIZED`
diagnostic whose `source` names the entry. When no entry opens,
`ERR_PROJECT_NO_DOCUMENTS` carries these rows in `details.diagnostics`.
Non-Altium entries become companion assets according to `decodeAssets`.

### Progress within a document

With `documentProgress: true`, `loadAsync()` also tells how far it is inside of
a document, so a progress bar keeps moving while a single large board is read:

```js
await ProjectLoader.loadAsync(entries, {
    documentProgress: true,
    onProgress: ({ detail, document, work }) => {
        if (work) show(detail, document?.phase, work.completed / work.total)
    }
})
```

`detail` names the file and `document.phase` its step:

| Phase      | Step                                                    | Counts   |
| ---------- | ------------------------------------------------------- | -------- |
| `decode`   | The file is opened, and the records of a sheet are read |          |
| `streams`  | The streams of a board are read                         | Streams  |
| `records`  | The records of a board find their parts                 | Records  |
| `index`    | The objects of a board are put together                 |          |
| `adapt`    | The model gets its final form for viewers               |          |
| `project`  | The CircuitJSON elements are made                       |          |
| `elements` | The elements get their final form                       | Elements |
| `validate` | The document is checked and frozen                      |          |

`work` holds the work of all files in the milliseconds that it usually takes. A
file counts by its size and kind, one of an archive by its unpacked size. The fields
are the same for all source formats, see
[Progress of a load](https://github.com/SunboX/circuitjson-toolkit/blob/main/docs/progress.md).

### First document

A viewer that shows one document of a project does not have to wait for all of
them, nor for its CircuitJSON elements:

```js
const project = await ProjectLoader.loadAsync(entries, {
    worker: false,
    extensions: ['altium.view-model'],
    firstDocument: {
        select: (fileNames) =>
            fileNames.find((name) => /\.pcbdoc$/iu.test(name)),
        onNativeModel: (native, fileName) =>
            show(fileName, PcbSvgRenderer.render(native, { side: 'top' }))
    }
})
```

`load()` and `loadAsync()` call `select` once with the names of all supported
files in the order of the result, those of archives with their path. The file
that it returns is read before all others. `onNativeModel` gets its native
model as soon as it is complete, which is after about half the time that the
whole document takes. The drawings of this model are those of the finished
document: a sheet already shows the parameters of its project, because the
project file is read before it. The model may hold more than the result keeps.
It must not be changed, and not be used after the call, since the loader goes
on working with it.

The order of documents and diagnostics in the result does not depend on the
choice. If `select` returns no name of the list, all files are read in their
order and `onNativeModel` is not called; the same goes for a file that cannot
be read. An error that `onNativeModel` throws ends the load. Functions cannot
be sent to a worker, so the workers of the toolkit ignore the option: a host
that reads in the background calls the loader with `worker: false` in a worker
of its own.

### ZIP archives

A `.zip` entry stands for the files that it holds: they take its place under
`<archive name without .zip>/<path in the archive>`, and the project is the same
as for the unpacked folder. The loader checks the directory of an archive
against the common limits and path rules before it unpacks anything. It unpacks
a document when its turn comes, and a companion only with
`decodeAssets: 'full'`. `supports()` decides from the names in the directory and
unpacks nothing.

- A damaged file does not cost the others. A document gives an
  `ERR_ARCHIVE_INVALID` diagnostic whose `source` names it; a companion gives a
  warning and keeps `data: null`.
- An archive that cannot be read, because it is malformed, encrypted, in ZIP64
  form, beyond a limit, or holds an unsafe path, is reported under its own name
  and stays a companion, while the other entries open. When nothing else opens,
  the load fails with the code of that reason and lists it in
  `details.diagnostics`.
- An archive inside an archive stays a closed companion, also one that the
  caller unpacked itself and passes with `archiveDepth: 1`.
- Altium stores older versions of a document as
  `<name>.~(<number>).<type>.Zip`. They stay closed companions when the project
  holds a document outside of archives and open when it holds none.
- Where the unpacked copy of an archive lies beside it, the unpacked file is
  used. Hidden files and folders and `__MACOSX` are left out.

`source.entryNames` and `statistics.entryCount` describe the entries as passed;
the `altium.entry-order` extension and `statistics.expandedEntryCount` describe
the files that took the place of the archives, and `statistics.expandedBytes`
their unpacked size.

`tryLoad()` always returns at least one canonical error diagnostic on failure.
If a parser/project error already provides diagnostics they are preserved;
otherwise the public `ToolkitError` is projected into one diagnostic row.

When a project includes a `.PrjPcb` and referenced schematics, the loader
resolves visible schematic project strings such as `=ProjectName`,
`=DocumentName`, and declared project parameters before returning the canonical
documents. When `altium.native-model` or `altium.view-model` is selected, the
retained native schematic and title-block fields contain the same resolved
values. Compact
project facts live in the `altium.project-context` extension when selected,
but canonical text resolution is identical with `extensions: 'none'`;
consumers do not need an app-side project-context or native-model rewrite pass.

## Reuse and common services

```js
import {
    CircuitJsonDocumentContext,
    PcbInteractionIndex,
    PcbSvgRenderer,
    QueryService
} from 'altium-toolkit'

const context = CircuitJsonDocumentContext.prepare(document, {
    indexes: ['elements', 'relations', 'connectivity', 'spatial']
})
const svg = PcbSvgRenderer.render(context, { side: 'top' })
const interaction = PcbInteractionIndex.create(context)
const query = QueryService.create(context)
```

The context validates once and caches requested indexes and derived values.
The renderers, interaction service, query service, manufacturing service,
simulation service, and 3D scene builders are the CircuitJSON implementations
shared by all four packages. No service performs implicit network or filesystem
I/O; asset and simulation runtimes are injected explicitly.

## Native extension API

The complete 1.1.41 namespace remains available from the explicit extension
entrypoint. Its 167 native exports are combined, without collisions, with the
37 source-neutral CircuitJSON extension helpers, `AltiumExtensionResolver`, and
`AltiumPcbModelFiles` for 206 total extension exports. The generated
[migration guide](migration.md) maps every historical native export, member,
worker, stylesheet, and implementation contract.

```js
import { AltiumParser } from 'altium-toolkit/extensions'

const circuitJson = AltiumParser.parseArrayBuffer(fileName, arrayBuffer)
```

Canonical hosts retain source fidelity explicitly:

```js
import { Parser } from 'altium-toolkit'
import { AltiumExtensionResolver } from 'altium-toolkit/extensions'

const document = Parser.parse(input, {
    extensions: ['altium.native-model']
})
const nativeModel = AltiumExtensionResolver.nativeModel(document)
```

The resolver returns `null` when the extension was not selected and never
attaches native fields to the canonical document.

`AltiumPcbModelFiles.list(document)` returns the STEP files that a board carries
for its parts, as `{ name, relativePath, format, text }`. Each has the name that
the `cad_component` rows of the board state in `model_step_url` and
`model_asset`. It needs the native model and returns an empty list without it.

Validated canonical documents own selected native extensions as a separate,
bounded immutable snapshot. Large native renderer graphs are captured once at
the document boundary, reused by the worker response path, and rejected with a
visible size error only when the shared extension ceiling is exceeded.

`fileName` is used to infer schematic, PCB document, schematic symbol-library,
PCB footprint-library, PCB project, or integrated-library parsing from the
extension. The parser accepts native `.SchDoc`, `.PcbDoc`, `.PCBDwf`, `.SchLib`,
`.PcbLib`, `.PrjPcb`, `.PrjScr`, and `.IntLib` bytes as an `ArrayBuffer` and
returns a Circuit JSON element array. The returned array carries non-serialized
renderer-compatibility fields such as `kind`, `fileType`, `schematic`, `pcb`,
`schematicLibrary`, `pcbLibrary`, `project`, `integratedLibrary`, `summary`,
`diagnostics`, and `bom` so existing renderers can consume parser output
directly during the migration.

PCB parsing reads the main primitive streams together with sidecar streams such
as `PrimitiveParameters/Data`, `WideStrings6/Data`,
`ExtendedPrimitiveInformation/Data`, `CustomShapes/Data`, `UnionNames/Data`,
`SmartUnions/Data`, `EmbeddedBoards6/Data`, and `Rooms6/Data`. Component parameters are joined by native primitive
unique id, modern `Texts6` designator records may resolve their display string
through the wide-string table, custom pad geometry is linked to anchor pads, and
smart-union memberships are attached to referenced primitives before the
normalized component list and BOM are built. Embedded-board and room streams are
promoted to read-only `pcb.embeddedBoards` and `pcb.rooms` collections when
present.

```js
import { CircuitJsonModelSchema } from 'altium-toolkit/extensions'

if (!CircuitJsonModelSchema.isModel(circuitJson)) {
    throw new Error('Unsupported Circuit JSON model')
}
```

Use `AltiumParser.parseArrayBufferToRendererModel(fileName, arrayBuffer)` when
an integration still needs the legacy renderer model object. The
`CircuitJsonModelAdapter` export also exposes `fromRendererModel()`,
`toRendererModel()`, and `isCircuitJson()` for explicit conversions.
Use `AltiumParser.tryParseArrayBuffer()` or
`AltiumParser.tryParseArrayBufferToRendererModel()` when a batch integration
needs a non-throwing `{ ok, model, diagnostics }` envelope.

Specialized parser helpers are exported for lower-level integrations, including
`AltiumUnits`, `IntLibStreamExtractor`, `FixtureCoverageMatrixBuilder`,
`GeometryBoundsReportBuilder`,
`ParameterCollection`, `ParameterRecordInventoryBuilder`,
`ParserDiagnosticNormalizer`,
`ParserFieldCoverageReportBuilder`, `ParserValueVerificationReportBuilder`,
`ParserCompatibilityFuzzer`, `NativeStreamInventoryBuilder`,
`RawDataPreservationReportBuilder`, `UnsupportedFeatureReportBuilder`,
`EmbeddedAssetReportBuilder`, `LibraryCompatibilityReportBuilder`,
`LibraryDiffReportBuilder`, `LibraryInspectionReportBuilder`,
`PcbBoardRegionSemanticsParser`, `PcbComponentPrimitiveIndexer`,
`PcbCustomPadShapeParser`, `PcbDimensionParser`,
`PcbDimensionReportBuilder`, `PcbEmbeddedFontExtractor`,
`PcbExtendedPrimitiveInformationParser`,
`PcbFabricationReadinessReportBuilder`, `PcbFontMetricsParser`,
`LibraryRenderManifestBuilder`, `LibraryCatalogArtifactBuilder`,
`LibrarySearchIndex`, `SchLibModelParser`, `SchLibStreamExtractor`,
`PcbBomProfileBuilder`, `PcbClassReportBuilder`,
`PcbInspectionReportBuilder`, `PcbLayerStackFidelityReportBuilder`,
`PcbLayerGroups`, `PcbNetMembershipReportBuilder`,
`PcbOwnershipGraphBuilder`, `PcbPadStackParser`,
`PcbPickPlacePositionResolver`, `ProjectAnnotationParser`,
`ProjectDesignBundleBuilder`, `ProjectHierarchyReportBuilder`,
`ProjectNetlistExporter`, `ProjectVariantViewBuilder`,
`PcbMechanicalLayerPairParser`, `PcbSpecialStringResolver`, `PcbUnionParser`,
`PcbViaStackParser`, `PcbRuleImpactReportBuilder`, `PcbRuleParser`,
`PcbRawRecordRegistry`, `PcbReviewPolygonRealizationBuilder`,
`PcbStatisticsBuilder`, `SchematicCodeSymbolParser`,
`SchematicConnectivityQaBuilder`, `SchematicImageDiagnosticsBuilder`,
`SchematicOwnershipGraphParser`,
`SchematicProjectParameterResolver`, `SchematicRecordStreamParser`, and
`SchematicTextRunParser`.
`PcbBoardRegionSemanticsParser` exposes the substack and bending-line
normalization used by `.PcbDoc` models. `PcbComponentPrimitiveIndexer` exposes
the native component-index grouping used to populate
`pcb.componentPrimitives` and `pcb.componentPrimitiveGroups`. The pad, via, and
rule helpers expose the same mask/cache, stack, and typed-constraint
normalization used by `.PcbDoc` parsing. `PcbDimensionParser` exposes the
parser-only Dimensions6 normalization used by `.PcbDoc` parsing.
`PcbDimensionReportBuilder` classifies recovered PCB dimensions as renderable
or unresolved from their reference geometry, and
`PcbRuleImpactReportBuilder` summarizes enabled/disabled design rules by
affected primitive family, scope predicate, manufacturing category, and
length-valued constraints. `PcbFabricationReadinessReportBuilder` summarizes
pad/via fabrication review items such as local pad stacks, offsets, slots,
mask overrides, thermal relief, via spans, and via protection metadata.
`PcbReviewPolygonRealizationBuilder` exposes the polygon-pour realization rows
used by `pcb.reviewMetadata`.
`SchematicOwnershipGraphParser` and `PcbOwnershipGraphBuilder` expose the
read-only ownership sidecars that parser roots attach under
`schematic.ownership` and `pcb.ownership`.
`SchematicCodeSymbolParser` exposes auxiliary schematic code-symbol, entry,
text, and marker records through the parser root's `schematic.codeSymbols`
sidecar.
`PcbPickPlacePositionResolver` exposes the component-origin and pad-anchor
coordinate modes used by the normalized `pnp` model.
`ProjectDesignBundleBuilder` composes separately parsed project, schematic, and
PCB models into a project-level JSON bundle, and
`ProjectVariantViewBuilder` applies DNP, alternate fitted rows, parameter
overrides, and annotation designator mappings to bundle BOM, PnP, component,
and net views. `ProjectAnnotationParser` parses read-only annotation mapping
files, and `ProjectNetlistExporter` emits deterministic wirelist and richer
JSON netlist contracts from normalized bundles. The JSON contract includes
schematic source sheets, graphical elements, aliases, terminal endpoints,
hierarchy paths, and PCB net-table provenance when present. Alias arrays include
explicit schematic labels and additive unnamed-net candidates when available.
`ProjectHierarchyReportBuilder` emits a deterministic sheet hierarchy report
from parsed project and schematic models, including roots, child sheet links,
missing-sheet diagnostics, cycles, repeated references, and sheet-entry names.
`PcbMechanicalLayerPairParser`
exposes the mechanical-layer flip map used by `.PcbDoc` parsing. The font
helpers expose the same
embedded font payload and metric shape that `.PcbDoc` and `.PcbLib` parsing adds
to normalized models. `PcbRawRecordRegistry` exposes immutable primitive stream
descriptors and the raw-record preservation helpers used by the PcbDoc/PcbLib
extractors.
`PcbBomProfileBuilder` exposes PCB-only BOM grouping and parameter alias
normalization. `PcbLayerStackFidelityReportBuilder` classifies layer-stack
source evidence and unsupported native-regeneration limits for deterministic
QA/reporting.
`PcbLayerGroups` classifies legacy PCB layer ids into stable groups such as
copper, overlay, paste, solder mask, mechanical, drill, and multi-layer for
filtering and reporting. It also exposes deterministic colors and draw
priorities for report and renderer-side layer ordering. `AltiumUnits` converts
common Altium lengths between mil, millimeter, inch, and raw fixed-point
coordinate units.
`ParserFieldCoverageReportBuilder` builds a deterministic report of observed,
mapped, missing, and unsupported native fields from explicit source records or
parser roots that carry source-record sidecars. Reports include a compact matrix
view with per-family coverage status and mapped-field ratios. Field matching is
case-insensitive, while report rows preserve observed source spelling.
`ParameterRecordInventoryBuilder` scans raw pipe/backtick parameter records into
delimiter-aware field rows, duplicate-key rollups, UTF-8 marker counts, and
typed scalar hints without changing parser semantics.
`ParameterCollection` exposes duplicate-preserving, case-insensitive typed
reads over parsed parameter fields for integrations that need local lookup
helpers without writer behavior.
`ParserValueVerificationReportBuilder` compares curated expected path/value
assertions against parser output, producing fixture-gate reports that classify
missing paths separately from mismatched values.
`ParserDiagnosticNormalizer` converts string, `Error`, and object diagnostics
into a shared envelope with stable `code`, `severity`, `message`, source stream,
record index, typed error kind, field, and context metadata. Typed parser error
classes include `AltiumParseError`, `AltiumCorruptFileError`, and
`AltiumUnsupportedFeatureError`.
`GeometryBoundsReportBuilder` emits `altium-toolkit.geometry-bounds.a1` reports
with deterministic axis-aligned bounds for common parsed schematic and PCB
primitive families. `FixtureCoverageMatrixBuilder` emits
`altium-toolkit.fixture-coverage-matrix.a1` reports from synthetic fixture
manifests, including required coverage/contract gaps and native-asset policy
status.
`RawDataPreservationReportBuilder` summarizes preserved raw primitive records
unknown records, and opaque schematic/library records without copying raw
payload bytes into the report. When parser roots carry native stream
inventories, it also reports known/unknown stream counts, unconsumed stream
counts, and stream byte totals separately from raw-record payload bytes.
`UnsupportedFeatureReportBuilder` emits
`altium-toolkit.unsupported-features.a1` summaries of unsupported record
families, unsupported or unparsed raw records, opaque preserved schematic rows,
and unsupported diagnostics across parser roots.
`NativeStreamInventoryBuilder` emits metadata-only OLE stream rows with byte
length, checksum, known/unknown classification, and consumed status.
`SchematicRecordStreamParser` exposes framed schematic stream parsing with
opaque-frame preservation for lower-level extractors.
`ParserCompatibilityFuzzer` runs deterministic malformed,
wrong-reader, and sparse-input cases against parser entrypoints for parser QA.
`EmbeddedAssetReportBuilder` emits unified embedded-asset inventories across
parser roots. `LibraryCompatibilityReportBuilder` emits source-neutral
schematic-library pin compatibility rows, symbol bounds, field-placement risk
rows, footprint bounds, pad diagnostics, custom pad outline diagnostics, and
package-key suggestions with pin-one rotation hints for footprints without
embedded or body-level model references. `LibraryDiffReportBuilder` compares
parsed symbol and footprint
libraries by name, counts, and parameters.
`LibraryInspectionReportBuilder` composes library inventory and QA findings
into one stable artifact. `SchLibStreamExtractor` and `SchLibModelParser`
expose native schematic-symbol library recovery, including section keys,
file-header font metadata, pin side streams, compressed storage assets, and
implementation child rows where available.
`LibraryRenderManifestBuilder`, `LibraryCatalogArtifactBuilder`, and
`LibrarySearchIndex` expose deterministic SchLib/PcbLib render/export
manifests, static catalog artifacts, search metadata, plus exact, keyword, and
fuzzy lookup helpers. `PcbStatisticsBuilder`, `PcbNetMembershipReportBuilder`,
`PcbClassReportBuilder`, `PcbDimensionReportBuilder`,
`PcbRuleImpactReportBuilder`, `PcbFabricationReadinessReportBuilder`, and
`PcbInspectionReportBuilder` emit board QA, net-ownership, class-membership,
dimension QA, rule-impact, fabrication-readiness, and combined inspection
artifacts for `.PcbDoc` models. `SchematicImageDiagnosticsBuilder` and
`SchematicConnectivityQaBuilder` expose the same image payload and connectivity
QA sidecars attached to parsed schematic models.
`SchematicProjectParameterResolver`
resolves dot-prefixed and equals-prefixed schematic special strings for parser
and SVG integrations.
`SchematicTextRunParser` parses schematic backslash suffix markers into display
text plus overline run metadata reused by pin and text rendering.

## Library Exporters

```js
import {
    SourceComponentClient,
    SourceComponentBundleNormalizer,
    SourceBundleExporter,
    AltiumSchLibExporter,
    AltiumPcbLibExporter,
    AltiumLibraryBatchExporter
} from 'altium-toolkit/extensions'
```

The exporter surface is local-first and host-controlled:

- `SourceComponentClient` performs component search, component fetch, model
  asset fetch, retry, and response validation through an injected `fetcher`.
  It does not use global `fetch` implicitly.
- `SourceComponentBundleNormalizer.normalize(raw)` converts provider-specific
  component responses into a deterministic bundle with `symbol`, `footprint`,
  `models`, `metadata`, `sourceJson`, and diagnostics fields.
- `SourceBundleExporter.export(bundle)` emits deterministic raw source bundle
  entries: `manifest.json`, `source/source.json`, and optional `models/*`
  assets.
- `AltiumSchLibExporter.export(bundles)` and
  `AltiumPcbLibExporter.export(bundles)` write `.SchLib` and `.PcbLib` byte
  arrays in the binary format that Altium Designer opens. Symbols count in steps
  of 10 mil, footprints in mil, both with `y` counting up. Drawings of symbols take a
  `color` for their line. Rectangles take a `cornerRadius` for round corners, which
  reaches at most to the middle of the shorter side. Rectangles, ellipses, and polygons with `filled: true` take
  a `fillColor` (`#rrggbb` or a number of Altium Designer), or a `fillStyle`: `body`
  is the color of symbol bodies, `line` the one of their own line. Drawings and texts
  without a `color` look like the outline of the symbol. Names that repeat get
  a number, and names that a storage cannot have are listed in `SectionKeys`.
  Pads take `holeLength` and `holeRotation` for a slot, counted from the pad, and
  `cornerRadius` for rounded corners. A drilled pad is placed by its hole;
  `copperOffset` (`x` and `y`, in the frame of the turned pad) moves its copper
  beside it. `solderMask: false` and `pasteMask: false` keep a mask closed over a
  pad. Texts take an `anchor` from `{ x: 0, y: 0 }`
  at their lower left corner to `{ x: 1, y: 1 }`. The corners are those of the drawn
  letters, without the room beside them. Their width follows the default stroke font
  of Altium Designer, or Arial for texts in any TrueType font. `fontName` names a
  TrueType font, for which `isBold` and `isItalic` count; the stroke font has no
  styles. With a `strokeWidth` the capital letters of a TrueType text are as high as
  `height`. Texts with `isInverted: true` are holes in a filled area. Without a
  `fontName` they are written in Arial, since Altium Designer inverts TrueType fonts
  only. The area reaches `margin` around the letters, or has the size of `frame`
  (`width` and `height`) and holds the text at its `anchor`. `regions` are filled areas with
  `points`, `holes`, and a `layerId`; cutouts are left out. On copper,
  `solderMask: true` and `pasteMask: true` open a mask over them, as over a pad, so
  a region over a small pad gives the pad an outline of its own. Tracks, arcs, fills,
  and regions with `isKeepout: true` are written as keepouts, not as copper. What
  they keep away is everything, or what `keepoutTargets` lists (`tracks`, `vias`,
  `pads`, and `copperpour`, each `true` or `false`). `keepoutRestrictions`, the
  number that Altium stores, stands for the same. The `.PcbLib` writer embeds
  STEP models, each file once. Their `transform` states `offsetMil` and
  `rotationDeg`, counter-clockwise around `x`, then `y`, then `z`. It leaves out WRL models, which Altium Designer cannot read. The
  same bundles give the same bytes every time.
- `SelectedPartAltiumExportAdapter.export(selectedPart, options)` writes both
  libraries of one placed part. Texts that show its designator or its value
  become places for those of the next placed part.
- `AltiumLibraryBatchExporter` orchestrates id lists, search-and-export,
  per-component source/SchLib/PcbLib outputs, merged library outputs,
  append/skip manifests, progress events, continue-on-error diagnostics, and
  checkpoint state.

Hosts are responsible for choosing and configuring any outbound component
source. Tests use repo-owned fake responses only.

## Netlist Query

```js
import { LoadedDesignNetlistService } from 'altium-toolkit/extensions'

const service = new LoadedDesignNetlistService({
    getDocuments: () => [
        {
            id: 'active-sheet',
            active: true,
            documentModel
        }
    ]
})

const nets = service.searchNets({ pattern: 'i2c' })
```

The extension entrypoint retains browser-safe helpers for loaded document
inspection: `LoadedDesignNetlistService`, `QueryNetlistBuilder`,
`CircuitTraversal`, `ComponentGrouping`, `MPN_MISSING_NOTE`, and
`RegexPattern`.

The service accepts host-provided loaded document entries and returns plain
JSON-compatible query results. It can list designs, components, and nets; search
components by reference designator, MPN, or description; query one component's
pin connections; and trace extended connectivity from a net or `REFDES.PIN`.
Normal user-query failures return `{ error: string }`.

## Renderers

```js
import {
    SchematicSvgRenderer,
    PcbSvgRenderer,
    PcbSideResolvedRenderModel,
    preparePcbSideResolvedRenderModel,
    BomTableRenderer,
    PcbLayerGroups
} from 'altium-toolkit/extensions'
```

- `SchematicSvgRenderer.render(documentModel, options)` returns schematic SVG
  markup. The extension entrypoint exports a convergence facade that applies
  recovered `schematicDesignatorVisible` semantics without mutating the input,
  then delegates to the native renderer. The facade adds
  signal harnesses and draws the sheet entries and the border zones of a sheet
  of known size itself, as described below.
  With `drawingSheet: 'source'` (the default), `BorderOn` controls the frame
  and zones and `TitleBlockOn` controls the title block independently.
  Pass `drawingSheet: 'empty'` to omit both generated elements. The page size,
  projection, clipping and graphics drawn in the document stay the same.
  Pass `options.projectParameters` to resolve schematic special strings in
  visible text and title-block fields during rendering.
  A model of this library's parser looks the same with
  `options.repairLegacyModel: false`, which skips the search for what the historical
  parser reads in its own way: shown parts, places of texts, directions of power
  ports, and pins with their labels.
- `PcbSvgRenderer.render(documentModel, options)` returns PCB SVG markup.
- Both take `options.includeSemanticMetadata: false` for a drawing without its JSON
  sidecar, which makes up about a third of the markup of a large board. All else
  stays, also the `data-*` attributes. `SvgModelCrossLinkValidator` reads the sidecar
  and needs the usual drawing.
- `PcbSvgRenderer.render()` also takes `options.joinTracks: true` since 1.4.98.
  Neighboring tracks that share their look, layer, net, and part then become one
  `<path>`, up to 16 in one, and so do neighboring arcs. Boards with many tracks have
  about half of the elements, so that browsers show them sooner and need less memory.
  Everything stays above and below the same objects. Tracks and arcs have no
  `data-element-key` then, since an element can stand for several of them.
- Two attributes mark the objects that a page fades or hides together, since 1.4.100.
  `data-component-side` is `top` or `bottom` on everything that belongs to a part. It
  states the side of the part, not the side of the view, so pads and copper of the other
  side carry it too. `data-layer-role` states what a layer is for, in the words of the
  layers in the JSON sidecar, on everything that does not lie on copper: `overlay`,
  `mask`, `paste`, `mechanical`, and so on. Pads and vias go without a role. Only the
  outermost element of an object carries them, so rules for them never fade an element
  twice. Keepouts carry neither.
- `PcbSvgRenderer.renderLayerSvgs(documentModel)` returns deterministic
  per-layer PCB SVG entries with layer descriptors and layer-filtered SVG
  markup.
- The `<svg>` element that these two renderers return is well-formed XML, also
  when texts of the file hold characters that XML cannot write. A host that
  saves it as a file adds `xmlns="http://www.w3.org/2000/svg"`, and the colors
  come from the stylesheet of the renderers.
- `PcbSideResolvedRenderModel.resolve(documentModel, { side })` and
  `preparePcbSideResolvedRenderModel(documentModel, { side })` return a
  side-specific PCB render model for top-oriented renderers. Use
  `side: 'back'` to project bottom components, documentation layers, copper
  primitives, vias, and pad stack geometry into the top-facing render surface.
  Since 1.4.101 a layer that this projection renames keeps the name of the board
  as `displayName`, and poured areas state the number of their layer as `layerId`.
  `PcbSvgRenderer` writes both on the shapes, as `data-layer-display-name` and
  `data-layer-id`, so a page can hide a single layer by its name from either side.
- `BomTableRenderer.render(rows)` returns grouped BOM table markup.
- `PcbLayerGroups` is also exported from the renderer entrypoint for
  layer-filter and layer-visibility code that should not depend on parser
  internals.

Renderer output is deterministic string markup. The library does not attach DOM
events or mutate a host document.

Schematic SVG output includes stable semantic `data-*` attributes on recovered
wire, label, pin, and fallback component elements when source metadata is
available. The embedded `schematic-semantic-metadata` JSON sidecar uses schema
`altium-toolkit.schematic.svg.semantics.a1` and links element keys to nets,
components, and pins for downstream highlighting.

The convergence facade draws a sheet in the size and with the border that its
sheet record describes, a standard format or a custom size, one SVG unit per
document unit; `docs/schematic-model-format.md` lists the formats. It settles
the sheet for the drawing as well, so a model of the historical parser is drawn
the same way. The zones in the border divide the whole sheet from edge to edge.
Their separators cross the margin on all four sides, numbers count the columns
from the left, and letters count the rows from the top. Content shows up to the
edge of the sheet, so a drawn template that fills a sheet without a border is
complete. A drawn title block names a custom size `Custom`.

The built-in title block measures 350 by 80 drawing units at the bottom
right of the frame. The title occupies the first 30 units, size, number
and revision the next 30, and each footer line takes 10. Only a smaller
drawing area scales the block down, uniformly. A template with explicit
title, revision and number positions keeps its own layout.

No side is drawn shorter than 100 units and no margin narrower than 10. A
sheet of unknown size keeps the drawing of the historical renderer: the size
that the historical parser estimates, zones that divide the area inside the
frame, and content that is cut off at the frame.

The convergence facade draws every sheet entry inside its sheet symbol, the
way the native editor does. An entry is one `g.schematic-sheet-entry` in
`g.schematic-sheet-entries` and holds a `polygon.schematic-sheet-entry-shape`
followed by a `text.schematic-sheet-entry-label`.

- The body is 15 units deep and 8 units wide and has one end on the symbol
  outline. Its first polygon point is the connection point on the outline,
  the point a wire ends on.
- The signal direction shapes the body. An input is blunt on the outline and
  points into the symbol. An output points out of the symbol with its tip on
  the outline. A bidirectional entry points both ways.
- An entry without a direction points both ways when it has a `harnessType`.
  Otherwise it follows its stored arrow `style`: the first bit points the
  left or top end, the second bit the right or bottom end, and the side of
  the entry settles which of them lies on the outline.
- An entry without a finite `x` and `y` is not drawn.
- The name begins 20 units inside the outline, behind the body, and extends
  into the symbol. It reads from left to right on the left and right side and
  from bottom to top on the top and bottom side, centred on the axis of the
  entry.
- The name uses the font its sheet entry record names in `TextFontID`, which
  the facade reads from `schematic.ownership`, and the first font of the
  sheet otherwise. Like other viewer text it is drawn one unit smaller.
- A backslash in front of a name overlines the whole name and a backslash
  behind a character overlines that character; neither is drawn as text.

The body and the name therefore stay clear of the wire that ends on an entry
and of a net label of that wire that lies outside the symbol. The historical
renderer on its own keeps drawing a sheet entry outside its sheet symbol.

The facade draws signal harnesses and harness connectors with their entries
and type labels in `g.schematic-harnesses`. It projects them with the height
the historical renderer projects the rest of the sheet content with. On a
bordered sheet without a paper name, whose content the historical renderer
draws one margin lower, the harness parts therefore stay attached to the wires
and the sheet entries they connect.

A harness connector opens its brace on the side its record stores. The tip of
the brace lies at the primary connection position on that side, where the
signal harness of the connector starts. The facade settles the side for the
drawing as well, so a model of the historical parser, which reads every
connector as a left one, is drawn the same way.

The name of a harness entry keeps 5 units from the connector edge its entry
lies on and extends into the connector. It reads from left to right on the
left and right side and from bottom to top on the top and bottom side, where
the entries lie side by side, centred on the axis of the entry. The name uses
the font its record names in `TextFontID` and the type label the font its
record names in `FontID`, which the facade reads from `schematic.ownership`,
and both use the first font of the sheet otherwise. Like other viewer text
they are drawn one unit smaller. The historical harness renderer on its own
keeps drawing every name level, larger, and further inside the connector.

Net labels, designators, and parameters lie where their record stores them, in
the native model as well as in the drawing. `x` and `y` of their rows in
`schematic.texts` are the stored point, and `anchor` and `verticalAnchor` name
the part of the text that lies on it, which the record stores as the
justification. A text turned by 90 or 270 degrees turns about that point. A
text turned by 180 degrees is drawn upright on the opposite side of the point,
so its justification is read from the other end; free texts follow this rule
as well. The native editor draws no text mirrored, so a row placed this way
carries no `isMirrored`; the flag stays in the record in
`schematic.ownership`. The pins, designators, and symbol bodies around a text
move nothing. The facade settles the place for the drawing too, so a model of
the historical parser, which moves and turns texts by those objects, is drawn
the same way.

A power port points the way its record stores, in the native model as well as
in the drawing. `powerPortDirection` of its row in `schematic.texts` follows
from the stored orientation alone, which counts quarter turns against the
clock: 0 points to the right, 1 up, 2 to the left, and 3 down. That holds for
every symbol style and for off-sheet connectors, which are stored as power
ports. A record leaves out a zero, so a power port without an orientation
points to the right. The wires and pins around the symbol turn nothing. Its
name stands behind the symbol on the same side. A net lists the same rows in
its `powerPorts`. The facade settles the direction for the drawing too, so a
model of the historical parser is drawn the same way. That parser reads the
orientation differently for different styles and leaves a missing one to the
historical renderer, which guesses it from the wires and pins. A power port
whose record the model does not carry and an orientation that is none of these
four codes keep the direction of the model.

The facade draws a power port in the shape its record stores. `style` of its
row in `schematic.texts` is the stored code, and the group
`schematic-power-port` in the SVG names the shape in a second class:

| `style` | Symbol                       | Class                                 |
| ------- | ---------------------------- | ------------------------------------- |
| 0       | Open circle                  | `schematic-power-port--circle`        |
| 1       | Arrow                        | `schematic-power-port--arrow`         |
| 2       | Bar                          | `schematic-power-port--rail`          |
| 4       | Four bars, each one shorter  | `schematic-power-port--ground`        |
| 5       | Triangle                     | `schematic-power-port--signal-ground` |
| 6       | Bar with three slanted lines | `schematic-power-port--earth`         |

A record leaves out a zero, so a power port without a style is a circle. The
circle, the arrow, and the bar end 10 units from the connection point and the
other three 20 units, as in the native editor. The name starts there. Beside a
level symbol it stands 2 units further, with the middle of its text cell on the
axis of the symbol. Above and below an upright one it is centred, and its text
cell touches the symbol.

The drawing leaves out a name that its record hides with `ShowNetName=F`. The
rows of the model, the nets, and the sidecars of the SVG, which describe the
rows, keep it. Codes other than these six have no known shape. Such a symbol and
an off-sheet connector keep the drawing of the historical renderer, and so does
a power port whose record the model does not carry. An off-sheet connector also
keeps its name in any case. The historical renderer on its own draws three
bars for the code 4 and one bar for every other one, and shows every name.

The drawing shows the text rows that the model lists. A model of the canonical
parser lists every net label of the sheet. The historical parser leaves out a
net label to the left of a port with the same name, so a model of that parser
is drawn without it.

The native editor lays an edge or the middle of the text cell on the stored
point, not the baseline, so a net label stands clear of its wire with its
descenders as well. The facade therefore draws free texts, net labels,
designators, parameters, sheet names, and sheet file names from the baseline
that follows from `verticalAnchor` and the measures of their font. The baseline
of a Times New Roman runs 0.216 times the drawn size above the lower edge of
the cell; a font without known measures uses those of Times New Roman. A turned
text stands beside its point in the same way. The type label of a harness
connector stands on its stored point as well. Only the drawing changes: the
rows of `schematic.texts` keep the stored point, while the text geometry and
render operation sidecars name the drawn baseline. Notes and a mirrored symbol
text that is laid on the pin it names keep the place the historical renderer
gives them, and the name of a power port follows its symbol. That renderer on
its own keeps drawing the baseline of every text through its stored point.

Every placed part shows the part and the display mode of its symbol that its
record names, with its body, its texts, and its pins. A symbol of several parts
or display modes stores the objects of all of them. `CurrentPartId` names the
part that a placed part shows and `DisplayMode` its display mode. An object
belongs to the part in its `OwnerPartId` and to the display mode in its
`OwnerPartDisplayMode`.

- A field that a record leaves out is 0, on the placed part and on its objects.
  An object without `OwnerPartDisplayMode` belongs to the first display mode,
  the same as one that states the 0.
- A `DisplayMode` that names none of the `DisplayModeCount` modes of the symbol,
  such as a text, stands for the first one.
- An object of the part 0 is common to all parts. An object under a negative
  part id, such as the designator or a parameter, belongs to the placed part as
  a whole and shows in every part and display mode.

The historical parser takes the second display mode when a placed part states
none or the first one, and leaves out every object that names a display mode
when another object of the same part names none. It matches placed parts to
their objects partly by their place, so a later part can take the owner of an
earlier one and show its first part. Where it shows another part or display mode
than the record names, the canonical parser builds the rows of that placed part
again from the records of its objects with the functions of the historical
parser: its lines, shapes, texts, and pins, in place of the rows it had. The
rows of other parts keep their order. Ids that count the rows before them, such
as those of later pins and wires, follow the number of rows of the shown part.
The designator takes the letter of the shown part, and the nets, the
connectivity report, the canonical elements, and the drawing follow. Images keep
the rows that the historical parser gives them. The facade shows the parts of a
model of the historical parser in the same way for the drawing. A model whose
rows of such a part are not the ones that the historical parser builds, because
it is shown already or another stage has changed them, stays as it is.

`schematic.pins` lists every pin that the native editor shows. The historical
parser reads a pin only when it has a length and its `PinConglomerate` is one of
the values that parser knows. It also drops all pins of a symbol that has more
than four of them on more than two sides, named by mere numbers or by the
letters of a diode. The canonical parser builds the missing rows from the
records of the pins. They stand behind the other rows, so these keep their place
and their ids. Everything that follows from a row holds for them as well: their
nets, the connectivity report, the canonical elements, and the drawing.

- The two lowest bits of `PinConglomerate` name the side a pin points to: 0 is
  the right one, 1 the top, 2 the left, and 3 the bottom. The bit 4 hides the
  pin, and the bits 8 and 16 show its labels. The bit 32 is set in most files.
  What it stands for is not known; it changes none of these.
- A record leaves out a number that is zero. A pin without `PinLength` has the
  length 0 and connects where it stands, and the drawing shows its labels
  alone. A record without any coordinate is incomplete and gives no row.
- Only the pins of the part and the display mode that the placed part shows
  have a row, and those that all parts of the symbol have in common. A
  `DisplayMode` that names none of the modes of the symbol stands for the first
  one.
- A hidden pin has neither a row nor a net, unless its part shows its hidden
  pins with `ShowHiddenPins=T`. The native editor can also connect a hidden pin
  to a net by the name of that net. No record seen so far stores such a name
  with its pin, so the model makes no such connection.

The facade completes the pins of a model of the historical parser in the same
way for the drawing.

A pin shows the labels its record stores. `labelMode` names them in the rows of
`schematic.pins` and in the pins of the nets: `name-and-number`, `name-only`,
`number-only`, or `hidden`. The record packs them into the bits of
`PinConglomerate`: the bit 8 shows the name and the bit 16 the number. Pins of
one part that differ in nothing but these bits lie on each other, so the labels
of all of them are seen, except for those of a part or a display mode that is
not shown. A pin whose record `schematic.ownership` does not carry keeps its
`labelMode`. The findings on pins in `schematic.connectivityQa` follow the
labels. The facade settles the labels for the drawing too, so a model of the
historical parser, which guesses them from the number, the names, and the sides
of the pins of a part, is drawn the same way.

The facade writes both labels into the group of their pin. The number starts
8 units from the symbol and leads away from it. The name starts 7 units inside
the symbol and leads into it, with the middle of its text cell on the pin axis.
On the top and bottom both read from bottom to top. Each label uses its own
enabled font and colour. Like other viewer text it is drawn one unit smaller
than the stored font size. The editor's global margins are local preferences.
For a custom font the viewer limits the gap to one em of that label so small
text stays close to the symbol. Pin length, markers and nearby text leave
the label positions unchanged.

PCB SVG output includes stable semantic `data-*` attributes on recovered board,
copper, pad, via, component, text, and dimension elements. The embedded
`pcb-semantic-metadata` JSON sidecar uses schema
`altium-toolkit.pcb.svg.semantics.a1` and links SVG element keys to primitive
kind, layer, net/class, component, pad number, dimension kind/text, hole
ownership, and board-outline identity where that metadata is available. The
same sidecar also records view context, including board centroid, included layer
ids, layer roles, cutouts, and pad/via drill render state (`open`, `covered`,
`filled`, or `capped`).
`PcbSvgRenderer.renderLayerSvgs()` uses the same semantic sidecar shape with
`view.kind: 'layer'` and a layer-specific `layerSet`.

Native PCB layer summaries collect source layer keys without constructing hit-test
geometry. Interaction indexes resolve component ownership once per build, and
hit tests normalize visibility filters once per query. These preparations are
scoped to each invocation so edits to documents and filters remain visible.

## 3D Scene Data

Copper scene detail excludes numeric non-copper region kinds (`KIND=1` polygon
cutouts, outlines, and cavities) as well as explicit clearance flags. Authored
region arcs carry a signed `sweepAngle` in normalized coordinates, preserving
angle wrapping, major arcs, and traversal from either endpoint. Arcs of tracks,
silkscreen, polygons, and the board outline carry it as well wherever
`endAngle - startAngle` is not the way of the arc or the arc covers half a circle
or more. Readers use `sweepAngle` if it is there.

```js
import {
    PcbScene3dBuilder,
    PcbScene3dModelRegistry,
    PcbScene3dScenePreparator,
    PcbScene3dSummaryRenderer
} from 'altium-toolkit/extensions'
```

- `PcbScene3dBuilder.build(documentModel, options)` returns procedural board,
  placement, copper, silkscreen, and external-model scene-description data.
  What the board draws on its solder mask layers is in `detail.maskOpenings`, what it
  writes there in `detail.maskTexts`.
  Texts on the outer copper layers are in `detail.copperTexts`. Inverted texts in
  TrueType fonts state their filled area in `invertedArea`. Plain ones have the
  place where a viewer has to start writing, so that the visible edge of their first
  letter lies on the place that the file states. Drawings do the same. Texts in a
  stroke font have a row per line, which starts with the middle of its first stroke
  and states the width up to the last one in `strokeSpanMil`. Pads state
  `rotation` and `holeRotation` in the axes of the board on both sides, while the
  native document counts the angle of a slot or a square hole from its pad.
  It includes refined board-region outlines when a recovered outline is a
  rasterized stair-step fallback, and each silkscreen side exposes
  `drillCutouts` plus fill holes for drilled pads and vias. External model
  placements include `projection` diagnostics indicating whether bounds came
  from authored overrides, resolved model bounds, nearby pad spans, procedural
  component fallback, or only the model anchor. Shape-based 3D bodies with
  complete native geometry are exposed as `staticBodyPlacements`.
- `PcbScene3dModelRegistry` resolves embedded or session model candidates for
  component placements. A session file matches by the last part of its name,
  so hosts may name files from an archive by their whole path. VRML files
  state no unit, and Altium Designer does not read them. The ones that a host
  adds come from part libraries, which count in tenths of an inch, so the
  scene places them with a `modelTransform.scale` of 100 mils. The bodies of one
  embedded model share an `externalModel` object, so a message to a worker carries
  its text once, and a host must not change it for a single placement.
- `PcbScene3dScenePreparator.prepare(documentModel, options)` prepares the same
  scene-description data behind an async API suitable for host workers.
- `PcbScene3dSummaryRenderer.render(documentModel)` returns static 3D summary
  HTML.

The library intentionally does not create Three.js objects, canvases, controls,
or event listeners.

Native Altium scene construction indexes pad ownership once per build and
prepares drilled-pad anchor candidates only when owner recovery needs them.
Placement repair searches nearby authored-body positions before comparing
identity metadata. These indexes preserve mounted-surface pad preference and
source-order ties, and are rebuilt for every invocation so later document
edits are visible.

## Read-only CLI Examples

The `examples/` directory includes small Node.js scripts for common
non-interactive workflows:

```bash
node examples/inspect-board.mjs board.PcbDoc --json
node examples/inspect-schematic.mjs design.SchDoc --view all --json
node examples/extract-bom.mjs design.SchDoc
node examples/generate-pnp.mjs board.PcbDoc
node examples/net-report.mjs design.SchDoc --json
node examples/library-catalog.mjs footprints.PcbLib
node examples/validate-library.mjs footprints.PcbLib --json
node examples/corpus-smoke.mjs local-corpus --coverage --json
```

Each script reads one input file and writes text, CSV, or JSON to stdout. The
corpus smoke script reads a caller-provided directory and can include aggregate
parser coverage and field-gap counters. The scripts are examples of library
usage, not installed package binaries.

## Loaded queries and retained native models

`LoadedDesignNetlistService` also accepts canonical document envelopes whose
explicit `extensions.altium.native` field retains the normalized source model.
The library resolves that model before design discovery, component/net queries,
and traversal, preserving session ids and active selection. Callers do not need
to unwrap documents or add legacy properties to the canonical envelope.
Canonical documents without a retained native model should use the shared
`QueryService` from `altium-toolkit/query` instead of this native query API.
