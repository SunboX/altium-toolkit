# Altium Toolkit 1.4.112

- 3D scenes state what a board draws on its solder mask layers. Tracks, arcs, fills, and regions
  there are openings of the mask, and `scene.detail.maskOpenings` holds them, those of parts
  included.
- pcb-scene3d-viewer 2.2.32 shows the copper in these places bare, in the 3D view and in exported
  assemblies.
- Keepouts, cutouts, and texts on these layers are left out. Boards without such drawings have
  the same scenes as before.
