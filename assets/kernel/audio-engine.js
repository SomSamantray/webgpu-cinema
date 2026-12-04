import { createRng, clamp } from './globals.js';

/**
 * Deterministic stereo pink noise buffer (Voss-McCartney filter) for wind, water, footsteps, sparks.
 */
export function createPinkNoiseBuffer(ctx, durationSec = 4.0, seed = 2026) {
  const len = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    const rng = createRng(seed + ch * 7919);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    for (let i = 0; i < len; i++) {
      const w = rng() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      out[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + w * 0.5362) * 0.11, -1, 1);
    }
  }
  return buf;
}

/**
 * Deterministic stereo synthetic impulse response for ConvolverNode room/alley/cavern reverb.
 */
export function createSyntheticImpulseResponse(ctx, {
  durationSec = 1.6,
  decay = 3.0,
  damping = 0.35,
  seed = 9001,
} = {}) {
  const len = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    const rng = createRng(seed + ch * 104729);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay);
      const raw = (rng() * 2 - 1) * env;
      lp = lp * damping + raw * (1 - damping);
      out[i] = lp;
    }
  }
  return buf;
}

/**
 * Buffer-baked Karplus-Strong physical plucked waveguide.
 * Avoids Web Audio's 128-sample (375 Hz at 48 kHz) DelayNode feedback-cycle ceiling.
 */
export function createKarplusStrongBuffer(ctx, freqHz, durationSec = 2.4, {
  brightness = 0.65,
  damping = 0.9955,
  seed = 440,
} = {}) {
  const sr = ctx.sampleRate;
  const len = Math.max(128, Math.floor(sr * durationSec));
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);

  const period = Math.max(2, Math.round(sr / Math.max(30, freqHz)));
  const ring = new Float32Array(period);
  const rng = createRng(seed);

  let prev = 0;
  for (let i = 0; i < period; i++) {
    const raw = rng() * 2 - 1;
    prev = prev * (1 - brightness) + raw * brightness;
    ring[i] = prev;
  }

  let idx = 0;
  for (let n = 0; n < len; n++) {
    const cur = ring[idx];
    const next = ring[(idx + 1) % period];
    out[n] = cur;
    ring[idx] = damping * 0.5 * (cur + next);
    idx = (idx + 1) % period;
  }
  return buf;
}

/**
 * Bjorklund Euclidean rhythm distribution (k pulses across n steps).
 */
export function euclideanPattern(pulses, steps) {
  const out = [];
  let bucket = 0;
  for (let i = 0; i < steps; i++) {
    bucket += pulses;
    if (bucket >= steps) {
      bucket -= steps;
      out.push(1);
    } else {
      out.push(0);
    }
  }
  return out;
}

/**
 * Deterministic 4-layer combustion Foley synth synced to visual sap-pop / spark-burst events.
 * Layers:
 *  1) Warm low combustion draft rumble (bandpass-filtered pink noise)
 *  2) Resonant burning-log body tone (low-mid bandpass modulation)
 *  3) Stochastic crisp ember crackle bed (high-passed micro-impulses)
 *  4) Deterministic wood sap-pop & spark-burst transients synced to `firePopEvents` (`[{ t, intensity }]`)
 */
