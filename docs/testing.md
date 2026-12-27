<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Testing

Exporter tests use only synthetic component responses and generated OLE
streams. Do not add native customer files or provider-derived raw fixtures.
When exercising source lookup, inject a fake fetcher/client and assert emitted
entries, progress events, checkpoints, diagnostics, and OLE round trips.
`tests/helpers/AltiumLibraryReader.mjs` reads exported `.SchLib` and `.PcbLib`
files without the code that writes them. Whoever changes these files should also
open one in Altium Designer: it is stricter than other readers, for example it
opens no footprint library without the name or the date of its file.

Run the complete suite from a Git checkout containing the historical release
tags (`git fetch --tags` if needed):

```bash
npm test
```

Run all convergence and release gates:

```bash
npm run check:features
npm run check:features -- --strict
npm run check:performance
npm run check:format
npm pack --dry-run
```

The strict feature check creates an isolated packed install and packs the
currently installed CircuitJSON dependency beside the Altium candidate. This
keeps the isolated contract gate aligned with the dependency declared by the
active release instead of a stale version-specific fixture. It verifies all
historical baseline provenance, extension signatures, and public asset paths.
Native implementations and assets may evolve through tested fixes starting with 1.4.17; historical
source and asset hashes are never rewritten to approve a candidate. The gate requires
every historical implementation path, captures all current `src/` files before
packing, and compares exact file inventories and bytes before importing the
packed candidate. It rejects changed, missing, additional, or symlinked source,
including new helpers. It also checks the exact package/subpath layout and runs
the shared observable toolkit contract against the packed package. A final
source comparison catches changes made during validation.

The performance check and the native renderer contract load the historical
parser and schematic renderer from the development dependency
`altium-toolkit-baseline`. Run `npm ci` with development dependencies to install
the exact 1.1.41 release. The candidate runs from the working tree.

Before importing either historical module, the loader checks the package name
and version against the manifest pinned to the 1.1.41 commit and source tree.
It verifies the bytes of each local module before following its imports and
re-exports. It rejects computed dynamic imports because their full dependency
graph cannot be verified statically. Changes to the candidate leave the
historical manifest and the measured baseline intact.

The benchmark measures legacy and canonical projections of the same synthetic
inputs. Default canonical parsing must stay inside both a
relative budget and a small envelope-construction allowance scaled by actual
project document count. Direct async execution, metadata/full asset modes, and
the shared worker-protocol round trip have independent gates. Full and large
native extension materialization have separate absolute gates. The native
schematic facade also has a checksum-parity and relative-overhead gate against
the manifest-pinned historical renderer. `npm test` validates the complete
benchmark contract and equivalent projections without treating concurrent-suite
wall-clock noise as a release result; `npm run check:performance` is the
isolated timing gate used for release acceptance.

The tests cover:

- Exact 17-class root, common subpath contracts, and collision-free 167-native
  plus 37-shared extension union with `AltiumExtensionResolver`
- Canonical parser/project envelopes, option modes, errors, progress,
  cancellation, archive limits, companion assets, and direct/worker parity
- Progress within made-up boards, sheets, and archives of both, on a clock that
  gives a row for every report: the work never goes back, no single step is a
  large part of it, files count by their size, and a listener does not change
  the result
- Nonempty `tryLoad()` failure diagnostics while preserving supplied rows
- Files of which no Altium record can be read, as every document kind: Git
  LFS pointers with either line end, web pages, empty files, and compound
  documents of other programs, directly, through `tryParse()`, in projects
  beside readable documents, and through the worker; documents that hold
  records but nothing else still open in both storage forms
- Git LFS pointers as their specification describes them: the version line
  first, object id and size, line ends, and the size limit
- Projects in ZIP archives against the same project as a folder, for every
  payload type and decode mode, stored and deflated, directly and through the
  worker; damaged and unreadable files, unreadable archives beside readable
  entries and alone, every archive limit, archives inside archives, hidden
  members, the unpacked copy beside an archive, older versions that Altium
  stores, support checks without unpacking, and a second directory in the
  comment of an archive
- Explicit native-model resolution without legacy fields on canonical results
- Canonical/native project-string parity, the nets of the drawn wires with and
  without resolved project strings on sheets of several sizes, hidden-designator
  rendering without input mutation, renderer parity, and the exact historical
  renderer hash
- Standard sheets in the size of their format and custom sheets in their
  stored size in the native model, in the canonical model, and in the drawing:
  every format lying and standing, custom sizes with decimals and beside a
  format or a template of another size, under any field spelling, in compound
  documents and plain record text, free lines and title block texts near the
  edges of the sheet, the border zones, content up to the edge, and models of
  the historical parser; sheets of unknown size stay as that parser reads them
