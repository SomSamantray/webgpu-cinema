# Procedural 3D Modeling, PBR Surface Craft & Real Physics Playbook

## Table of Contents

1. [Reference-Grounded Multi-Part 3D Geometry](#1-reference-grounded-multi-part-3d-geometry)
2. [Organic, Architectural & Terrain Generators](#2-organic-architectural--terrain-generators)
3. [Hoisted-PRNG Procedural PBR Texture Synthesis](#3-hoisted-prng-procedural-pbr-texture-synthesis)
4. [Real 3D Physical Simulations (Zero 2D Billboard Shortcuts)](#4-real-3d-physical-simulations-zero-2d-billboard-shortcuts)
5. [Stateful Physics & Seeded `t = 0` Deterministic Stepping](#5-stateful-physics--seeded-t--0-deterministic-stepping)

---

## 1. Reference-Grounded Multi-Part 3D Geometry

A single `BoxGeometry` or `CylinderGeometry` never survives an off-axis macro render. Before coding any foreground prop (`< 6m` from the camera path), inspect real photographs or mechanical diagrams (saved in offline `refs/`) and decompose the object into **primary chassis + secondary recessed modules + tertiary fasteners/cables/wear**.

### Anti-Primitive Construction Rules

- **Bevel every hard edge.** Real metal, stone, and machined wood catch grazing specular highlights along chamfered corners. Use `ExtrudeGeometry({ bevelEnabled: true, bevelThickness, bevelSize, bevelSegments: 2 })`, `LatheGeometry` with filleted profiles, or welded chamfered box builders instead of razor-sharp `BoxGeometry`.
- **Recess openings with real depth.** Windows, doors, vents, alcoves, and screens must be recessed `0.12m–0.45m` inside a framed surround with sills, mullions, jambs, or louvers — never a glowing flat quad pasted onto a flush wall.
- **Add structural joinery and support hardware.** Pipes need wall brackets, bolted coupling flanges, pressure valves, and weld collars; hanging signs need steel mounting arms, cross-braces, and power conduits; counters need trim moldings, under-shelves, legs with cross-stretchers, and surface clutter.
- **Break symmetry and alignment.** Real objects settle, tilt, and wear. Rotate chairs by `4°–18°`, tip one broken stool onto its side with a detached leg resting nearby, sag overhead wires along true catenary curves (`y = a * cosh(x / a)`), and vary tile/brick heights by `2–6mm`.
- **Correct Frenet Tube Winding!** Three.js `Curve.computeFrenetFrames()` defines binormal `B = T × N`. When sweeping custom vertex rings around `(N, B)` along a `CatmullRomCurve3`, **negate cosine (`c = -Math.cos(theta)`)** so triangle normals point strictly **outward**! Forgetting the negative sign turns curved pipes, water streams, and hoses inside-out, back-face culling the front wall.

```js
// Verified outward-facing radial sweep around Three.js Frenet frames (B = T x N)
const { normals, binormals } = curve.computeFrenetFrames(tubularSegments, false);
for (let i = 0; i <= tubularSegments; i++) {
  const p = curve.getPointAt(i / tubularSegments);
  const r = radiusFn(i / tubularSegments);
  const N = normals[i];
  const B = binormals[i];
  for (let j = 0; j <= radialSegments; j++) {
    const theta = (j / radialSegments) * Math.PI * 2;
    const c = -Math.cos(theta); // MUST be negated so cross-product normals face outward
    const s = Math.sin(theta);
    const nx = c * N.x + s * B.x;
    const ny = c * N.y + s * B.y;
    const nz = c * N.z + s * B.z;
    positions.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
    vertNormals.push(nx, ny, nz);
  }
}
```

### Draw-Call & Memory Discipline

- **Static architectural repetition:** Merge static sub-meshes sharing a material via `BufferGeometryUtils.mergeGeometries` or pack repeated fasteners, louvers, debris, droplets, sparks, books, bolts, and grass blades into `InstancedMesh` (with `instanceColor` or per-instance attributes).
- **Dynamic `InstancedMesh` frustum culling:** Any `InstancedMesh` whose instances move far from its local origin `(0, 0, 0)` (ballistic sparks, water droplets, wind-blown papers, birds, marine snow) **MUST set `mesh.frustumCulled = false`** and clamp dead/hidden instance scale to `>= 0.0001` (or park off-camera at `y = -999` with unit scale) so bounding-sphere culling never erases live particles and zero-scale matrices never produce `NaN` normals.

---

## 2. Organic, Architectural & Terrain Generators

### 2.1 Hybrid SDF + Marching Cubes (Caves, Cliffs, Organic Rock, Coral)
For overhangs, arches, caves, and eroded boulders that 2D heightfields cannot express, evaluate a deterministic 3D Signed Distance Field (`smin` smooth union + domain-warped fBm displacement) on a chunked 3D grid (`48³–96³`) and polygonize with Marching Cubes + finite-difference SDF gradients (`∇f(p) / |∇f(p)|`) for silky analytical vertex normals free of facet artifacts.

### 2.2 Space Colonization & L-System Trees / Roots
Never build trees out of a cylinder plus three green spheres. Generate organic trunks and limbs via **Space Colonization** (scatter crown attraction points in a wind-biased ellipsoid; iteratively pull branch nodes toward nearby attractors, tapering radius via Murray's Law `r_parent^2.5 = sum(r_child^2.5)`) or recursive stochastic L-systems with flared buttress roots, outward-wound tapered tube segments, and instanced curved-leaf twig cards clustered strictly at terminal branch tips with per-leaf color and normal-tilt variation.

### 2.3 Procedural Multi-Story Architecture & Analytic Interior-Mapped Windows
Distant and midground buildings look like 2D game blocks when painted with uniform noise textures. Make them read as real architecture:
- Build **3D relief** on every visible facade: structural concrete pilasters, floor slab ledges/cornices, recessed window bays, rooftop water tanks, HVAC units, parapets, antenna masts, and fire-escape balconies.
- For large window grids, use **analytic interior mapping** in TSL (ray-box intersection inside virtual room cells behind each glass pane, sampling a procedural room-ceiling/wall/blind shading function shifted by view ray parallax) paired with **grid-snapped integer window IDs** (`floor(uv * vec2(cols, rows))`) so each discrete apartment pane has coherent warm/cool interior lighting, blinds, and realistic ballast flicker rather than bleeding smooth noise across window frames.

### 2.4 Domain-Warped Terrain & Hydraulic Gully Relief
Combine low-frequency tectonic ridges (`1 - abs(noise)` ridged multifractal), mid-frequency domain warping (`p + 0.35 * fbm(p)`), and slope-weighted material blending (flat plateaus = soil/grass/snow; steep slopes `normal.y < 0.68` = exposed stratified rock with horizontal bedding bands).

---

## 3. Hoisted-PRNG Procedural PBR Texture Synthesis

Procedural textures must look like photographed materials under grazing light, never smeared gradients or blocky nearest-neighbor noise.

### Critical Performance & Parity Rules

1. **Hoist all PRNG permutation and value-noise grids OUTSIDE pixel loops!** Allocating a `256×256` hash/noise table inside a `1024×1024` pixel loop triggers millions of allocations (~9.6 GB GC churn and 60-second startup freezes). Precompute a single tileable `Float32Array` lattice once per texture generator, then sample bilinearly inside the pixel loop.
2. **Paired PBR channel generation:** Generate height (`H`), albedo (`RGBA`), tangent-space normal (`RGB` via Sobel gradient of `H`), roughness (`R`), and optional metalness/AO (`R`) from the **same underlying heightfield and feature masks** (brick mortar, asphalt cracks, rust flakes, wood rings, tile grout) so specular wetness and normal bevels align to the exact pixel with albedo stains.
3. **Worley cellular edge distance (`d2 - d1`) for realistic cracks and stone seams:** Standard Perlin/fBm makes cloudy blotches, not sharp fractures. Compute exact 1st- and 2nd-nearest jittered cell distances (`d1`, `d2`) with domain warp; `smoothstep(0.0, 0.045, d2 - d1)` produces crisp branching asphalt cracks, dried mud fissures, and fractured slate!
4. **Water & porosity darkening:** Wet porous materials (asphalt, concrete, brick, raw wood) become **both smoother and darker** because water fills micro-pores and traps internal scatter: multiply albedo by `mix(1.0, 0.42, wetness)` while dropping roughness to `mix(dryRough, 0.05, puddleMask)`.
5. **Exact `DataTexture` filtering & `flipY` parity:** `THREE.DataTexture` defaults to `magFilter = NearestFilter`, `minFilter = NearestFilter`, `generateMipmaps = false`, and `flipY = false`, whereas `THREE.CanvasTexture` defaults to `LinearFilter` and `flipY = true`. Always create `DataTexture` maps through `makeDataTex()` (in `assets/kernel/globals.js`) which sets `LinearFilter`, `LinearMipmapLinearFilter`, `generateMipmaps = true`, `anisotropy = 8`, and matches `flipY` + Sobel `dy` sign to any paired `CanvasTexture`!

---

## 4. Real 3D Physical Simulations (Zero 2D Billboard Shortcuts)

Every dynamic phenomenon visible in the foreground or midground must be driven by real 3D physical forces and multi-layer visual anatomy:

### 4.1 Pressurized Pipe Leaks & Flowing Water Streams
Never use a flat semi-transparent cone or billboard sprite for a water jet. Build a **4-part physical assembly**:
1. **Hardware source:** Bolted steel flange, rupture split collar, and wet-darkened rust run-off streak down the pipe wall below the breach.
2. **Coherent parabolic 3D liquid core:** Compute exact ballistic centerline `p(s) = p0 + v0 * s + 0.5 * g * s²` (`g = -9.81 m/s²`), sweep an outward-wound Frenet tube (`c = -Math.cos(theta)`) whose radius flares subtly with aerodynamic breakup, and shade it with animated flow-stretched TSL normals, high Fresnel grazing reflection (`F0 = 0.02`, specular highlights under nearby lights), and refracted `viewportSharedTexture()` or crisp watery transmission.
3. **Ballistic 3D droplets (`InstancedMesh`, `frustumCulled = false`):** 250–500 elongated velocity-aligned teardrop instances launched from the rupture cone with initial velocity jitter, gravity (`-9.81 m/s²`), air drag (`v *= exp(-k * dt)`), and floor-impact rebound/respawn.
4. **Impact splash crown & puddle ripples:** At the exact analytical landing coordinate `(x_hit, y_ground, z_hit)`, spawn upward splash micro-droplets, fine mist, and singularity-free concentric ripple rings (`r = length(pos.xz - hit.xz); dir = delta / max(r, 1e-4)`) perturbing the planar `reflector()` UV offset!

### 4.2 Electrical Arcs, Welding & Incandescent Sparks
- Launch 150–400 velocity-stretched thin needle/capsule instances from the shorting motor or contact point with radial velocity bursts, gravity, drag, and **exact surface collision planes** (countertop height `y_counter`, floor height `y_floor`) with coefficient of restitution `e = 0.38–0.55` and tangential friction `0.78`.
- Drive spark emissive color along a **Planckian blackbody cooling curve** by particle age: `0.0 -> 0.15` (`6500K` blazing blue-white HDR `6.0`), `0.15 -> 0.5` (`3400K` bright amber HDR `3.5`), `0.5 -> 1.0` (`1400K` dying ember crimson fading smoothly to zero).
- Couple spark bursts to a flickering point light at the arc origin and synchronized high-passed electrical snap Foley in `audio-engine.js`.

### 4.3 Curl-Noise Smoke, Steam & Fire
- Advect 3D volumetric puffs or GPU compute billboards along a **divergence-free 3D curl-noise velocity field** (`v = ∇ × Ψ(p, t)`) plus upward thermal buoyancy (`+a_buoy * y_hat`) and lateral wind drift, expanding radius and fading opacity smoothly with age (`smoothstep(0, 0.15, life) * (1 - smoothstep(0.55, 1.0, life))`).
- Place translucent steam/smoke layers that overlap reflective water onto `LAYER.NO_REFLECT` if they risk reflector depth artifacts or sync hazards.

### 4.4 Wind-Curled Paper, Leaves & Tumbling Debris
- Never slide flat planes linearly across the floor. Model each scrap as a **subdivided curved 3D mesh** (gentle parabolic arch/curl) driven by a stateful velocity integrator combining gusty turbulent wind, ground-bounce restitution, aerodynamic lift when gusts spike, and coupled 3-axis angular tumble (`spinX`, `spinY`, `spinZ` proportional to ground speed).

### 4.5 Flowing & Bubbling Water Pools
- Combine multi-octave directional flow normals (scrolling at two skewed angles + speeds so wave patterns never repeat rigidly), localized rising bubble rings (expanding normal-bump domes + tiny specular foam pearls), Fresnel sky/building reflection via `reflector()` (with `LAYER.NO_REFLECT` on the water surface itself and a sealed retaining wall around the pool perimeter so rear faces of foreground structures never leak upside-down into the mirror), and subtle Beer-Lambert depth tinting.

---

## 5. Stateful Physics & Seeded `t = 0` Deterministic Stepping

Stateful simulations — GPU `Fn().compute()` storage buffers, bouncing ballistic particles, curling paper debris, and spring-damper cameras — depend on prior frames. If `verify-webgpu.mjs` jumps straight to `renderAt(14.5)` or steps backward from `t = 18.0` to `t = 1.65` for an off-axis macro shot, a naive `step(dt)` leaves particles un-warmed or cross-contaminated!

### Required Deterministic Contract (Implemented by `assets/kernel/sim-clock.js`)

1. **Zero `Math.random()` in simulation code:** Every particle emitter, wind gust, flicker timer, and debris tumble must pull exclusively from `createRng(seed)` (Mulberry32) or pure deterministic hash functions of `(index, seed, time)`.
2. **Expose `resetSim()` and `stepSim(dt, simTime)`:**
   - `resetSim()` resets all CPU arrays, RNG instances, spring-damper camera states, and (if using GPGPU compute) dispatches a deterministic `initCompute` pass restoring storage buffers to their exact `t = 0` seed state (including any pre-warm seconds so streams/rain are already in steady flight at `t = 0.0`!).
   - `stepSim(dt, simTime)` advances all physics and camera springs by fixed `dt = 1 / 60` (or smaller sub-step `1 / 240` for `0.25x` slow-motion accuracy) **without** triggering color/post rendering.
3. **Catch-up vs incremental stepping:**
   - When `renderAt(targetT)` receives `targetT >= lastSimTime` with a small forward delta (`<= 0.25s`, such as sequential 60 FPS capture or `0.25x` slow-motion sweeps), `sim-clock.js` steps forward incrementally from `lastSimTime` to `targetT` in exact fixed sub-steps.
   - When `renderAt(targetT)` jumps backward (`targetT < lastSimTime`) or leaps forward non-sequentially, `sim-clock.js` calls `resetSim()` and runs headless fixed-`dt` `stepSim()` catch-up steps from `0` to `targetT` before rendering the single requested frame.
   - Result: Any random-access beat frame, off-axis macro render, or `0.25x` slow-motion frame matches the sequential 60 FPS video master bit-for-bit!

---

## 6. Built-In v2 Realism Kernel Builders & Opt-In Offline Libraries

Import these scaffolded helpers from `src/kernel/` instead of rewriting them per scene:

- **`src/kernel/geometry-utils.js`:**
  - `normalizeExtrudeUVs(geo)` — remaps `THREE.ExtrudeGeometry` raw world-unit UVs into `[0, 1]` so painted signs/decals never crop.
  - `buildOutwardTubeGeometry(curve, opts)` — outward-wound Frenet tube (`c = -Math.cos(theta)`).
  - `assertTerrainUpwardWinding(geo)` — flips inverted `-Z` custom terrain triangles automatically when mean normal Y < 0.
  - `createArchedFoliageCard(opts)` & `createBotanicalTuftGeometry(opts)` — arched multi-plane botanical cards with root-to-tip vertex AO and 4-channel `aBend = vec4(edgeFlutter, branchPhase, rootWeight, stemLen)` (`rootWeight === 0.000` for `yNorm <= 0.06`).
  - `createFracturedRockGeometry(opts)` — stratified geological rocks and ledges with planar shear facets (never `BoxGeometry` cliffs or Worley cobblestone rock albedo).
- **`src/kernel/proc-textures.js`:**
  - `createValueLattice2D(gridSize, seed)` & `createWorleyField2D(cells, seed)` — hoisted tileable noise/fracture lattices (`< 2.5s` startup).
  - `applyWetnessPorosity(rgb, dryRoughness, wetness, puddleMask)` — darkens wet porous materials (`mix(1.0, 0.42, wetness)`) and lowers puddle roughness to `0.05`.
  - `buildPairedPBRTextures({ size, normalStrength, includeMetalness, samplePixel })` — pixel-aligned albedo + Sobel normal + roughness + optional metalness via `makeDataTex`.
  - `createWorldTiledNormalNode(normTex, opts)` — world-space TSL `normalNode` preventing stretched normals on long streets, walls, or terrain.
  - `createBotanicalSprayTexture(opts)` — `512x512` mipmap-safe alpha-cutout branch/grass/wildflower sprays (`4.6–5.8px` strokes, `alphaTest: 0.32`).
- **`src/kernel/tsl-wind.js`:**
  - `smoothTriWave(x)` + `applyRootLockedWind(material, { uTime, uWindGust, ... })` — 3-tier CryEngine 3 / Ghost of Tsushima root-locked wind (travelling `mx_noise_float` gusts + arc-length cantilever bend + high-frequency `normalLocal` edge shiver). Reads ONLY `positionLocal`, `normalLocal`, `aBend`, and `aWindPhase` (never `positionWorld` in `InstancedMesh` `positionNode`).

### Opt-In Offline-Bundled Specialist Libraries (`vite-plugin-singlefile`)
Pure WebGPU/TSL/JS remains the default. When a scenario genuinely needs complex multi-body rigid collisions or fast high-poly raycasts:
- **`@dimforge/rapier3d-compat`:** Ships a base64-inlined WASM module (`await RAPIER.init()`) that `vite-plugin-singlefile` bundles directly into `dist/index.html` with zero external runtime fetches (`externalRequests: []`). Step deterministically using fixed `dt = 1 / 60` inside `stepSim()` and recreate the `RAPIER.World` inside `resetSim()` for bit-for-bit seek parity.
- **`three-mesh-bvh`:** Pure JS BVH acceleration structure for terrain/architecture collision queries and scatter placement with zero external fetches.

