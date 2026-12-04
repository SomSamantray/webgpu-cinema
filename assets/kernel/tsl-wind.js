import {
  Fn,
  attribute,
  positionLocal,
  normalLocal,
  mx_noise_float,
  vec3,
  float,
  sin,
  cos,
  abs,
  fract,
  min,
  max,
  clamp as tslClamp,
} from 'three/tsl';

/**
 * GPU Gems 3 Chapter 16 Hermite-smoothed triangle wave (`0..1` smooth organic oscillation).
 * Produces natural botanical bend/recoil motion rather than robotic sine-wave metronomes.
 */
export function smoothTriWave(x) {
  const t = abs(fract(x.add(float(0.5))).mul(float(2.0)).sub(float(1.0)));
  return t.mul(t).mul(float(3.0).sub(t.mul(float(2.0))));
}

/**
 * CryEngine 3 / Ghost of Tsushima 3-tier root-locked botanical wind vertex shader.
 *
 * Guarantees:
 * - Reads ONLY `positionLocal`, `normalLocal`, `aBend` (vec4: edgeFlutter, branchPhase, rootWeight, stemLen),
 *   and optional per-instance `aWindPhase` (never reads `positionWorld` inside InstancedMesh `positionNode`!).
 * - `rootWeight = 0.0` at roots/collars guarantees strictly zero base sliding.
 * - Arc-length-preserving cantilever bend (`lat = sin(theta)*L`, `drop = (1 - cos(theta))*L*0.65`).
 * - High-frequency in-place leaf/petal/edge shiver along `normalLocal` with out-of-sync per-card phases.
 */
export function applyRootLockedWind(
  material,
  {
    uTime,
    uWindGust = null,
    windDir = [0.85, 0.52],
    gustSpeed = 0.55,
    bendStrength = 0.24,
    flutterStrength = 0.045,
    flutterFreq = 3.4,
    maxBendAngle = 0.52,
    useInstancedPhase = true,
  } = {},
) {
  const dirLen = Math.hypot(windDir[0], windDir[1]) || 1.0;
  const wx = windDir[0] / dirLen;
  const wz = windDir[1] / dirLen;

  const bendAttr = attribute('aBend', 'vec4');
  const instPhase = useInstancedPhase ? attribute('aWindPhase', 'float') : float(0.0);

  material.positionNode = Fn(() => {
    const local = positionLocal.toVar();
    const edgeFlutter = bendAttr.x;
    const branchPhase = bendAttr.y;
    const rootWeight = bendAttr.z;
    const stemLen = max(bendAttr.w, float(0.15));

    // Tier 1: Non-periodic travelling gust wave
    const gustCoord = vec3(
      instPhase.mul(float(0.37)).add(uTime.mul(float(gustSpeed))),
      branchPhase.mul(float(0.29)),
      uTime.mul(float(gustSpeed * 0.43)),
    );
    const gustField = mx_noise_float(gustCoord).mul(float(0.5)).add(float(0.5));
    const gustScale = uWindGust ? uWindGust : float(1.0);
    const gustEnergy = float(0.45).add(gustField.mul(float(0.95))).mul(gustScale);

    // Tier 2: Arc-length-preserving cantilever bend (root-locked via rootWeight)
    const swayWave = smoothTriWave(uTime.mul(float(0.42)).add(instPhase.mul(float(0.71))).add(branchPhase.mul(float(0.23))));
    const theta = tslClamp(
      swayWave.sub(float(0.28)).mul(float(bendStrength)).mul(gustEnergy).mul(rootWeight),
      float(-maxBendAngle),
      float(maxBendAngle),
    );
    const latDisp = sin(theta).mul(stemLen);
    const vertDrop = float(1.0).sub(cos(theta)).mul(stemLen).mul(float(0.65));

    // Tier 3: High-frequency in-place leaf/petal shiver along local normal
    const shiverPhase = uTime.mul(float(flutterFreq)).add(branchPhase.mul(float(4.1))).add(instPhase.mul(float(2.7)));
    const shiver = smoothTriWave(shiverPhase).sub(float(0.5)).mul(float(2.0));
    const flutterDisp = normalLocal.mul(shiver.mul(edgeFlutter).mul(float(flutterStrength)).mul(gustEnergy));

    local.x.addAssign(latDisp.mul(float(wx)).add(flutterDisp.x));
    local.y.addAssign(vertDrop.negate().add(flutterDisp.y));
    local.z.addAssign(latDisp.mul(float(wz)).add(flutterDisp.z));
    return local;
  })();

  return material;
}
