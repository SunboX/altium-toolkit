# Altium Toolkit 1.4.111

- Board drawings show texts in stroke fonts with the strokes of Altium Designer: its letters, its
  height, and the pen of the file. Before, a system font wrote them about a quarter too small, and all
  of them equally bold.
- The fonts Default and Sans Serif are known. Texts with other letters, such as umlauts, stay in a
  system font, now in the right size.
- Text frames on the silkscreen hold these texts at their nine points and break lines that are too
  wide, as the 3D scene does since 1.4.110.
- Such a text is one `<path class="pcb-text pcb-text--stroke">` now, whose `<title>` holds the
  characters. Its color is the attribute `stroke`.
- Texts in Sans Serif that end with `i`, `j`, `v`, `x`, `z`, `Y`, or `_` are as wide in 3D scenes as in
  Altium Designer.