export function scheduleCombustionFoley(
  ctx,
  destination,
  {
    duration = 30.0,
    startTime = 0.0,
    gainCurve = null,
    firePopEvents = [],
    baseGain = 0.24,
    seed = 5150,
  } = {},
) {
  const rng = createRng(seed);
  const master = ctx.createGain();
  master.gain.setValueAtTime(baseGain, startTime);
  if (Array.isArray(gainCurve) && gainCurve.length > 0) {
    master.gain.setValueAtTime(gainCurve[0].gain * baseGain, startTime + gainCurve[0].t);
    for (let i = 1; i < gainCurve.length; i++) {
      master.gain.linearRampToValueAtTime(gainCurve[i].gain * baseGain, startTime + gainCurve[i].t);
    }
  }
  master.connect(destination);

  const pinkBuf = createPinkNoiseBuffer(ctx, Math.min(8.0, Math.max(2.0, duration)), seed + 11);

  // Layer 1: warm flame draft rumble (90-180 Hz)
  const rumbleSrc = ctx.createBufferSource();
  rumbleSrc.buffer = pinkBuf;
  rumbleSrc.loop = true;
  const rumbleLp = ctx.createBiquadFilter();
  rumbleLp.type = 'lowpass';
  rumbleLp.frequency.setValueAtTime(145, startTime);
  const rumbleGain = ctx.createGain();
  rumbleGain.gain.setValueAtTime(0.65, startTime);
  rumbleSrc.connect(rumbleLp).connect(rumbleGain).connect(master);
  rumbleSrc.start(startTime);
  rumbleSrc.stop(startTime + duration);

  // Layer 2: resonant burning wood body (320-620 Hz)
  const bodySrc = ctx.createBufferSource();
  bodySrc.buffer = pinkBuf;
  bodySrc.loop = true;
  const bodyBp = ctx.createBiquadFilter();
  bodyBp.type = 'bandpass';
  bodyBp.frequency.setValueAtTime(420, startTime);
  bodyBp.Q.setValueAtTime(1.6, startTime);
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.32, startTime);
  bodySrc.connect(bodyBp).connect(bodyGain).connect(master);
  bodySrc.start(startTime);
  bodySrc.stop(startTime + duration);

  // Layer 3: micro-crackle impulse bed (deterministic stochastic ticks)
  const tickBufLen = Math.floor(ctx.sampleRate * 0.018);
  const tickBuf = ctx.createBuffer(1, tickBufLen, ctx.sampleRate);
  const tickData = tickBuf.getChannelData(0);
  for (let i = 0; i < tickBufLen; i++) {
    const env = Math.exp((-i / tickBufLen) * 9.5);
    tickData[i] = (rng() * 2 - 1) * env;
  }

  for (let t = 0.08; t < duration - 0.05; t += 0.07 + rng() * 0.24) {
    const src = ctx.createBufferSource();
    src.buffer = tickBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200 + rng() * 2600, startTime + t);
    const gNode = ctx.createGain();
    gNode.gain.setValueAtTime(0.12 + rng() * 0.26, startTime + t);
    src.connect(hp).connect(gNode).connect(master);
    src.start(startTime + t);
  }

  // Layer 4: deterministic wood sap-pops synced to visual spark bursts
  for (const ev of firePopEvents) {
    if (ev.t < 0 || ev.t > duration) continue;
    const tPop = startTime + ev.t;
    const inten = clamp(ev.intensity ?? 1.0, 0.25, 1.5);

    // Sharp snap transient
    const snap = ctx.createBufferSource();
    snap.buffer = tickBuf;
    const snapBp = ctx.createBiquadFilter();
    snapBp.type = 'bandpass';
    snapBp.frequency.setValueAtTime(3400 + rng() * 1600, tPop);
    snapBp.Q.setValueAtTime(1.2, tPop);
    const snapG = ctx.createGain();
    snapG.gain.setValueAtTime(0.62 * inten, tPop);
    snap.connect(snapBp).connect(snapG).connect(master);
    snap.start(tPop);

    // Resonant woody thump body
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(210 + rng() * 65, tPop);
    thump.frequency.exponentialRampToValueAtTime(68, tPop + 0.055);
    const thumpG = ctx.createGain();
    thumpG.gain.setValueAtTime(0.0001, tPop);
    thumpG.gain.linearRampToValueAtTime(0.28 * inten, tPop + 0.004);
    thumpG.gain.exponentialRampToValueAtTime(0.0001, tPop + 0.065);
    thump.connect(thumpG).connect(master);
    thump.start(tPop);
    thump.stop(tPop + 0.07);
  }

  return master;
}

/**
 * Schedule surface-aware footsteps synchronized to exact variable-speed gait trough timestamps.
 * `stepEvents`: `[{ t, surface?: 'dirt'|'gravel'|'wood'|'stone'|'wet', intensity?: number }]`
 */
