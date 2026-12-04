---
id: L005
title: 48-Step Volumetric Raymarched Fire, Dual-Phase Flow Water, and Synced Combustion Foley
date: 2026-12-04
domain: universal
tags: [volumetrics, water, audio, universal]
severity: high
framework_version: three 0.187.0
verified_by: [verify-webgpu.mjs, art-director-critic]
promoted_to: [assets/kernel/tsl-volumetrics.js, assets/kernel/tsl-water.js, assets/kernel/audio-engine.js, references/webgpu-defects-and-anti-slop.md]
---

## Symptoms
1. `ConeGeometry` fire shells and stacked sprite planes read as rigid geometric triangles from side and 360-degree angles.
2. `MeshStandardNodeMaterial` on large low-roughness lakes/rivers catches secondary directional fill lights as blown-out circular GGX specular spotlight blobs.
3. Generic filtered noise crackles feel detached from visual flying sparks.

## Root Cause & Verified Fix
1. Use `createRaymarchedFireMaterial()` in `src/kernel/tsl-volumetrics.js` on a `BoxGeometry` (`BackSide`, `AdditiveBlending`, `fog: false`, 48-step `interleavedGradientNoise`-jittered local-space raymarch with curl-noise warp, 3-lobe hearth envelope, and Planckian ramp capped `<= 4.4` HDR).
2. Use `createFlowMappedWaterMaterial()` in `src/kernel/tsl-water.js` (`MeshBasicNodeMaterial({ fog: true })`) with 0.5-cycle dual-phase flow advection, Schlick Fresnel, depth absorption, and strictly capped sun-crest specular glitter (`maxSpec <= 0.32`).
3. Share deterministic `firePopEvents` timestamps between ballistic spark emitters and `scheduleCombustionFoley()` in `src/kernel/audio-engine.js`.
