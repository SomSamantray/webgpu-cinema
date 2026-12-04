import * as THREE from 'three/webgpu';
import { texture, normalMap, positionWorld, vec2, float, mix } from 'three/tsl';
import { createRng, makeDataTex, clamp, lerp, smoothstep } from './globals.js';

/**
 * Hoisted tileable 2D value-noise lattice (precomputed once OUTSIDE pixel loops
 * to avoid GC churn and 20-60s startup stalls).
 */
export function createValueLattice2D(gridSize = 32, seed = 101) {
  const rng = createRng(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();

  const sample = (u, v) => {
    const x = (((u % 1) + 1) % 1) * gridSize;
    const y = (((v % 1) + 1) % 1) * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const v00 = grid[y0 * gridSize + x0];
    const v10 = grid[y0 * gridSize + x1];
    const v01 = grid[y1 * gridSize + x0];
    const v11 = grid[y1 * gridSize + x1];
    return lerp(lerp(v00, v10, sx), lerp(v01, v11, sx), sy);
  };

  const fbm = (u, v, octaves = 4, persistence = 0.5) => {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += sample(u * freq, v * freq) * amp;
      norm += amp;
      amp *= persistence;
      freq *= 2;
    }
    return val / Math.max(norm, 1e-4);
  };

  return { sample, fbm };
}

/**
 * Hoisted tileable 2D Worley cellular field (`d1`, `d2`, and crisp fracture edge `d2 - d1`).
 * Use for urban asphalt cracks, brick/tile mortar seams, dried mud fissures, and grime crevices.
 */
export function createWorleyField2D(cells = 8, seed = 303) {
  const rng = createRng(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = rng();
    py[i] = rng();
  }

  return (u, v) => {
    const gx = (((u % 1) + 1) % 1) * cells;
    const gy = (((v % 1) + 1) % 1) * cells;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    let d1 = 999;
    let d2 = 999;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = (cx + dx + cells) % cells;
        const ny = (cy + dy + cells) % cells;
        const idx = ny * cells + nx;
        const fx = cx + dx + px[idx] - gx;
        const fy = cy + dy + py[idx] - gy;
        const d = Math.hypot(fx, fy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return { d1, d2, edge: d2 - d1 };
  };
}

/**
 * Physically grounded wetness porosity darkening + puddle roughness attenuation.
 * Wet porous surfaces (asphalt, concrete, brick, stone, raw wood) become both darker and smoother.
 */
export function applyWetnessPorosity(rgb, dryRoughness, wetness, puddleMask = 0) {
  const w = clamp(wetness, 0, 1);
  const p = clamp(puddleMask, 0, 1);
  const darken = lerp(1.0, 0.42, w);
  const wetRough = lerp(dryRoughness, Math.max(0.22, dryRoughness * 0.45), w);
  const finalRough = lerp(wetRough, 0.05, p);
  return {
    r: rgb[0] * darken,
    g: rgb[1] * darken,
    b: rgb[2] * darken,
    roughness: clamp(finalRough, 0.04, 1.0),
  };
}

/**
 * Build pixel-aligned paired PBR maps (`map`, `normalMap`, `roughnessMap`, optional `metalnessMap`)
 * from a single heightfield and material callback via `makeDataTex` (`LinearMipmapLinearFilter` + `flipY` parity).
 *
 * `samplePixel(u, v)` returns `{ height, r, g, b, roughness, metalness? }` in `[0, 1]`.
 */
export function buildPairedPBRTextures({
  size = 512,
  normalStrength = 2.6,
  includeMetalness = false,
  anisotropy = 8,
  samplePixel,
} = {}) {
  const n = size * size;
  const heights = new Float32Array(n);
  const albedoData = new Uint8Array(n * 4);
  const roughData = new Uint8Array(n * 4);
  const metalData = includeMetalness ? new Uint8Array(n * 4) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = samplePixel(u, v);
      heights[idx] = p.height ?? 0.5;

      const o = idx * 4;
      albedoData[o + 0] = Math.round(clamp(p.r, 0, 1) * 255);
      albedoData[o + 1] = Math.round(clamp(p.g, 0, 1) * 255);
      albedoData[o + 2] = Math.round(clamp(p.b, 0, 1) * 255);
      albedoData[o + 3] = 255;

      const rg = Math.round(clamp(p.roughness ?? 0.75, 0.04, 1.0) * 255);
      roughData[o + 0] = rg;
      roughData[o + 1] = rg;
      roughData[o + 2] = rg;
      roughData[o + 3] = 255;

      if (metalData) {
        const mt = Math.round(clamp(p.metalness ?? 0.0, 0, 1) * 255);
        metalData[o + 0] = mt;
        metalData[o + 1] = mt;
        metalData[o + 2] = mt;
        metalData[o + 3] = 255;
      }
    }
  }

  // Sobel tangent-space normal map from exact heightfield (tileable wrap)
  const normData = new Uint8Array(n * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = heights[ym * size + xm];
      const t = heights[ym * size + x];
      const tr = heights[ym * size + xp];
      const l = heights[y * size + xm];
      const r = heights[y * size + xp];
      const bl = heights[yp * size + xm];
      const b = heights[yp * size + x];
      const br = heights[yp * size + xp];

      const gx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const gy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const nx = -gx;
      const ny = -gy;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);

      const o = (y * size + x) * 4;
      normData[o + 0] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      normData[o + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      normData[o + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      normData[o + 3] = 255;
    }
  }

  const map = makeDataTex(albedoData, size, size, {
    colorSpace: THREE.SRGBColorSpace,
    anisotropy,
  });
  const normalTex = makeDataTex(normData, size, size, {
    colorSpace: THREE.NoColorSpace,
    anisotropy,
  });
  const roughnessMap = makeDataTex(roughData, size, size, {
    colorSpace: THREE.NoColorSpace,
    anisotropy,
  });
  const metalnessMap = metalData
    ? makeDataTex(metalData, size, size, { colorSpace: THREE.NoColorSpace, anisotropy })
    : null;

  return { map, normalMap: normalTex, roughnessMap, metalnessMap };
}

