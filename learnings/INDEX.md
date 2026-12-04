# WebGPU Cinema — Self-Compounding Learnings Registry

Stage 1 loads **this index first** (never bulk-read every entry) and opens only:
1. All entries tagged `universal` (Three.js r187 WebGPU/TSL engine & runtime invariants), plus
2. Entries whose `tags` match the active scenario's domain (`foliage`, `wind`, `water`, `volumetrics`, `atmosphere`, `camera`, `geometry`, `textures`, `urban`, `interior`, `audio`, `mastering`).

## Active Index

| ID | File | Tags | Severity | Promoted To | Summary |
|---|---|---|---|---|---|
| `L001` | [001-tsl-instanced-wind-fn-scope-and-terrain-winding.md](001-tsl-instanced-wind-fn-scope-and-terrain-winding.md) | `universal`, `tsl`, `instanced-mesh`, `terrain` | critical | `tsl-wind.js`, `geometry-utils.js`, `webgpu-defects-and-anti-slop.md` (#12–14) | Wrap `.toVar()/.assign()` in `Fn()`; never read `positionWorld` in `InstancedMesh` `positionNode`; verify upward terrain winding |
| `L002` | [002-extrude-uv-normalization-and-rock-shading.md](002-extrude-uv-normalization-and-rock-shading.md) | `universal`, `geometry`, `textures`, `terrain` | medium | `geometry-utils.js`, `webgpu-defects-and-anti-slop.md` (#15) | Normalize `ExtrudeGeometry` world-unit UVs into `[0,1]`; avoid Worley cobblestone webs on rock albedo and `BoxGeometry` cliff slabs |
| `L003` | [003-botanical-foliage-height-fog-and-valley-proportions.md](003-botanical-foliage-height-fog-and-valley-proportions.md) | `foliage`, `atmosphere`, `nature`, `tsl` | high | `proc-textures.js`, `tsl-atmosphere.js`, `webgpu-defects-and-anti-slop.md` (#16) | Mipmap-safe alpha-cutout branch sprays (`alphaTest: 0.32`), native `scene.fogNode` two-layer height fog (`select()`), asymmetric sightlines |
| `L004` | [004-cryengine-root-locked-wind-and-spherical-camera.md](004-cryengine-root-locked-wind-and-spherical-camera.md) | `wind`, `foliage`, `camera`, `nature` | high | `tsl-wind.js`, `geometry-utils.js`, `globals.js` | 4-channel `aBend` root-locked 3-tier CryEngine wind shiver + spherical `[yaw, pitch, roll]` spring for 180-degree turns |
| `L005` | [005-raymarched-volumetric-fire-and-flow-mapped-water.md](005-raymarched-volumetric-fire-and-flow-mapped-water.md) | `volumetrics`, `water`, `audio`, `universal` | high | `tsl-volumetrics.js`, `tsl-water.js`, `audio-engine.js`, `webgpu-defects-and-anti-slop.md` (#17) | 48-step jittered raymarched fire box + dual-phase flow-mapped `MeshBasicNodeMaterial` water immune to fill-light GGX spotlight blobs |

## Append, Deduplication & Promotion Rules

1. **Verified-Defect Gate (No Speculative Entries):** Append only defects confirmed **fixed and verified clean** by both `verify-webgpu.mjs` and the Stage 3 Art Director critic (for visual, shader, or physics defects) or Stage 4 post-mux verification stills (for mastering/encoding defects).
2. **Deduplicate In Place:** Before creating a new file `NNN-<slug>.md`, check this index. If an existing entry covers the same root cause, update that entry and its `verified_in` list in place rather than adding a duplicate.
3. **Promotion Threshold:** When a defect recurs across **2+ separate scenes** (or is a universal Three.js WebGPU/TSL trap), promote the fix into a reusable `assets/kernel/` helper or `references/webgpu-defects-and-anti-slop.md`, record the target in the `Promoted To` column, and keep the learning entry concise.
4. **Sandboxed / Read-Only Fallback:** Write directly to `<skill-dir>/learnings/` when writable. If the global skill directory is read-only or outside workspace write permissions, stage the structured entry under `<scene-workspace>/docs/solutions/webgpu-cinema/NNN-<slug>.md` and include a concise handoff note telling the user where the staged learning can be promoted.
