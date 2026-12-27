<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Schematic Model Format

This page describes the `schematic` data of a parsed `.SchDoc` document and its
canonical model. [`model-format.md`](model-format.md) describes the fields that
all documents share and the other kinds of documents.

Schematic documents include recovered `schematic` data with sheet metadata,
primitives, wires, labels, power ports, sheet symbols, images, net metadata, and
component ownership hints. Coordinates remain in recovered document units until
the SVG renderer maps them into SVG space.

## Coordinates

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
used. Two points touch when they differ by at most 0.01 document units on each
axis, which is a thousand times the resolution of a document and a tenth of a
mil. Without a junction, the ends of wires meet only when they touch. A wire
end that is shorter than one unit keeps its stored length; read in whole units
it had no length and was drawn on to the next aligned pin or wire.

Objects reach further than the ends of wires. A position that was converted
between a metric and an inch grid can end up some hundredths of a millimetre
beside the wire it belongs to, and Altium connects the two all the same. The
canonical import therefore connects an object to what lies at most 0.16
document units from it on each axis, which is 0.04 mm. Positions further apart
stay apart, also when their whole units agree. The limit is the same beside a
wire of any length. The historical net builder is stricter there: it compares
the cross product of the wire segment and the offset of the point with 0.01,
which allows a sideways offset of 0.01 divided by the length of the segment.
The canonical import adds the objects that this leaves out, and joins a wire
that ends at a junction with the wire beside it by the same rule.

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

## Sheet Size And Border

`schematic.sheet` describes the sheet the schematic stands on. A native sheet
record stores a custom size in `CustomX` and `CustomY` with every sheet, but
that size counts only when the record sets `UseCustomSheet`. Such a sheet has
exactly the stored size, with the decimals of the fraction companions. Any
other sheet has the fixed size of the standard format whose number stands in
`SheetStyle`, and a record without that field names the first format. The
sizes count document units of a hundredth of an inch for a sheet that lies on
its long side; `WorkspaceOrientation` 1 stands the sheet upright and swaps
width and height.

| `SheetStyle` | `paperSize` | Size        | `SheetStyle` | `paperSize` | Size        |
| ------------ | ----------- | ----------- | ------------ | ----------- | ----------- |
| 0            | `A4`        | 1150 × 760  | 9            | `E`         | 4200 × 3200 |
| 1            | `A3`        | 1550 × 1110 | 10           | `Letter`    | 1100 × 850  |
| 2            | `A2`        | 2230 × 1570 | 11           | `Legal`     | 1400 × 850  |
| 3            | `A1`        | 3150 × 2230 | 12           | `Tabloid`   | 1700 × 1100 |
| 4            | `A0`        | 4460 × 3150 | 13           | `OrCAD A`   | 990 × 790   |
| 5            | `A`         | 950 × 750   | 14           | `OrCAD B`   | 1540 × 990  |
| 6            | `B`         | 1500 × 950  | 15           | `OrCAD C`   | 2060 × 1560 |
| 7            | `C`         | 2000 × 1500 | 16           | `OrCAD D`   | 3260 × 2060 |
| 8            | `D`         | 3200 × 2000 | 17           | `OrCAD E`   | 4280 × 3280 |

The canonical SchDoc import gives a sheet the size of its format or its custom
size, without regard to the letter case of the field names. `width` and
`sourceWidth` hold the width, `height` and `sourceHeight` the height, and
`paperSize` the name of the format or `Custom`; the canonical
`schematic_sheet` and the SVG drawing have the same size. The content of the
sheet therefore keeps the places the document states and is neither scaled nor
moved, and every ordinate that counts down from the upper edge counts from the
edge of the sheet.

The size is the size of the whole sheet, and the border lies inside it.
`marginWidth`, `xZones`, and `yZones` describe the border. A standard format
has its own border, whatever custom values the record stores: a margin of 20
units around 4 by 4 zones for `A4` and around 8 by 4 zones for `A3`, and a
margin of 30 units around 8 by 4 zones for `A2`. A custom sheet has the border
that its record stores in `CustomMarginWidth`, `CustomXZones`, and
`CustomYZones`, with a margin of 20 units and 4 by 4 zones in place of values
it leaves out. The zones turn with the sheet.

Size and border of `A4`, `A3`, and `A2` are measured on exported sheets. The
sizes of the other formats follow published descriptions of them. Their
border is not described, so the margin of 20 units and the 4 by 4 zones that
the import gives them are an assumption. That the custom size includes the
border is measured as well: title block texts keep the same distance from the
corner of a custom sheet as from the corner of a standard one, and a drawn
template ends exactly on the edge. The zone counts of a custom sheet and the
swap of its lengths when it stands upright follow published descriptions and
are not measured. `Custom` in the place of the format name in a drawn title
block is an assumption.

