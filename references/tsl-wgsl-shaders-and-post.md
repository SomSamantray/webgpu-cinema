# Three.js WebGPU, TSL/WGSL Shaders & Post-Processing Playbook

## Table of Contents

1. [Offline-Safe Three.js r187 WebGPU & TSL Imports](#1-offline-safe-threejs-r187-webgpu--tsl-imports)
2. [GPU Compute Storage Buffers (`instancedArray` + `Fn().compute()`)](#2-gpu-compute-storage-buffers-instancedarray--fncompute)
3. [Refractive Water, Glass & Caustics (`viewportSharedTexture` + Beer-Lambert)](#3-refractive-water-glass--caustics-viewportsharedtexture--beer-lambert)
4. [Environmental Shader Recipes (Rayleigh/Mie Sky, Blackbody, LEAN Water)](#4-environmental-shader-recipes-rayleighmie-sky-blackbody-lean-water)
5. [Modular HDR `RenderPipeline` (GTAO, SSGI, Godrays, Bloom, RCAS)](#5-modular-hdr-renderpipeline-gtao-ssgi-godrays-bloom-rcas)
6. [Tone Mapping, Halation, Anamorphic Streaks & Post-OETF 8-Bit Dithering](#6-tone-mapping-halation-anamorphic-streaks--post-oetf-8-bit-dithering)

---

## 1. Offline-Safe Three.js r187 WebGPU & TSL Imports

Every generated browser bundle must load with **zero external network fetches**. Three.js 0.183–0.187 organizes WebGPU core, TSL math/node primitives, and screen-space display passes across three strict import roots:

```js
// 1. Core WebGPU renderer, scene, materials, geometry, math
import * as THREE from 'three/webgpu';

// 2. Core TSL shading language, uniforms, compute, lighting, output transform
import {
  Fn, Loop, If, float, int, uint, vec2, vec3, vec4, mat2,
  uniform, renderGroup, instancedArray, instanceIndex,
  positionWorld, positionLocal, normalWorld, normalView, uv, screenUV,
  cameraPosition, viewportSharedTexture, reflector, normalMap, texture,
  pass, mrt, builtinAOContext, convertToTexture, renderOutput,
  interleavedGradientNoise, luminance, smoothstep, mix, min, max, clamp,
  dot, cross, length, pow, exp, sin, cos, fract, floor, abs,
} from 'three/tsl';

// 3. Explicit offline-safe display pass subpaths ONLY
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
```

**Never import the barrel `three/addons` entrypoint.** The barrel re-exports physics/loader helpers that embed CDN script strings (`cdn.jsdelivr.net`, Ammo/Rapier/Draco WASM URLs), breaking single-file offline builds and failing the zero-external-fetch audit.

---

## 2. GPU Compute Storage Buffers (`instancedArray` + `Fn().compute()`)

For high-density particle systems (10k–250k rain streaks, snow, ash, sparks, marine snow, curl-noise plumes, or boid flocks), keep simulation entirely on the GPU via WebGPU storage buffers with **zero CPU readback**:

```js
const COUNT = 32768;
const posBuffer = instancedArray(COUNT, 'vec3');
const velBuffer = instancedArray(COUNT, 'vec3');
const ageBuffer = instancedArray(COUNT, 'float');

const uDt = g(1 / 60);
const uSeed = g(42.0);

// Deterministic seeded t = 0 reset compute kernel (called inside resetSim!)
const computeInit = Fn(() => {
  const idx = instanceIndex.toFloat();
  const h1 = fract(sin(idx.mul(12.9898).add(uSeed)).mul(43758.5453));
  const h2 = fract(sin(idx.mul(78.233).add(uSeed)).mul(43758.5453));
  const h3 = fract(sin(idx.mul(39.346).add(uSeed)).mul(43758.5453));
  posBuffer.element(instanceIndex).assign(vec3(h1.sub(0.5).mul(30.0), h2.mul(14.0), h3.sub(0.5).mul(30.0)));
  velBuffer.element(instanceIndex).assign(vec3(0.0, -4.5, 0.0));
  ageBuffer.element(instanceIndex).assign(h1);
})().compute(COUNT);

// Fixed-timestep integration compute kernel (gravity + drag + deterministic wrap)
const computeStep = Fn(() => {
  const pos = posBuffer.element(instanceIndex);
  const vel = velBuffer.element(instanceIndex);
  vel.y.subAssign(float(9.81).mul(uDt));
  vel.mulAssign(exp(float(-0.35).mul(uDt))); // air drag
  pos.addAssign(vel.mul(uDt));
  If(pos.y.lessThan(0.0), () => {
    pos.y.assign(14.0);
    vel.y.assign(-4.5);
  });
})().compute(COUNT);
```

Bind `posBuffer.element(instanceIndex)` directly inside a `MeshStandardNodeMaterial` or `SpriteNodeMaterial` `positionNode`, set `instancedMesh.frustumCulled = false`, and run `await renderer.computeAsync(computeInit)` inside `resetSim()` followed by fixed-`dt` `await renderer.computeAsync(computeStep)` inside `stepSim(dt)`.

---

## 3. Refractive Water, Glass & Caustics (`viewportSharedTexture` + Beer-Lambert)

### Order-Aware Refraction Without Manual FBOs
In Three.js WebGPU, `viewportSharedTexture()` captures the opaque scene rendered behind transparent objects automatically. Assign a distorted sample to `material.backdropNode` for crystal-clear refractive glass, lenses, water columns, or liquid jets:

```js
const waterMat = new THREE.MeshPhysicalNodeMaterial({
  roughness: 0.08,
  metalness: 0.0,
  transparent: true,
  opacity: 0.94,
});
// Subtle normal-driven screen-space refraction clamped safely inside [0.002, 0.998]
const refractOffset = normalView.xy.mul(0.022);
const refractedUV = clamp(screenUV.add(refractOffset), vec2(0.002), vec2(0.998));
const behindScene = viewportSharedTexture(refractedUV).rgb;

// Beer-Lambert optical absorption tinting deeper paths emerald/teal
const opticalDepth = float(1.4); // replace with sceneDepth - linearDepth for volumetric pools
const transmittance = exp(vec3(-0.42, -0.14, -0.06).mul(opticalDepth));
waterMat.backdropNode = vec4(behindScene.mul(transmittance), float(1.0));
```

### Dual-Wave Underwater & Pool Caustics
Project crisp shimmering caustics onto submerged floors, pool basins, and damp walls by interfering two counter-drifting sinusoidal/Worley caustic lattices sharpened with a safe power curve:

```js
const causticPattern = Fn(([worldXZ, t]) => {
  const p1 = worldXZ.mul(1.85).add(vec2(t.mul(0.42), t.mul(-0.27)));
  const p2 = worldXZ.mul(2.35).add(vec2(t.mul(-0.31), t.mul(0.39)));
  const w1 = sin(p1.x.add(sin(p1.y.mul(1.3)))).mul(cos(p1.y.sub(cos(p1.x.mul(1.1)))));
  const w2 = sin(p2.x.sub(cos(p2.y.mul(1.4)))).mul(cos(p2.y.add(sin(p2.x.mul(1.2)))));
  const ridge = float(1.0).sub(abs(w1.add(w2).mul(0.5)));
  return pow(max(ridge, float(1e-4)), float(5.5));
});
```

---

## 4. Environmental Shader Recipes (Rayleigh/Mie Sky, Blackbody, LEAN Water)

### 4.1 Physically Motivated Rayleigh + Henyey-Greenstein Mie Sky Dome
Always set `fog: false` and `depthWrite: false` on sky domes. Compute zenith-to-horizon Rayleigh scattering paired with a forward-peaked Henyey-Greenstein Mie solar/lunar halo (`g = 0.78`):

```js
const skyShader = Fn(([viewDir, sunDir]) => {
  const dir = viewDir.div(max(length(viewDir), float(1e-4)));
  const elev = clamp(dir.y, float(0.0), float(1.0));
  const cosTheta = clamp(dot(dir, sunDir), float(-1.0), float(1.0));
  // Rayleigh horizon density gradient
  const horizonT = pow(float(1.0).sub(elev), float(3.2));
  const skyCol = mix(uZenithColor, uHorizonColor, horizonT).toVar();
  // Henyey-Greenstein Mie lobe (g = 0.78)
  const gVal = float(0.78);
  const g2 = gVal.mul(gVal);
  const denom = pow(max(float(1.0).add(g2).sub(gVal.mul(2.0).mul(cosTheta)), float(1e-4)), float(1.5));
  const mie = float(1.0).sub(g2).div(denom.mul(12.566));
  skyCol.addAssign(uSunGlowColor.mul(min(mie, float(6.0)).mul(0.18)));
  return skyCol;
});
```

### 4.2 Planckian Blackbody Incandescence (`1000K–6500K`)
For sparks, welding arcs, furnace embers, magma, or fire cores, drive color and HDR intensity monotonically from normalized heat `h ∈ [0, 1]`:
- `h = 0.0 -> 0.35`: dark cherry (`vec3(0.45, 0.04, 0.005)`) -> bright ember orange (`vec3(2.2, 0.48, 0.05)`)
- `h = 0.35 -> 0.75`: molten gold (`vec3(3.8, 1.85, 0.35)`) -> hot yellow-white (`vec3(5.5, 4.4, 2.2)`)
- `h = 0.75 -> 1.00`: blazing blue-white arc core (`vec3(7.0, 7.8, 9.5)`) — paired with `AgXToneMapping` so peaks desaturate naturally to white instead of clipping into radioactive yellow.

### 4.3 LEAN / Toksvig Grazing-Angle Water Roughness Preservation
Distant ocean or basin ripples alias into shimmering static unless effective roughness increases with camera distance and grazing angle:
```js
const distFade = smoothstep(float(12.0), float(140.0), length(positionWorld.sub(cameraPosition)));
const safeRoughness = mix(float(0.04), float(0.28), distFade);
```

---

## 5. Modular HDR `RenderPipeline` (GTAO, SSGI, Godrays, Bloom, RCAS)

The micro-kernel (`assets/kernel/pipeline.js`) constructs a clean, quality-tiered `THREE.RenderPipeline`:

1. **MRT Normal + Depth Pre-Pass (`pass(scene, camera)` with `mrt({ output: normalView })`):**
   - Feeds `ao(prePassDepth, prePassNormal, camera)` (`GTAONode`) + `denoise(aoPass.getTextureNode(), prePassDepth, prePassNormal, camera)` (`DenoiseNode`).
   - Always wrap `denoisePass` with `convertToTexture(denoisePass)` before calling `.sample(screenUV).r` — `DenoiseNode` itself has no `.sample()` method!
   - Optional `ssgi(sceneColor, prePassDepth, prePassNormal, camera)` adds real indirect color bleed for enclosed architectural interiors.
2. **Main HDR Scene Pass (`pass(scene, camera, { samples })`):**
   - `samples: 4` in `audit` and `master`, configurable (`2` or `4`) in `live`.
   - Injects `scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r)` so AO darkens indirect/ambient lighting cleanly without crushing direct sunlit highlights.
3. **Luminance-Capped Physical Bloom (`BloomNode`):**
   - Override `glow.highPassFn` with a soft luminance cap (`bloomCap = g(6.0)`) so intense sparks (`HDR 8.0`) or neon signage form luminous halos without blowing out into solid white blobs.
4. **Optional Volumetric Shafts (`GodraysNode`) & Rack-Focus DoF (`DepthOfFieldNode`):**
   - Enable when motivated by sunbeams, window shafts, or telephoto macro staging.
5. **AMD FidelityFX RCAS (`sharpen(hdrColor, strength, true).getTextureNode()`):**
   - Always pass `denoise = true` as the 3rd argument so high-contrast HDR light edges never produce dark ringing halos!
6. **Quality Preset Switching (`setQuality('live' | 'audit' | 'master')`):**
   - Changing MSAA sample counts or pass topology on an active `RenderPipeline` requires cleanly rebuilding the pipeline (and disposing previous targets) rather than mutating sample fields in place. `assets/kernel/pipeline.js` exposes `rebuildForQuality(mode)` specifically for this.

---

## 6. Tone Mapping, Halation, Anamorphic Streaks & Post-OETF 8-Bit Dithering

### AgX vs ACES Filmic Tone Mapping
- **`THREE.AgXToneMapping` (Default):** Preserves realistic highlight desaturation toward neutral white on bright neon, fire, sunset clouds, and incandescent sparks without ACES's magenta-to-orange or blue-to-violet hue skew.
- **`THREE.ACESFilmicToneMapping`:** Use when intentionally targeting punchy, high-contrast theatrical cinema grading with deep shadow toe roll-off.

### Red-Channel Film Halation & Continuous 2px Anamorphic Streaks
- **Halation:** In linear HDR space before tone mapping, isolate ultra-bright highlights (`max(col - 1.2, 0.0)`) and add a soft wide blur heavily weighted to the red/orange emulsion scatter channel (`vec3(1.0, 0.24, 0.06)` at `0.10–0.18` gain).
- **Anamorphic Horizontal Streaks:** Sample a **tightly spaced 6-pair (~2px step) horizontal kernel** (`offsets = [0.0008, 0.0017, 0.0028, 0.0041, 0.0056, 0.0074]`) above a high HDR threshold (`> 1.45`) tinted subtly cool-blue or warm-gold to match lens coating. Never use 3–4 widely spaced taps — wide gaps render visible ghost copies of lamps!

### Critical: Post-OETF 8-Bit Anti-Banding Dithering (`outputColorTransform = false`)
By default, `THREE.RenderPipeline` runs tone mapping and linear-to-sRGB OETF **after** `pipeline.outputNode`. Applying `±0.5/255` quantization dither in linear HDR space before sRGB encoding gets amplified ~12.92× in dark shadows by the sRGB curve, creating ugly shadow speckle while failing to eliminate sky banding!

**Correct Three.js r187 ordering (built into `assets/kernel/pipeline.js`):**
```js
pipeline.outputColorTransform = false;

const displayColor = renderOutput(gradedHdrNode); // runs renderer.toneMapping + Linear->sRGB OETF

// Apply exact ±0.5/255 triangular/IGN quantization dither in post-OETF sRGB space
const ditheredOutput = Fn(() => {
  const srgb = displayColor.rgb;
  const ign1 = interleavedGradientNoise(screenUV.mul(uResolution).add(uTime.mul(13.7)));
  const ign2 = interleavedGradientNoise(screenUV.mul(uResolution).add(vec2(17.3, 29.1)).add(uTime.mul(13.7)));
  const triDither = ign1.sub(ign2).mul(float(0.75 / 255.0)); // zero-mean triangular PDF
  return vec4(clamp(srgb.add(triDither), vec3(0.0), vec3(1.0)), float(1.0));
});

pipeline.outputNode = ditheredOutput();
```
This eliminates 8-bit sky and fog gradient banding in H.264 `yuv420p` masters with mathematically zero dark-shadow noise amplification!

---

## 7. Built-In v2 Volumetric, Water, Atmosphere & `master8k` Kernel Modules

- **`src/kernel/tsl-volumetrics.js`:**
  - `createRaymarchedFireMaterial({ uTime, uWindGust, boxHalfSize, steps = 48, maxHdr = 4.4 })` — local-space slab-intersected raymarching (`modelWorldMatrixInverse`), `interleavedGradientNoise(screenCoordinate.xy)` jitter, `Loop(48)`, wind S-curve + `mx_noise_vec3` curl warp, 3-lobe hearth core, Planckian ramp clamped `<= 4.4`, `BackSide`, `AdditiveBlending`, `fog: false`.
  - `createVolumetricPlumeMaterial({ uTime, boxHalfSize, tint, densityScale, steps = 28 })` — generalized 3D volumetric steam, smoke, or localized mist box.
- **`src/kernel/tsl-water.js`:**
  - `createFlowMappedWaterMaterial({ uTime, flowDir, deepColor, shallowColor, skyHorizonColor, skyZenithColor, sunDir, maxSpec = 0.32, shoreMaskNode })` — dual-phase 0.5-cycle flow advection on `MeshBasicNodeMaterial({ fog: true })` with Schlick Fresnel, LEAN/Toksvig distance-attenuated ripple normals, depth absorption, shoreline foam, and strictly capped sun glitter immune to secondary fill-light GGX circular spotlight blobs.
- **`src/kernel/tsl-atmosphere.js`:**
  - `applyTwoLayerHeightFog(scene, opts)` — assigns `scene.fog = null; scene.fogNode = fog(fogColorNode, fogFactorNode)` using functional `select(cond, a, b)` from `three/tsl` (never `.select()`) for delayed aerial perspective + low-elevation valley mist.
  - `createRayleighMieSkyDome(opts)` — procedural Rayleigh/Mie sky dome with `fog: false` and `BackSide`.
- **`src/kernel/pipeline.js` (`master8k`, Deterministic `SSGINode`, `GodraysNode`):**
  - `QUALITY_PRESETS.master8k` drops MSAA to `2x`, AO/SSGI scale to `0.5x`, and Godrays to `0.35x` so native `7680x4320` renders stay well inside hardware VRAM/attachment limits.
  - `enableSSGI: true` uses Three.js r187 `ssgi(sceneColor, prePassDepth, prePassNormal, camera)` with `useTemporalFiltering = false` (mandatory for deterministic non-monotonic seek parity!) and reads separate `ssgiPass.getAONode()` and `ssgiPass.getGINode()` outputs.
  - `godraysOptions: { light, density, maxDensity, blendColor }` wires `godrays(prePassDepth, camera, light)` composited through `depthAwareBlend()` to prevent edge light-leaking.

