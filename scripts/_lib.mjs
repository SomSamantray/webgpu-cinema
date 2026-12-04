import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { createRequire } from 'module';

/**
 * Resolve offline dependencies from the active scene workspace first,
 * falling back to the script's own directory for global invocation.
 */
export function resolveDep(pkgName, fallbackMetaUrl = import.meta.url) {
  const candidates = [
    path.join(process.cwd(), 'package.json'),
    fallbackMetaUrl,
  ];
  for (const anchor of candidates) {
    try {
      const req = createRequire(anchor);
      return req(pkgName);
    } catch {
      // Try next anchor
    }
  }
  throw new Error(
    `Unable to resolve "${pkgName}". Run "npm install --cache /tmp/npm-cache-webgpu" inside your scene workspace.`,
  );
}

/**
 * Launch options for hardware-accelerated headless Chrome WebGPU across macOS, Linux, and Windows.
 */
export function getChromeWebGPULaunchOptions(chromeOverride = null) {
  const platform = os.platform();
  const gpuArgs = [
    '--headless=new',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
  ];
  if (platform === 'darwin') {
    gpuArgs.push('--use-gl=angle', '--use-angle=metal');
  } else if (platform === 'linux') {
    gpuArgs.push('--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan');
  } else if (platform === 'win32') {
    gpuArgs.push('--use-gl=angle', '--use-angle=d3d11');
  }

  const launchOpts = {
    headless: false,
    ignoreDefaultArgs: ['--enable-unsafe-swiftshader'],
    args: gpuArgs,
  };

  if (chromeOverride) {
    launchOpts.executablePath = chromeOverride;
  } else if (platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')) {
    launchOpts.executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  } else {
    launchOpts.channel = 'chrome';
  }
  return launchOpts;
}

/**
 * Serve ONLY `/` or `/index.html` over http://127.0.0.1 (returning 204 for `/favicon.ico`
 * and 404 for any other path) so relative runtime asset fetches fail loudly instead of silently receiving HTML.
 */
export function startStaticHtmlServer(distHtmlPath) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(distHtmlPath)) {
      reject(new Error(`Built HTML bundle not found: ${distHtmlPath}`));
      return;
    }
    const html = fs.readFileSync(distHtmlPath);
    const server = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (parsed.pathname === '/' || parsed.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } else if (parsed.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Disallowed runtime asset path: ${parsed.pathname}`);
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      resolve({ server, origin, url: `${origin}/` });
    });
  });
}

/**
 * Verify that a browser request is strictly the root document, favicon, or inline data/blob URL.
 */
export function isAllowedRuntimeRequest(reqUrl, serverOrigin) {
  if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) return true;
  try {
    const parsed = new URL(reqUrl);
    if (parsed.origin !== serverOrigin) return false;
    return parsed.pathname === '/' || parsed.pathname === '/index.html' || parsed.pathname === '/favicon.ico';
  } catch {
    return false;
  }
}

export function runFfmpeg(ffmpegPath, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg exited ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}

export function parseTruePeakDb(ffmpegStderr) {
  const match = ffmpegStderr.match(/True peak:\s*[\r\n]+\s*Peak:\s*([-+]?[0-9.]+)\s*dBFS/i);
  return match ? Number(match[1]) : null;
}
