---
name: webgpu-cinema
description: Build ultrarealistic, physically simulated, musically or diegetically scored Three.js WebGPU/TSL 3D worlds and deterministic 4K/8K 60 FPS videos purely from HTML, CSS, JavaScript, WGSL, and Web Audio with zero external runtime assets. Trigger this skill whenever the user asks to create a realistic 3D web scene, procedural 3D environment, WebGPU showcase, cinematic 3D camera walk/flythrough, pure-code 60 FPS MP4 video, or photorealistic Three.js WebGPU/TSL production across any scenario (urban night, architectural interior, nature, ocean, subterranean, mechanical/industrial, aerial, or cosmic).
---

# WebGPU Cinema v2 — Photorealistic Pure-Code 3D Worlds & 4K/8K 60 FPS Production

This skill turns any scenario prompt into lifelike, physically grounded deliverables on the first complete run without requiring manual user pushback:
1. A **self-contained single-file HTML WebGPU world** (`three/webgpu`, `three/tsl`, explicit `three/addons/tsl/display/*.js` subpaths, WGSL, Web Audio API, plus opt-in offline-bundled JS/WASM physics/BVH libraries when needed) with **zero runtime network fetches and zero external `.glb`, `.png`, `.hdr`, font, or `.mp3` assets**.
2. Whenever video output is requested, a **frame-accurate 4K (`3840x2160`) 60 FPS H.264 MP4 master by default** (plus **native 8K `7680x4320` hero still exports** and an **opt-in 8K 60 FPS H.265/HEVC video preset** via GPU-safe `master8k` scaling) stepped deterministically from the exact same scene and muxed with a 48 kHz stereo `OfflineAudioContext` AAC soundtrack strictly below `-1.0 dBTP`.

Offline Node.js, Python, and `ffmpeg-static` tooling are permitted strictly for scaffolding, visual auditing, pixel analysis, and video mastering — never fetched at runtime inside the browser bundle.

## Philosophy: Baked-In First-Shot Photorealism

Coding agents left without reusable realism defaults fall back to programmer art: cone trees, sliding sine-wave plants, polygonal fire cones, circular water spotlight blobs, bald off-axis terrain, and flat exponential fog. This skill bakes empirical photorealism directly into the default workflow and scaffolded kernel:

- **Import verified realism primitives — never reinvent shortcuts.** Every scaffolded project includes root-locked CryEngine 3-tier wind (`tsl-wind.js`), 48-step jittered volumetric raymarching (`tsl-volumetrics.js`), dual-phase flow-mapped water (`tsl-water.js`), native `scene.fogNode` two-layer height fog & Rayleigh/Mie sky (`tsl-atmosphere.js`), sculpted rock/botanical flora/outward tube/UV-normalized extrude builders (`geometry-utils.js`), composable cross-domain PBR/Worley/wetness/world-normal builders (`proc-textures.js`), spherical 180-degree camera springs & variable gait (`globals.js`), opt-in SSGI/Godrays/`master8k` (`pipeline.js`), and 4-layer combustion/footstep Foley (`audio-engine.js`).
- **Pure-code WebGPU/TSL default + opt-in offline-bundled specialist libraries.** Use pure WebGPU/TSL/JS primitives first. When pure math hits practical limits (e.g., complex multi-body rigid physics or high-poly raycast collision), opt into offline-bundled packages such as `@dimforge/rapier3d-compat` or `three-mesh-bvh` inlined by `vite-plugin-singlefile` — preserving strictly zero external runtime requests (`externalRequests: []`).
- **No genre or lighting lock-in.** Build alpine wilderness, wet neon alleys, sunlit interiors, stormy oceans, caves, factories, or cosmic scenes with authentic PBR micro-detail, lighting, and sound.
- **Human-presence staging boundary.** Pure procedural primitives cannot produce believable close-up photorealistic human faces or hands. Stage human presence through first-person POV camera biomechanics, silhouettes, distant figures, and lived-in environmental props.
- **Self-compounding quality.** Every run reads domain-matched entries from `learnings/INDEX.md` in Stage 1 and writes newly verified, solved defects back after Stage 3/4 verification.

## Reference Library & Self-Compounding Learnings (Progressive Disclosure)

Load only the playbooks and tagged learnings relevant to the active stage and scenario:

