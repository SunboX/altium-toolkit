# Altium Toolkit 1.4.110

- Texts in stroke fonts stand in 3D scenes where Altium Designer draws them: the middle of the first
  stroke and the feet of the letters lie on the place of the text. Before, texts on the silkscreen
  stood about 0.3 heights too far to the right and 0.1 heights too high.
- They are as wide as in Altium Designer, also when the file states no width or an old one. The
  widths of the font Sans Serif are known as well.
- Text frames on the silkscreen hold stroke texts at their nine points, one pen width away from the
  edges, and break lines that are too wide. Every line is a row of its own in the scene.
- Text records of 232 bytes state whether a text is a text frame.