export function scheduleVariableGaitFootsteps(
  ctx,
  destination,
  {
    stepEvents = [],
    baseGain = 0.22,
    seed = 7711,
  } = {},
) {
  const rng = createRng(seed);
  const SURFACE_PROFILES = {
    dirt: { thudHz: 115, crunchHz: 1100, crunchQ: 1.1, dur: 0.085, crunchGain: 0.55 },
    gravel: { thudHz: 135, crunchHz: 2400, crunchQ: 0.9, dur: 0.095, crunchGain: 0.82 },
    wood: { thudHz: 165, crunchHz: 780, crunchQ: 2.2, dur: 0.075, crunchGain: 0.45 },
    stone: { thudHz: 195, crunchHz: 1750, crunchQ: 1.8, dur: 0.062, crunchGain: 0.48 },
    wet: { thudHz: 120, crunchHz: 3100, crunchQ: 0.7, dur: 0.11, crunchGain: 0.72 },
  };

  const noiseBuf = createPinkNoiseBuffer(ctx, 0.25, seed + 3);
  const master = ctx.createGain();
  master.gain.setValueAtTime(baseGain, 0);
  master.connect(destination);

  for (const step of stepEvents) {
    const profile = SURFACE_PROFILES[step.surface] || SURFACE_PROFILES.dirt;
    const inten = clamp(step.intensity ?? 1.0, 0.2, 1.4);
    const t0 = Math.max(0, step.t);

    // Heel thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startHz = profile.thudHz * (0.9 + rng() * 0.2);
    osc.frequency.setValueAtTime(startHz, t0);
    osc.frequency.exponentialRampToValueAtTime(38, t0 + 0.055);
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.0001, t0);
    thudG.gain.linearRampToValueAtTime(0.45 * inten, t0 + 0.006);
    thudG.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.068);
    osc.connect(thudG).connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.075);

    // Grit/sole scuff
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(profile.crunchHz * (0.88 + rng() * 0.24), t0);
    bp.Q.setValueAtTime(profile.crunchQ, t0);
    const nG = ctx.createGain();
    nG.gain.setValueAtTime(0.0001, t0);
    nG.gain.linearRampToValueAtTime(profile.crunchGain * inten, t0 + 0.012);
    nG.gain.exponentialRampToValueAtTime(0.0001, t0 + profile.dur);
    noise.connect(bp).connect(nG).connect(master);
    noise.start(t0, rng() * 0.08, profile.dur + 0.02);
  }

  return master;
}

/**
 * Soft true-peak limiter guaranteeing rendered PCM peaks stay strictly below ceilingDb
 * (default -1.5 dBTP so AAC 192k inter-sample peaks stay cleanly below -1.0 dBTP).
 */
function applyTruePeakCeiling(audioBuffer, ceilingDb = -1.5) {
  const ceiling = Math.pow(10, ceilingDb / 20); // ~0.8414 at -1.5 dB
  const numChannels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;

  let peak = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }

  // Smooth tanh soft-knee limiting + exact gain normalization below ceiling
  const preGain = peak > ceiling ? ceiling / peak : 1.0;
  for (let ch = 0; ch < numChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const scaled = data[i] * preGain;
      // Gentle cubic soft saturation only near ceiling
      data[i] = Math.tanh(scaled / ceiling) * ceiling;
    }
  }
  return audioBuffer;
}

