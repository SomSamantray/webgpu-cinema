import * as THREE from 'three/webgpu';
import {
  Fn,
  positionWorld,
  cameraPosition,
  mx_fractal_noise_float,
  vec2,
  vec3,
  float,
  fract,
  abs,
  mix,
  dot,
  max,
  min,
  pow,
  length,
  smoothstep,
  clamp as tslClamp,
} from 'three/tsl';

/**
 * Dual-phase flow-mapped outdoor water material built on `MeshBasicNodeMaterial({ fog: true })`.
 *
 * Why MeshBasicNodeMaterial:
 * - Completely immune to unmotivated circular GGX specular spotlight blobs from secondary
 *   directional fill lights on large outdoor lakes/rivers/oceans.
 * - Preserves full native `scene.fogNode` atmospheric height-fog blending (`fog: true`).
 * - Advects two 0.5-cycle-offset noise phases blended by triangle wave `abs(phase0 * 2 - 1)`
 *   for seamless infinite current flow without pulsing or texture resets.
 */
export function createFlowMappedWaterMaterial({
  uTime,
  flowDir = [0.65, 0.76],
  flowSpeed = 0.22,
  waveScale = 0.14,
  deepColor = [0.028, 0.065, 0.125],
  shallowColor = [0.065, 0.145, 0.195],
  skyHorizonColor = [0.58, 0.44, 0.46],
  skyZenithColor = [0.11, 0.15, 0.26],
  sunDir = [0.65, 0.22, -0.72],
  sunColor = [1.0, 0.78, 0.55],
  maxSpec = 0.32,
  shoreMaskNode = null,
} = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({
    fog: true,
    transparent: false,
  });

  const fLen = Math.hypot(flowDir[0], flowDir[1]) || 1.0;
  const fDir = vec2(flowDir[0] / fLen, flowDir[1] / fLen);

  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1.0;
  const sDir = vec3(sunDir[0] / sLen, sunDir[1] / sLen, sunDir[2] / sLen);

  const cDeep = vec3(deepColor[0], deepColor[1], deepColor[2]);
  const cShallow = vec3(shallowColor[0], shallowColor[1], shallowColor[2]);
  const cSkyHor = vec3(skyHorizonColor[0], skyHorizonColor[1], skyHorizonColor[2]);
  const cSkyZen = vec3(skyZenithColor[0], skyZenithColor[1], skyZenithColor[2]);
  const cSun = vec3(sunColor[0], sunColor[1], sunColor[2]);

  mat.colorNode = Fn(() => {
    const wp = positionWorld;
    const toCam = cameraPosition.sub(wp);
    const dist = max(length(toCam), float(1e-4));
    const V = toCam.div(dist);

    // Dual-phase 0.5-cycle flow advection (zero pop, continuous current motion)
    const cycle = uTime.mul(float(flowSpeed));
    const phase0 = fract(cycle);
    const phase1 = fract(cycle.add(float(0.5)));
    const blend = abs(phase0.mul(float(2.0)).sub(float(1.0)));

    const baseXZ = wp.xz.mul(float(waveScale));
    const uv0 = baseXZ.sub(fDir.mul(phase0.mul(float(3.2))));
    const uv1 = baseXZ.sub(fDir.mul(phase1.mul(float(3.2))));

    const n0 = mx_fractal_noise_float(vec3(uv0.x, uv0.y, float(0.4)), 3, 2.05, 0.52);
    const n1 = mx_fractal_noise_float(vec3(uv1.x, uv1.y, float(4.7)), 3, 2.05, 0.52);
    const waveA = mix(n0, n1, blend);

    const fineUV0 = baseXZ.mul(float(2.8)).sub(fDir.mul(phase0.mul(float(6.4))));
    const fineUV1 = baseXZ.mul(float(2.8)).sub(fDir.mul(phase1.mul(float(6.4))));
    const waveB = mix(
      mx_fractal_noise_float(vec3(fineUV0.x, fineUV0.y, float(9.2)), 2, 2.0, 0.5),
      mx_fractal_noise_float(vec3(fineUV1.x, fineUV1.y, float(13.5)), 2, 2.0, 0.5),
      blend,
    );

    // LEAN / Toksvig distance-attenuated ripple normals (prevents far-field static shimmer)
    const distAtten = mix(float(1.0), float(0.25), smoothstep(float(18.0), float(160.0), dist));
    const nx = waveA.mul(float(0.18)).add(waveB.mul(float(0.08))).mul(distAtten);
    const nz = waveB.mul(float(0.16)).sub(waveA.mul(float(0.09))).mul(distAtten);
    const rawN = vec3(nx, float(1.0), nz);
    const N = rawN.div(max(length(rawN), float(1e-4)));

    // Schlick Fresnel reflection (F0 = 0.02 for water)
    const ndotv = tslClamp(dot(N, V), float(0.0), float(1.0));
    const fresnel = float(0.02).add(float(0.98).mul(pow(max(float(1.0).sub(ndotv), float(1e-4)), float(5.0))));

    // Reflected sky gradient (dark zenith overhead -> warm horizon at grazing angles)
    const reflY = tslClamp(V.y.add(N.x.mul(float(0.25))), float(0.0), float(1.0));
    const skyRefl = mix(cSkyHor, cSkyZen, pow(max(reflY, float(1e-4)), float(0.55)));

    // Depth absorption & optional shore foam
    const shallowFactor = shoreMaskNode
      ? tslClamp(shoreMaskNode, float(0.0), float(1.0))
      : smoothstep(float(0.45), float(0.85), waveA.mul(float(0.5)).add(float(0.5))).mul(float(0.35));
    const bodyCol = mix(cDeep, cShallow, shallowFactor);

    // Strictly capped sun-crest specular glitter (zero circular spotlight blobs)
    const halfRaw = sDir.add(V);
    const H = halfRaw.div(max(length(halfRaw), float(1e-4)));
    const ndoth = tslClamp(dot(N, H), float(0.0), float(1.0));
    const specRaw = pow(max(ndoth, float(1e-4)), float(140.0)).mul(float(0.85));
    const safeSpec = min(specRaw, float(maxSpec)).mul(cSun);

    const waterCol = mix(bodyCol, skyRefl, tslClamp(fresnel.mul(float(0.88)), float(0.0), float(0.88))).add(safeSpec);

    // Subtle animated shoreline foam where shoreMaskNode approaches 1
    if (shoreMaskNode) {
      const foamNoise = smoothstep(float(0.32), float(0.75), waveB.mul(float(0.5)).add(float(0.5)));
      const foam = smoothstep(float(0.72), float(0.98), shoreMaskNode).mul(foamNoise).mul(float(0.45));
      return mix(waterCol, vec3(0.82, 0.85, 0.88), foam);
    }

    return waterCol;
  })();

  return mat;
}