- Sheet symbols and their entries in the canonical model without a component
  of their own, on sheets with and without parts
- Canonical nets of conductors that share a name, also through wires with
  several names, power ports, and off-sheet connectors: the name of the joined
  net and the pins, wires, and net labels that refer to it, in any order of the
  native nets
- Sheet entries drawn inside their sheet symbol on all four sides: body
  shape by signal direction, arrow style, and harness type, name placement,
  record fonts, negated names, and alignment on bordered sheets of known and
  unknown size
- Signal harnesses and harness connectors attached to the wires and the
  sheet entries they connect on plain sheets, on bordered sheets of known and
  unknown size, and in hand-built models, and harness names that hold
  replacement patterns
- Harness connectors read and drawn with their brace on the side their record
  stores, on all four sides and under both field spellings, in compound
  documents, in plain record text, and in models of the historical parser
- Harness entry names drawn inside the edge of their entry on all four sides,
  upright on the top and bottom side, on plain and bordered sheets and in
  models of the historical parser, the record fonts of names and type labels,
  texts that hold markup or replacement patterns, and the preserved drawing
  of every shape
- Net labels, designators, parameters, and half-turned free texts at the point
  their record stores, by justification, orientation, and mirror flag, among
  records that look alike, for texts that differ from their record, and in
  models of the historical parser
- Texts and harness type labels standing on, hanging from, or centred on their
  stored point by the measures of their font, level and turned, while the rows
  of the model and texts with a place of their own stay as they are
- Power ports pointing the way their record stores, in the native model and in
  the drawing with their name on the same side: all four orientations and a
  record that leaves the field out, every symbol style and off-sheet
  connectors, under both field spellings, in compound documents and plain
  record text, whatever wire or pin ends on them, among records that look
  alike, with their nets unchanged, and in models of the historical parser
- Power ports drawn in the shape their record stores: every known style in all
  four orientations and one that the record leaves out, the place and the font
  of the name, names that the record hides in the drawing alone, styles without
  a known shape, off-sheet connectors, power ports without a record, symbols
  that share a place and a name, symbols of a title block, names that hold
  markup or replacement patterns or come from a project parameter, under both
  field spellings, and in models of the historical parser
- A row for every pin that its part shows: every stored value of its flags and
  a record without one, pins that end up in the nets, the connectivity report,
  the canonical elements, and the drawing like those with the usual flags and
  behind the rows of other pins, hidden pins of parts that show them and parts
  that do not, pins without a length, which draw no dot, and without a
  coordinate, the parts and display modes of a symbol, pins without a known
  part, symbols with the pins of two display modes, symbols with many unnamed
  pins, several records of one pin, places between the whole units, both field
  spellings, and models of the historical parser
- Every placed part in the part and the display mode that its record names:
  symbols of several parts whose owner a later part takes in the historical
  parser, several display modes, fields that a record leaves out or states as
  0, a text in `DisplayMode` and a mode that the symbol does not have, record
  text, both field spellings, the letters of the designators, the nets of the
  native and the canonical model, the place of the other rows, models of the
  historical parser in the drawing, and models that are shown already
- Pin names and numbers shown as the record of the pin stores it: every value of
  its label bits, hidden pins, pins that lie on each other, display modes,
  overlined names, both field spellings, pins without a stored number, the pins
  of the nets, the findings of the connectivity report, and models of the
  historical parser
- Pin labels drawn at one distance from their symbol on all four sides, on plain
  sheets and on bordered sheets of known and unknown size, for pins of every
  length and marker, beside texts that repeat them, with names that hold markup
  or replacement patterns, and in the group that ties the pin to its net
- The part and the line of every canonical pin: the ends of the line against the
  native drawing on all four sides, lengths with decimals, the parts of one
  component, parts that share a designator, pins without a known part, sheet
  entries, composed schematics, compound documents, and plain record text
- Component names from their own designator record beside a hidden or visible
  parameter called `Designator`, for the parts of one component, without a
  designator record, and for records without a text or a field name, under both
  field spellings, in compound documents and plain record text, together with
  the nets, the parts list, and the canonical ids that follow from them
- Net labels beside a port of the same name, whichever way the port points:
  their rows, their place, their nets and net names, the connectivity report,
  the canonical elements, and the drawing, for labels of one name, on a bus,
  beside a wire, on the end of a port, and on a net with another name, under
  both field spellings, in compound documents and plain record text
