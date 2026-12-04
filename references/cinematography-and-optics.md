# Physical Cinematography, Camera Rigs & Lens Optics Playbook

## Table of Contents

1. [Why Physical Camera Rigs Beat Static Splines](#1-why-physical-camera-rigs-beat-static-splines)
2. [Five Physical Camera Rig Archetypes](#2-five-physical-camera-rig-archetypes)
3. [Real Lens Optics & Pre-Scaled Distortion](#3-real-lens-optics--pre-scaled-distortion)
4. [Visual Storytelling, Framing & Temporal Pacing](#4-visual-storytelling-framing--temporal-pacing)
5. [Deterministic Camera Overrides for Off-Axis Macro Auditing](#5-deterministic-camera-overrides-for-off-axis-macro-auditing)

---

## 1. Why Physical Camera Rigs Beat Static Splines

A camera gliding at constant velocity along a mathematically rigid `CatmullRomCurve3` immediately screams "computer graphics," even when every shader in the scene is photorealistic. Real cameras have **mass, inertia, optical breathing, and physical support structures** — a human torso stepping onto wet concrete, a Steadicam sled damped by springs, a banked FPV airframe carving through air density, or a heavy tripod dolly accelerating out of rest.

Every camera rig must also integrate deterministically inside `stepSim(dt, t)` (with full reset inside `resetSim()`) so non-monotonic audit jumps and sequential 60 FPS video mastering land on the exact same camera matrix.

---

## 2. Five Physical Camera Rig Archetypes

### 2.1 Spring-Mass-Damper Steadicam / Handheld Gimbal
Drive a desired spline anchor `targetPos(t)` and `targetLook(t)`, then pull the actual camera through a second-order critically-or-slightly-underdamped spring integrator (`omega = 4.5–7.5 rad/s`, `zeta = 0.82–0.95`) layered with low-frequency multi-octave Perlin/sinusoidal operator breath (`0.18 Hz`–`0.42 Hz` pitch/roll micro-drift, `< 0.4°`):

```js
// Second-order spring-damper step inside stepSim(dt)
function stepSpring3(pos, vel, target, omega, zeta, dt) {
  const f = 1 + 2 * dt * zeta * omega;
  const oo = omega * omega;
  const hoo = dt * oo;
  const hhoo = dt * hoo;
  const detInv = 1 / (f + hhoo);
  for (let i = 0; i < 3; i++) {
    const x = f * pos[i] + dt * vel[i] + hhoo * target[i];
    const v = vel[i] + hoo * (target[i] - pos[i]);
    pos[i] = x * detInv;
    vel[i] = v * detInv;
  }
}
```
Notice this semi-implicit exact damped spring never explodes at any timestep and feels silky and weighty in both `1.0x` and `0.25x` slow-motion!

### 2.2 Chest-Mounted / Eye-Level Human Gait Biomechanics (Phase-Locked to Audio)
Human walking is **never** a symmetric `sin(2 * PI * f * t)` bob. Real footsteps have a sharp, heavy **heel-strike impact trough**, a smooth mid-stance rise over the planted leg, alternating left/right lateral weight shift at half the vertical frequency, subtle torso roll toward the planted foot, and slight forward deceleration impulse right at heel contact:

```js
// Exact biomechanical gait phase generator shared by camera AND footstep audio!
export const STEP_CADENCE_HZ = 1.65; // ~1.65 steps/sec brisk walk

export function getFootstepTimes(startSec, endSec) {
  const times = [];
  const stepPeriod = 1 / STEP_CADENCE_HZ;
  for (let t = startSec; t <= endSec + 1e-6; t += stepPeriod) {
    times.push(Number(t.toFixed(4)));
  }
  return times;
}

export function evaluateHumanGait(t, walkWeight = 1.0) {
  const phase = t * STEP_CADENCE_HZ; // integer phase = exact heel-strike impact!
  const frac = phase - Math.floor(phase);
  const strideSide = Math.floor(phase) % 2 === 0 ? 1 : -1;

  // Sharp heel-strike trough at frac = 0.0 -> smooth vault peak around frac = 0.55
  const impactDrop = -Math.exp(-frac * 14.0) * 0.022;
  const vaultRise = Math.sin(frac * Math.PI) * 0.034;
  const bobY = (impactDrop + vaultRise) * walkWeight;

  // Lateral weight shift + subtle shoulder roll at half-frequency (full 2-step stride)
  const strideAngle = phase * Math.PI;
  const swayX = Math.sin(strideAngle) * 0.032 * walkWeight;
  const rollZ = (-Math.sin(strideAngle) * 0.016 + strideSide * impactDrop * 0.35) * walkWeight;
  const pitchImpact = impactDrop * 0.45 * walkWeight;

  return { bobY, swayX, rollZ, pitchImpact };
}
```
**Audio-Visual Sync Contract:** Derive footstep audio trigger timestamps from the exact same `getFootstepTimes()` function so every vertical heel-strike trough aligns within `< 1` frame (`16.67 ms`) of its synthesized boot transient! Expose the computed max offset in `window.__scene.diagnostics()`.

### 2.3 Banked Aerial / FPV Drone Splines
Compute curve velocity `T = normalize(p(t + ε) - p(t - ε))` and lateral curvature acceleration `A_lat = (p(t + ε) - 2*p(t) + p(t - ε)) / ε²`. Project `A_lat` onto the horizontal right vector `R = normalize(T × worldUp)` and drive roll bank angle `bankTarget = clamp(-dot(A_lat, R) * bankGain, -0.55, 0.55)` through a spring damper (`omega = 4.0, zeta = 0.85`). Add subtle pitch-down nose tilt proportional to forward acceleration and gentle air-turbulence micro-buffet.

### 2.4 Tripod Dolly, Crane & Dolly-Zoom (Vertigo Reveal)
- **Ease-in / Ease-out Inertia:** Never start or stop a tripod pan or dolly linearly; wrap progress with quintic smootherstep `u³(u(6u - 15) + 10)` or physical acceleration ramps so the shot settles with heavy fluid-head damping.
- **Dolly-Zoom:** Keep a hero focal subject at constant apparent screen height `H = 2 * d * tan(fov / 2)` while moving camera distance `d(t)` and solving `fov(t) = 2 * atan(H / (2 * d(t)))` simultaneously — compressing or expanding the background space dramatically.

### 2.5 Macro Slider / Horology & Tabletop Cinematography
For intimate interior scenes (watchmaker's bench, laboratory manifold, bonsai terrarium), move at slow, deliberate `0.08–0.25 m/s` on a `50mm–85mm` equivalent vertical FOV (`24°–36°`) with shallow gear-damped **rack focus** shifting focal distance smoothly from foreground anchor (`1.2m`) to midground subject (`3.8m`) on a dramatic cue.

---

## 3. Real Lens Optics & Pre-Scaled Distortion

### Focal-Length Choice by Scenario
- **Wide-Angle Bodycam / Immersive Alley / Tight Interior (`18mm–24mm` equiv -> `56°–72°` vertical FOV on 16:9):** Amplifies vertical canyon height, foreground proximity parallax, and speed sensation.
- **Classic Anamorphic / Cinema Standard (`35mm–50mm` equiv -> `34°–46°` vertical FOV):** Balanced architectural geometry with minimal edge stretching and natural depth proportions.
- **Telephoto / Monumental Scale Compression (`75mm–135mm` equiv -> `16°–26°` vertical FOV):** Stacks distant mountain ridges, skyscrapers, or spacecraft structures massively behind foreground silhouettes.

### Pre-Scaled Brown-Conrady Barrel Distortion (Zero Edge Clamping!)
Naive barrel distortion (`distUV = centered * (1 + k * r²) + 0.5`) pushes corner UVs outside `[0, 1]`, clamping and smearing border pixels along all four edges of a 2K/4K video! Always pre-scale inward by `1 / (1 + k * 0.52)` so corners stay strictly inside `[0.001, 0.999]`:

```js
const centered = screenUV.sub(vec2(0.5, 0.5));
const r2 = dot(centered, centered);
const k = float(0.04); // 0.0 for rectilinear architectural lenses; 0.03-0.06 for wide bodycam
const preScale = float(1.0).div(float(1.0).add(k.mul(0.52)));
const distUV = centered.mul(preScale.mul(float(1.0).add(r2.mul(k)))).add(vec2(0.5, 0.5));
```

### Subtle Corner Chromatic Aberration, Vignette & Sensor Grain
- **Radial CA:** Only visible near lens corners (`caShift = centered * r2 * 0.0022`); keep center sharp and chromatic-free.
- **Optical Vignette:** Gentle cosine-fourth roll-off (`mix(0.80, 1.0, smoothstep(0.84, 0.18, r2))`), never a dark circular tunnel.
- **Restrained Sensor / Film Micro-Grain:** Attenuate grain in deep shadows (`< 0.08` luma) and bright highlights (`> 0.85` luma) so 4K detail and dark skies remain clean (`strength 0.006–0.012`).

---

## 4. Visual Storytelling, Framing & Temporal Pacing

- **Act-Based Framing Beats (20s Reference Cadence):**
  - `0.0s–1.2s`: Smooth exposure/fade-in already in motion (never open on a dead frozen tripod hold unless explicitly motivated).
  - `1.2s–6.5s` (Act 1): Establish tactile foreground material & atmospheric motion (e.g., passing a leaking pipe, sweeping past sunlit dust motes, or banking over a ridge).
  - `6.5s–13.5s` (Act 2): Peak world density — graze past the richest hero zone (shop interior + sparks, workbench gear train, reef thermal vent) with deliberate slight glance/pan toward the focal action.
  - `13.5s–18.8s` (Act 3): Spatial expansion & horizon release — emerge from confinement into open sky, reflective water basin, or monumental architectural vista.
  - `18.8s–20.0s`: Gentle optical hold and smooth fade/loop cadence.
- **Live Free-Look Offset vs Master Capture:** In interactive `live` mode, allow subtle clamped pointer-drag or mouse look-around (`±18°` yaw, `±10°` pitch) damped smoothly back to center on loop wrap; in `audit` and `master` modes (`?capture=1`), zero out manual pointer offsets so renders are 100% deterministic.

---

## 5. Deterministic Camera Overrides for Off-Axis Macro Auditing

Every scene's `renderAt(t, opts)` (provided by `assets/kernel/sim-clock.js`) supports optional `overridePos`, `overrideTarget`, `overrideFov`, and `hud` flags. When populating `window.__scene.manifest.macros`, position each macro camera **35°–75° off-axis** from the main camera's line of sight and `1.0m–3.5m` from each foreground hero subject (fluid streams, interiors, reflective pool shorelines, mechanical assemblies). If an asset is secretly a camera-facing 2D billboard or thin flat box, an off-axis macro pose exposes it immediately during `verify-webgpu.mjs`.

---

## 6. Spherical 180-Degree Look-Back Springs, Variable Gait & 360-Degree Coverage

- **Spherical `[yaw, pitch, roll]` spring (`stepSphericalCameraSpring` in `src/kernel/globals.js`):** Never use Cartesian 3D `stepSpring3` on a `lookAt` target point when turning `> 90°` (such as a `170°–195°` trail look-back) — Cartesian interpolation cuts chordally near `camera.position`, producing abrupt spin/roll spikes. Use `stepSphericalCameraSpring()` to unwrap shortest-arc yaw, damp `[yaw, pitch, roll]`, and project `lookAt` onto a fixed-radius sphere (`12m`).
- **Variable-speed gait integration (`integrateVariableGaitPhase` in `src/kernel/globals.js`):** Couples stride phase, head bob, lateral sway, and footstep trough events directly to instantaneous walking speed (`speedMetersPerSec`) so footsteps pause cleanly during scenic stops and accelerate naturally when hiking resumes.
- **Automated 360-degree yaw coverage gate:** `renderAt()` returns `cameraYawDeg`, and `verify-webgpu.mjs` samples yaw across the entire timeline. Whenever the camera turns more than `90°`, manifest `beats` and `macros` MUST include side/rear/look-back angles covering the panorama so bald back-of-trail or unmodeled rear walls are caught before mastering.

