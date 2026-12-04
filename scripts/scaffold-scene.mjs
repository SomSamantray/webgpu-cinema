#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const KERNEL_DIR = path.join(SKILL_ROOT, 'assets', 'kernel');
const SCRIPTS_DIR = path.join(SKILL_ROOT, 'scripts');

const KERNEL_MODULES = [
  'globals.js',
  'renderer.js',
  'pipeline.js',
  'sim-clock.js',
  'audio-engine.js',
  'geometry-utils.js',
  'proc-textures.js',
  'tsl-wind.js',
  'tsl-volumetrics.js',
  'tsl-water.js',
  'tsl-atmosphere.js',
];

const AUTOMATION_SCRIPTS = [
  '_lib.mjs',
  'verify-webgpu.mjs',
  'capture-master.mjs',
];

function usage() {
  console.log('Usage: node scaffold-scene.mjs <target-directory> [--name <project-name>] [--force]');
}

const argv = process.argv.slice(2);
let targetArg = null;
let projectName = null;
let force = false;

for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--name' && argv[i + 1]) {
    projectName = argv[++i];
  } else if (argv[i] === '--force') {
    force = true;
  } else if (argv[i] === '--help' || argv[i] === '-h') {
    usage();
    process.exit(0);
  } else if (!targetArg) {
    targetArg = argv[i];
  }
}

if (!targetArg) {
  usage();
  process.exit(1);
}

const targetDir = path.resolve(targetArg);
const slug = (projectName || path.basename(targetDir))
  .toLowerCase()
  .replace(/[^a-z0-9-]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'webgpu-cinema-scene';

const srcKernelDir = path.join(targetDir, 'src', 'kernel');
const dstScriptsDir = path.join(targetDir, 'scripts');
const refsDir = path.join(targetDir, 'refs');

fs.mkdirSync(srcKernelDir, { recursive: true });
fs.mkdirSync(dstScriptsDir, { recursive: true });
fs.mkdirSync(refsDir, { recursive: true });

function copyIfAllowed(src, dst) {
  if (fs.existsSync(dst) && !force) {
    return false;
  }
  fs.copyFileSync(src, dst);
  return true;
}

for (const mod of KERNEL_MODULES) {
  const src = path.join(KERNEL_DIR, mod);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing kernel module in skill package: ${src}`);
  }
  copyIfAllowed(src, path.join(srcKernelDir, mod));
}

for (const script of AUTOMATION_SCRIPTS) {
  const src = path.join(SCRIPTS_DIR, script);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing automation script in skill package: ${src}`);
  }
  copyIfAllowed(src, path.join(dstScriptsDir, script));
}

copyIfAllowed(path.join(KERNEL_DIR, 'vite.config.js'), path.join(targetDir, 'vite.config.js'));

const pkgPath = path.join(targetDir, 'package.json');
if (!fs.existsSync(pkgPath) || force) {
  const rawPkg = fs.readFileSync(path.join(KERNEL_DIR, 'template-package.json'), 'utf8');
  const pkg = JSON.parse(rawPkg);
  pkg.name = slug;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}

const indexHtmlPath = path.join(targetDir, 'index.html');
if (!fs.existsSync(indexHtmlPath) || force) {
  fs.writeFileSync(
    indexHtmlPath,
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${slug}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #000; }
    canvas { display: block; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
`,
  );
}

const gitignorePath = path.join(targetDir, '.gitignore');
if (!fs.existsSync(gitignorePath) || force) {
  fs.writeFileSync(gitignorePath, 'node_modules/\ndist/\noutput/\n.tmp/\n.DS_Store\n');
}

console.log(JSON.stringify({
  ok: true,
  targetDir,
  projectName: slug,
  created: {
    kernel: KERNEL_MODULES.map((f) => `src/kernel/${f}`),
    scripts: AUTOMATION_SCRIPTS.map((f) => `scripts/${f}`),
    refsDir: 'refs/',
    config: ['package.json', 'vite.config.js', 'index.html'],
  },
  nextStep: `cd ${targetDir} && npm install --cache /tmp/npm-cache-webgpu`,
}, null, 2));
