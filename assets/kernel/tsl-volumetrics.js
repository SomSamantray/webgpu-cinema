import * as THREE from 'three/webgpu';
import {
  Fn,
  Loop,
  If,
  select,
  positionLocal,
  cameraPosition,
  modelWorldMatrixInverse,
  screenCoordinate,
  interleavedGradientNoise,
  mx_noise_vec3,
  mx_fractal_noise_float,
  vec3,
  vec4,
  float,
  min,
  max,
  exp,
  pow,
  length,
  smoothstep,
  mix,
  sin,
  clamp as tslClamp,
} from 'three/tsl';

/**
 * 48-step jittered local-space volumetric raymarched fire material (MeshBasicNodeMaterial).
 * Mount on a BoxGeometry matching `boxHalfSize * 2` (`side: THREE.BackSide`).
 * Eliminates geometric cone edges and flat 2D flame billboards from all 360-degree camera angles.
 */
export function createRaymarchedFireMaterial({
  uTime,
  uWindGust = null,
  boxHalfSize = [0.75, 1.15, 0.75],
  steps = 48,
  windLean = [0.22, 0.08],
  maxHdr = 4.4,
  intensity = 1.0,
} = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    fog: false,
  });

  const bHalf = vec3(boxHalfSize[0], boxHalfSize[1], boxHalfSize[2]);
  const bMin = bHalf.negate();
  const bMax = bHalf;

  mat.colorNode = Fn(() => {
    const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, float(1.0))).xyz;
    const rawDir = positionLocal.sub(camLocal);
    const rayLen = max(length(rawDir), float(1e-4));
    const rd = rawDir.div(rayLen);

    // Safe slab intersection against local bounding box
    const safeRd = vec3(
      select(rd.x.abs().lessThan(float(1e-5)), float(1e-5), rd.x),
      select(rd.y.abs().lessThan(float(1e-5)), float(1e-5), rd.y),
      select(rd.z.abs().lessThan(float(1e-5)), float(1e-5), rd.z),
    );
    const invRd = vec3(float(1.0)).div(safeRd);
    const t0 = bMin.sub(camLocal).mul(invRd);
    const t1 = bMax.sub(camLocal).mul(invRd);
    const tMinV = min(t0, t1);
    const tMaxV = max(t0, t1);

    const tNear = max(max(tMinV.x, max(tMinV.y, tMinV.z)), float(0.0));
    const tFar = min(min(tMaxV.x, min(tMaxV.y, tMaxV.z)), rayLen);

    const accum = vec3(0.0).toVar();
    const trans = float(1.0).toVar();

    If(tFar.greaterThan(tNear), () => {
      const span = tFar.sub(tNear);
      const stepSize = span.div(float(steps));
      const jitter = interleavedGradientNoise(screenCoordinate.xy);
      const gust = uWindGust ? uWindGust : float(1.0);
      const hSpan = float(boxHalfSize[1] * 2.0);
      const rSpan = float(Math.max(boxHalfSize[0], boxHalfSize[2]));

      Loop(steps, ({ i }) => {
        const t = tNear.add(float(i).add(jitter).mul(stepSize));
        const p = camLocal.add(rd.mul(t));

        // Normalized height [0..1] from bottom of fire box to top
        const yNorm = tslClamp(p.y.add(bHalf.y).div(max(hSpan, float(1e-4))), float(0.0), float(1.0));

        // Wind S-curve lean + rising buoyancy curl distortion
        const leanFactor = yNorm.mul(yNorm).mul(gust);
        const sWave = sin(yNorm.mul(float(5.2)).sub(uTime.mul(float(6.4)))).mul(float(0.08)).mul(yNorm);
        const q = vec3(
          p.x.sub(leanFactor.mul(float(windLean[0]))).sub(sWave),
          p.y,
          p.z.sub(leanFactor.mul(float(windLean[1]))),
        );

        const curl = mx_noise_vec3(
          vec3(q.x.mul(float(2.3)), q.y.mul(float(1.8)).sub(uTime.mul(float(2.9))), q.z.mul(float(2.3))),
        );
        const warped = q.add(curl.mul(float(0.24)).mul(float(0.25).add(yNorm)));

        // 3-lobe organic hearth core hugging burning logs
        const rBase = mix(rSpan.mul(float(0.62)), rSpan.mul(float(0.09)), pow(max(yNorm, float(1e-4)), float(0.75)));
        const dCenter = length(vec3(warped.x, float(0.0), warped.z));
        const dLobeA = length(vec3(warped.x.sub(rSpan.mul(float(0.24))), float(0.0), warped.z.add(rSpan.mul(float(0.16)))));
        const dLobeB = length(vec3(warped.x.add(rSpan.mul(float(0.22))), float(0.0), warped.z.sub(rSpan.mul(float(0.18)))));
        const dMin = min(dCenter, min(dLobeA.mul(float(1.18)), dLobeB.mul(float(1.22))));

        const radialMask = smoothstep(rBase, rBase.mul(float(0.12)), dMin);
        const vertMask = smoothstep(float(0.0), float(0.14), yNorm).mul(smoothstep(float(1.0), float(0.32), yNorm));

        const turb = mx_fractal_noise_float(
          vec3(warped.x.mul(float(3.4)), warped.y.mul(float(2.5)).sub(uTime.mul(float(4.2))), warped.z.mul(float(3.4))),
          3,
          2.0,
          0.55,
        );
        const rawDensity = radialMask.mul(vertMask).mul(float(0.55).add(turb.mul(float(0.85))));
        const density = max(rawDensity.sub(float(0.16)), float(0.0));

        If(density.greaterThan(float(0.002)), () => {
          // Temperature hottest near inner base core, cooling to crimson licks at tips
          const temp = tslClamp(
            density.mul(float(1.65)).add(float(1.0).sub(yNorm).mul(float(0.45))),
            float(0.0),
            float(1.0),
          );
          const cCrimson = vec3(1.15, 0.16, 0.02);
          const cOrange = vec3(2.85, 0.85, 0.12);
          const cGold = vec3(4.1, 2.35, 0.55);
          const cCore = vec3(4.4, 3.85, 2.4);

          const colLow = mix(cCrimson, cOrange, smoothstep(float(0.05), float(0.45), temp));
          const colMid = mix(colLow, cGold, smoothstep(float(0.42), float(0.78), temp));
          const flameCol = mix(colMid, cCore, smoothstep(float(0.76), float(1.0), temp));

          const alphaStep = float(1.0).sub(exp(density.mul(stepSize).mul(float(-4.8))));
          accum.addAssign(flameCol.mul(alphaStep).mul(trans));
          trans.mulAssign(float(1.0).sub(alphaStep.mul(float(0.72))));
        });
      });
    });

    return min(accum.mul(float(intensity)), vec3(float(maxHdr)));
  })();

  return mat;
}