| File | Load When | Covers |
|---|---|---|
| `learnings/INDEX.md` | **Stage 1 (always first)** | Compact domain-tagged index of verified solved defects; load all `universal` entries plus entries matching active scenario tags |
| `references/scenario-archetypes-and-lighting.md` | Stage 1 (always) | Mandatory Stage 1 two-tier reference research, creative brief template, 8 scenario archetypes, 6 physical lighting regimes, human-presence staging |
| `references/procedural-3d-and-physics.md` | Stage 1–2 (modeling & motion) | `geometry-utils.js`, `proc-textures.js`, `tsl-wind.js` (CryEngine 3-tier root-locked wind), composable cross-domain PBR/Worley/wetness maps, opt-in offline `@dimforge/rapier3d-compat`/`three-mesh-bvh` bundling |
| `references/tsl-wgsl-shaders-and-post.md` | Stage 2 (shaders & optics) | `tsl-volumetrics.js` (48-step fire/plumes), `tsl-water.js` (dual-phase flow water), `tsl-atmosphere.js` (height fog + sky), `pipeline.js` (`master8k`, deterministic `SSGINode`, `GodraysNode` + `depthAwareBlend`), `select(cond, a, b)`, post-OETF IGN dither |
| `references/cinematography-and-optics.md` | Stage 2 (camera & pacing) | `stepSphericalCameraSpring` (180-degree turns with zero chordal spin), `integrateVariableGaitPhase`, 360-degree coverage, Steadicam/drone/macro rigs, pre-scaled Brown-Conrady warp |
| `references/generative-audio-and-foley.md` | Stage 2 (music & Foley) | `scheduleCombustionFoley` (4-layer fire synced to visual pops), `scheduleVariableGaitFootsteps`, cross-genre score repertoire, `-55 dBFS` non-silent RMS & `-1.0 dBTP` ceiling |
| `references/webgpu-defects-and-anti-slop.md` | Stage 2–3 (preflight & critique) | All **17 empirically proven Three.js WebGPU/TSL failure modes**, hard-blocking gates vs non-blocking perceptual warnings, **Adversarial Art Director critic subagent protocol**, blocking-vs-advisory rubric, and 2-pass pivot / 3-pass deadlock escalation |

## Reusable Realism Kernel & Scripts

- **Scaffoldable kernel (`assets/kernel/` -> `src/kernel/`):**
  - `globals.js` — `g(v)` (`renderGroup` uniforms), `LAYER`, `isolateReflector`, `createRng`, `makeDataTex`, `stepSpring3`, `stepSphericalCameraSpring`, `integrateVariableGaitPhase`.
  - `renderer.js` — strict hardware `WebGPURenderer` bootstrap (`navigator.gpu` + `isWebGPUBackend` assertion).
  - `pipeline.js` — modular HDR `RenderPipeline` with `live` / `audit` / `master` / `master8k` presets, GTAO + Denoise, opt-in deterministic `SSGINode`, opt-in `GodraysNode` + `depthAwareBlend`, luminance-capped bloom, RCAS sharpen, lens optics, and post-OETF 8-bit IGN dithering.
  - `sim-clock.js` — `window.__scene` automation contract (`ready`, `manifest`, `renderAt(t, opts)` returning `cameraYawDeg`, `setQuality('live'|'audit'|'master'|'master8k')`, `exportAudioWav`, `diagnostics`).
  - `audio-engine.js` — shared live/48 kHz offline Web Audio driver, WAV exporter, `-1.5 dBTP` soft limiter, Karplus-Strong waveguide, `scheduleCombustionFoley`, `scheduleVariableGaitFootsteps`.
  - `geometry-utils.js` — `normalizeExtrudeUVs`, `buildOutwardTubeGeometry`, `assertTerrainUpwardWinding`, `createArchedFoliageCard` (`aBend` root-locked weights), `createBotanicalTuftGeometry`, `createFracturedRockGeometry`.
  - `proc-textures.js` — hoisted-PRNG `createValueLattice2D`, `createWorleyField2D`, `applyWetnessPorosity`, `buildPairedPBRTextures`, `createWorldTiledNormalNode`, `createBotanicalSprayTexture`.
  - `tsl-wind.js` — `smoothTriWave` + `applyRootLockedWind` (3-tier CryEngine/GoT root-locked wind reading `positionLocal`/`normalLocal`/`aBend`/`aWindPhase`).
  - `tsl-volumetrics.js` — `createRaymarchedFireMaterial` (48-step jittered volumetric fire) + `createVolumetricPlumeMaterial`.
  - `tsl-water.js` — `createFlowMappedWaterMaterial` (dual-phase flow water on `MeshBasicNodeMaterial({ fog: true })` free of fill-light spotlight blobs).
  - `tsl-atmosphere.js` — `applyTwoLayerHeightFog` (`scene.fogNode` with `select()`) + `createRayleighMieSkyDome` (`fog: false`).
