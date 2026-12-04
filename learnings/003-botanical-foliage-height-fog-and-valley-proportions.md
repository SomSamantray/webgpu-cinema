---
id: L003
title: Mipmap-Safe Botanical Foliage, Native scene.fogNode Height Fog, and Sightline Asymmetry
date: 2026-12-04
domain: nature
tags: [foliage, atmosphere, nature, tsl]
severity: high
framework_version: three 0.187.0
verified_by: [verify-webgpu.mjs, art-director-critic]
promoted_to: [assets/kernel/proc-textures.js, assets/kernel/tsl-atmosphere.js, references/webgpu-defects-and-anti-slop.md]
---

## Symptoms
1. Solid cone trees and disc flowers read as flat geometric programmer art; thin alpha-cutout strokes vanish under mipmapping at distance.
2. Uniform `THREE.FogExp2` washes out dark foreground contrast while failing to separate valley mist from distant mountain ranges.
3. Calling `.select()` as a method on TSL comparison nodes fails in r187; symmetric `Math.abs(x - valleyCenterX)` terrain envelopes accidentally raise hills blocking valley vistas.

## Root Cause & Verified Fix
1. Use `createBotanicalSprayTexture()` (`512x512`, `4.6–5.8px` overlapping needle/leaf strokes, `alphaTest: 0.32`) on multi-plane arched frond cards (`createArchedFoliageCard` / `createBotanicalTuftGeometry`) with root-to-tip vertex AO and natural desaturated hues.
2. Use `applyTwoLayerHeightFog(scene, opts)` from `src/kernel/tsl-atmosphere.js` (`scene.fog = null; scene.fogNode = fog(...)` using functional `select(cond, a, b)` from `three/tsl`) and keep `fog: false` on sky domes and distant mist ribbons.
3. Use directional signed distance (`valleyCenterX - x`) for asymmetric ridge/valley envelopes so vistas stay open toward focal water or skyline landmarks.
