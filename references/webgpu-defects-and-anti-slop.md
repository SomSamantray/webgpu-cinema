# WebGPU / TSL Defect Catalog & Adversarial Critique Gate

## Table of Contents

1. [Seventeen Empirically Proven Three.js WebGPU / TSL Failure Modes](#1-seventeen-empirically-proven-threejs-webgpu--tsl-failure-modes)
2. [Automated Quantitative Preflight Gates (Hard Errors vs. Critic Warnings)](#2-automated-quantitative-preflight-gates-hard-errors-vs-critic-warnings)
3. [Adversarial Art Director Visual-Critic Subagent Protocol](#3-adversarial-art-director-visual-critic-subagent-protocol)
4. [Defect Log, Shot Regression Lock & 2-Pass Technique-Pivot Protocol](#4-defect-log-shot-regression-lock--2-pass-technique-pivot-protocol)

---

## 1. Seventeen Empirically Proven Three.js WebGPU / TSL Failure Modes

Every one of these 17 defects occurred in real Three.js r187 WebGPU productions (the original 11 plus 6 V1–V3 discoveries from `alpine-dusk-trail/docs/solutions/`) and silently corrupted visuals or crashed the GPU validation layer. Check every scene against all 17 before first render.

### 1. Frozen Shared Uniforms (Missing `renderGroup`)
- **Symptom:** Animated water, flickering lights, fog uniforms, or post-processing grain/fade freeze permanently at frame 0 on static meshes or post passes in Three.js r187 WebGPU.
- **Root Cause:** Plain `uniform(v)` binds to an object/material group that static meshes and post-processing passes upload once.
- **Fix:** Always allocate shared animated uniforms via `g(v) = uniform(v).setGroup(renderGroup)` (`assets/kernel/globals.js`).

### 2. Planar `reflector()` Synchronization Crash (`TextureBinding|RenderAttachment`)
- **Symptom:** WebGPU throws validation error `Texture used with TextureBinding and RenderAttachment in the same synchronization scope` and black-screens the reflection pass.
- **Root Cause:** The reflector's virtual camera renders the reflective surface itself or overlapping translucent FX reading viewport textures.
- **Fix:** Place reflective meshes and overlapping translucent FX on `LAYER.NO_REFLECT = 1`, keep the main camera enabled on both layers, and disable `LAYER.NO_REFLECT` on the reflector's virtual camera via `isolateReflector(reflectorNode, camera)`.

### 3. `DataTexture` vs `CanvasTexture` Filtering & `flipY` Mismatch
- **Symptom:** Procedural normal/roughness maps look blocky up close, or normal highlights appear vertically inverted relative to albedo cracks.
- **Root Cause:** `DataTexture` defaults to `NearestFilter`, `generateMipmaps = false`, and `flipY = false`, while `CanvasTexture` defaults to `LinearFilter` and `flipY = true`.
- **Fix:** Always construct procedural `DataTexture` maps via `makeDataTex()` (`LinearFilter`, `LinearMipmapLinearFilter`, `generateMipmaps = true`, `anisotropy = 8`, explicit `flipY` parity).

### 4. Stretched World-Space / Tiled Normals (`mat.normalMap` vs `mat.normalNode`)
- **Symptom:** Normal maps on long streets, walls, or terrain stretch 10x–20x along one axis even though albedo tiles cleanly.
- **Root Cause:** Assigning `mat.normalMap = normTex` samples unscaled mesh `uv()` instead of world-space TSL UVs.
- **Fix:** Use `createWorldTiledNormalNode()` (`assets/kernel/proc-textures.js`) to assign `mat.normalNode = normalMap(texture(normTex, tileUV), vec2(scale))` and flatten normal scale toward `0.02` inside puddles.

### 5. Single-Texel `NaN` Explosions in HDR Bloom
- **Symptom:** Sudden black squares or blinding white screen-filling bloom blowups on a single frame or grazing camera angle.
- **Root Cause:** WGSL `pow(negativeOrZero, exp)` or `normalize(vec3(0.0))` returns `NaN`, which propagates across the entire `BloomNode` mip pyramid.
- **Fix:** Guard every shader power and normalization: `pow(max(x, float(1e-4)), exp)` and `delta.div(max(length(delta), float(1e-4)))`.

### 6. Inverted Frenet Tube Winding
- **Symptom:** Curved pipes, hoses, cables, or 3D water arcs look hollow or lit from inside-out.
- **Root Cause:** Three.js `computeFrenetFrames()` defines `B = T x N`; `+Math.cos(theta) * N + Math.sin(theta) * B` winds triangles inward.
- **Fix:** Use `buildOutwardTubeGeometry()` (`assets/kernel/geometry-utils.js`), which negates cosine (`c = -Math.cos(theta)`).

### 7. Frustum-Culled Dynamic `InstancedMesh` & Zero-Scale Singular Matrices
- **Symptom:** Ballistic sparks, droplets, or debris vanish intermittently as the camera rotates or emit `NaN` flashes on respawn.
- **Root Cause:** Three.js frustum-culls an `InstancedMesh` using only the base geometry's local bounding sphere; scaling an instance to `0.0` creates a singular normal matrix.
- **Fix:** Set `instancedMesh.frustumCulled = false` on dynamic emitters and clamp inactive scales `>= 0.0001` (or park hidden instances below ground at unit scale).

### 8. Startup GC Stalls from Noise Tables Inside Pixel Loops
- **Symptom:** Scene takes 20–60+ seconds to boot or trips the 8000ms startup latency gate.
- **Root Cause:** Allocating hash/noise tables inside `for (y) for (x)` of a `1024x1024` texture loop triggers multi-gigabyte GC churn.
- **Fix:** Hoist all lattices and feature points outside pixel loops using `createValueLattice2D()` and `createWorleyField2D()` (`assets/kernel/proc-textures.js`). Target `< 2.5s` boot.

### 9. Fogged-Out Sky Domes & Black Horizon Walls
- **Symptom:** A twilight, golden-hour, or sunlit sky turns into a solid dark rectangle or flat fog wall.
- **Root Cause:** Sky domes placed at `r = 200m–800m` inherit scene fog unless opted out.
- **Fix:** Set `fog: false` on sky domes (`createRayleighMieSkyDome()`), distant clouds, stars, and mist ribbons.

### 10. Unsealed Water Horizons & Phantom Rear-Face Reflections
- **Symptom:** Reflective water pools show inverted ghosts of foreground facades or floating bottoms.
- **Root Cause:** The reflector virtual camera looks upward underneath unsealed pool edges or floating meshes.
- **Fix:** Seal every water perimeter with solid retaining curbs/embankments, extend structures below `y = 0`, and inspect off-axis macros.

### 11. Specular GGX Fireflies, Ghost Anamorphic Streaks & Post-Process Ringing
- **Symptom:** Crawling 1px white sparkle dots on wet metal/pipes, discrete ghost copies on anamorphic streaks, dark halos around HDR highlights, or noisy shadow speckle.
- **Root Cause:** Near-zero roughness + steep normals concentrate GGX peaks into sub-pixel spikes; sparse anamorphic taps ghost; `SharpenNode` without `denoise = true` rings; pre-OETF linear dithering amplifies 12.92x in dark shadows.
- **Fix:** Keep wet dielectric roughness `>= 0.22`, use continuous ~2px anamorphic taps, pass `denoise = true` to `sharpen()`, and apply triangular IGN dithering **after** `renderOutput()` (built into `assets/kernel/pipeline.js`).

### 12. Calling `.toVar()` / `.assign()` Outside `Fn()` Scope *(V1–V3)*
- **Symptom:** Runtime crash `TSL error: No stack defined for assign operation` during scene bootstrap.
- **Root Cause:** Three.js r187 TSL mutable variables (`.toVar()`, `.assign()`, `.addAssign()`) require an active `Fn()` builder stack.
- **Fix:** Always wrap any TSL graph using `.toVar()`, `.assign()`, or `.addAssign()` inside `Fn(() => { ... })()`.

### 13. Reading `positionWorld` Inside `InstancedMesh` `positionNode` *(V1–V3)*
- **Symptom:** Instanced trees, grass, or wildflowers explode into massive geometric streaks across the viewport.
- **Root Cause:** Reading `positionWorld` inside a vertex `positionNode` on an `InstancedMesh` creates a circular transform dependency with instance matrices in r187 WebGPU.
- **Fix:** Read ONLY `positionLocal` (and `normalLocal`) inside `InstancedMesh` `positionNode`, passing per-instance world phase via an `InstancedBufferAttribute('aWindPhase', 1)`. Use `applyRootLockedWind()` (`assets/kernel/tsl-wind.js`).

### 14. Inverted `-Z` Terrain Grid Winding *(V1–V3)*
- **Symptom:** Custom procedural `BufferGeometry` terrain renders completely invisible from above under default front-face culling.
- **Root Cause:** When row `iz + 1` steps toward `-Z` (`z = lerp(zMax, zMin, vz)`), indexing triangles as `(a, c, b, b, c, d)` points normals downward (`-Y`).
- **Fix:** Always run `assertTerrainUpwardWinding(geo)` (`assets/kernel/geometry-utils.js`) on every procedural terrain mesh (or index as `(a, b, c, b, d, c)`).

### 15. Unnormalized `ExtrudeGeometry` World-Unit UVs *(V1–V3)*
- **Symptom:** Painted `CanvasTexture` lettering, decals, or posters on `THREE.ExtrudeGeometry` zoom into a blurry corner pixel.
- **Root Cause:** `THREE.ExtrudeGeometry` writes raw world-unit coordinates into the `uv` attribute rather than `[0, 1]`.
- **Fix:** Call `normalizeExtrudeUVs(geo)` (`assets/kernel/geometry-utils.js`) immediately after centering every extruded decal/sign mesh.

### 16. Non-Existent `.select()` Method on TSL Nodes *(V1–V3)*
- **Symptom:** Runtime `TypeError` or invalid WGSL when writing `cond.select(a, b)` inside custom TSL fog or raymarching graphs.
- **Root Cause:** Modern Three.js r187 TSL uses the standalone functional helper `select(cond, a, b)` imported from `three/tsl`.
- **Fix:** Always import and call `select(cond, a, b)` from `three/tsl` (used in `tsl-atmosphere.js` and `tsl-volumetrics.js`).

### 17. GGX Circular Specular Spotlight Blobs on Large Outdoor Water *(V1–V3)*
- **Symptom:** A large alpine lake, river, or calm bay displays a giant artificial circular spotlight halo on the water surface whenever a secondary directional fill light aligns with the camera look angle.
- **Root Cause:** `MeshStandardNodeMaterial` evaluates full PBR GGX specular lobes for every directional fill/rim light in the scene, turning non-physical fill lights into glowing discs on low-roughness water.
- **Fix:** Build large outdoor water on `createFlowMappedWaterMaterial()` (`assets/kernel/tsl-water.js`, `MeshBasicNodeMaterial({ fog: true })`) with analytical Schlick Fresnel, depth absorption, and strictly capped sun-crest glitter (`maxSpec <= 0.32`).

### Note: Headless WebGPU Swapchain Presentation Lag
- **Symptom:** Rapid sequential `renderAt(t)` calls followed immediately by `page.screenshot()` capture the previous timestamp's frame.
- **Fix:** Await `renderer.backend.device.queue.onSubmittedWorkDone()` plus one `requestAnimationFrame` inside `renderAt()` (`assets/kernel/sim-clock.js` handles this automatically).

---

## 2. Automated Quantitative Preflight Gates (Hard Errors vs. Critic Warnings)

`scripts/verify-webgpu.mjs` strictly separates **deterministic hard-blocking errors** (`ok: false`) from **non-blocking structured perceptual warnings** (`warnings[]`, adjudicated semantically by the Stage 3 Art Director critic so dark-night, neon, and interior scenes are never false-blocked):

### Hard-Blocking Errors (Must Pass Before Critique & Mastering)
1. **Zero Runtime Errors:** Any `pageerror`, `console.error`, WebGPU validation error, or non-WebGPU fallback.
2. **Zero External Runtime Requests:** Any fetch outside `http://127.0.0.1`, `data:`, or `blob:`.
3. **Startup Boot Latency Ceiling:** Fails if live readiness exceeds `8000ms` (`--max-boot-ms`), catching unhoisted noise tables.
4. **Luminance & `NaN`/Firefly Guard:** Fails on dead-black frames (`meanLuma < 0.015` or `p95Luma < 0.05`), full-frame blowout (`clippedWhiteRatio > 0.35`), or isolated 1px `NaN`/firefly bursts (`fireflyRatio > 0.0002`).
5. **Mandatory Locked-Camera Slow-Motion Window:** At least one `manifest.slowMoWindows` entry must set both `overridePos` and `overrideTarget`, and every slow-motion window must show real inter-frame motion (`avgDelta >= 0.0005`) so camera travel cannot mask frozen shaders.
6. **360-Degree Camera-Turn Coverage:** Samples real `cameraYawDeg` across the timeline; whenever the camera turns `> 90°`, requires audited beats/macros to cover broad panoramic angles (preventing bald back-of-trail or rear-wall defects).
7. **Deterministic Seek Parity:** Non-monotonic `renderAt()` jumps must trigger `resetCount` increment and match sequential rendering (`seekParityDelta <= 0.015`).
8. **Audio Integrity, Non-Silence & True Peak:** Valid 48 kHz stereo PCM16 WAV with integrated `RMS >= -55 dBFS` (catches dead/muted tracks) and `ebur128` true peak `< -1.0 dBTP`.

### Non-Blocking Structured Perceptual Warnings (`audit-report.json` -> `warnings[]`)
- `NON_SKY_SPECULAR_BLOB`: Flags localized bright tile clusters (`meanLuma > 0.86`) below the top 35% sky band over a darker lower frame (`lowerMedianLuma < 0.45`). Critic verifies whether the cluster is an intentional hero light/fire/neon reflection vs. an unintended circular water spotlight blob.
- `FLAT_LOW_GRADIENT_SURFACE`: Flags frames where `> 48%` of lower-frame midtone tiles have near-zero Sobel gradient energy (`meanGrad < 0.0075`). Critic verifies whether the region is intentional calm water/wall vs. bald untextured geometry.

---

## 3. Adversarial Art Director Visual-Critic Subagent Protocol

Passing `verify-webgpu.mjs` is necessary — never sufficient. Stage 3 MUST dispatch a **fresh, skeptical Art Director subagent** (never the authoring context) to prevent author blind spots:

### Dispatch Inputs
- **Batch size:** Pass all audit PNGs (`beat-*.png`, `macro-*.png`, `slowmo-*.png`, `refdiff-*.png`). If a complex scene generates `> 12` PNGs, dispatch in prioritized batches (`<= 12` images per turn: hero beats + refdiffs first, then off-axis macros + slow-mo strips) so multimodal inspection stays razor-sharp.
- **Zero author rationalizations:** Do NOT explain "why the shader had to be simplified" or prime the critic to be lenient.
- **Objective pass ledger:** Provide ONLY the locked clean shot list, any open `[D#]` defect IDs with attempt counts, `audit-report.json`'s `warnings[]`, and `refs/design-notes.md` (when `referenceMode === "quantitative-design-notes"`).

### Blocking-vs-Advisory Critique Rubric

| Category | Blocking Veto (Must Fix Before Mastering) | Advisory Note (Non-Blocking) | Root 3D / Shader Fix |
|---|---|---|---|
| **Silhouette & 3D Depth** | Cone trees, box cliffs/props, flat cards off-axis, bald rear vistas | Minor micro-bevel softness on far background props | Use `createFracturedRockGeometry`, arched multi-plane botanical cards (`alphaTest: 0.32`), multi-part geometry |
| **Fluids, Fire & Particles** | Cone/sprite fire shells, flat 2D streams, floating dot sparks, stacked smoke circles | Minor distant mist softness | Use `createRaymarchedFireMaterial` (48-step volumetric box), `buildOutwardTubeGeometry`, ballistic sparks, `createVolumetricPlumeMaterial` |
| **Foliage & Motion** | Plants sliding off soil roots, robotic unison sine sway, frozen wind/water in locked-camera slow-mo | Slight high-frequency shimmer at extreme grazing angles | Use `createArchedFoliageCard` (`rootWeight = 0` at base) + `applyRootLockedWind` (3-tier CryEngine shiver) |
| **Materials & Water** | Circular GGX water spotlight blobs, stretched normals, Worley cobblestone rock, cropped extrude text | Subtle procedural tiling in deep far-field shadows | Use `createFlowMappedWaterMaterial`, `createWorldTiledNormalNode`, `normalizeExtrudeUVs`, `applyWetnessPorosity` |
| **Atmosphere & Optics** | Flat uniform fog washing foreground contrast, black sky wall, fireflies, banding, ghost streaks | Minor stylistic exposure taste within target range | Use `applyTwoLayerHeightFog`, `createRayleighMieSkyDome`, `pipeline.js` (`AgX` + post-OETF IGN dither) |
| **Reference Drift** | Major mismatch in palette, contrast, atmosphere, or proportions vs `refdiff-*.png` or `refs/design-notes.md` | Slight artistic variation keeping photorealism intact | Re-calibrate Kelvin ratios, fog density, exposure, and hero silhouette proportions |

---

## 4. Defect Log, Shot Regression Lock & 2-Pass Technique-Pivot Protocol

1. **Per-pass objective defect ledger (`.tmp/verify/defect-log.md`):**
   ```markdown
   ### Pass N
   - Locked clean shots: [beat-01, macro-rock]
   - Open blocking defects:
     - [D1] macro-fire: flames read as straight cones off-axis (attempts: 1, approach: ConeGeometry)
   - Resolved warnings:
     - [W1] beat-05 NON_SKY_SPECULAR_BLOB: verified intentional hearth core
   ```
2. **Shot regression lock:** Once a shot passes cleanly, lock it. Every subsequent critic pass re-checks locked shots alongside modified ones to ensure no fix introduced a regression.
3. **2-Pass Technique-Pivot Rule:** If the same `[D#]` survives **two consecutive passes** of tuning constants, stop tweaking numbers and replace the underlying geometry builder, shader model, or physics simulation.
4. **3-Pass Deadlock Escalation:** If a full technique replacement still fails to reduce open blocking defects across **three consecutive passes** (or hits an irreconcilable WebGPU driver constraint), halt the loop and emit a structured diagnostic blocker report citing rendered PNGs, root cause, attempted techniques, and recommended architectural pivot.