- **Automation scripts (`scripts/`):**
  - `scaffold-scene.mjs` — scaffolds all 11 kernel modules, automation scripts, `refs/`, `vite.config.js`, `index.html`, and `package.json` (`capture`, `capture:4k`, `capture:2k`, `capture:8k`, `capture:stills-8k`).
  - `verify-webgpu.mjs` — enforces hard gates (zero console/page/WebGPU/fetch errors, boot latency `<= 8000ms`, luminance/firefly bounds, locked-camera slow-motion window required, 360-degree yaw coverage when camera turns `> 90°`, seek parity, WAV `RMS >= -55 dBFS` and peak `< -1.0 dBTP`) and emits non-blocking structured perceptual `warnings` (`NON_SKY_SPECULAR_BLOB`, `FLAT_LOW_GRADIENT_SURFACE`) into `audit-report.json` for Stage 3 critic adjudication.
  - `capture-master.mjs` — defaults to 4K (`3840x2160`) 60 FPS H.264; supports `--preset 8k` (`7680x4320` 60 FPS `libx265` HEVC under `master8k`), `--stills-8k` / `--export-stills-8k` (native `7680x4320` lossless PNG hero stills), periodic progress heartbeats, automatic post-mux verification still extraction (`post-mux-stills/`), and full `ebur128` + frame-count validation.

---

## Four-Stage Production Workflow

### Stage 1: Learnings Preflight, Mandatory Reference Research & Direction

Do not write scene code until all three steps finish:

1. **Read `learnings/INDEX.md` first.** Open every `universal` learning entry plus every entry whose domain tags match the prompt's scenario so known WebGPU/TSL and realism traps are avoided before modeling starts.
2. **Mandatory real-world reference research (even with zero user-supplied images).** Read `references/scenario-archetypes-and-lighting.md` and research real-world visual, material, lighting, and physical-motion references for **every hero element** (flora species, surface roughness/porosity, fluid/flame turbulence, architectural joints, lighting Kelvin ratios, acoustics) using the **two-tier reference contract**:
   - **Tier A (Image-backed):** When the user supplies reference images or image-fetch tooling can save verified local references into `refs/`, save them there (never imported into `dist/index.html`) so `verify-webgpu.mjs` generates side-by-side `refdiff-*.png` strips.
   - **Tier B (Quantitative target spec fallback):** When running in text-search-only or offline runtimes without downloadable images, write structured quantitative material, lighting, silhouette, and physical-motion target specs into `refs/design-notes.md` (albedo/roughness ranges, Kelvin key/fill/rim ratios, fog heights, motion frequencies) which the Stage 3 Art Director critic audits directly.
3. **Author a structured creative brief** in `refs/design-notes.md`: tone & visual lineage, multi-act spatial progression with timestamps (including 360-degree look-backs when appropriate), lighting hierarchy & color script, human-presence staging boundary, and synchronized sound/Foley plan.

### Stage 2: Scaffold & Build on the Realism Kernel

1. **Scaffold the scene workspace:**
   ```bash
   node <skill-dir>/scripts/scaffold-scene.mjs <target-scene-dir> --name <scene-slug>
   cd <target-scene-dir> && npm install --cache /tmp/npm-cache-webgpu
   ```
2. **Load relevant playbooks** (`procedural-3d-and-physics.md`, `tsl-wgsl-shaders-and-post.md`, `cinematography-and-optics.md`, `generative-audio-and-foley.md`, `webgpu-defects-and-anti-slop.md`) and verify your design against all **17 WebGPU/TSL failure modes**.
3. **Import discipline:** Import from `src/kernel/*`, `three/webgpu`, `three/tsl`, and explicit offline-safe `three/addons/tsl/display/*.js` subpaths. Opt-in offline-bundled specialist JS/WASM libraries (such as `@dimforge/rapier3d-compat` or `three-mesh-bvh`) are permitted when pure math hits practical limits, provided Vite singlefile inlines all assets and `externalRequests` remains `[]`.
4. **Register a complete `window.__scene.manifest`:**
   - `duration`, `beats` (covering every act and broad angular coverage when turning `> 90°`), `macros` (off-axis 3D close-ups for every hero prop/fluid/foliage/reflective zone), and `slowMoWindows` (including **at least one locked-camera window** with explicit `overridePos` + `overrideTarget` so camera motion cannot hide frozen wind/fire/water shaders).
