import * as THREE from 'three/webgpu';
import {
  Fn,
  fog,
  select,
  positionWorld,
  positionLocal,
  cameraPosition,
  vec3,
  float,
  exp,
  pow,
  dot,
  max,
  length,
  smoothstep,
  mix,
  clamp as tslClamp,
} from 'three/tsl';

/**
 * Native `scene.fogNode` two-layer analytical height fog + distant aerial perspective.
 *
 * Features:
 * - Preserves crisp dark foreground contrast (`aerialStart` delay before aerial haze begins).
 * - Separates low valley/street mist from far-range mountain/skyline depth.
 * - Uses functional `select(cond, a, b)` from `three/tsl` (never `.select()`).
 */
export function applyTwoLayerHeightFog(
  scene,
  {
    valleyElevation = 8.0,
    valleyFalloff = 0.055,
    valleyDensity = 0.011,
    valleyStart = 55.0,
    aerialStart = 45.0,
    aerialDensity = 0.0011,
    valleyColor = [0.34, 0.39, 0.49],
    aerialColor = [0.29, 0.34, 0.45],
    horizonWarmColor = [0.68, 0.47, 0.39],
    sunDir = [0.65, 0.22, -0.72],
    maxFog = 0.92,
  } = {},
) {
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1.0;
  const sDir = vec3(sunDir[0] / sLen, sunDir[1] / sLen, sunDir[2] / sLen);
  const cValley = vec3(valleyColor[0], valleyColor[1], valleyColor[2]);
  const cAerial = vec3(aerialColor[0], aerialColor[1], aerialColor[2]);
  const cWarm = vec3(horizonWarmColor[0], horizonWarmColor[1], horizonWarmColor[2]);

  const fogFactorNode = Fn(() => {
    const delta = positionWorld.sub(cameraPosition);
    const dist = max(length(delta), float(1e-4));

    // Layer 1: distant aerial perspective (delayed past aerialStart to keep foreground crisp)
    const aerialDist = max(dist.sub(float(aerialStart)), float(0.0));
    const aerialFog = float(1.0).sub(exp(aerialDist.mul(float(-aerialDensity))));

    // Layer 2: low-elevation analytical height mist (safe against zero-delta division via select)
    const valleyDist = max(dist.sub(float(valleyStart)), float(0.0));
    const hBelow = max(float(valleyElevation).sub(positionWorld.y), float(0.0));
    const heightWeight = select(
      positionWorld.y.lessThan(float(valleyElevation)),
      float(1.0).sub(exp(hBelow.mul(float(-valleyFalloff)))),
      float(0.0),
    );
    const valleyFog = float(1.0).sub(exp(valleyDist.mul(float(-valleyDensity)).mul(heightWeight)));

    return tslClamp(max(aerialFog, valleyFog), float(0.0), float(maxFog));
  })();

  const fogColorNode = Fn(() => {
    const delta = positionWorld.sub(cameraPosition);
    const viewDir = delta.div(max(length(delta), float(1e-4)));
    const sunAlign = tslClamp(dot(viewDir, sDir), float(0.0), float(1.0));
    const mie = pow(max(sunAlign, float(1e-4)), float(5.5)).mul(float(0.55));
    const lowMix = smoothstep(float(valleyElevation + 12.0), float(valleyElevation - 10.0), positionWorld.y);
    const baseFog = mix(cAerial, cValley, lowMix);
    return mix(baseFog, cWarm, mie);
  })();

  scene.fog = null;
  scene.fogNode = fog(fogColorNode, fogFactorNode);
  return { fogColorNode, fogFactorNode };
}

/**
 * Procedural Rayleigh/Mie atmospheric sky dome (`fog: false`, `BackSide`).
 * Never fogs out into a black or solid horizon wall at r = 450m.
 */
export function createRayleighMieSkyDome({
  radius = 450,
  zenithColor = [0.06, 0.10, 0.22],
  midSkyColor = [0.22, 0.25, 0.38],
  horizonColor = [0.78, 0.52, 0.42],
  groundColor = [0.08, 0.09, 0.12],
  sunDir = [0.65, 0.22, -0.72],
  sunGlowColor = [1.4, 0.92, 0.55],
  sunGlowPower = 18.0,
} = {}) {
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1.0;
  const sDir = vec3(sunDir[0] / sLen, sunDir[1] / sLen, sunDir[2] / sLen);

  const cZen = vec3(zenithColor[0], zenithColor[1], zenithColor[2]);
  const cMid = vec3(midSkyColor[0], midSkyColor[1], midSkyColor[2]);
  const cHor = vec3(horizonColor[0], horizonColor[1], horizonColor[2]);
  const cGnd = vec3(groundColor[0], groundColor[1], groundColor[2]);
  const cSun = vec3(sunGlowColor[0], sunGlowColor[1], sunGlowColor[2]);

  const geo = new THREE.SphereGeometry(radius, 48, 32);
  const mat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  mat.colorNode = Fn(() => {
    const dir = positionLocal.div(max(length(positionLocal), float(1e-4)));
    const up = dir.y;
    const skyUp = tslClamp(up, float(0.0), float(1.0));
    const lowerBand = mix(cHor, cMid, smoothstep(float(0.0), float(0.28), skyUp));
    const upperBand = mix(lowerBand, cZen, smoothstep(float(0.22), float(0.88), skyUp));
    const baseSky = mix(cGnd, upperBand, smoothstep(float(-0.08), float(0.02), up));

    const sunDot = tslClamp(dot(dir, sDir), float(0.0), float(1.0));
    const mieHalo = pow(max(sunDot, float(1e-4)), float(sunGlowPower)).mul(float(0.55));
    const sunDisc = smoothstep(float(0.9985), float(0.9997), sunDot).mul(float(1.65));

    return baseSky.add(cSun.mul(mieHalo.add(sunDisc)));
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}