/**
 * Jittered 3D volumetric plume / smoke / steam / localized mist box material.
 * Renders soft alpha-blended 3D density from any angle with zero flat sprite popping.
 */
export function createVolumetricPlumeMaterial({
  uTime,
  boxHalfSize = [1.0, 1.8, 1.0],
  tint = [0.65, 0.68, 0.74],
  densityScale = 1.6,
  riseSpeed = 0.65,
  steps = 28,
} = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });

  const bHalf = vec3(boxHalfSize[0], boxHalfSize[1], boxHalfSize[2]);
  const bMin = bHalf.negate();
  const bMax = bHalf;
  const colTint = vec3(tint[0], tint[1], tint[2]);

  const rayResult = Fn(() => {
    const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, float(1.0))).xyz;
    const rawDir = positionLocal.sub(camLocal);
    const rayLen = max(length(rawDir), float(1e-4));
    const rd = rawDir.div(rayLen);

    const safeRd = vec3(
      select(rd.x.abs().lessThan(float(1e-5)), float(1e-5), rd.x),
      select(rd.y.abs().lessThan(float(1e-5)), float(1e-5), rd.y),
      select(rd.z.abs().lessThan(float(1e-5)), float(1e-5), rd.z),
    );
    const invRd = vec3(float(1.0)).div(safeRd);
    const t0 = bMin.sub(camLocal).mul(invRd);
    const t1 = bMax.sub(camLocal).mul(invRd);
    const tMinV = min(t0, t1);
    const tMaxV = max(t0, t1);

    const tNear = max(max(tMinV.x, max(tMinV.y, tMinV.z)), float(0.0));
    const tFar = min(min(tMaxV.x, min(tMaxV.y, tMaxV.z)), rayLen);

    const accum = vec3(0.0).toVar();
    const trans = float(1.0).toVar();

    If(tFar.greaterThan(tNear), () => {
      const span = tFar.sub(tNear);
      const stepSize = span.div(float(steps));
      const jitter = interleavedGradientNoise(screenCoordinate.xy);
      const hSpan = float(boxHalfSize[1] * 2.0);
      const rSpan = float(Math.max(boxHalfSize[0], boxHalfSize[2]));

      Loop(steps, ({ i }) => {
        const t = tNear.add(float(i).add(jitter).mul(stepSize));
        const p = camLocal.add(rd.mul(t));
        const yNorm = tslClamp(p.y.add(bHalf.y).div(max(hSpan, float(1e-4))), float(0.0), float(1.0));
        const radiusAtY = mix(rSpan.mul(float(0.32)), rSpan.mul(float(0.92)), yNorm);
        const rDist = length(vec3(p.x, float(0.0), p.z));
        const radial = smoothstep(radiusAtY, float(0.0), rDist);
        const vert = smoothstep(float(0.0), float(0.18), yNorm).mul(smoothstep(float(1.0), float(0.25), yNorm));

        const n = mx_fractal_noise_float(
          vec3(p.x.mul(float(1.8)), p.y.mul(float(1.4)).sub(uTime.mul(float(riseSpeed))), p.z.mul(float(1.8))),
          3,
          2.0,
          0.5,
        );
        const dens = max(radial.mul(vert).mul(float(0.45).add(n.mul(float(0.65)))).sub(float(0.12)), float(0.0));
        const aStep = float(1.0).sub(exp(dens.mul(stepSize).mul(float(-densityScale))));
        const shade = mix(float(0.55), float(1.05), yNorm);
        accum.addAssign(colTint.mul(shade).mul(aStep).mul(trans));
        trans.mulAssign(float(1.0).sub(aStep));
      });
    });

    return vec4(accum, float(1.0).sub(trans));
  })();

  mat.colorNode = rayResult.rgb;
  mat.opacityNode = rayResult.a;
  return mat;
}
