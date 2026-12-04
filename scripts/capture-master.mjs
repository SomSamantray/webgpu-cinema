#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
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

const PRESETS = {
  '2k': { width: 2560, height: 1440, fps: 60, crf: 15, pipeFormat: 'png', codec: 'libx264', qualityTier: 'master' },
  '4k': { width: 3840, height: 2160, fps: 60, crf: 15, pipeFormat: 'jpeg', codec: 'libx264', qualityTier: 'master' },
  '8k': { width: 7680, height: 4320, fps: 60, crf: 18, pipeFormat: 'jpeg', codec: 'libx265', qualityTier: 'master8k' },
  smoke: { width: 1280, height: 720, fps: 60, crf: 16, pipeFormat: 'png', codec: 'libx264', qualityTier: 'master' },
};

function parseArgs(argv) {
  const opts = {
    dist: 'dist/index.html',
    out: 'output/scene-4k60.mp4',
    auditReport: '.tmp/verify/audit-report.json',
    skipAuditCheck: false,
    preset: '4k',
    width: null,
    height: null,
    fps: null,
    duration: null,
    crf: null,
    codec: null,
    qualityTier: null,
    pipeFormat: null,
    stills8k: false,
    exportStills8k: false,
    stillsLimit: null,
    extractPostMuxStills: true,
    heartbeatFrames: 120,
    hud: true,
    chrome: process.env.CHROME_PATH || null,
    timeoutMs: 30000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dist' && argv[i + 1]) opts.dist = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--audit-report' && argv[i + 1]) opts.auditReport = argv[++i];
    else if (a === '--skip-audit-check') opts.skipAuditCheck = true;
    else if (a === '--preset' && argv[i + 1]) opts.preset = argv[++i];
    else if (a === '--width' && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (a === '--height' && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (a === '--fps' && argv[i + 1]) opts.fps = Number(argv[++i]);
    else if (a === '--duration' && argv[i + 1]) opts.duration = Number(argv[++i]);
    else if (a === '--crf' && argv[i + 1]) opts.crf = Number(argv[++i]);
    else if (a === '--codec' && argv[i + 1]) opts.codec = argv[++i];
    else if (a === '--quality-tier' && argv[i + 1]) opts.qualityTier = argv[++i];
    else if (a === '--pipe-format' && argv[i + 1]) opts.pipeFormat = argv[++i];
    else if (a === '--stills-8k') opts.stills8k = true;
    else if (a === '--export-stills-8k') opts.exportStills8k = true;
    else if (a === '--stills-limit' && argv[i + 1]) opts.stillsLimit = Number(argv[++i]);
    else if (a === '--no-post-mux-stills') opts.extractPostMuxStills = false;
    else if (a === '--heartbeat-frames' && argv[i + 1]) opts.heartbeatFrames = Number(argv[++i]);
    else if (a === '--no-hud') opts.hud = false;
    else if (a === '--chrome' && argv[i + 1]) opts.chrome = argv[++i];
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutMs = Number(argv[++i]);
  }

  const base = PRESETS[opts.preset] || PRESETS['4k'];
  const width = opts.width || (opts.stills8k ? 7680 : base.width);
  const height = opts.height || (opts.stills8k ? 4320 : base.height);
  const codec = opts.codec || (width >= 7000 ? 'libx265' : base.codec);
  const qualityTier = opts.qualityTier || (width >= 7000 || opts.stills8k ? 'master8k' : base.qualityTier);
  return {
    ...opts,
    width: width % 2 === 0 ? width : width + 1,
    height: height % 2 === 0 ? height : height + 1,
    fps: opts.fps || base.fps,
    crf: opts.crf ?? base.crf,
    codec,
    qualityTier,
    pipeFormat: opts.pipeFormat || (width >= 3200 ? 'jpeg' : base.pipeFormat),
  };
}

function parseMasterVerification(stderr, hasAudio) {
  const frameMatches = [...stderr.matchAll(/frame=\s*(\d+)/g)];
  const decodedFrames = frameMatches.length > 0 ? Number(frameMatches[frameMatches.length - 1][1]) : null;
  const fpsMatch = stderr.match(/,\s*([0-9.]+)\s*fps,/);
  const fps = fpsMatch ? Number(fpsMatch[1]) : null;
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):([0-9.]+)/);
  const durationSec = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : null;
  const blackIntervals = [...stderr.matchAll(/black_duration:([0-9.]+)/g)].map((m) => Number(m[1]));
  const truePeakDb = hasAudio ? parseTruePeakDb(stderr) : null;
  return { decodedFrames, fps, durationSec, blackIntervals, truePeakDb };
}