5. **Deterministic physics & build:** Implement `resetSim()` / `stepSim(dt, t)` via `createDeterministicBridge` and run `npm run build` to produce a zero-external-fetch single-file `dist/index.html`.

### Stage 3: Automated Gates, Adversarial Art Director Critic & Learnings Capture

1. **Run hardware WebGPU audit:**
   ```bash
   npm run verify
   ```
   Fix all hard-blocking `errors` (`ok: true`) before visual critique. Inspect every non-blocking perceptual entry in `warnings` (`NON_SKY_SPECULAR_BLOB`, `FLAT_LOW_GRADIENT_SURFACE`) and pass them to the critic.
2. **Mandatory Adversarial Art Director Visual-Critic Subagent Gate:**
   - Dispatch a **fresh, skeptical Art Director subagent** (zero author rationalizations or "why I built it this way" excuses) with:
     - The generated audit PNGs (`beat-*.png`, `macro-*.png`, `slowmo-*.png`, `refdiff-*.png` — batched in groups of `<= 12` images if a scene has `30+` outputs so inspection fidelity never degrades),
     - `refs/design-notes.md` (mandatory when `referenceMode === "quantitative-design-notes"`),
     - Any non-blocking `warnings` from `audit-report.json` requiring semantic adjudication,
     - An **objective locked-shot and prior-defect-ID ledger** (e.g., locked clean shots + open `[D#]` IDs and attempt counts — stripped of author excuses).
   - **Blocking-vs-Advisory Rubric (see `references/webgpu-defects-and-anti-slop.md`):**
     - **Blocking vetoes (must fix before mastering):** 2D cutouts/flat billboards off-axis, cone/box programmer-art silhouettes, circular water spotlight blobs, sliding/frozen/robotic vegetation or fluid motion in locked-camera slow-mo strips, clipping/floating geometry, phantom reflections, flat lighting, or severe reference drift.
     - **Advisory notes (non-blocking):** minor inherent pure-code procedural limits that do not break photorealistic immersion.
   - **Convergence & Escalation:** Lock passed shots against regression; apply the **2-pass technique-pivot rule** (after 2 failed constant tweaks on the same `[D#]`, replace the geometry/shader/physics architecture); escalate to a concise diagnostic blocker report after **3 consecutive passes** without reducing blocking defects.
3. **Stage 3 Self-Compounding Learnings Append:**
   - Immediately after `verify-webgpu.mjs` and the Art Director critic sign off with zero blocking defects, if this run solved a **previously unseen** visual, shader, or physics defect, deduplicate/update or append a concise structured entry to `<skill-dir>/learnings/` and update `learnings/INDEX.md` (only verified fixes — never guesses!).
   - **Sandboxed / read-only fallback:** If `<skill-dir>/learnings/` is unwritable in the active session, stage the structured entry under `<scene-workspace>/docs/solutions/webgpu-cinema/` and note its path in the final handoff.

### Stage 4: 4K60 Default / 8K Mastering, Post-Mux Confirmation & Mastering Learnings

If the user asked only for an interactive browser world, deliver the audited `dist/index.html` immediately after Stage 3.

Whenever video or high-res stills are requested, run `capture-master.mjs` after Stage 3 passes cleanly:

```bash
# Default 4K 60 FPS H.264 master (3840x2160) + automatic post-mux verification stills
npm run capture:4k

# Native 8K (7680x4320) hero stills under GPU-safe master8k tier (recommended check before 8K video)
npm run capture:stills-8k

# Opt-in 8K 60 FPS H.265/HEVC master (7680x4320, libx265, master8k half-res AO/SSGI)
npm run capture:8k

# Optional: pair 4K60 master with native 8K hero stills in one command
node scripts/capture-master.mjs --preset 4k --export-stills-8k --out output/scene-4k60.mp4
```

1. **Inspect `output/post-mux-stills/*.png`** (and `output/stills-8k/*.png` if generated — always inspect native 8K stills before launching a long 8K HEVC video encode!) to confirm zero encoding banding, sync drift, or half-res AO/SSGI halos.
2. Confirm `capture-master.mjs` prints `"ok": true` with exact decoded frame count, FPS, zero prolonged black intervals, and `ebur128` true peak `< -1.0 dBTP`.
3. **Stage 4 Mastering Learnings Append:** If mastering uncovered and resolved a new encoding, VRAM/8K-scaling, or muxing defect verified clean in post-mux stills, record it in `learnings/` (or local `docs/solutions/webgpu-cinema/` if read-only) before final handoff.
