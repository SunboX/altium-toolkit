# Altium Toolkit 1.4.108

- Rectangles of exported symbols keep their round corners. `AltiumSchLibExporter` takes a
  `cornerRadius` and writes the round rectangle of Altium Designer, with its line, its fill, and the
  radius down to the smallest part of a step. Before, the radius was ignored.
- A radius that is too large ends at the middle of the shorter side.
- Rectangles without a `cornerRadius` are written as before.
