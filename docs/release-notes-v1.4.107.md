# Altium Toolkit 1.4.107

- Components sharing a reference get distinct keys in the prepared 3D scene.
  Embedded models and file-defined bodies retain their owning component.
- AltiumExtensionResolver.componentKeys(document) supplies matching keys in
  board order to clients that share selection between a drawing and a 3D view.
  The visible reference stays unchanged.
