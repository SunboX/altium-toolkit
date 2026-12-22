// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

export * from 'circuitjson-toolkit/extensions'

export { AltiumExtensionResolver } from './convergence/AltiumExtensionResolver.mjs'
export { AltiumLibraryBatchExporter } from './convergence/AltiumLibraryBatchExporter.mjs'
export { AltiumPcbLibExporter } from './convergence/AltiumPcbLibExporter.mjs'
export { AltiumPcbModelFiles } from './convergence/AltiumPcbModelFiles.mjs'
export { AltiumSchLibExporter } from './convergence/AltiumSchLibExporter.mjs'
export { PcbInteractionIndex } from './convergence/PcbInteractionIndex.mjs'
export { PcbScene3dBuilder } from './convergence/PcbScene3dBuilder.mjs'
export { PcbScene3dModelRegistry } from './convergence/PcbScene3dModelRegistry.mjs'
export { PcbScene3dScenePreparator } from './convergence/PcbScene3dScenePreparator.mjs'
export { PcbSvgRenderer } from './convergence/PcbSvgRenderer.mjs'
export { SchematicSvgRenderer } from './convergence/SchematicSvgRenderer.mjs'
export { SelectedPartAltiumExportAdapter } from './convergence/SelectedPartAltiumExportAdapter.mjs'
export * from './legacy-parser.mjs'
export * from './legacy-netlist-query.mjs'
export * from './legacy-renderers.mjs'
export {
    AltiumScene3dAuthoredBodyAnchorAdapter,
    PcbScene3dPackages,
    PcbScene3dSummaryRenderer,
    PcbScene3dTextBoxLayoutResolver
} from './legacy-scene3d.mjs'