function readPngDimensions(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function writeFrameToPipe(ff, ffDone, buf) {
  if (ff.exitCode !== null || ff.stdin.destroyed) {
    await ffDone;
    throw new Error('FFmpeg video pipe closed unexpectedly before all frames were written.');
  }
  const ok = ff.stdin.write(buf);
  if (ok) return;
  let onDrain;
  let onClose;
  try {
    await Promise.race([
      new Promise((resolve) => {
        onDrain = resolve;
        ff.stdin.once('drain', onDrain);
      }),
      new Promise((resolve) => {
        onClose = resolve;
        ff.stdin.once('close', onClose);
      }),
      ffDone,
    ]);
  } finally {
    if (onDrain) ff.stdin.off('drain', onDrain);
    if (onClose) ff.stdin.off('close', onClose);
  }
}

async function capture8kHeroStills(browser, url, origin, outStillsDir, opts, errors, externalRequests) {
  fs.mkdirSync(outStillsDir, { recursive: true });
  const stillW = opts.stills8k ? opts.width : 7680;
  const stillH = opts.stills8k ? opts.height : 4320;
  const page = await browser.newPage({
    viewport: { width: stillW, height: stillH },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (e) => errors.push(`8k-still pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`8k-still console.error: ${m.text()}`);
  });
  page.on('request', (req) => {
    if (!isAllowedRuntimeRequest(req.url(), origin)) {
      externalRequests.push(req.url());
    }
  });

  try {
    await page.goto(`${url}?capture=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__scene?.ready === true, { timeout: opts.timeoutMs });
    await page.evaluate(() => window.__scene.setQuality('master8k'));

    const manifest = await page.evaluate(() => window.__scene.manifest);
    let beats = manifest.beats?.length
      ? manifest.beats
      : [{ name: 'hero', t: manifest.duration * 0.5 }];
    if (opts.stillsLimit && opts.stillsLimit > 0) {
      beats = beats.slice(0, opts.stillsLimit);
    }

    const exported = [];
    for (const beat of beats) {
      await page.evaluate(
        async (cfg) => {
          await window.__scene.renderAt(cfg.t, {
            overridePos: cfg.overridePos ?? null,
            overrideTarget: cfg.overrideTarget ?? null,
            overrideFov: cfg.overrideFov ?? null,
            hud: cfg.hud ?? cfg.defaultHud,
          });
        },
        { ...beat, defaultHud: opts.hud },
      );
      const outPath = path.join(outStillsDir, `still-8k-${beat.name}.png`);
      const pngBuf = await page.screenshot({ type: 'png', path: outPath });
      const dims = readPngDimensions(pngBuf);
      exported.push({
        file: outPath,
        name: beat.name,
        t: beat.t,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        sizeMb: Number((pngBuf.length / 1024 / 1024).toFixed(2)),
      });
      console.error(`[capture:stills-8k] wrote ${path.basename(outPath)} (${dims?.width}x${dims?.height})`);
    }
    return exported;
  } finally {
    await page.close();
  }
}

async function main() {
  const startWall = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const distPath = path.resolve(opts.dist);

  if (!opts.skipAuditCheck) {
    const auditPath = path.resolve(opts.auditReport);
    if (!fs.existsSync(auditPath)) {
      throw new Error(`Audit report not found at ${auditPath}. Run verify-webgpu.mjs first (or pass --skip-audit-check).`);
    }
    const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
    if (audit.ok !== true) {
      throw new Error(`Refusing to master because audit report failed (${auditPath}). Fix open defects first.`);
    }
  }

  const { server, origin, url } = await startStaticHtmlServer(distPath);
  const browser = await chromium.launch(getChromeWebGPULaunchOptions(opts.chrome));
  const errors = [];
  const externalRequests = [];
  let ff = null;

  // Standalone native 8K hero stills mode (`--stills-8k`)
  if (opts.stills8k) {
    try {
      const outStillsDir = path.resolve(opts.out);
      const stills = await capture8kHeroStills(browser, url, origin, outStillsDir, opts, errors, externalRequests);
      const ok = errors.length === 0 && externalRequests.length === 0 && stills.every((s) => s.width === opts.width && s.height === opts.height);
      const summary = {
        ok,
        mode: 'stills-8k',
        qualityTier: 'master8k',
        outDir: outStillsDir,
        stills,
        errors,
        externalRequests,
        elapsedSec: Number(((performance.now() - startWall) / 1000).toFixed(1)),
      };
      console.log(JSON.stringify(summary, null, 2));
      if (!ok) process.exitCode = 1;
      return;
    } finally {
      await browser.close();
      server.close();
    }
  }

  const finalMp4 = path.resolve(opts.out);
  const outDir = path.dirname(finalMp4);
  const tmpDir = path.join(outDir, '.tmp-capture');
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const videoOnlyMp4 = path.join(tmpDir, 'video-only.mp4');
  const audioWav = path.join(tmpDir, 'soundtrack.wav');

  try {
    const page = await browser.newPage({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
    page.on('request', (req) => {
      if (!isAllowedRuntimeRequest(req.url(), origin)) {
        externalRequests.push(req.url());
      }
    });

    await page.goto(`${url}?capture=1`, { waitUntil: 'domcontentloaded' });
    try {
      await page.waitForFunction(() => window.__scene?.ready === true, { timeout: opts.timeoutMs });
    } catch (err) {
      const detail = [...errors, ...externalRequests.map((u) => `disallowed request: ${u}`)].join('\n  ');
      throw new Error(`capture-master boot failed: ${err.message}${detail ? `\nDiagnostics:\n  ${detail}` : ''}`);
    }
    await page.evaluate((tier) => window.__scene.setQuality(tier), opts.qualityTier);

    const manifest = await page.evaluate(() => window.__scene.manifest);
    const requestedDuration = opts.duration || manifest.duration;
    const totalFrames = Math.round(requestedDuration * opts.fps);
    const exactDuration = totalFrames / opts.fps;

    // 1. Export deterministic 48 kHz stereo WAV audio if provided
    const wavB64 = await page.evaluate(() => window.__scene.exportAudioWav());
    const hasAudio = Boolean(wavB64);
    if (hasAudio) {
      fs.writeFileSync(audioWav, Buffer.from(wavB64, 'base64'));
    }

    // 2. Stream frames via PNG or low-overhead high-quality JPEG pipe into libx264 (<=4K) or libx265 (8K HEVC)
    const inputCodec = opts.pipeFormat === 'jpeg' ? 'mjpeg' : 'png';
    const encodeArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', inputCodec,
      '-r', String(opts.fps),
      '-i', '-',
      '-c:v', opts.codec,
      '-preset', 'medium',
      '-crf', String(opts.crf),
      '-pix_fmt', 'yuv420p',
    ];
    if (opts.codec === 'libx265') {
      encodeArgs.push('-tag:v', 'hvc1');
    }
    encodeArgs.push('-r', String(opts.fps), videoOnlyMp4);

    ff = spawn(ffmpegPath, encodeArgs, { stdio: ['pipe', 'pipe', 'pipe'] });

    let ffErr = '';
    let pipeError = null;
    ff.stderr.on('data', (d) => { ffErr += d.toString(); });
    ff.stdin.on('error', (err) => { pipeError = err; });
    const ffDone = new Promise((resolve, reject) => {
      ff.on('error', (err) => reject(err));
      ff.on('close', (code) => {
        if (code === 0 && !pipeError) resolve();
        else reject(new Error(`ffmpeg pipe exited ${code}${pipeError ? ` (${pipeError.message})` : ''}:\n${ffErr.slice(-1500)}`));
      });
    });

    const screenshotOpts = opts.pipeFormat === 'jpeg'
      ? { type: 'jpeg', quality: 98 }
      : { type: 'png' };

    const captureStart = performance.now();
    for (let k = 0; k < totalFrames; k++) {
      const t = k / opts.fps;
      await page.evaluate(
        async ({ timeSec, hud }) => {
          await window.__scene.renderAt(timeSec, { hud });
        },
        { timeSec: t, hud: opts.hud },
      );

      const frameBuf = await page.screenshot(screenshotOpts);
      await writeFrameToPipe(ff, ffDone, frameBuf);

      const doneCount = k + 1;
      if (opts.heartbeatFrames > 0 && (doneCount % opts.heartbeatFrames === 0 || doneCount === totalFrames)) {
        const elapsed = Math.max(0.001, (performance.now() - captureStart) / 1000);
        const rate = doneCount / elapsed;
        const eta = Math.max(0, (totalFrames - doneCount) / Math.max(rate, 1e-4));
        const pct = ((doneCount / totalFrames) * 100).toFixed(1);
        console.error(
          `[capture] ${doneCount}/${totalFrames} (${pct}%) | ${rate.toFixed(1)} fps | elapsed ${elapsed.toFixed(1)}s | ETA ${eta.toFixed(0)}s`,
        );
      }
    }

    ff.stdin.end();
    await ffDone;
    ff = null;
    await page.close();

    if (errors.length > 0 || externalRequests.length > 0) {
      throw new Error(`Errors during capture:\n${[...errors, ...externalRequests].join('\n')}`);
    }

    // 3. Mux video + exact-length 48 kHz stereo AAC audio (pad/trim smoothly so video never truncates)
    if (hasAudio) {
      const fadeDur = Math.min(0.04, exactDuration * 0.25);
      const fadeStart = Math.max(0, exactDuration - fadeDur);
      const audioFilter = `apad,atrim=0:${exactDuration.toFixed(6)},afade=t=out:st=${fadeStart.toFixed(6)}:d=${fadeDur.toFixed(6)}`;
      await runFfmpeg(ffmpegPath, [
        '-y',
        '-i', videoOnlyMp4,
        '-i', audioWav,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-af', audioFilter,
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '48000',
        '-ac', '2',
        '-movflags', '+faststart',
        finalMp4,
      ]);
    } else {
      await runFfmpeg(ffmpegPath, [
        '-y',
        '-i', videoOnlyMp4,
        '-c:v', 'copy',
        '-movflags', '+faststart',
        finalMp4,
      ]);
    }

    // 4. Verify muxed MP4 via ffmpeg-static (duration, exact frames, non-black, ebur128 true peak < -1.0 dBTP)
    const verifyArgs = [
      '-hide_banner',
      '-i', finalMp4,
      '-vf', 'blackdetect=d=0.25:pix_th=0.04',
    ];
    if (hasAudio) {
      verifyArgs.push('-af', 'ebur128=peak=true');
    }
    verifyArgs.push('-f', 'null', '-');
    const verifyStderr = await runFfmpeg(ffmpegPath, verifyArgs);
    const verified = parseMasterVerification(verifyStderr, hasAudio);

    // 5. Automatically extract post-mux verification stills from final MP4
    const postMuxStills = [];
    if (opts.extractPostMuxStills) {
      const stillsDir = path.join(outDir, 'post-mux-stills');
      fs.mkdirSync(stillsDir, { recursive: true });
      const fractions = [0.05, 0.25, 0.5, 0.75, 0.95];
      for (let i = 0; i < fractions.length; i++) {
        const ts = Math.max(0, Math.min(exactDuration - 1 / opts.fps, exactDuration * fractions[i]));
        const stillPath = path.join(stillsDir, `still-${String(i).padStart(2, '0')}-${ts.toFixed(2)}s.png`);
        await runFfmpeg(ffmpegPath, [
          '-y',
          '-ss', ts.toFixed(4),
          '-i', finalMp4,
          '-frames:v', '1',
          stillPath,
        ]);
        if (fs.existsSync(stillPath)) {
          postMuxStills.push(stillPath);
        }
      }
    }

    // 6. Optional paired native 8K hero still export (`--export-stills-8k`)
    let stills8k = [];
    if (opts.exportStills8k) {
      const stills8kDir = path.join(outDir, 'stills-8k');
      stills8k = await capture8kHeroStills(browser, url, origin, stills8kDir, opts, errors, externalRequests);
    }

    const verifyErrors = [];
    if (verified.decodedFrames !== totalFrames) {
      verifyErrors.push(`Frame count mismatch: expected ${totalFrames}, decoded ${verified.decodedFrames}`);
    }
    if (verified.fps !== opts.fps) {
      verifyErrors.push(`FPS mismatch: expected ${opts.fps}, got ${verified.fps}`);
    }
    if (verified.blackIntervals.some((d) => d >= exactDuration * 0.5)) {
      verifyErrors.push(`Video contains prolonged black interval: ${JSON.stringify(verified.blackIntervals)}`);
    }
    if (hasAudio && (verified.truePeakDb === null || verified.truePeakDb >= -1.0)) {
      verifyErrors.push(`Muxed AAC audio true peak violated -1.0 dBTP ceiling (measured=${verified.truePeakDb} dBTP)`);
    }
    if (opts.extractPostMuxStills && postMuxStills.length === 0) {
      verifyErrors.push('Post-mux verification still extraction produced zero files.');
    }

    const summary = {
      ok: verifyErrors.length === 0 && errors.length === 0 && externalRequests.length === 0,
      out: finalMp4,
      sizeMb: Number((fs.statSync(finalMp4).size / 1024 / 1024).toFixed(2)),
      width: opts.width,
      height: opts.height,
      fps: opts.fps,
      codec: opts.codec,
      qualityTier: opts.qualityTier,
      pipeFormat: opts.pipeFormat,
      expectedFrames: totalFrames,
      hasAudio,
      verified,
      postMuxStills,
      stills8k,
      verifyErrors,
      elapsedSec: Number(((performance.now() - startWall) / 1000).toFixed(1)),
    };

    console.log(JSON.stringify(summary, null, 2));

    if (!summary.ok) {
      process.exitCode = 1;
    }
  } finally {
    if (ff && ff.exitCode === null) {
      try {
        ff.stdin?.end();
      } catch {
        // Ignore closed pipe
      }
      try {
        ff.kill('SIGTERM');
      } catch {
        // Ignore already-exited child
      }
    }
    await browser.close();
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
