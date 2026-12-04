---
id: L002
title: ExtrudeGeometry UV Normalization and Organic Sculpted Rock Shading
date: 2026-12-04
domain: universal
tags: [universal, geometry, textures, terrain]
severity: medium
framework_version: three 0.187.0
verified_by: [verify-webgpu.mjs, art-director-critic]
promoted_to: [assets/kernel/geometry-utils.js, references/webgpu-defects-and-anti-slop.md]
---

## Symptoms
1. Painted `CanvasTexture` lettering/decals on `THREE.ExtrudeGeometry` zoom into a blurry corner because Three.js writes raw world-unit UVs instead of `[0, 1]`.
2. Mixing strong Worley `d2 - d1` cell edges into natural alpine granite diffuse albedo makes cliffs look like polygonal cobblestone pavers.
3. Displaced `BoxGeometry` cliff overhangs read as artificial concrete steps in close-up macro shots.

## Root Cause & Verified Fix
1. Always call `normalizeExtrudeUVs(geo)` from `src/kernel/geometry-utils.js` immediately after `center()` on every `ExtrudeGeometry` carrying a `[0, 1]` decal or texture.
2. Reserve Worley `d2 - d1` edge webs for man-made fractures (cracked asphalt, masonry mortar, dried mud). Build natural rock and cliff overhangs with `createFracturedRockGeometry()` (layered strata + planar geological shear facets).