/**
 * World-space tiled TSL `normalNode` helper preventing stretched normals on long streets,
 * terrain, walls, or ceilings. Optionally flattens micro-normals inside smooth puddles.
 */
export function createWorldTiledNormalNode(
  normTex,
  {
    tileScale = 0.25,
    normalStrength = 0.65,
    puddleMaskNode = null,
    plane = 'xz',
  } = {},
) {
  const worldUV =
    plane === 'xy'
      ? positionWorld.xy.mul(float(tileScale))
      : plane === 'zy'
        ? positionWorld.zy.mul(float(tileScale))
        : positionWorld.xz.mul(float(tileScale));
  const effScale = puddleMaskNode
    ? mix(float(normalStrength), float(0.02), puddleMaskNode)
    : float(normalStrength);
  return normalMap(texture(normTex, worldUV), vec2(effScale, effScale));
}

/**
 * Mipmap-safe procedural alpha-cutout botanical branch/blade spray texture (`512x512`).
 * Uses thick overlapping strokes (4.6-5.8px) so `alphaTest: 0.32` never thins out at distance.
 */
export function createBotanicalSprayTexture({
  size = 512,
  style = 'conifer', // 'conifer' | 'broadleaf' | 'grass' | 'wildflower'
  baseColor = '#2a3d27',
  tipColor = '#4c663b',
  blossomColor = '#c45e78',
  seed = 707,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const rng = createRng(seed);

  if (style === 'grass' || style === 'wildflower') {
    const blades = 26;
    for (let i = 0; i < blades; i++) {
      const bx = size * (0.18 + rng() * 0.64);
      const topX = bx + (rng() - 0.5) * size * 0.32;
      const topY = size * (0.08 + rng() * 0.32);
      const grad = ctx.createLinearGradient(bx, size, topX, topY);
      grad.addColorStop(0, baseColor);
      grad.addColorStop(1, tipColor);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 6.5 + rng() * 5.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, size * 0.99);
      ctx.quadraticCurveTo((bx + topX) * 0.5 + (rng() - 0.5) * 40, size * 0.52, topX, topY);
      ctx.stroke();

      if (style === 'wildflower' && i % 4 === 0) {
        const petals = 5 + Math.floor(rng() * 3);
        const r = 11 + rng() * 9;
        ctx.fillStyle = blossomColor;
        for (let p = 0; p < petals; p++) {
          const a = (p / petals) * Math.PI * 2 + rng() * 0.3;
          ctx.beginPath();
          ctx.ellipse(topX + Math.cos(a) * r * 0.65, topY + Math.sin(a) * r * 0.65, r * 0.6, r * 0.36, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#d6b45a';
        ctx.beginPath();
        ctx.arc(topX, topY, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Central woody stem
    ctx.strokeStyle = '#3d2d22';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.98);
    ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.5, size * 0.08);
    ctx.stroke();

    const pairs = style === 'conifer' ? 46 : 18;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1);
      const y = lerp(size * 0.92, size * 0.11, t);
      const span = Math.sin(clamp(t * Math.PI * 0.92 + 0.12, 0, Math.PI)) * size * 0.44;
      for (const side of [-1, 1]) {
        const ang = side * (0.45 + (1 - t) * 0.55 + (rng() - 0.5) * 0.18);
        const len = span * (0.72 + rng() * 0.38);
        const ex = size * 0.5 + Math.sin(ang) * len;
        const ey = y - Math.cos(ang) * len * 0.58;

        if (style === 'conifer') {
          ctx.strokeStyle = t > 0.55 ? tipColor : baseColor;
          ctx.lineWidth = 5.2 + rng() * 1.4;
          ctx.beginPath();
          ctx.moveTo(size * 0.5, y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          // Secondary dense needle shoots for mipmap resilience
          for (let n = 0; n < 3; n++) {
            const nt = 0.35 + n * 0.25;
            const nx = lerp(size * 0.5, ex, nt);
            const ny = lerp(y, ey, nt);
            ctx.lineWidth = 4.6;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(nx + side * (12 + rng() * 14), ny - (10 + rng() * 12));
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = t > 0.5 ? tipColor : baseColor;
          ctx.beginPath();
          ctx.ellipse(
            lerp(size * 0.5, ex, 0.55),
            lerp(y, ey, 0.55),
            Math.max(14, len * 0.42),
            Math.max(10, len * 0.22),
            ang * 0.7,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
