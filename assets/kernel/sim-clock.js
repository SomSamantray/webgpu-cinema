/**
 * Scene-neutral deterministic simulation clock, live rAF controller, and
 * `window.__scene` automation contract for WebGPU auditing and 60 FPS mastering.
 */
export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('window.__scene.manifest is required.');
  }
  if (!(typeof manifest.duration === 'number' && manifest.duration > 0)) {
    throw new Error('manifest.duration must be a positive number (seconds).');
  }
  const beats = Array.isArray(manifest.beats) ? manifest.beats : [];
  const macros = Array.isArray(manifest.macros) ? manifest.macros : [];
  const slowMoWindows = Array.isArray(manifest.slowMoWindows) ? manifest.slowMoWindows : [];
  return {
    name: manifest.name || 'untitled-scene',
    duration: manifest.duration,
    fps: manifest.fps || 60,
    beats,
    macros,
    slowMoWindows,
  };
}

export function createDeterministicBridge({
  renderer,
  camera,
  pipelineController,
  manifest,
  fixedDt = 1 / 60,
  resetSim,
  stepSim,
  applyCamera,
  setHudVisible = null,
  audioEngine = null,
  getExtraDiagnostics = null,
} = {}) {
  const validManifest = validateManifest(manifest);
  const urlParams = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const captureParam = urlParams.get('capture') === '1';

  let simTime = 0;
  let simOnGrid = true; // true when simTime is an exact integer multiple of fixedDt
  let totalSimSteps = 0;
  let lastResetCount = 0;
  let liveRunning = false;
  let liveRafId = null;
  let liveTickPromise = null;
  let lastWallMs = 0;
  let currentQuality = pipelineController.quality;

  const savedCamera = {
    fov: camera.fov,
  };

  async function pauseLiveLoop() {
    liveRunning = false;
    if (liveRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(liveRafId);
      liveRafId = null;
    }
    if (liveTickPromise) {
      try {
        await liveTickPromise;
      } catch {
        // Live frame errors surface through pageerror/console handlers
      }
      liveTickPromise = null;
    }
  }

  async function advanceTo(targetT) {
    const clampedT = Math.max(0, targetT);
    const eps = 1e-6;
    const delta = clampedT - simTime;

    // Reset only on backward seeks or when currently off the canonical fixedDt grid,
    // guaranteeing every renderAt(t) executes floor(t / fixedDt) canonical steps plus at most one remainder.
    const needsReset = delta < -eps || !simOnGrid;
    if (needsReset) {
      if (typeof resetSim === 'function') {
        await resetSim();
      }
      simTime = 0;
      simOnGrid = true;
      lastResetCount++;
    }

    let remaining = clampedT - simTime;
    while (remaining > eps) {
      if (remaining >= fixedDt - eps) {
        const step = Math.min(fixedDt, remaining);
        simTime += step;
        if (typeof stepSim === 'function') {
          await stepSim(step, simTime);
        }
        totalSimSteps++;
        simOnGrid = Math.abs(step - fixedDt) <= eps;
      } else {
        simTime += remaining;
        if (typeof stepSim === 'function') {
          await stepSim(remaining, simTime);
        }
        totalSimSteps++;
        simOnGrid = false;
      }
      remaining = clampedT - simTime;
    }

    if (clampedT <= eps && (needsReset || totalSimSteps === 0) && typeof stepSim === 'function') {
      await stepSim(0, 0);
    }

    if (pipelineController.uniforms?.uTime) {
      pipelineController.uniforms.uTime.value = simTime;
    }
  }

  async function renderAt(targetT, opts = {}) {
    // Wait for any in-flight live rAF tick to settle so wall-clock rendering never races deterministic frames
    await pauseLiveLoop();

    await advanceTo(targetT);

    const hasOverride = Array.isArray(opts.overridePos) && Array.isArray(opts.overrideTarget);
    if (typeof setHudVisible === 'function' && typeof opts.hud === 'boolean') {
      setHudVisible(opts.hud);
    }

    if (hasOverride) {
      camera.fov = typeof opts.overrideFov === 'number' ? opts.overrideFov : savedCamera.fov;
      camera.position.set(opts.overridePos[0], opts.overridePos[1], opts.overridePos[2]);
      camera.up.set(0, 1, 0);
      camera.lookAt(opts.overrideTarget[0], opts.overrideTarget[1], opts.overrideTarget[2]);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    } else if (typeof applyCamera === 'function') {
      camera.fov = savedCamera.fov;
      applyCamera(simTime, { isCapture: true });
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }

    await pipelineController.renderAsync();
    if (renderer.backend?.device?.queue?.onSubmittedWorkDone) {
      await renderer.backend.device.queue.onSubmittedWorkDone();
    }
    if (typeof requestAnimationFrame === 'function') {
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
    const me = camera.matrixWorld.elements;
    const fwdX = -me[8];
    const fwdZ = -me[10];
    const cameraYawDeg = Number(((Math.atan2(fwdX, -fwdZ) * 180) / Math.PI).toFixed(2));
    return {
      t: simTime,
      quality: currentQuality,
      totalSimSteps,
      resetCount: lastResetCount,
      cameraYawDeg,
    };
  }

  async function setQuality(mode) {
    if (mode !== 'live' && mode !== 'audit' && mode !== 'master' && mode !== 'master8k') {
      throw new Error(`Invalid quality preset "${mode}". Expected "live", "audit", "master", or "master8k".`);
    }
    if (mode === 'audit' || mode === 'master' || mode === 'master8k') {
      await pauseLiveLoop();
    }
    if (mode !== currentQuality) {
      await pauseLiveLoop();
      pipelineController.rebuildForQuality(mode);
      currentQuality = mode;
    }
    return currentQuality;
  }

  async function exportAudioWav() {
    if (!audioEngine) {
      return null;
    }
    return audioEngine.exportWavBase64();
  }

  function diagnostics() {
    const adapterInfo = renderer.backend?.device?.adapterInfo || {};
    const extra = typeof getExtraDiagnostics === 'function' ? getExtraDiagnostics(simTime) : {};
    return {
      name: validManifest.name,
      isWebGPUBackend: renderer.backend?.isWebGPUBackend === true,
      quality: currentQuality,
      liveRunning,
      simTime: Number(simTime.toFixed(4)),
      simOnGrid,
      totalSimSteps,
      resetCount: lastResetCount,
      drawCalls: renderer.info?.render?.calls ?? 0,
      triangles: renderer.info?.render?.triangles ?? 0,
      cameraPos: [
        Number(camera.position.x.toFixed(3)),
        Number(camera.position.y.toFixed(3)),
        Number(camera.position.z.toFixed(3)),
      ],
      vendor: adapterInfo.vendor || 'unknown',
      architecture: adapterInfo.architecture || 'unknown',
      ...extra,
    };
  }

  function startLiveLoop() {
    if (captureParam || currentQuality !== 'live') {
      return;
    }
    if (liveRunning) return;
    liveRunning = true;
    lastWallMs = performance.now();

    const runTick = async () => {
      if (!liveRunning) return;
      const now = performance.now();
      const dt = Math.min((now - lastWallMs) / 1000, 0.05);
      lastWallMs = now;

      let nextT = simTime + dt;
      if (nextT >= validManifest.duration) {
        nextT = nextT % validManifest.duration;
        if (typeof resetSim === 'function') {
          await resetSim();
        }
        if (!liveRunning) return;
        simTime = 0;
        simOnGrid = true;
        lastResetCount++;
        if (nextT > 1e-6 && typeof stepSim === 'function') {
          simTime = nextT;
          simOnGrid = false;
          await stepSim(nextT, simTime);
          totalSimSteps++;
        }
      } else {
        simTime = nextT;
        simOnGrid = false;
        if (typeof stepSim === 'function') {
          await stepSim(dt, simTime);
          totalSimSteps++;
        }
      }
      if (pipelineController.uniforms?.uTime) {
        pipelineController.uniforms.uTime.value = simTime;
      }
      if (!liveRunning) return;

      if (typeof applyCamera === 'function') {
        camera.fov = savedCamera.fov;
        applyCamera(simTime, { isCapture: false });
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
      }
      if (audioEngine && typeof audioEngine.syncLive === 'function') {
        audioEngine.syncLive(simTime);
      }
      if (!liveRunning) return;
      await pipelineController.renderAsync();
    };

    const scheduleNext = () => {
      if (!liveRunning) return;
      liveRafId = requestAnimationFrame(() => {
        liveRafId = null;
        if (!liveRunning) return;
        const p = runTick().finally(() => {
          if (liveTickPromise === p) liveTickPromise = null;
          scheduleNext();
        });
        liveTickPromise = p;
      });
    };

    scheduleNext();
  }

  const bridge = {
    ready: false,
    manifest: validManifest,
    renderAt,
    setQuality,
    exportAudioWav,
    diagnostics,
    pauseLiveLoop,
  };

  if (typeof window !== 'undefined') {
    window.__scene = bridge;
  }

  return {
    bridge,
    markReady() {
      bridge.ready = true;
    },
    startLiveLoop,
    pauseLiveLoop,
    isCaptureLaunch: captureParam,
  };
}
