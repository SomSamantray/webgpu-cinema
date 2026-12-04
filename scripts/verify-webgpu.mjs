#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import {
  resolveDep,
  getChromeWebGPULaunchOptions,
  startStaticHtmlServer,
  isAllowedRuntimeRequest,
  runFfmpeg,
  parseTruePeakDb,
} from './_lib.mjs';

const { chromium } = resolveDep('playwright', import.meta.url);
const ffmpegPath = resolveDep('ffmpeg-static', import.meta.url);

function parseArgs(argv) {
  const opts = {
    dist: 'dist/index.html',
    out: '.tmp/verify',
    refs: 'refs',
    width: 1280,
    height: 720,
    chrome: process.env.CHROME_PATH || null,
    checkSeekParity: true,
    timeoutMs: 30000,
    maxBootMs: 8000,
    minAudioRmsDb: -55.0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dist' && argv[i + 1]) opts.dist = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--refs' && argv[i + 1]) opts.refs = argv[++i];
    else if (a === '--width' && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (a === '--height' && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (a === '--chrome' && argv[i + 1]) opts.chrome = argv[++i];
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutMs = Number(argv[++i]);
    else if (a === '--max-boot-ms' && argv[i + 1]) opts.maxBootMs = Number(argv[++i]);
    else if (a === '--min-audio-rms-db' && argv[i + 1]) opts.minAudioRmsDb = Number(argv[++i]);
    else if (a === '--no-seek-parity') opts.checkSeekParity = false;
  }
  return opts;
}

function parseWavHeader(buf) {
  if (buf.length < 44) return { valid: false, reason: 'WAV buffer smaller than 44 bytes' };
  const riff = buf.toString('ascii', 0, 4);
  const wave = buf.toString('ascii', 8, 12);
  const audioFormat = buf.readUInt16LE(20);
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  const dataSize = buf.readUInt32LE(40);
  const frames = dataSize / (channels * (bitsPerSample / 8));
  return {
    valid: riff === 'RIFF' && wave === 'WAVE' && audioFormat === 1 && channels === 2 && sampleRate === 48000 && bitsPerSample === 16,
    channels,
    sampleRate,
    bitsPerSample,
    durationSec: Number((frames / sampleRate).toFixed(4)),
    bytes: buf.length,
  };
}

/**
 * Compute exact integrated RMS level in dBFS from 16-bit PCM WAV samples.
 * Detects silent or dead audio tracks (< -55 dBFS).
 */
function computeWavRmsDb(buf) {
  if (buf.length <= 44) return -120.0;
  const sampleCount = Math.floor((buf.length - 44) / 2);
  if (sampleCount <= 0) return -120.0;
  let sumSq = 0;
  for (let i = 44; i + 1 < buf.length; i += 2) {
    const s = buf.readInt16LE(i) / 32768.0;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  if (rms <= 1e-6) return -120.0;
  return Number((20 * Math.log10(rms)).toFixed(2));
}

/**
 * Compute maximum angular yaw span (degrees, 0..360) covered by a set of camera yaw angles.
 */
function computeYawCoverageDeg(yawAnglesDeg) {
  if (!yawAnglesDeg || yawAnglesDeg.length < 2) return 0;
  const norm = yawAnglesDeg.map((a) => ((a % 360) + 360) % 360).sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 0; i < norm.length; i++) {
    const next = i + 1 < norm.length ? norm[i + 1] : norm[0] + 360;
    const gap = next - norm[i];
    if (gap > maxGap) maxGap = gap;
  }
  return Number((360 - maxGap).toFixed(1));
}

async function createAnalyzerPage(browser) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  await page.setContent(`<!DOCTYPE html><html><body><script>
    async function loadImg(dataUrl) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = (e) => reject(new Error('Image decode failed'));
        img.src = dataUrl;
      });
    }

    window.__analyzePng = async (dataUrl) => {
      const img = await loadImg(dataUrl);
      const w = img.width;
      const h = img.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const n = w * h;
      const lumas = new Float32Array(n);
      let sum = 0;
      let clippedWhite = 0;
      let fireflySpikes = 0;

      for (let i = 0; i < n; i++) {
        const r = data[i * 4] / 255;
        const g = data[i * 4 + 1] / 255;
        const b = data[i * 4 + 2] / 255;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        lumas[i] = l;
        sum += l;
        if (r > 0.992 && g > 0.992 && b > 0.992) clippedWhite++;
      }

      // Detect isolated 1px firefly/NaN spikes at native resolution
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          const c = lumas[idx];
          if (c > 0.92) {
            const nb = (lumas[idx - 1] + lumas[idx + 1] + lumas[idx - w] + lumas[idx + w]) * 0.25;
            if (c - nb > 0.72) fireflySpikes++;
          }
        }
      }

      // Non-blocking perceptual tile analysis in lower 65% (non-sky band) for Art Director critic adjudication
      const gridCols = 16;
      const gridRows = 12;
      const skyRowCutoff = Math.floor(gridRows * 0.35);
      const tileW = Math.max(1, Math.floor(w / gridCols));
      const tileH = Math.max(1, Math.floor(h / gridRows));
      const lowerTileMeans = [];
      const hotTiles = [];
      let lowerTilesCount = 0;
      let flatMidtoneTiles = 0;

      for (let gy = skyRowCutoff; gy < gridRows; gy++) {
        for (let gx = 0; gx < gridCols; gx++) {
          const x0 = gx * tileW;
          const y0 = gy * tileH;
          const x1 = Math.min(w - 1, x0 + tileW);
          const y1 = Math.min(h - 1, y0 + tileH);
          let tSum = 0;
          let gSum = 0;
          let cnt = 0;
          for (let y = Math.max(1, y0); y < y1; y++) {
            for (let x = Math.max(1, x0); x < x1; x++) {
              const idx = y * w + x;
              tSum += lumas[idx];
              const dx = Math.abs(lumas[idx + 1] - lumas[idx - 1]);
              const dy = Math.abs(lumas[idx + w] - lumas[idx - w]);
              gSum += dx + dy;
              cnt++;
            }
          }
          if (cnt === 0) continue;
          const mean = tSum / cnt;
          const meanGrad = gSum / cnt;
          lowerTileMeans.push(mean);
          lowerTilesCount++;
          if (mean > 0.86) {
            hotTiles.push({ gx, gy, mean: Number(mean.toFixed(3)) });
          }
          if (mean > 0.06 && mean < 0.92 && meanGrad < 0.0075) {
            flatMidtoneTiles++;
          }
        }
      }

      lowerTileMeans.sort((a, b) => a - b);
      const lowerMedian = lowerTileMeans.length > 0 ? lowerTileMeans[Math.floor(lowerTileMeans.length * 0.5)] : 0;
      const flatSurfaceRatio = lowerTilesCount > 0 ? Number((flatMidtoneTiles / lowerTilesCount).toFixed(3)) : 0;

      const sorted = Float32Array.from(lumas).sort();
      return {
        meanLuma: Number((sum / n).toFixed(4)),
        p05Luma: Number(sorted[Math.floor(n * 0.05)].toFixed(4)),
        p50Luma: Number(sorted[Math.floor(n * 0.50)].toFixed(4)),
        p95Luma: Number(sorted[Math.floor(n * 0.95)].toFixed(4)),
        clippedWhiteRatio: Number((clippedWhite / n).toFixed(4)),
        fireflyRatio: Number((fireflySpikes / n).toFixed(6)),
        lowerMedianLuma: Number(lowerMedian.toFixed(4)),
        nonSkyHotTileCount: hotTiles.length,
        nonSkyHotTiles: hotTiles.slice(0, 6),
        flatSurfaceRatio,
      };
    };

    window.__frameDelta = async (dataUrlA, dataUrlB) => {
      const [imgA, imgB] = await Promise.all([loadImg(dataUrlA), loadImg(dataUrlB)]);
      const w = 320;
      const h = Math.max(1, Math.round(imgA.height * (w / imgA.width)));
      const cA = document.createElement('canvas'); cA.width = w; cA.height = h;
      const cB = document.createElement('canvas'); cB.width = w; cB.height = h;
      const ctxA = cA.getContext('2d', { willReadFrequently: true });
      const ctxB = cB.getContext('2d', { willReadFrequently: true });
      ctxA.drawImage(imgA, 0, 0, w, h);
      ctxB.drawImage(imgB, 0, 0, w, h);
      const dA = ctxA.getImageData(0, 0, w, h).data;
      const dB = ctxB.getImageData(0, 0, w, h).data;
      let absDiff = 0;
      for (let i = 0; i < dA.length; i += 4) {
        absDiff += Math.abs(dA[i] - dB[i]) + Math.abs(dA[i + 1] - dB[i + 1]) + Math.abs(dA[i + 2] - dB[i + 2]);
      }
      return Number((absDiff / (w * h * 3 * 255)).toFixed(6));
    };

    window.__stitchGrid = async (items, cols, tileW, tileH) => {
      const rows = Math.ceil(items.length / cols);
      const labelH = 26;
      const canvas = document.createElement('canvas');
      canvas.width = cols * tileW;
      canvas.height = rows * (tileH + labelH);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = 'bold 14px monospace';

      for (let i = 0; i < items.length; i++) {
        const img = await loadImg(items[i].dataUrl);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = col * tileW;
        const y = row * (tileH + labelH);
        ctx.drawImage(img, x, y + labelH, tileW, tileH);
        ctx.fillStyle = '#181e28';
        ctx.fillRect(x, y, tileW, labelH);
        ctx.fillStyle = '#e5eefc';
        ctx.fillText(items[i].label, x + 8, y + 18);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    };
  </script></body></html>`);
  return page;
}