- The maintained document readers against the historical parser: repeatable
  random sheets that fill every section of the native model, as plain record
  text, as a compound document, and as one with scattered sectors, compared down
  to the order of the fields; every kind of document, and no way through the
  historical parser for a known kind; streams that do not divide into frames;
  and the shown parts with and without the choice that the reader hands on
- The maintained record reader against the historical one: line ends, tabs,
  repeated fields, encodings, separators, and random texts, every spelling of a
  field name, and a field that is named like an inherited property
- Wire contacts of the connectivity report against the historical report, at the
  limits of touching and on random sheets, and their place in the report
- Names, sides, and owners of pads in the native and the canonical model of
  boards and library footprints: plain numbers, other names, shared names,
  names with equal ids, pads with an empty name, with one that is not known, or
  without a component, damaged records
- Nets of pads, vias, and pins without a track and with similar names; kind,
  layer, side, place, and variables of board texts, also in frames; place, angle,
  and file names of 3D models on both sides; and texts with a printable length
  or Western letters
- Parts that only their text names: bill of materials, placement data, rows, and
  3D scene, taken names, texts without the flag, and the outline of the board
- Pads on layers without copper: every kind of layer, shapes, turns, holes, pads
  without a part, and the copper pads behind them; places of inner layers
- Drawings of parts: lines, arcs, circles, fills, and regions on both sides,
  turned fills, regions with holes, stated kinds of mechanical layers, and
  copper, keepouts, cutouts, and drawings of the board, which are left out;
  areas with holes in exported footprint libraries; the width of exported texts
  against widths read from Gerber files of Altium Designer
- Numbers of schematic pins that are not numeric, and pins without a number
- Regions with 255, 256, 257, 512, and more corners, with and without a zero
  byte in front of the contour, with holes, arcs, and bytes at the end, in boards
  and footprints; damaged records and broken frames between them
- Vias and fills of earlier versions of the format against the same ones of the
  current version, in boards and footprints: links, layers, mask openings, mixed
  lengths, bytes of the listed records, cut records, and wrong counts
- 3D models of parts, bodies, and whole boards whose session files are named with
  their folders
- Sides of tracks, regions, and pads to select on layers with the usual names, own
  names, no names, and names of the other side; inner and mechanical layers, and
  parts on top of each other
- Turned fills by quarters and at other angles: both sides of the board, short
  records, turned parts, the text format, footprint libraries and their export,
  the box around a footprint, drawings of the board and of single layers, and 3D
  scenes
- Inner copper layers in the rows of boards: tracks with and without a stated
  stack, gaps of planes, keepouts, tracks and pads on all layers, ends of blind
  and buried vias, oval pads, texts, also those on planes, and the number of copper layers with and
  without a stated stack
- More inner layers than Circuit JSON knows: pads, ports, tracks, vias, arcs, fills,
  and keepouts with their exact layer, one row on each of them for objects on all
  layers, and boards with eight inner layers, which need no such statement
- Numbers of the copper layers that boards list for the places that rows name: planes,
  layers out of turn, and boards without inner layers or without a stated stack
- Keepouts on copper layers made of tracks, arcs, fills, and regions: their flag in
  boards, text boards, and footprint libraries, both sides, inner and single
  layers, the area of each kind, 3D scenes, selection, and unchanged drawings of
  boards without them
- Keepouts of parts: rows for tracks, arcs, circles, fills, and regions with
  holes, their area, layers, and targets, the keepout layer, boards in the text
  format, objects that are no keepouts, and marked objects in exported footprint
  libraries
- Areas of inverted texts in a font that comes with the board: the first drawing and later
  ones, both sides, copper, drawings, and single layers, all nine points of an area with a
  size, distances from its edges, areas that are too small, turned, mirrored, and longer
  texts, names with leftovers behind their end, records of several lengths, square corners,
  cut-outs of their own on every layer, and unchanged drawings of boards without them
- The same areas in 3D scenes, on both sides and on copper: their size and place, the
  visible edges, width, and baseline of every line, text frames, blanks, fonts that do not
  come with the board, in a page as well as in a worker, and texts without an area
- Plain texts in the fonts of a board: size, weight, slant, and the room between the letters
  in the drawing, on copper, in single layers, and in the 3D scene, font names with leftovers
  behind their end in boards and footprint libraries, stroke texts, barcodes, old records,
  and what the style sheet leaves to the drawing
- Letters of fonts: all kinds of tables, shared widths, blanks, missing letters, damaged
  files, outlines with all kinds of steps and parts, the font that a browser chooses, its
  artificial bold and slanted letters, and the same sizes in a page and in a worker
- The model for viewers against the complete one: boards and sheets with everything but the
  reports, the names of the missing parts, the source records that it reads, rows of tracks,
  and owners of records
