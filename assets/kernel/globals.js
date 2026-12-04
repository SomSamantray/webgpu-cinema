import * as THREE from 'three/webgpu';
import { uniform, renderGroup } from 'three/tsl';

/**
 * Shared global uniforms MUST belong to `renderGroup` in Three.js r187 WebGPU,
 * otherwise static meshes and post-processing passes upload them once and freeze.
 */
export const g = (value) => uniform(value).setGroup(renderGroup);

export const LAYER = {
  MAIN: 0,
  NO_REFLECT: 1, // meshes sampling reflector() and overlapping translucent FX
};

/**
 * Prevent WebGPU TextureBinding|RenderAttachment synchronization hazards by
 * disabling LAYER.NO_REFLECT on a planar reflector's virtual camera.
 */
export function isolateReflector(reflectorNode, mainCamera) {
  mainCamera.layers.enable(LAYER.NO_REFLECT);
  if (reflectorNode?.reflector && typeof reflectorNode.reflector.getVirtualCamera === 'function') {
    const vcam = reflectorNode.reflector.getVirtualCamera(mainCamera);
    if (vcam?.layers) {
      vcam.layers.disable(LAYER.NO_REFLECT);
    }
  }
  return reflectorNode;
}

/**
 * Deterministic Mulberry32 PRNG. Never use Math.random() inside procedural worlds.
 */
export function createRng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a properly filtered, mipmapped DataTexture with explicit flipY parity
 * so procedural normal/roughness/metalness maps never render blocky or vertically inverted.
 */
export function makeDataTex(
  data,
  width,
  height,
  {
    format = THREE.RGBAFormat,
    type = THREE.UnsignedByteType,
    colorSpace = THREE.NoColorSpace,
    wrapS = THREE.RepeatWrapping,
    wrapT = THREE.RepeatWrapping,
    flipY = true,
    anisotropy = 8,
  } = {},
) {
  const tex = new THREE.DataTexture(data, width, height, format, type);
  tex.colorSpace = colorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = flipY;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Semi-implicit damped 3D spring integrator for physical Steadicam/gimbal motion.
 */
export function stepSpring3(pos, vel, target, omega, zeta, dt) {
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

/**
 * Shortest-arc angular difference in radians (-PI..PI) for continuous spherical camera turns.
 */
export function shortestAngleDelta(current, target) {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Spherical [yaw, pitch, roll] damped spring camera orientation integrator.
 * Avoids Cartesian lookAt chordal singularity and speed/roll spikes during ~180-degree turns.
 *
 * `state`: `{ angles: [yaw, pitch, roll], vel: [vy, vp, vr] }` (mutated in-place).
 * Returns `{ yaw, pitch, roll, lookOffset: [dx, dy, dz] }` on a sphere of `lookRadius`.
 */
export function stepSphericalCameraSpring(
  state,
  targetYaw,
  targetPitch,
  targetRoll = 0,
  omega = 4.2,
  zeta = 0.88,
  dt = 1 / 60,
  lookRadius = 12.0,
) {
  const unwrappedYawTarget = state.angles[0] + shortestAngleDelta(state.angles[0], targetYaw);
  const clampedPitchTarget = clamp(targetPitch, -Math.PI * 0.48, Math.PI * 0.48);
  stepSpring3(
    state.angles,
    state.vel,
    [unwrappedYawTarget, clampedPitchTarget, targetRoll],
    omega,
    zeta,
    dt,
  );
  const yaw = state.angles[0];
  const pitch = clamp(state.angles[1], -Math.PI * 0.48, Math.PI * 0.48);
  const roll = state.angles[2];
  const cosP = Math.cos(pitch);
  return {
    yaw,
    pitch,
    roll,
    lookOffset: [
      Math.sin(yaw) * cosP * lookRadius,
      Math.sin(pitch) * lookRadius,
      -Math.cos(yaw) * cosP * lookRadius,
    ],
  };
}

/**
 * Variable-speed biomechanical gait phase integrator.
 * Couples vertical head bob, lateral sway, and footstep trough trigger events to actual walk speed
 * so footsteps stay locked to physical steps even as the camera slows, pauses, or accelerates.
 *
 * `state`: `{ phase: 0, stepCount: 0 }` (mutated in-place).
 */
export function integrateVariableGaitPhase(
  state,
  speedMetersPerSec,
  dt,
  {
    strideLength = 1.45,
    bobAmplitude = 0.042,
    swayAmplitude = 0.022,
    minMoveSpeed = 0.08,
  } = {},
) {
  const moving = speedMetersPerSec > minMoveSpeed;
  const weight = smoothstep(minMoveSpeed, minMoveSpeed + 0.5, speedMetersPerSec);
  const prevSteps = Math.floor(state.phase / Math.PI);
  if (moving) {
    // 2 steps (2*PI radians) per full stride cycle
    state.phase += (speedMetersPerSec / Math.max(strideLength, 0.2)) * Math.PI * 2 * dt;
  }
  const currSteps = Math.floor(state.phase / Math.PI);
  const footstepTriggered = moving && currSteps > prevSteps;
  if (footstepTriggered) {
    state.stepCount += currSteps - prevSteps;
  }
  const bobY = -Math.abs(Math.sin(state.phase)) * bobAmplitude * weight;
  const swayX = Math.cos(state.phase) * swayAmplitude * weight;
  return {
    phase: state.phase,
    bobY,
    swayX,
    weight,
    footstepTriggered,
    foot: state.stepCount % 2 === 0 ? 'left' : 'right',
  };
}
