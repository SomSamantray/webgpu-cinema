# WebGPU Cinema

**Turn a plain-English scene description into a lifelike, interactive 3D WebGPU world and a 4K/8K 60 FPS video — built purely from code, with zero external 3D models, textures, or audio files.**

`webgpu-cinema` is an AI Agent Skill and reusable Three.js WebGPU/TSL production toolkit. It bakes real-world lighting, physics, procedural materials, volumetric shaders, synchronized Web Audio Foley, automated verification, an independent visual critic, and a self-compounding `learnings/` memory directly into the workflow so you get photorealistic results in one go.

---

## Why This Exists & How It Helps

When you ask an AI coding agent to build a realistic 3D scene or video from scratch, it almost always falls into the same "programmer art" traps:
- Trees shaped like stacked cones, and grass that slides back and forth like cardboard stickers
- Campfires made of stiff geometric cones or flat 2D sprites
- Giant circular spotlight glares floating on lakes and rivers
- Flat fog that washes out foreground contrast, or empty terrain the moment the camera turns around
- Silent or desynchronized audio, or hidden WebGPU shader bugs that crash on real GPUs
- Forcing *you* to upload references and push back through 4–5 manual rewrite cycles just to get realistic visuals

**How `webgpu-cinema` fixes this:**
1. **Photorealism is baked into reusable engine blocks.** Instead of reinventing shortcuts every time, the agent imports verified WebGPU/TSL modules for root-locked wind, 48-step volumetric raymarched fire, dual-phase flow water, two-layer height fog, fractured rocks, alpha-cutout flora, composable wet/cracked PBR textures, spherical 180° camera springs, and multi-layer Foley audio.
2. **Every scene is checked by both a robot and a skeptical critic.** An automated headless-Chrome WebGPU harness tests real GPU rendering, startup speed, locked-camera physics motion, 360° camera angles, and audio levels — and then a fresh, independent **Art Director critic** inspects the actual screenshots and slow-motion strips with veto power before video rendering starts.
3. **It gets smarter every time you use it.** Newly discovered and verified visual, shader, or encoding fixes are saved into the built-in `learnings/` registry and loaded automatically before future projects begin.
4. **True single-file delivery + cinema-grade mastering.** Every scene builds into a single self-contained `dist/index.html` with zero external runtime fetches, plus deterministic **4K 60 FPS H.264** video by default, **native 8K (`7680×4320`) hero stills**, and an **opt-in 8K 60 FPS H.265/HEVC** preset.

---

## Use Cases

- **Nature & Wilderness Cinematics:** First-person alpine ridge hikes, misty mountain valleys, dusk campfires with flying sparks, flowing lakes, and multi-species forests shivering naturally in travelling gusts.
- **Urban Night & Rain-Slicked Streets:** Neon-lit alleys with cracked wet asphalt, porous puddle reflections, rising vent steam, pressurized pipe leaks, and synchronized wet footsteps.
- **Architectural Interiors & Workshops:** Sunlit studios, laboratories, or brutalist halls with deterministic Screen-Space Global Illumination (SSGI) color bleed, volumetric window godrays, and room-matched reverb.
- **Oceans, Caves, Industrial & Sci-Fi:** Coastal breakwaters, dripping subterranean caverns, welding sparks with floor bounce, aerial cloud decks, and orbital/cosmic vistas.
- **Interactive Web Experiences & Concept Pre-Vis:** Shareable single-file HTML worlds that boot directly in WebGPU-capable browsers with no CDN, asset server, or external downloads required.
- **4K60 Video & Native 8K Stills:** Frame-accurate, deterministic 60 FPS MP4 videos synced with 48 kHz stereo soundtracks and crisp `7680×4320` hero still frames.

---

## How It Works (In Simple Words)

Think of `webgpu-cinema` as a miniature film studio inside a folder:

1. **Everything is drawn with math, not downloaded files.**
   Instead of downloading heavy `.glb` models, `.png` textures, or `.mp3` clips from the internet, the scene generates its rocks, leaves, bark, wet concrete cracks, waves, fire, fog, and sound effects mathematically using JavaScript, Three.js WebGPU/TSL shaders, and the browser's Web Audio engine — then bundles the entire world into a single `dist/index.html` file.
2. **Pre-built "realism building blocks" prevent fake-looking shortcuts.**
   Plants are anchored at their roots so they bend and shiver in place rather than sliding across the ground. Fire is raymarched in true 3D volume so it curves organically from every angle. Water flows smoothly across two blended noise phases without artificial spotlight glare. Wide 180° camera turns rotate smoothly on a sphere instead of snapping awkwardly.