The size also decides what belongs to the sheet. Free lines that lie fully
beyond the edges of the sheet are left out of `schematic.lines`, and the
texts in the lower right corner of a sheet with a title block fill
`schematic.sheet.titleBlock`. The historical parser takes every sheet for a
custom one, and some custom sheets for the paper their template is named
after, so it reads the sheet record from a working copy of the document that
states the size of the sheet as the custom size. In a compound document the
rewritten record keeps its length. When it has no room for the size, or when
the parser does not read it back as written, the stored bytes are parsed: the
sheet still has its own size then, but lines and title block texts are chosen
by the size the parser assumes. `schematic.ownership.records[].fields` and
`schematic.nativeStreams` describe the sheet record of the document, not the
rewritten one.

A sheet whose `SheetStyle` is not in the table, a custom sheet without a
positive `CustomX` and `CustomY`, and a schematic without a sheet record keep
the sheet of the historical parser. That parser itself, which the extension
entry point exports, is unchanged and still estimates the size of every sheet
from the custom size and the content. The estimate can be larger or smaller
than the custom size; a sheet without a border and a title block, for example,
can shrink to its content. Sheet symbols, harness connectors, images,
ellipses, arcs, and rounded rectangles do not count as content there, so they
can reach beyond the drawn area of such a sheet and are cut off.

## Records And Fields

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

Each entry in `schematic.roundedRectangles` uses `radius` for the horizontal
corner radius and for both axes when they are equal. A different vertical
radius is stored in `radiusY`. The two fields `CornerXRadius` and
`CornerYRadius` in record 10 take precedence over a shared radius. A zero
on either axis gives square corners. A single radius describes circular
corners. SVG and the closed CircuitJSON outline use the same radii.

`schematic.qa.fieldCoverage` provides a parser-development coverage sidecar for
additive native fields that are not in the toolkit's current schematic field
catalog. It groups unrecognized field names by record type and stable record
keys without emitting top-level diagnostics. Known schematic fields are matched
case-insensitively, so uppercase native keys do not inflate the unrecognized
field counts. A fraction companion that was joined into its number is part of
that field and is not listed, and neither is the `UseCustomSheet` of a sheet
that the import gives its own size.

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

## Ownership

`schematic.ownership` is a read-only sidecar built from raw record
`OwnerIndex` and `IndexInSheet` values. It exposes stable record keys,
`childrenByParentKey`, `parentsByChildKey`, `recordsByIndexInSheet`, and a
nested `hierarchy` projection so consumers can inspect component, sheet-symbol,
and directive children without reimplementing owner-index lookup rules. The
entries of `recordsByRecordIndex` and `recordsByIndexInSheet` are the rows of
`records` themselves and no copies of them.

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

## Read Model Keys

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

## Component Names

A row of `schematic.components` takes its `designator` from the designator
record that the component owns, which has the record type 34. A parameter of
the component never names it, also when the parameter is called `Designator`
and whether or not the sheet shows it. The type of the record decides, so a
designator record that stores no field name names its component as well. In a
compound document the owner index leads from the record to the component as a
native object number. In any other schematic it is the designator record among
the texts that the historical owner lookup finds for the component.

- A designator record without a text leaves the `designator` empty. Where its
  text refers to a parameter, like `=Remark`, the component takes the name that
  its label shows on the sheet, and `U?` when the sheet shows none.
- A component without a designator record keeps the name that the historical
  parser gives it: a text of the component that is called `Designator`, a label
  beside it, or `U?`.
- All parts of a multi-part component carry the same `designator`. The letter
  of the part that the record names, as in `U1A`, stands only in the designator
  row of `schematic.texts`, which is the label on the sheet.

Everything that names a component follows this designator: the
`componentDesignator` of the pins in `schematic.nets`, the `autoName` and the
`aliasCandidates` of a net without a name, the rows of the parts list `bom`
and their order, and the names and ids of the canonical components and ports.
The historical `AltiumParser` of the extension entry point is unchanged: it
takes the first text of a component that is called `Designator`, so a
parameter of that name hides the designator of the component.

## Code Symbols, Parameters, And Render Diagnostics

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
model. It delegates SVG generation to the native renderer, apart
from pin labels, signal harnesses, sheet entries, and the border zones of a
sheet of known size, which it draws itself.

`schematic.renderDiagnostics` is an optional structured sidecar for rendering
fallback decisions. Font-family fallbacks are emitted with code
`schematic.font.family-fallback`, the raw source family, resolved deterministic
family, and matching top-level warning diagnostic.

## Nets

