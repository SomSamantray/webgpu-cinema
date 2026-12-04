---
id: L001
title: TSL Fn Scope, InstancedMesh positionWorld Explosion, and Inverted -Z Terrain Winding
date: 2026-12-04
domain: universal
tags: [universal, tsl, instanced-mesh, terrain]
severity: critical
framework_version: three 0.187.0
verified_by: [verify-webgpu.mjs, art-director-critic]
promoted_to: [assets/kernel/tsl-wind.js, assets/kernel/geometry-utils.js, references/webgpu-defects-and-anti-slop.md]
---

## Symptoms
1. Calling `.toVar()`, `.assign()`, or `.addAssign()` at module level throws `TSL error: No stack defined for assign operation`.
2. Reading `positionWorld` inside `mat.positionNode` on an `InstancedMesh` explodes displaced vertices into giant streaks across the viewport.
3. Custom terrain grids stepping row `iz + 1` toward `-Z` with `(a, c, b, b, c, d)` winding render upside-down and invisible from above.

## Root Cause & Verified Fix
1. Always wrap any TSL graph using `.toVar()`, `.assign()`, or `.addAssign()` inside `Fn(() => { ... })()`.
2. Inside `InstancedMesh` `positionNode`, read ONLY `positionLocal` (and `normalLocal`), passing per-instance world variation via `InstancedBufferAttribute('aWindPhase', 1)`. Use `applyRootLockedWind()` in `src/kernel/tsl-wind.js`.
3. Always pass custom terrain `BufferGeometry` through `assertTerrainUpwardWinding(geo)` in `src/kernel/geometry-utils.js` (or verify `(a, b, c, b, d, c)` when `z` decreases along row index).