- Numbers with decimals and the size of the sheet from the records of a sheet: both field
  spellings, records in scattered sectors, and hidden designators
- The document that a viewer wants first: the order of reading, drawings equal to those of
  the finished documents, archives, parameters of the project, files that cannot be read, and
  errors of the viewer
- Joined tracks and arcs: only neighbors of one net, layer, part, and look, at most 16 in one
  element, full circles by themselves, and the same order of all objects as without joining
- Ways of arcs: short, half, and long ones and full circles on copper, overlay, and
  mechanical layers, seen from the top, from below, and on single layers; half
  circles of parts, nets of arcs, keepouts, contours of regions, polygons, and
  outlines that follow an arc from either end, 3D scenes, and unchanged drawings
  of boards with short arcs only
- The size of boards with arcs in their outline: round boards of one and two arcs,
  bulges on each side, long and flat arcs, arcs followed from their end, round
  corners and notches, the text format, both views, the 3D scene, and the place of
  objects on such boards
- The stored outline of boards: narrow slots, long arcs, frames on mechanical
  layers, the text format, the place of objects, boards without a usable outline
  that still get a recovered one, and the points along arcs in the board row
- 3D scenes with VRML, STEP, and embedded models: only VRML files of the host get
  a scale
- Angles of pads, slots, and square holes in 3D scenes: turned pads on both sides and on all
  layers, holes without an angle of their own, the holes in the silkscreen above them, and
  an unchanged native document
- Boards in the text format: every kind of drawn object with its links, units,
  layer names, pad shapes and mask openings, contours with arcs and holes,
  strings by character codes and over several lines, parameters of parts,
  layouts of the records in the file, damaged records, and long runs of blanks
- Worker auto-fallback authorization and visible parser/protocol failures
- CircuitJSON conversion with exactly one native parse per request
- Large native-extension ownership, worker round trips, and bounded rejection
- Immutable 1.1.41 API, asset, and native-source baselines plus all 1,302
  generated feature mappings
- Binary and OLE helpers
- Printable and binary Altium parser recovery for `.SchDoc`, `.PcbDoc`,
  `.PCBDwf`, `.SchLib`, `.PcbLib`, `.PrjPcb`, `.PrjScr`, and `.IntLib`
  entrypoints
- PCB primitive stream slicing and focused decoders for tracks, fills, arcs,
  vias, pads, text, regions, rules, raw records, board regions, ownership
  indexes, sidecar PrimitiveParameters/Text tables, extended primitive
  information, custom pad shapes, union metadata, and embedded font metadata
- Obfuscated fake schematic and PCB fixture shards
- Schematic SVG, side-resolved PCB SVG, BOM HTML, and static 3D summary
  renderers
- Drawings of boards, single layers, and sheets read as strictly as an SVG file,
  with control characters and rests of text fields in names, texts, and fonts
- Names of nets that hold dollar signs, ampersands, and angle brackets, on every
  kind of copper object, both sides, single layers, and between keepouts
- Marks of the objects that a page fades or hides together, on a made-up board with
  parts on both sides and drawings on every kind of layer: side of the part, purpose
  of the layer, objects of the board without a part, joined tracks, keepouts, and no
  marked element within another
- Names of the layers in the drawings of both sides and in the selection, on a
  made-up board with a track on every kind of layer, poured areas on copper and on a
  plane, a drilled pad, a via, and texts on mechanical layers. The board names its
  layers as usual, on its own, and with the word of the other side
- Drawings without the semantic sidecar, which are equal in all else, and drawings
  of sheets with and without the repair of historical models
- Numbers, texts, and attributes of board drawings equal to those of the schematic
  helpers, and forbidden XML characters one by one
- Repeated 3D models that share one object, and models that differ in one field
- Exported pads with copper beside their hole, and copper areas that open or close
  the masks, read back from the bytes of the library
- Non-interactive PCB 3D scene-description builders and model registry logic

Fixture data must remain repo-owned and obfuscated. Do not add native provided
Altium files, real customer identifiers, real vendor identifiers, or
source-descriptive fixture names. The machine-readable
`tests/fixtures/fixture-manifest.json` catalog tracks synthetic fixture coverage
areas and must keep `assetPolicy` set to `repo-owned-synthetic-only`. Each
fixture entry records `source: inline-synthetic-records` plus expected parser,
SVG, schema, and diagnostic contracts so tests can catch drift between fake
fixtures and public read-model coverage.
`FixtureCoverageMatrixBuilder` can turn the manifest into a machine-readable
required-coverage report without adding native fixture files.