The normalized schematic net model is single-sheet. `schematic.nets` is built
from the wires, labels, ports, pins, junctions, bus entries, and sheet entries
present in the parsed `.SchDoc`. Nets with explicit labels keep those labels as
their canonical `name`; unnamed nets keep their stable `UnknownNetN` name and
may add `autoName`, `autoNameSource`, and `aliasCandidates` from connected
component pins for display/search use. Project-level hierarchy, repeated
channels, variants, and cross-sheet compilation metadata are preserved through
the `.PrjPcb` parser, but this schema does not currently emit a compiled
multi-sheet design netlist.

Every net label of the sheet has a row in `schematic.texts`, and a net lists
the same rows in `labels`. This holds for a net label to the left of a port
with the same name as well, which the historical parser leaves out: the native
editor draws both names, and the label names the net of its wire. A row that
was missing is built from the record of the label and stands behind the rows
of the historical parser, so a net that has a name keeps it and gets the usual
warning when the label gives it another one. `summary.textCount` counts the
row, and `schematic.connectivityQa` reports a label that reaches no net, such
as the name of a bus. Hidden labels and labels without a text have no row.

Every placed part shows the part and the display mode of its symbol that its
record names in `CurrentPartId` and `DisplayMode`. Its objects state theirs in
`OwnerPartId` and `OwnerPartDisplayMode`. A field that a record leaves out is
0, and a `DisplayMode` that names none of the `DisplayModeCount` modes of the
symbol stands for the first one. An object of the part 0 is common to all
parts, and one under a negative part id belongs to the placed part as a whole.
Where the historical parser shows another part or display mode, the rows of
the placed part are built again from its records, in place of the rows it had:
the lines, shapes, texts, and pins of its body. Its pins join the nets by the
rules below, and the letter of its designator names the shown part.

Every pin that a part shows has a row in `schematic.pins`. The historical
parser leaves out a pin whose flags it does not know, a pin without a length,
and all pins of some symbols without pin names. Their rows are built from the
records of the pins and stand behind the others, and they join the nets by the
rules below. A net of wires that gains such a pin keeps its name or its number,
and one without a name can take its `autoName` and more `aliasCandidates` from
the pin. A pin without a length connects at its own place. A hidden pin has no
row and is on no net, unless its part shows its hidden pins.

The two pin labels may have separate styles. Bit 0x10 of
`PinName_PositionConglomerate` and `PinDesignator_PositionConglomerate`
enables the custom font and colour of the respective label. A pin row can
then carry `nameFontId`, `nameColor`, `designatorFontId` and `designatorColor`.
The identifiers refer to `schematic.sheet.fonts`. A missing or unknown font
falls back to the first font of the sheet.

Objects are connected by their place. The canonical SchDoc import puts an
object on the net of the wire that runs through one of its connection points,
and puts objects on one net whose connection points lie on one another, with
or without a wire. The connection points are the electrical end of a pin, the
place of a power port, off-sheet connector, net label, or sheet entry, and
either end of a port. The rule looks at the place and not at the kinds that
meet there, so a power port on a pin end, two pin ends of different parts, and
a port on a sheet entry are connected alike. Two points are one place when
they differ by at most 0.16 document units on each axis, which is 0.04 mm, and
a wire runs through a place when some point of the wire is that close to it.
Objects that are further from one another or from a wire stay apart.

- A net without a wire takes at least two such objects, and one of them must be
  something other than a net label. A net label names the net of the object it
  lies on.
- A junction joins the wires at its place. Wires that cross at a junction are
  one net, and the objects at the crossing belong to it. Wires that cross
  without a junction stay different nets, and nothing is added where they
  cross.
- A wire that an object touches, within 0.01 units, decides over another wire
  or a bus close by. Only a junction takes in both wires. An object that touches
  no wire and has wires of several nets close by joins none of them, and nothing
  is added where objects on the wires of different nets are that close to one
  another.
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

`schematic.connectivityQa` reports read-only connectivity findings, including
implicit generated net names, dangling labels, orphan ports, unconnected pins,
ambiguous junctions, and un-junctioned tee contacts where one wire endpoint
touches another wire interior without an authored junction. Harness-specific
findings flag sheet entries whose local harness type cannot be resolved,
harness entries without linked signal-harness geometry, and connector type-label
mismatches. Pin interpretation findings flag hidden name/number labels,
endpoint symbol markers, and power-like pin names whose recovered electrical
type is not a power pin. In the canonical SchDoc import a label is hidden where
the record of the pin hides it, and the findings follow the nets with their
contacts: a pin, port, or label that a net lists is not reported as unconnected,
orphan, or dangling, whether a wire or a contact put it there.
The finding for the generated name of a net without wires has a `segmentCount`
of 0.

