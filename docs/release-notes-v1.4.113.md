# Altium Toolkit 1.4.113

- 3D scenes state the texts on the solder mask layers in `scene.detail.maskTexts`, with the
  fields of copper texts. Their letters open the mask, and inverted texts open the area around
  their letters.
- pcb-scene3d-viewer 2.2.33 shows the copper in these places bare, in the 3D view and in exported
  assemblies.
- Boards without such a text have the same scene as before.
