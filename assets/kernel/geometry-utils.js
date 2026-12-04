import * as THREE from 'three/webgpu';
import { createRng, clamp, smoothstep } from './globals.js';

/**
 * Normalize ExtrudeGeometry UVs into [0, 1] using the geometry's bounding box.
 * Prevents CanvasTexture decals/signage from cropping into a tiny zoomed corner
 * (Three.js ExtrudeGeometry generates raw world-unit coordinates by default).
 */
export function normalizeExtrudeUVs(geo) {
  geo.computeBoundingBox();
  const min = geo.boundingBox.min;
  const max = geo.boundingBox.max;
  const sx = Math.max(max.x - min.x, 1e-4);
  const sy = Math.max(max.y - min.y, 1e-4);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - min.x) / sx, (pos.getY(i) - min.y) / sy);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Build an outward-wound curved tube along a 3D CatmullRomCurve3 using Frenet frames
 * with negated cosine (`c = -Math.cos(theta)`) to avoid Three.js computeFrenetFrames
 * inside-out triangle winding.
 */
export function buildOutwardTubeGeometry(
  curve,
  {
    tubularSegments = 32,
    radialSegments = 10,
    radius = 0.08,
    radiusFn = null,
    closed = false,
  } = {},
) {
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    const p = curve.getPointAt(u);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = typeof radiusFn === 'function' ? radiusFn(u) : radius;

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const c = -Math.cos(theta); // Negated cosine enforces outward CCW winding
      const s = Math.sin(theta);

      const vx = p.x + r * (c * N.x + s * B.x);
      const vy = p.y + r * (c * N.y + s * B.y);
      const vz = p.z + r * (c * N.z + s * B.z);
      positions.push(vx, vy, vz);
      uvs.push(u, v);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Verify a custom terrain BufferGeometry's triangle winding faces upward (+Y).
 * Automatically flips triangle winding if mean vertex normal Y < 0 (catching the
 * common `-Z` row-stepping `(a,c,b,b,c,d)` inversion bug before first render).
 */
export function assertTerrainUpwardWinding(geo) {
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  if (!n) return geo;
  let sumY = 0;
  for (let i = 0; i < n.count; i++) sumY += n.getY(i);
  if (sumY < 0 && geo.index) {
    const arr = geo.index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    geo.index.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return geo;
}

/**
 * Create an arched botanical foliage card with baked 4-channel `aBend` per-vertex wind weights:
 *   aBend = vec4(edgeFlutter, branchPhase, rootWeight, stemLen)
 * Root vertices (`yNorm <= 0.06`) carry `rootWeight === 0.000` so plants never slide off their anchor.
 */
export function createArchedFoliageCard({
  width = 0.65,
  height = 0.85,
  widthSegments = 3,
  heightSegments = 5,
  archDroop = 0.14,
  cupCurve = 0.06,
  branchPhase = 0.0,
  rootAoMin = 0.42,
} = {}) {
  const geo = new THREE.PlaneGeometry(width, height, widthSegments, heightSegments);
  // Shift pivot to base (y = 0 at root)
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position;
  const count = pos.count;
  const aBend = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const yNorm = clamp(y / Math.max(height, 1e-4), 0, 1);
    const xNorm = clamp(Math.abs(x) / Math.max(width * 0.5, 1e-4), 0, 1);

    // Organic droop along length + subtle cross-cupping so cards read 3D off-axis
    const droopZ = archDroop * yNorm * yNorm - cupCurve * xNorm * xNorm * yNorm;
    const droopY = -archDroop * 0.22 * yNorm * yNorm;
    pos.setXYZ(i, x, y + droopY, pos.getZ(i) + droopZ);

    // Strictly zero displacement at root collar (yNorm <= 0.06)
    const rootWeight = Math.pow(clamp((yNorm - 0.06) / 0.94, 0, 1), 1.85);
    const edgeFlutter = (0.28 + 0.72 * xNorm) * smoothstep(0.08, 0.34, yNorm);

    aBend[i * 4 + 0] = edgeFlutter;
    aBend[i * 4 + 1] = branchPhase;
    aBend[i * 4 + 2] = rootWeight;
    aBend[i * 4 + 3] = height;

    // Baked root-to-tip vertex AO
    const ao = rootAoMin + (1.0 - rootAoMin) * Math.pow(yNorm, 0.7);
    colors[i * 3 + 0] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }

  pos.needsUpdate = true;
  geo.setAttribute('aBend', new THREE.BufferAttribute(aBend, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merge multiple BufferGeometries carrying identical attributes (position, normal, uv, aBend, color).
 */
export function mergeCompatibleGeometries(geos) {
  if (!geos || geos.length === 0) return new THREE.BufferGeometry();
  const attrNames = Object.keys(geos[0].attributes);
  const totalVerts = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  const merged = new THREE.BufferGeometry();

  for (const name of attrNames) {
    const itemSize = geos[0].attributes[name].itemSize;
    const out = new Float32Array(totalVerts * itemSize);
    let offset = 0;
    for (const g of geos) {
      out.set(g.attributes[name].array, offset);
      offset += g.attributes[name].array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }

  const indices = [];
  let vertOffset = 0;
  for (const g of geos) {
    const idx = g.index;
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + vertOffset);
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) indices.push(i + vertOffset);
    }
    vertOffset += g.attributes.position.count;
  }
  merged.setIndex(indices);
  return merged;
}

/**
 * Multi-plane crossed arched botanical tuft (grass, shrubs, wildflowers, ferns)
 * with independent per-card `branchPhase` so fronds tremble out of sync.
 */
export function createBotanicalTuftGeometry({
  cardCount = 4,
  width = 0.45,
  height = 0.55,
  archDroop = 0.14,
  spreadRadius = 0.08,
  seed = 404,
} = {}) {
  const rng = createRng(seed);
  const parts = [];
  for (let i = 0; i < cardCount; i++) {
    const angle = (i / cardCount) * Math.PI + (rng() - 0.5) * 0.45;
    const card = createArchedFoliageCard({
      width: width * (0.84 + rng() * 0.34),
      height: height * (0.78 + rng() * 0.44),
      archDroop: archDroop * (0.8 + rng() * 0.5),
      branchPhase: rng() * Math.PI * 2,
    });
    const m = new THREE.Matrix4();
    const tilt = (rng() - 0.5) * 0.28;
    m.makeRotationY(angle);
    m.multiply(new THREE.Matrix4().makeRotationX(tilt));
    m.setPosition(
      Math.cos(angle) * spreadRadius * rng(),
      0,
      Math.sin(angle) * spreadRadius * rng(),
    );
    card.applyMatrix4(m);
    parts.push(card);
  }
  const merged = mergeCompatibleGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Sculpted fractured natural rock / boulder geometry with stratified geological ledges
 * and angular facets (avoids geometric BoxGeometry slabs and Worley cobblestone webs).
 */
export function createFracturedRockGeometry({
  radius = 1.0,
  detail = 3,
  flattenY = 0.68,
  strataFreq = 3.8,
  strataAmp = 0.14,
  cragAmp = 0.24,
  seed = 108,
} = {}) {
  const rng = createRng(seed);
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;

  // Hoist deterministic fracture plane normals outside vertex loop
  const planes = [];
  for (let p = 0; p < 7; p++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    planes.push({
      nx: Math.sin(phi) * Math.cos(theta),
      ny: Math.cos(phi),
      nz: Math.sin(phi) * Math.sin(theta),
      offset: 0.45 + rng() * 0.35,
      cut: 0.14 + rng() * 0.18,
    });
  }
  const ox = rng() * 17.3;
  const oy = rng() * 29.1;
  const oz = rng() * 41.7;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const len = Math.max(Math.hypot(x, y, z), 1e-4);
    const dx = x / len;
    const dy = y / len;
    const dz = z / len;

    // Multi-frequency ridged crags + horizontal sedimentary strata
    const n1 = Math.sin(dx * 3.1 + ox) * Math.cos(dy * 2.7 + oy) * Math.sin(dz * 3.4 + oz);
    const n2 = Math.sin(dx * 7.3 - oz) * Math.sin(dy * 6.1 + ox) * Math.cos(dz * 6.9 - oy);
    const strata = Math.sin(dy * strataFreq * Math.PI + n1 * 1.4) * strataAmp;
    let disp = 1.0 + n1 * cragAmp + n2 * (cragAmp * 0.42) + strata;

    // Planar geological shear facets
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      const proj = dx * pl.nx + dy * pl.ny + dz * pl.nz;
      if (proj > pl.offset) {
        disp -= (proj - pl.offset) * pl.cut;
      }
    }

    x = dx * radius * disp;
    y = dy * radius * disp * flattenY;
    z = dz * radius * disp;
    // Slight grounded base flattening so boulders seat naturally in soil
    if (y < -radius * flattenY * 0.42) {
      y = -radius * flattenY * 0.42 + (y + radius * flattenY * 0.42) * 0.25;
    }
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