3. **A strict robot inspector tests the real GPU output.**
   Before any video is rendered, `verify-webgpu.mjs` launches real headless Chrome on your GPU, renders wide shots, close-up side angles, and slow-motion strips on a **locked camera** (so camera movement can't hide frozen wind or fire), checks that audio isn't silent or clipping, and flags suspicious bright blobs or flat areas.
4. **A fresh "Art Director" inspects the screenshots.**
   A separate reviewer agent (with zero excuses from the author) looks at every screenshot, close-up macro, 360° angle, and slow-motion strip. If anything looks 2D, geometric, clipped, or robotic, it vetoes capture until the underlying 3D geometry or shader is fixed.
5. **Frame-accurate recording produces the final movie.**
   Because the simulation clock is deterministic, `capture-master.mjs` steps the exact same world frame by frame (`1/60s`), pipes every rendered frame to FFmpeg alongside the exact offline-rendered 48 kHz soundtrack, checks that every single frame and audio peak is clean, and extracts final verification stills from the finished MP4.

---

## End-to-End 4-Stage Workflow

```mermaid
flowchart LR
    S1["Stage 1: Preflight & Research\nRead learnings/INDEX.md\nStudy real-world refs & lighting"] --> S2["Stage 2: Scaffold & Build\nImport 11 realism kernel modules\nBuild zero-fetch dist/index.html"]
    S2 --> S3["Stage 3: Audit & Critic Gate\nHardware WebGPU verify-webgpu.mjs\nFresh Art Director critic review"]
    S3 -->|"Blocking defect found\n(2-pass technique pivot)"| S2
    S3 -->|"0 blocking defects\nAppend solved defect to learnings/"| S4["Stage 4: 4K / 8K Mastering\n4K60 H.264 default · 8K stills · Opt-in 8K HEVC\nPost-mux stills & audio verification"]
```

- **Stage 1 — Learnings Preflight & Mandatory Reference Study:** Reads domain-matched entries from `learnings/INDEX.md`, researches real-world materials, lighting, and physical motion for every hero element (saving local images to `refs/` or structured quantitative targets to `refs/design-notes.md`), and writes a multi-act creative brief.
- **Stage 2 — Scaffold & Build on the Realism Kernel:** Scaffolds a clean Vite + Three.js r187 WebGPU project with all 11 reusable realism modules, wires deterministic simulation stepping (`resetSim` / `stepSim`) and `window.__scene.manifest`, optionally bundles offline JS/WASM physics libraries (like `@dimforge/rapier3d-compat` or `three-mesh-bvh`) when pure math hits limits, and builds a zero-fetch single-file `dist/index.html`.
- **Stage 3 — Automated Audit, Adversarial Art Director Critique & Learnings Capture:** Runs `verify-webgpu.mjs` on hardware WebGPU, fixes any hard-blocking errors, dispatches a fresh skeptical Art Director critic across all beats, off-axis macros, 360° angles, reference comparisons, and locked-camera slow-mo strips, applies the 2-pass technique-pivot rule if any defect persists, and saves newly solved verified defects back to `learnings/` (falling back cleanly to the project's `docs/solutions/webgpu-cinema/` folder if the global skill path is read-only).
- **Stage 4 — Deterministic 4K/8K Mastering & Post-Mux Confirmation:** Delivers the audited interactive HTML world immediately, or runs `capture-master.mjs` for 4K60 H.264 video (default), native 8K (`7680×4320`) hero stills, or opt-in 8K60 H.265/HEVC video under GPU-safe `master8k` scaling — with live progress heartbeats, automatic post-mux verification stills, exact frame-count checks, and `ebur128` `< -1.0 dBTP` audio verification.

---

## What's Inside (Broad-Level File Map)

```text
webgpu-cinema/
├── SKILL.md                          # Master instructions & 4-stage production workflow read by the AI agent
├── README.md                         # Human-friendly overview, guide, and quick start (this file)
├── assets/kernel/                    # 11 reusable, scene-neutral WebGPU/TSL engine modules scaffolded into every scene
│   ├── globals.js                    # Shared renderGroup uniforms, seeded RNG, DataTexture helper, spherical camera spring, variable gait
│   ├── renderer.js                   # Strict hardware WebGPURenderer bootstrap (fails loudly if WebGL2 fallback occurs)
│   ├── pipeline.js                   # HDR RenderPipeline (live/audit/master/master8k, GTAO, deterministic SSGI, Godrays, Bloom, RCAS, IGN dither)
│   ├── sim-clock.js                  # Deterministic fixed-dt simulation clock, non-monotonic seek catch-up, and window.__scene bridge
│   ├── audio-engine.js               # Shared live/48 kHz offline Web Audio driver, WAV exporter, -1.5 dBTP limiter, combustion & footstep Foley
│   ├── geometry-utils.js             # Extrude UV normalizer, outward Frenet tubes, upward terrain winding check, arched flora cards, fractured rocks
│   ├── proc-textures.js              # Hoisted-PRNG value & Worley lattices, wetness porosity, paired PBR maps, world-tiled normals, botanical sprays
│   ├── tsl-wind.js                   # CryEngine 3 / Ghost of Tsushima 3-tier root-locked cantilever bend & in-place leaf shiver
│   ├── tsl-volumetrics.js            # 48-step jittered local-space raymarched 3D fire and volumetric smoke/steam/mist plumes
│   ├── tsl-water.js                  # Dual-phase flow-mapped outdoor water on MeshBasicNodeMaterial (immune to fill-light spotlight blobs)
│   ├── tsl-atmosphere.js             # Native scene.fogNode two-layer analytical height fog + Rayleigh/Mie sky dome
│   ├── template-package.json         # Starter package.json with build, verify, capture:4k, capture:2k, capture:8k, and capture:stills-8k scripts
│   └── vite.config.js                # Zero-external-fetch single-file Vite bundling configuration (vite-plugin-singlefile)
├── scripts/                          # Offline Node.js + Playwright + FFmpeg automation scripts
│   ├── _lib.mjs                      # Shared hardware Chrome WebGPU launch flags, local 127.0.0.1 HTML server, and FFmpeg helpers
│   ├── scaffold-scene.mjs            # Creates a ready-to-build scene workspace with all kernel modules and automation scripts
│   ├── verify-webgpu.mjs             # Automated hardware WebGPU audit (hard gates + non-blocking perceptual critic warnings)
│   └── capture-master.mjs            # Deterministic 4K/8K 60 FPS video & native 8K hero still renderer with heartbeats and post-mux verification
├── references/                       # Deep domain playbooks loaded progressively per stage
│   ├── scenario-archetypes-and-lighting.md  # 8 scenario blueprints, 6 lighting regimes, Stage 1 two-tier reference research
│   ├── procedural-3d-and-physics.md         # Multi-part 3D craft, kernel builders, physics stepping, opt-in offline Rapier/BVH libraries
│   ├── tsl-wgsl-shaders-and-post.md         # Three.js r187 WebGPU/TSL shader recipes, volumetrics, water, atmosphere, SSGI, Godrays, dithering
│   ├── cinematography-and-optics.md         # Camera rigs, spherical 180° springs, variable gait, lens optics, off-axis macro auditing
│   ├── generative-audio-and-foley.md        # Procedural music, Karplus-Strong strings, spatial Foley, combustion synth, -55 dBFS / -1 dBTP gates
│   └── webgpu-defects-and-anti-slop.md      # All 17 empirically proven WebGPU/TSL failure modes + Adversarial Art Director critic protocol
└── learnings/                        # Self-compounding memory seeded with real solved WebGPU/realism lessons
    ├── INDEX.md                      # Compact domain-tagged index loaded in Stage 1 + append, dedup, promotion, and sandbox rules
    └── 001–005-*.md                  # Five seeded engineering learnings covering TSL scope, wind, fire, water, foliage, fog, UVs, and rocks
```

---

## Quick Start

### 1. Install as an AI Agent Skill

Install directly with the Skills CLI:

```bash
npx skills add SomSamantray/webgpu-cinema
```

Or clone manually into your agent's global skills directory:

```bash
git clone https://github.com/SomSamantray/webgpu-cinema.git ~/.agents/skills/webgpu-cinema
```

Then invoke `/webgpu-cinema` in your agent chat with any plain-English scene prompt, for example:
> `/webgpu-cinema Create a 60-second 4K60 dusk hike along an alpine cliff trail overlooking a misty valley lake, passing a weathered wooden cabin and ending at a crackling summit bonfire.`

### 2. Use the Scaffold, Audit & Mastering Scripts Directly

```bash
# 1. Scaffold a fresh WebGPU Cinema workspace
node scripts/scaffold-scene.mjs ./my-scene --name my-scene
cd my-scene
npm install

# 2. Build the zero-external-fetch single-file HTML bundle
npm run build

# 3. Run the automated hardware-WebGPU verification audit
npm run verify

# 4. Render 4K 60 FPS H.264 master video + post-mux verification stills
npm run capture:4k

# Optional: Export native 8K (7680x4320) hero stills (recommended check before 8K video)
npm run capture:stills-8k

# Optional: Render 8K 60 FPS H.265/HEVC master video under GPU-safe master8k scaling
npm run capture:8k
```

---

## Requirements

- **Node.js** 18+
- **Google Chrome** with hardware WebGPU support (Metal on macOS, Vulkan on Linux, D3D11/D3D12 on Windows)
- Bundled offline dependencies installed per scaffolded scene: `three@0.187.0`, `vite`, `vite-plugin-singlefile`, `playwright`, and `ffmpeg-static`

## License

MIT License — see [LICENSE](LICENSE) for details.