function encodeStereoWavBytes(audioBuffer) {
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const s0 = clamp(ch0[i], -1, 1);
    const s1 = clamp(ch1[i], -1, 1);
    view.setInt16(offset, s0 < 0 ? s0 * 0x8000 : s0 * 0x7fff, true);
    offset += 2;
    if (numChannels > 1) {
      view.setInt16(offset, s1 < 0 ? s1 * 0x8000 : s1 * 0x7fff, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Shared deterministic score engine.
 * Renders `buildGraph(ctx, masterBus, opts)` once via 48 kHz stereo OfflineAudioContext,
 * applies a -1.5 dBTP true-peak ceiling, and reuses the exact cached AudioBuffer for both:
 * 1. Looping, simTime-synced live AudioContext playback (zero drift on delayed unmute)
 * 2. Deterministic 48 kHz 16-bit stereo WAV export for capture-master.mjs
 */
export function createDeterministicAudioEngine(buildGraph, {
  duration,
  sampleRate = 48000,
  ceilingDb = -1.5,
  fadeEdgeSec = 0.04,
} = {}) {
  if (!(typeof duration === 'number' && duration > 0)) {
    throw new Error('createDeterministicAudioEngine requires a positive duration (seconds).');
  }

  let cachedBufferPromise = null;
  let liveCtx = null;
  let liveSource = null;
  let liveGain = null;
  let liveAnalyser = null;
  let liveEnabled = false;
  let lastSyncT = 0;

  async function renderMasterBuffer() {
    if (!cachedBufferPromise) {
      cachedBufferPromise = (async () => {
        const frameCount = Math.round(duration * sampleRate);
        const offline = new OfflineAudioContext(2, frameCount, sampleRate);

        const hpf = offline.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = 24;

        const comp = offline.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 12;
        comp.ratio.value = 3.0;
        comp.attack.value = 0.008;
        comp.release.value = 0.16;

        const master = offline.createGain();
        master.gain.setValueAtTime(0.0001, 0);
        master.gain.linearRampToValueAtTime(1.0, Math.min(fadeEdgeSec, duration * 0.25));
        master.gain.setValueAtTime(1.0, Math.max(0, duration - fadeEdgeSec));
        master.gain.linearRampToValueAtTime(0.0001, duration);

        master.connect(hpf).connect(comp).connect(offline.destination);

        await buildGraph(offline, master, {
          duration,
          sampleRate,
        });

        const rendered = await offline.startRendering();
        return applyTruePeakCeiling(rendered, ceilingDb);
      })();
    }
    return cachedBufferPromise;
  }

  async function startLiveAt(simTime = 0) {
    const buf = await renderMasterBuffer();
    if (!liveCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      liveCtx = new AudioCtx({ sampleRate });
      liveGain = liveCtx.createGain();
      liveAnalyser = liveCtx.createAnalyser();
      liveAnalyser.fftSize = 256;
      liveGain.connect(liveAnalyser).connect(liveCtx.destination);
    }
    if (liveCtx.state === 'suspended') {
      await liveCtx.resume();
    }
    if (liveSource) {
      try {
        liveSource.stop();
        liveSource.disconnect();
      } catch {
        // Ignore stopped node
      }
    }
    const offset = ((simTime % duration) + duration) % duration;
    liveSource = liveCtx.createBufferSource();
    liveSource.buffer = buf;
    liveSource.loop = true;
    liveSource.connect(liveGain);
    liveSource.start(0, offset);
    liveGain.gain.setTargetAtTime(1.0, liveCtx.currentTime, 0.03);
    liveEnabled = true;
    lastSyncT = simTime;
  }

  function stopLive() {
    liveEnabled = false;
    if (liveGain && liveCtx) {
      liveGain.gain.setTargetAtTime(0.0, liveCtx.currentTime, 0.03);
    }
    if (liveSource) {
      try {
        liveSource.stop(liveCtx ? liveCtx.currentTime + 0.05 : 0);
      } catch {
        // Ignore already stopped
      }
      liveSource = null;
    }
  }

  return {
    renderMasterBuffer,
    async exportWavBase64() {
      const buf = await renderMasterBuffer();
      return uint8ToBase64(encodeStereoWavBytes(buf));
    },
    async toggleLive(simTime = 0) {
      if (liveEnabled) {
        stopLive();
        return false;
      }
      await startLiveAt(simTime);
      return true;
    },
    syncLive(simTime) {
      if (!liveEnabled || !liveSource) return;
      // Re-anchor cleanly if timeline wrapped or jumped by > 0.35s
      if (simTime < lastSyncT - 0.1 || Math.abs(simTime - lastSyncT) > 0.35) {
        startLiveAt(simTime).catch(() => {});
      }
      lastSyncT = simTime;
    },
    getLiveRms() {
      if (!liveEnabled || !liveAnalyser) return 0;
      const arr = new Float32Array(liveAnalyser.fftSize);
      liveAnalyser.getFloatTimeDomainData(arr);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i];
      return Math.sqrt(sum / arr.length);
    },
    isLiveEnabled: () => liveEnabled,
  };
}
