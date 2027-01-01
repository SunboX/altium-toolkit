<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Library Scope

Altium Toolkit provides reusable native Altium parsing behind the common ECAD
toolkit API. Canonical results use CircuitJSON; source-only facts and historical
1.1.41 APIs remain explicit Altium extensions with maintained implementations.

## In Scope

- Canonical `Parser`, `ProjectLoader`, error, progress, cancellation, and worker
  contracts shared with CircuitJSON, Gerber, and KiCad
- Progress by the usual loading time, within a document as well as from one to
  the next
- Immutable CircuitJSON document envelopes, common project envelopes, and
  reusable document contexts
- Shared CircuitJSON render, interaction, query, manufacturing, simulation,
  and data-only 3D scene services
- Preservation of audited Altium 1.1.41 `/extensions` API signatures and public
  asset entrypoints and targets, with tested bug fixes and performance improvements
- `.SchDoc`, `.PcbDoc`, `.PCBDwf`, `.SchLib`, `.PcbLib`, `.PrjPcb`, `.PrjScr`,
  and `.IntLib` parsing from `ArrayBuffer`
- Projects in ZIP archives, one level deep and within the common archive limits
- Maintained readers of native documents that return the native model of the
  historical parser and read every record once, straight from its stream
- Names of pads and numbers of pins as the source states them, in the native and
  the canonical model
- Nets of pads and vias, texts, and embedded 3D models of boards in the canonical
  model
- Parts of a board that only their designator text names, and pads on layers
  without copper as the paste or the drawing that they are
- Boards in Altium's text format with the same native and canonical rows as
  binary boards. 3D models and fonts, which such files only name, are left out
- Regions of boards and footprints by the lengths and counts that their records
  state. A record that contradicts itself is left out with a warning
- Vias and fills of boards and footprints in the shorter records of earlier
  versions of Altium
- The angle of fills in boards and footprints, by which they turn around their
  center
- Copper layers of tracks, vias, pads, and texts by their place in the stack,
  and their number.
  Tracks on planes, which Altium stores inverted, and tracks marked as
  keepouts are no traces. Texts on planes are comments and no copper
- Tracks, arcs, fills, and regions on copper layers that are marked as keepouts:
  drawn as keepouts, not as copper, neither in the 3D scene nor to select
- Filled areas of inverted TrueType texts that fit their letters from the first drawing
  on, also in fonts that come with the board. Texts in stroke fonts are lines without an
  area, as in Altium Designer. 3D scenes state the same areas as the drawing
- Plain TrueType texts that start with the visible edge of their first letter, as in
  Altium Designer, in drawings and in 3D scenes
- Texts in stroke fonts of board drawings with the strokes, the pen, and the place of Altium
  Designer, for the fonts Default and Sans Serif; other letters in a system font of the same size
- Texts in stroke fonts of 3D scenes line by line, at the place and as wide as Altium
  Designer draws them, also in text frames
- A model for viewers without the reports that they do not show, which are not even built,
  and the model of one chosen document before the rest of its project is read
- Board drawings that join neighboring tracks and arcs into fewer elements on request
- Texts of exported footprints as wide as Altium Designer draws its default stroke
  font, so that centered and right-aligned ones stand at their place
- Pads of exported footprints with copper beside their hole, and copper areas that
  open the masks as pads do, so that pads keep an outline of their own
- Copper of boards with more inner layers than Circuit JSON names, with the exact
  layer beside, so that exports to KiCad put it on the right one
- 3D models of the host found by their file names, with or without folders
- The side on which items of a board can be selected, from the number of their
  layer and not from the name that the board gives it
- The layer of every selectable item and of every copper shape in the drawings of
  both sides, under the name that the board gives it, so that a page can hide a
  single layer
- Keepouts of parts as rows that name their part, layers, and targets, and as
  marked objects in the footprint libraries that the toolkit writes
- Arcs along their stored way, also those of half a circle and more, in drawings
  of both sides and of single layers, in contours, and in the 3D scene
- The size of a board with the arcs of its outline
- The stored outline of a board, and a recovered one only where none is usable
- Lines, arcs, fills, and regions on the solder mask layers as openings of the mask in
  3D scenes, and the texts there as rows whose letters open it
- Lines, arcs, fills, and regions of parts on layers without copper as the
  drawing of their footprint, and regions in the footprint libraries that the
  toolkit writes
- Copper tracks of parts as traces that name their part
- The unit of VRML models that a host adds to the 3D scene of a board: tenths of
  an inch, as part libraries write them
- OLE and binary stream helpers needed by parser recovery
- Schematic SVG rendering
- Drawings of boards, layers, and sheets that are well-formed XML and state the
  names of nets and parts as they are, on request without the JSON sidecar
- PCB SVG rendering
- BOM HTML rendering
- PCB 3D scene-description data, including board-region outline refinement and
  silkscreen drill cutout contours
- Embedded PCB/PcbLib font extraction and basic text metrics for deterministic
  SVG rendering
- Read-only PCB primitive record registry metadata and base64 raw-record
  preservation for unsupported or partially decoded PcbDoc/PcbLib streams
- Read-only PCB pad/via detail recovery, including hole tolerances,
  mask/paste semantics, stack metadata, via-protection sidecars, custom pad
  shape links, and PCB union metadata
- Static 3D summary HTML
- Parser worker entrypoint for host applications
- Optional renderer CSS
- Versioned normalized model schema identifiers and machine-readable schema
  contracts
- Source component client, source bundle exporter, `.SchLib` and `.PcbLib`
  exporters whose files Altium Designer opens, and batch export orchestration with progress,
  checkpoint, append-skip, merged output, and retry-friendly client hooks

## Out Of Scope

- Application state management
- File picker, drag/drop, or session orchestration
- Schematic/PCB pan and zoom event controllers
- Three.js runtime, OrbitControls, canvas mounting, and picking
- STEP mesh loading and browser script injection
- Model ZIP export UI and download orchestration
- Choosing a hosted component-source provider for applications; hosts inject
  fetch and endpoint configuration explicitly
- Server, deployment, and app metadata endpoints
- Native document authoring, round-trip writing, GUI automation, and compiled
  multi-sheet project netlist generation
- Pretending an Altium-only feature exists in another source toolkit when no
  truthful CircuitJSON or native implementation is possible