function pngBufferToDataUrl(buf, mime = 'image/png') {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function findRefImage(refsDir, preferredName) {
  if (!refsDir || !fs.existsSync(refsDir)) return null;
  if (preferredName) {
    const exact = path.join(refsDir, preferredName);
    if (fs.existsSync(exact)) return exact;
  }
  const entries = fs.readdirSync(refsDir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
  return entries.length > 0 ? path.join(refsDir, entries[0]) : null;
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const distPath = path.resolve(opts.dist);
  const outDir = path.resolve(opts.out);
  const refsDir = path.resolve(opts.refs);
  fs.mkdirSync(outDir, { recursive: true });

  const { server, origin, url } = await startStaticHtmlServer(distPath);
  const browser = await chromium.launch(getChromeWebGPULaunchOptions(opts.chrome));

  const errors = [];
  const warnings = [];
  const externalRequests = [];
  const shotReports = [];
  const slowMoReports = [];
  const refSheets = [];
  let liveDiagnostics = null;
  let audioReport = null;
  let seekParityDelta = null;
  let bootLatencyMs = null;

  const waitReadyOrExplain = async (page, phase) => {
    try {
      await page.waitForFunction(() => window.__scene?.ready === true, { timeout: opts.timeoutMs });
    } catch (err) {
      const detail = [...errors, ...externalRequests.map((u) => `disallowed request: ${u}`)].join('\n  ');
      throw new Error(
        `${phase} failed waiting for window.__scene.ready: ${err.message}${detail ? `\nCaptured browser diagnostics:\n  ${detail}` : ''}`,
      );
    }
  };

  try {
    const analyzer = await createAnalyzerPage(browser);

    // 1. Live mode verification (interactive preset startup + boot latency + zero external fetches)
    const livePage = await browser.newPage({ viewport: { width: opts.width, height: opts.height } });
    livePage.on('pageerror', (e) => errors.push(`live pageerror: ${e.message}`));
    livePage.on('console', (m) => {
      if (m.type() === 'error') errors.push(`live console.error: ${m.text()}`);
    });
    livePage.on('request', (req) => {
      if (!isAllowedRuntimeRequest(req.url(), origin)) {
        externalRequests.push(req.url());
      }
    });

    const bootStart = performance.now();
    await livePage.goto(url, { waitUntil: 'domcontentloaded' });
    await waitReadyOrExplain(livePage, 'live-boot');
    bootLatencyMs = Number((performance.now() - bootStart).toFixed(1));
    if (bootLatencyMs > opts.maxBootMs) {
      errors.push(`Excessive startup boot latency (${bootLatencyMs}ms > ${opts.maxBootMs}ms ceiling — hoist noise tables outside pixel loops)`);
    }

    await livePage.waitForTimeout(450);
    liveDiagnostics = await livePage.evaluate(() => window.__scene.diagnostics());
    if (!liveDiagnostics?.isWebGPUBackend) {
      errors.push('Live session did not initialize hardware WebGPUBackend.');
    }
    await livePage.screenshot({ path: path.join(outDir, '00-live-preview.png') });
    await livePage.close();

    // 2. Deterministic audit mode (?capture=1 pauses live rAF cleanly)
    const capPage = await browser.newPage({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    });
    capPage.on('pageerror', (e) => errors.push(`audit pageerror: ${e.message}`));
    capPage.on('console', (m) => {
      if (m.type() === 'error') errors.push(`audit console.error: ${m.text()}`);
    });
    capPage.on('request', (req) => {
      if (!isAllowedRuntimeRequest(req.url(), origin)) {
        externalRequests.push(req.url());
      }
    });

    await capPage.goto(`${url}?capture=1`, { waitUntil: 'domcontentloaded' });
    await waitReadyOrExplain(capPage, 'audit-boot');
    await capPage.evaluate(() => window.__scene.setQuality('audit'));

    const manifest = await capPage.evaluate(() => window.__scene.manifest);
    const beats = manifest.beats?.length
      ? manifest.beats
      : [
          { name: 'opening', t: Math.min(0.25, manifest.duration * 0.1) },
          { name: 'midpoint', t: manifest.duration * 0.5 },
          { name: 'finale', t: Math.max(0, manifest.duration - 0.15) },
        ];
    const macros = manifest.macros || [];
    const slowMoWindows = manifest.slowMoWindows?.length
      ? manifest.slowMoWindows
      : [{ name: 'primary-motion', start: Math.min(0.2, manifest.duration * 0.1), frames: 4, stepSec: 1 / 60 }];

    // 2a. Enforce at least one locked-camera slow-motion window so camera travel cannot mask frozen shaders
    const hasLockedSlowMo = slowMoWindows.some(
      (w) => Array.isArray(w.overridePos) && Array.isArray(w.overrideTarget),
    );
    if (!hasLockedSlowMo) {
      errors.push(
        'Missing locked-camera slow-motion physics window: at least one manifest.slowMoWindows entry must set overridePos and overrideTarget so camera travel cannot mask frozen wind/fire/water shaders.',
      );
    }

    const capturedForRef = [];
    const beatYawAngles = [];
    const allYawAngles = [];

    // 2b. Wide beats + off-axis 3D macro poses
    const allShots = [
      ...beats.map((b) => ({ kind: 'beat', ...b })),
      ...macros.map((m) => ({ kind: 'macro', hud: false, ...m })),
    ];

    for (const shot of allShots) {
      const renderMeta = await capPage.evaluate(async (cfg) => {
        return window.__scene.renderAt(cfg.t, {
          overridePos: cfg.overridePos ?? null,
          overrideTarget: cfg.overrideTarget ?? null,
          overrideFov: cfg.overrideFov ?? null,
          hud: cfg.hud ?? true,
        });
      }, shot);

      if (typeof renderMeta?.cameraYawDeg === 'number') {
        allYawAngles.push(renderMeta.cameraYawDeg);
        if (shot.kind === 'beat' && !shot.overridePos) {
          beatYawAngles.push(renderMeta.cameraYawDeg);
        }
      }

      const fileName = `${shot.kind}-${shot.name}.png`;
      const pngBuf = await capPage.screenshot({ type: 'png', path: path.join(outDir, fileName) });
      const dataUrl = pngBufferToDataUrl(pngBuf);
      const stats = await analyzer.evaluate((u) => window.__analyzePng(u), dataUrl);

      const issues = [];
      if (stats.meanLuma < 0.015 || stats.p95Luma < 0.05) {
        issues.push(`black/underexposed frame (mean=${stats.meanLuma}, p95=${stats.p95Luma})`);
      }
      if (stats.clippedWhiteRatio > 0.35) {
        issues.push(`clipped blowout (clippedWhiteRatio=${stats.clippedWhiteRatio})`);
      }
      if (stats.fireflyRatio > 0.0002) {
        issues.push(`excessive firefly/NaN spikes (fireflyRatio=${stats.fireflyRatio})`);
      }
      if (issues.length > 0) {
        errors.push(`${fileName}: ${issues.join('; ')}`);
      }

      // Non-blocking perceptual warnings for mandatory Art Director critic adjudication
      const shotWarnings = [];
      if (stats.nonSkyHotTileCount >= 2 && stats.lowerMedianLuma < 0.45) {
        const wObj = {
          code: 'NON_SKY_SPECULAR_BLOB',
          file: fileName,
          hotTileCount: stats.nonSkyHotTileCount,
          lowerMedianLuma: stats.lowerMedianLuma,
          tiles: stats.nonSkyHotTiles,
          adjudicateByCritic: true,
          message: `${fileName}: localized non-sky bright cluster (${stats.nonSkyHotTileCount} tiles > 0.86 over lower median ${stats.lowerMedianLuma}) — critic must verify intentional light/fire vs unintended spotlight blob.`,
        };
        shotWarnings.push(wObj);
        warnings.push(wObj);
      }
      if (stats.flatSurfaceRatio > 0.48) {
        const wObj = {
          code: 'FLAT_LOW_GRADIENT_SURFACE',
          file: fileName,
          flatSurfaceRatio: stats.flatSurfaceRatio,
          adjudicateByCritic: true,
          message: `${fileName}: large low-gradient region (${Math.round(stats.flatSurfaceRatio * 100)}% of lower frame) — critic must verify intentional calm water/wall vs bald untextured geometry.`,
        };
        shotWarnings.push(wObj);
        warnings.push(wObj);
      }

      shotReports.push({
        file: fileName,
        kind: shot.kind,
        t: shot.t,
        cameraYawDeg: renderMeta?.cameraYawDeg ?? null,
        ...stats,
        issues,
        warnings: shotWarnings,
      });

      if (shot.refImage || (capturedForRef.length === 0 && shot.kind === 'beat')) {
        capturedForRef.push({ shot, fileName, dataUrl });
      }
    }

    // 2c. 360-degree camera-turn coverage check (sample timeline yaw span; if camera turns > 90 deg, require broad beat/macro yaw coverage)
    const timelineYaws = [];
    const sampleSteps = 12;
    for (let s = 0; s <= sampleSteps; s++) {
      const ts = (manifest.duration * s) / sampleSteps;
      const meta = await capPage.evaluate(async (tVal) => window.__scene.renderAt(tVal, { hud: false }), ts);
      if (typeof meta?.cameraYawDeg === 'number') timelineYaws.push(meta.cameraYawDeg);
    }
    const timelineYawSpanDeg = computeYawCoverageDeg(timelineYaws);
    const auditedYawSpanDeg = computeYawCoverageDeg(allYawAngles);
    if (timelineYawSpanDeg > 90 && auditedYawSpanDeg < Math.min(135, timelineYawSpanDeg * 0.75)) {
      errors.push(
        `Missing 360-degree audit coverage: camera turns ${timelineYawSpanDeg} deg across timeline, but manifest beats/macros cover only ${auditedYawSpanDeg} deg. Add rear/side beats or off-axis panorama macros.`,
      );
    }

    // 2d. Slow-motion strips (0.25x cadence contact sheets + motion-delta check)
    let parityTargetT = null;
    let parityFirstDataUrl = null;

    for (const win of slowMoWindows) {
      const count = Math.max(2, win.frames || 6);
      const stepSec = win.stepSec || 1 / 240; // 0.25x relative to 60fps
      const tiles = [];
      const deltas = [];
      let prevUrl = null;

      for (let i = 0; i < count; i++) {
        const t = Math.min(manifest.duration, win.start + i * stepSec);
        await capPage.evaluate(async (cfg) => {
          await window.__scene.renderAt(cfg.t, {
            overridePos: cfg.overridePos ?? null,
            overrideTarget: cfg.overrideTarget ?? null,
            overrideFov: cfg.overrideFov ?? null,
            hud: false,
          });
        }, { ...win, t });

        const pngBuf = await capPage.screenshot({ type: 'png' });
        const dataUrl = pngBufferToDataUrl(pngBuf);
        tiles.push({ label: `${win.name}  t=${t.toFixed(4)}s`, dataUrl });

        if (parityTargetT === null && i === count - 1) {
          parityTargetT = { ...win, t };
          parityFirstDataUrl = dataUrl;
        }

        if (prevUrl) {
          const delta = await analyzer.evaluate(([a, b]) => window.__frameDelta(a, b), [prevUrl, dataUrl]);
          deltas.push(delta);
        }
        prevUrl = dataUrl;
      }

      const avgDelta = Number((deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length)).toFixed(6));
      const lockedCamera = Array.isArray(win.overridePos) && Array.isArray(win.overrideTarget);
      if (avgDelta < 0.0005) {
        errors.push(`slowmo-${win.name}: frozen motion detected (avg inter-frame delta=${avgDelta}, lockedCamera=${lockedCamera})`);
      }

      const sheetB64 = await analyzer.evaluate(
        ([items, cols, tw, th]) => window.__stitchGrid(items, cols, tw, th),
        [tiles, Math.min(3, tiles.length), 560, Math.round(560 * (opts.height / opts.width))],
      );
      const sheetName = `slowmo-${win.name}.png`;
      fs.writeFileSync(path.join(outDir, sheetName), Buffer.from(sheetB64, 'base64'));
      slowMoReports.push({ file: sheetName, frames: count, stepSec, lockedCamera, avgDelta, deltas });
    }

    // 2e. Deterministic non-monotonic seek-parity check (guarantees resetCount increments)
    if (opts.checkSeekParity && parityTargetT && parityFirstDataUrl) {
      const beforeDiag = await capPage.evaluate(() => window.__scene.diagnostics());
      const tFar = Math.max(manifest.duration, parityTargetT.t + 0.25);
      await capPage.evaluate(async (tJump) => {
        await window.__scene.renderAt(tJump, { hud: false });
      }, tFar);
      await capPage.evaluate(async (cfg) => {
        await window.__scene.renderAt(cfg.t, {
          overridePos: cfg.overridePos ?? null,
          overrideTarget: cfg.overrideTarget ?? null,
          overrideFov: cfg.overrideFov ?? null,
          hud: false,
        });
      }, parityTargetT);
      const afterDiag = await capPage.evaluate(() => window.__scene.diagnostics());
      if (afterDiag.resetCount <= beforeDiag.resetCount) {
        errors.push(`Seek-parity check did not trigger a deterministic reset (resetCount stayed ${afterDiag.resetCount})`);
      }
      const secondBuf = await capPage.screenshot({ type: 'png' });
      seekParityDelta = await analyzer.evaluate(
        ([a, b]) => window.__frameDelta(a, b),
        [parityFirstDataUrl, pngBufferToDataUrl(secondBuf)],
      );
      if (seekParityDelta > 0.015) {
        errors.push(`Non-monotonic renderAt() diverged from sequential state (delta=${seekParityDelta})`);
      }
    }

    // 2f. Side-by-side offline reference comparison strips (or design-notes.md tier check)
    for (const item of capturedForRef) {
      const refPath = findRefImage(refsDir, item.shot.refImage);
      if (!refPath) continue;
      const ext = path.extname(refPath).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      const refUrl = pngBufferToDataUrl(fs.readFileSync(refPath), mime);
      const sheetB64 = await analyzer.evaluate(
        ([items, cols, tw, th]) => window.__stitchGrid(items, cols, tw, th),
        [
          [
            { label: `REFERENCE: ${path.basename(refPath)}`, dataUrl: refUrl },
            { label: `RENDER: ${item.fileName}`, dataUrl: item.dataUrl },
          ],
          2,
          640,
          Math.round(640 * (opts.height / opts.width)),
        ],
      );
      const refSheetName = `refdiff-${item.shot.name}.png`;
      fs.writeFileSync(path.join(outDir, refSheetName), Buffer.from(sheetB64, 'base64'));
      refSheets.push({ file: refSheetName, ref: path.relative(process.cwd(), refPath), render: item.fileName });
    }
    const designNotesPath = path.join(refsDir, 'design-notes.md');
    const referenceMode = refSheets.length > 0
      ? 'image-backed'
      : fs.existsSync(designNotesPath)
        ? 'quantitative-design-notes'
        : 'none';

    // 2g. Offline deterministic audio WAV: header + true peak < -1.0 dBTP + RMS >= -55 dBFS non-silent gate
    const wavB64 = await capPage.evaluate(() => window.__scene.exportAudioWav());
    if (wavB64) {
      const wavBuf = Buffer.from(wavB64, 'base64');
      const wavPath = path.join(outDir, 'soundtrack-audit.wav');
      fs.writeFileSync(wavPath, wavBuf);
      const header = parseWavHeader(wavBuf);
      const rmsDb = computeWavRmsDb(wavBuf);
      const ebuOut = await runFfmpeg(ffmpegPath, ['-hide_banner', '-i', wavPath, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
      const truePeakDb = parseTruePeakDb(ebuOut);
      audioReport = { ...header, rmsDb, truePeakDb };
      if (!header.valid) {
        errors.push(`Invalid audio WAV header: ${JSON.stringify(header)}`);
      }
      if (rmsDb < opts.minAudioRmsDb) {
        errors.push(`Silent or dead audio track detected (RMS=${rmsDb} dBFS < ${opts.minAudioRmsDb} dBFS floor)`);
      }
      if (truePeakDb === null || truePeakDb >= -1.0) {
        errors.push(`Audio WAV true peak exceeds -1.0 dBTP ceiling (measured=${truePeakDb} dBTP)`);
      }
    }

    const finalDiagnostics = await capPage.evaluate(() => window.__scene.diagnostics());
    await capPage.close();
    await analyzer.close();

    const report = {
      ok: errors.length === 0 && externalRequests.length === 0,
      timestamp: new Date().toISOString(),
      dist: distPath,
      outDir,
      bootLatencyMs,
      timelineYawSpanDeg,
      auditedYawSpanDeg,
      referenceMode,
      errors,
      warnings,
      externalRequests,
      liveDiagnostics,
      finalDiagnostics,
      seekParityDelta,
      shots: shotReports,
      slowMo: slowMoReports,
      refSheets,
      audio: audioReport,
    };

    fs.writeFileSync(path.join(outDir, 'audit-report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));

    if (!report.ok) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
