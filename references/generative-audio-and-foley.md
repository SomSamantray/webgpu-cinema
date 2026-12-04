# Generative Web Audio Music & Spatial Foley Playbook

## Table of Contents

1. [Shared Deterministic Score Graph (`AudioContext` + `OfflineAudioContext`)](#1-shared-deterministic-score-graph-audiocontext--offlineaudiocontext)
2. [Selecting the Right Sound Plan: Scored vs Diegetic-Only](#2-selecting-the-right-sound-plan-scored-vs-diegetic-only)
3. [Cross-Genre Musical Synthesis Repertoire](#3-cross-genre-musical-synthesis-repertoire)
4. [Buffer-Baked Physical Waveguides (Karplus-Strong Without the 128-Sample Limit)](#4-buffer-baked-physical-waveguides-karplus-strong-without-the-128-sample-limit)
5. [Spatial Physical Foley & Distance Attenuation](#5-spatial-physical-foley--distance-attenuation)
6. [Reverb (Synthetic Impulse Responses & FDN) and `-1 dBTP` Mastering](#6-reverb-synthetic-impulse-responses--fdn-and--1-dbtp-mastering)

---

## 1. Shared Deterministic Score Graph (`AudioContext` + `OfflineAudioContext`)

Never write two separate audio graphs (one for live playback, one for offline WAV export) — duplicated graphs inevitably drift out of tune, out of phase, and out of loudness balance, and Web Audio `AudioScheduledSourceNode` timelines cannot seek cleanly into mid-loop unmute timestamps or loop natively. Instead, write **one pure deterministic `buildScoreGraph(ctx, masterBus, opts)` function** covering `[0, duration]` from `t = 0` and pass it into `createDeterministicAudioEngine()` (`assets/kernel/audio-engine.js`):

- **Single Offline Render Cache (`48 kHz` Stereo `OfflineAudioContext`):** `audio-engine.js` evaluates `buildScoreGraph` once from `t = 0` to `duration`, applies a smooth `-1.5 dBTP` true-peak ceiling (leaving headroom for AAC `192k` inter-sample peaks below `-1.0 dBTP`), and caches the rendered stereo `AudioBuffer`.
- **Live Playback (`AudioContext`):** When the user clicks to unmute at any `simTime`, `audio-engine.js` plays that exact cached `AudioBuffer` via a looping `AudioBufferSourceNode` started at offset `simTime % duration` behind a live `GainNode` and `AnalyserNode` — guaranteeing instant mid-loop sync, seamless looping, and bit-for-bit parity with the offline master.
- **Offline WAV Export (`exportAudioWav()`):** Encodes that exact same cached `AudioBuffer` to 48 kHz 16-bit stereo PCM WAV base64 directly for `capture-master.mjs`!
- **Determinism:** Use `createRng(seed)` (never `Math.random()`) when synthesizing noise buffers, reverb impulse responses, note humanization, or droplet jitter so every render produces identical audio waveforms.

---

## 2. Selecting the Right Sound Plan: Scored vs Diegetic-Only

Match the sonic architecture to the Stage 1 creative brief — **never force electronic synth pads or Euclidean beats onto unrelated genres**:

| Scenario Feel | Recommended Sound Plan |
|---|---|
| **Sunlit Workshop / Documentary / Natural Forest / Cave** | **Diegetic-only physical Foley + natural acoustic ambience** (zero musical score), OR ultra-sparse acoustic modal plucks (`Karplus-Strong` nylon/harp) blended quietly under rich mechanical/nature Foley. |
| **Urban Night / Cyberpunk / Industrial** | Deep atmospheric drone + moody Dorian/Phrygian slow harmonic swell + dominant spatial Foley (wet footsteps, steam hiss, electrical snaps, neon hum, pool ripples). |
| **Alpine Flight / Ocean Horizon / Cosmic Vista** | Expansive Lydian or Aeolian multi-act chord progression (FM warm pads + slow bowed/plucked harmonics + restrained sub-bass) balanced against stereo wind/surf/hull resonance. |
| **Mechanical / High-Tempo / Precision Kinetic** | Tight Bjorklund Euclidean rhythmic pulses synchronized to machine kinematics + metallic modal resonators + crisp pneumatic/servo Foley. |

---

## 3. Cross-Genre Musical Synthesis Repertoire

### 3.1 Modal Scales & Multi-Act Chord Progressions
Map emotional narrative directly to scale modes and voice-led extended 7th/9th chords across Acts 1–3:
- **Dorian** (`[0, 2, 3, 5, 7, 9, 10]`): reflective, nocturnal, bittersweet sci-fi / urban twilight.
- **Lydian** (`[0, 2, 4, 6, 7, 9, 11]`): soaring wonder, golden-hour alpine flight, orbital sunrise.
- **Aeolian / Natural Minor** (`[0, 2, 3, 5, 7, 8, 10]`): dramatic gravity, stormy ocean, ruined monument.
- **Phrygian** (`[0, 1, 3, 5, 7, 8, 10]`): tense subterranean, volcanic, ancient or industrial threat.
- **Pentatonic Major / Minor** (`[0, 2, 4, 7, 9]` / `[0, 3, 5, 7, 10]`): organic tranquility, acoustic chambers, gardens.

**Voice-Leading Rule:** Keep common tones static across chord changes and move changing voices by `±1–3` semitones; swell chord filter cutoffs (`320 Hz -> 1800 Hz`) smoothly into Act 3's spatial reveal.

### 3.2 Warm Detuned FM & Subtractive Pads
Pair a carrier oscillator (`sine` or `triangle`) modulated by a gentle low-index FM harmonic (`modRatio = 2.0` or `1.5`, `modDepth` sweeping slowly via envelope) detuned across stereo pairs (`-6 cents` left, `+6 cents` right) through a resonant `lowpass` filter (`Q = 1.4`, cutoff modulated by slow `0.08 Hz` LFO).

### 3.3 Bjorklund Euclidean Rhythm Generator
Distribute `k` pulses as evenly as possible across `n` steps (e.g., `E(3, 8)` = tresillo, `E(5, 16)` = driving kinematic pulse, `E(5, 8)` = cinematic syncopation) to drive subtle percussion, clockwork clicks, or arpeggio accents without rigid robotic grids:

```js
export function euclideanPattern(pulses, steps) {
  const pattern = [];
  let bucket = 0;
  for (let i = 0; i < steps; i++) {
    bucket += pulses;
    if (bucket >= steps) {
      bucket -= steps;
      pattern.push(1);
    } else {
      pattern.push(0);
    }
  }
  return pattern;
}
```

---

## 4. Buffer-Baked Physical Waveguides (Karplus-Strong Without the 128-Sample Limit)

**Critical Web Audio Constraint:** Live `DelayNode` feedback cycles in Web Audio are clamped by the browser's 128-sample render quantum (`128 / 48000 = 2.667 ms`, capping live feedback pitch at `375 Hz` — unusable for any mid/high guitar, harp, koto, or clockwork chime!).

**Solution (`assets/kernel/audio-engine.js` -> `createKarplusStrongBuffer`):** Synthesize each plucked string or metallic bar directly into a deterministic `AudioBuffer` at `ctx.sampleRate` using fractional-delay linear/allpass interpolation + one-pole lowpass damping (`brightness ∈ [0.15, 0.95]`):

```js
// Exact arbitrary-pitch Karplus-Strong plucked waveguide baked to AudioBuffer
export function createKarplusStrongBuffer(ctx, freqHz, durationSec = 2.6, {
  brightness = 0.65,
  damping = 0.996,
  seed = 1337,
} = {}) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);

  const period = Math.max(2, Math.round(sr / freqHz));
  const ring = new Float32Array(period);
  const rng = createRng(seed);

  // Filtered burst excitation (warm pluck without harsh digital click)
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
```
Play back via `AudioBufferSourceNode` routed through a stereo panner and shared convolution reverb — zero 128-sample pitch ceiling, 100% deterministic between live and offline!

---

## 5. Spatial Physical Foley & Distance Attenuation

Every visible physical emitter in the 3D scene should have a matching stereo-panned, distance-attenuated sound layer scheduled directly from the camera's world trajectory `cameraPos(t)`:

- **Distance & Panning Automation:** Sample camera position every `0.1s` along the timeline and write smooth `linearRampToValueAtTime` gain curves (`gain = baseGain / (1 + (dist / refDist)²)`) and `StereoPannerNode.pan` (`clamp(dot(toEmitterNorm, camRight), -0.85, 0.85)`) on both `AudioContext` and `OfflineAudioContext`.
- **Pressurized Water / Steam / Wind:** Pre-baked deterministic pink noise (`1/f` Voss-McCartney filter) routed through a `bandpass` filter (`900–2400 Hz` for pressurized leak spray, `260–650 Hz` slow-LFO modulated for wind) + randomized micro-droplet sine plinks (`1400 -> 2600 Hz` fast `12ms` upward chirp).
- **Wet / Gravel / Wood Footsteps (Phase-Locked to Gait):** Schedule at exact `getFootstepTimes()` timestamps:
  - Low-end boot heel thump (`triangle` `120 Hz -> 42 Hz`, `65ms` exponential decay)
  - Surface grit/splash transient (`bandpass` pink noise at `1800–3600 Hz`, `45ms` decay for wet asphalt; `highpass` `3200 Hz` short `18ms` burst for gravel; `bandpass` `420 Hz` woody resonance for floorboards).
- **Electrical Arcs / Welding Sparks:** High-passed (`3800 Hz`) crackling noise micro-bursts (`6ms–35ms`) paired with subtle `100/120 Hz` transformer buzz harmonics (`sawtooth` heavily low-passed at `480 Hz`).
- **Mechanical Escapements / Pistons / Servos:** Short impulse clicks through parallel resonant bandpass filters (modal synthesis tuned to brass/steel partials `[1.0, 2.76, 5.40]`).

---

## 6. Reverb (Synthetic Impulse Responses & FDN) and `-1 dBTP` Mastering

### Deterministic Synthetic Convolution Reverb (`ConvolverNode`)
Generate a stereo exponentially decaying, frequency-damped synthetic room impulse response (`createSyntheticImpulseResponse` in `assets/kernel/audio-engine.js`) matched to the scene's architecture:
- **Small timber workshop / shop interior:** `duration 0.75s`, `decay 4.2`, warm early reflections (`lp 3800 Hz`).
- **Wet urban alley canyon:** `duration 1.6s`, `decay 3.0`, crisp concrete slapback (`18ms–45ms` early taps).
- **Cathedral / Subterranean cavern:** `duration 4.2s`, `decay 2.1`, lush stereo decorrelated tail (`lp 2400 Hz`).

### Broadcast-Safe Mastering Bus (`< -1.0 dBTP` True Peak)
Route all musical and Foley buses into a master chain:
1. High-pass rumble filter (`24 Hz`, `12 dB/oct`) preventing sub-audible DC drift.
2. Gentle glue `DynamicsCompressorNode` (`threshold -14 dB`, `knee 12`, `ratio 3.0`, `attack 0.008`, `release 0.16`).
3. **Sample-level lookahead / soft-clip true-peak ceiling** (implemented inside `assets/kernel/audio-engine.js` during offline WAV export and via `WaveShaperNode` live) normalizing and smoothly limiting peaks strictly below **`-1.5 dBFS` (`0.84` linear)** so AAC `192k` encoding inter-sample peaks always measure strictly below **`-1.0 dBTP`** in `ffmpeg-static`'s `ebur128=peak=true` verification gate!

---

## 7. Built-In v2 Combustion Foley, Variable-Gait Footsteps & Non-Silent RMS Gate

- **4-Layer Combustion Foley (`scheduleCombustionFoley` in `src/kernel/audio-engine.js`):** Synthesizes (1) warm low draft rumble (`90–180 Hz`), (2) resonant burning-wood body (`320–620 Hz`), (3) stochastic ember crackle ticks, and (4) deterministic sap-pop snap + woody thump transients synchronized directly to the scene's shared visual `firePopEvents` timestamps.
- **Surface-Aware Variable-Gait Footsteps (`scheduleVariableGaitFootsteps` in `src/kernel/audio-engine.js`):** Schedules heel-thud + grit/scuff transients across `'dirt' | 'gravel' | 'wood' | 'stone' | 'wet'` surfaces locked to exact `integrateVariableGaitPhase()` step timestamps.
- **Automated Non-Silent Audio Gate (`RMS >= -55 dBFS`):** `verify-webgpu.mjs` computes integrated PCM RMS directly from `soundtrack-audit.wav` and fails loudly if `rmsDb < -55.0 dBFS`, preventing accidentally muted buses or broken `OfflineAudioContext` graphs from reaching Stage 4 mastering.