## Images And Canonical Graphics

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
described under the owner-linked read models above. A sheet symbol is no
component and adds no `source_component`. Each of its entries is a
`source_port` without a component and a `schematic_port` that names the symbol
by `schematic_sheet_symbol_id`, like in the KiCad projection. Parts lists and
pin counts therefore hold parts only. Embedded image bytes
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

The `source_port` of a pin states its number: a plain number as `pin_number`, any
other one, such as `A1` or `01`, as the only entry of `port_hints`. A pin without
a number has neither field, and its name never stands in for the number.

The `schematic_port` of a pin stands at the body of its symbol, where the native
record stores the pin. `pin_length` is the length of the drawn line, so the
outer end, where a wire connects, lies that far from `center` in the direction
of `facing_direction`. This toolkit adds the field to the common element: the
standard `distance_from_component_edge` describes a port that stands on the
outer end, so it is not set. A pin without a line and a sheet entry, which
stands on the edge of its symbol, state no `pin_length`.

Native part records store no size, so the `size` of a `schematic_component` is
`0` by `0`, and its `center` is the origin of the symbol, which can lie beside
the drawing. The area a part covers on the sheet follows from the rows that name
it in `schematic_component_id`: its lines, shapes, and texts, and its pins with
their length.

`symbol_name` of a `schematic_component` is the entry of the library that its symbol
comes from, as `LibReference` states it in the part record. A part whose record
names none has no `symbol_name`.

## Canonical Ids

Every id in the canonical model of a `.SchDoc` names one element of its type,
and every reference between the elements names exactly one element. An id
starts with the scope of its document, which the examples here leave out, and
follows from the records of the source:

- A drawn primitive or text of the sheet is named by its drawing order, such
  as `schematic_line_12`. `IndexInSheet` counts within the owner of a record
  and starts again in every part, so an owned record is named together with
  its native owner index, such as `schematic_line_owner_40_12`. A row that
  carries a unique id of its own, like a sheet symbol, is named by that id
  instead.
- An owned record that stores `-1` takes no part in the drawing order. It goes
  by its parameter name, such as `schematic_text_owner_40_designator`, and
  without one by its record type, such as `schematic_text_owner_3_record_32`
  for the name of a sheet symbol.
- Every placed part is a `schematic_component` of its own, named after its
  designator. Parts that share a designator are told apart by the unique id
  of their record, such as `schematic_component_u1_abcdefgh`, and the first
  one keeps the plain id. Each carries its own rotation, and its own
  `show_label: false` where its designator is hidden.
- The parts of one multi-part component share their `source_component`. They
  carry the same annotated designator, come from the same library component
  with the same number of parts, and each shows another part of it. A part
  that the component shows already belongs to the next component with that
  designator. Parts whose designator still holds a `?` stay on their own.
  `source_component` takes its value and metadata from the first part.
- The `source_component_id` of a pin names the component of the part that owns
  the pin, whether or not the pin is on a net and also where several parts
  share the designator. The owner index of the pin is read as a native object
  number. Only parts own pins, so a pin that addresses another object shows
  that the owner indexes of the document have another meaning. Such a
  document, and records recovered from text, use the historical owner lookup.
  An owner index that addresses nothing does not count against the others. A
  pin whose part is not known stays on the sheet with its `schematic_port` and
  names no component, and none is created for it.
- The `schematic_component_id` of the `schematic_port` of a pin names the part
  that draws the pin. The parts of a multi-part component share their
  `source_component`, so only this field tells which of them shows the pin.
- Conductors that share a name are one `source_net`, and a wire with several
  names joins the conductors of all of them. Wired grounds of different names
  are one net this way, and so are the two sides of a wire that carries two
  net labels. The net is named like one wire with all the objects: by a power
  port before an off-sheet connector and before a net label, and among equal
  ones by a wire on which the names meet. `schematic.nets` keeps the
  conductors apart, each under its own name. Names that differ only in
  characters an id does not keep, such as `+5V` and `-5V`, are separate nets.
- `source_trace.connected_source_net_ids` names the net that runs through the
  wire segment. A wire outside every net, such as one drawn inside a part,
  names none.
- Where elements of one type still ask for the same id, the first one keeps it
  and the later ones take an ordinal, such as `source_net_5v_2`.

Importing the same source again yields the same ids. They are no lasting
identity across edits of the source, because native owner indexes and drawing
orders move when records are added or removed.

## Previews And Opaque Records

When a schematic OLE container exposes preview metadata, `schematic.thumbnails`
contains PNG thumbnail sidecars with `kind`, dimensions, `sourceStream`,
`pixelFormat`, `mimeType`, and `dataBase64` fields.

When a native framed schematic stream contains non-property frames,
`schematic.opaqueRecords` preserves compact metadata for those unmodelled
payloads. Each row carries source stream context, frame type, record index, byte
length, and base64 payload data for downstream read-only diagnostics.
