---
id: L004
title: CryEngine Root-Locked 3-Tier Botanical Wind Shiver and Spherical Look-Back Camera
date: 2026-12-04
domain: nature
tags: [wind, foliage, camera, nature]
severity: high
framework_version: three 0.187.0
verified_by: [verify-webgpu.mjs, art-director-critic]
promoted_to: [assets/kernel/tsl-wind.js, assets/kernel/geometry-utils.js, assets/kernel/globals.js]
---

## Symptoms
1. Simple `local.x += sin(t)` vertex wind causes plants to slide visibly off their soil roots and rock back and forth in robotic unison.
2. Cartesian `lookAt` target springs (`stepSpring3` on `lookArr`) cut chordally near `camera.position` during wide ~180-degree turns, causing abrupt angular velocity spikes and roll glitches.

## Root Cause & Verified Fix
1. Build all foliage cards with `createArchedFoliageCard()` (baking `aBend = vec4(edgeFlutter, branchPhase, rootWeight, stemLen)` with `rootWeight === 0.000` for `yNorm <= 0.06`) and animate via `applyRootLockedWind()` in `src/kernel/tsl-wind.js` (travelling `mx_noise_float` gusts + arc-length-preserving cantilever bend via `smoothTriWave` + high-frequency `normalLocal` edge shiver).
2. Always verify wind physics with a **locked-camera** slow-motion strip (`overridePos` + `overrideTarget`) so camera motion cannot mask frozen or sliding plants.
3. For wide panoramic turns (> 90 degrees), use `stepSphericalCameraSpring()` in `src/kernel/globals.js` to spring-smooth `[yaw, pitch, roll]` directly and project `lookAt` onto a fixed-radius sphere.
