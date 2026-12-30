// Procedural geometry helpers for the anime character builders (pure code, no assets).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Merge geometries (converts indexed → non-indexed). Returns a single BufferGeometry. */
export function mergeGeos(list) {
  const gs = list.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  if (!gs.length) return null;
  if (gs.length === 1) return gs[0];
  const out = mergeGeometries(gs, false);
  if (!out) throw new Error('mergeGeos: incompatible attributes');
  return out;
}

export function ellipsoid(rx, ry, rz, ws = 18, hs = 12) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.scale(rx, ry, rz);
  return g;
}

/** Bezier curve sampler (cubic if 4 points, quadratic if 3). */
export function bez(p0, p1, p2, p3) {
  if (p3) {
    return (t) => {
      const u = 1 - t;
      return p0.clone().multiplyScalar(u * u * u)
        .addScaledVector(p1, 3 * u * u * t)
        .addScaledVector(p2, 3 * u * t * t)
        .addScaledVector(p3, t * t * t);
    };
  }
  return (t) => {
    const u = 1 - t;
    return p0.clone().multiplyScalar(u * u).addScaledVector(p1, 2 * u * t).addScaledVector(p2, t * t);
  };
}

export function sampleCurve(fn, n) {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(fn(i / (n - 1)));
  return pts;
}

/**
 * Loft a series of horizontal superellipse rings around the Y axis.
 * rings: [{y, rx, rz, cx?, cz?, exp?}] ordered top → bottom.
 * Outward normals, cap fans at both ends.
 */
export function loftRings(rings, { radial = 16 } = {}) {
  const nr = rings.length;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < nr; i++) {
    const r = rings[i];
    const exp = r.exp ?? 2.0;
    const cx = r.cx ?? 0, cz = r.cz ?? 0;
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / exp) * r.rx;
      const z = Math.sign(s) * Math.pow(Math.abs(s), 2 / exp) * r.rz;
      pos.push(cx + x, r.y, cz + z);
      uv.push(k / radial, i / (nr - 1));
    }
  }
  const P = (i, k) => i * radial + (k % radial);
  for (let i = 0; i < nr - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const a = P(i, k), b = P(i, k + 1), c = P(i + 1, k), d = P(i + 1, k + 1);
      idx.push(a, b, c, b, d, c);
    }
  }
  // caps
  const topC = pos.length / 3; pos.push(rings[0].cx ?? 0, rings[0].y, rings[0].cz ?? 0); uv.push(0.5, 0);
  const botC = pos.length / 3; pos.push(rings[nr - 1].cx ?? 0, rings[nr - 1].y, rings[nr - 1].cz ?? 0); uv.push(0.5, 1);
  for (let k = 0; k < radial; k++) {
    idx.push(topC, P(0, k + 1), P(0, k));
    idx.push(botC, P(nr - 1, k), P(nr - 1, k + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Tapered limb with rounded caps extending from the joint (y = 0) down to y = -(len + rTop + rBot).
 * flat squashes Z relative to X (e.g. 0.86 for arm cross-sections).
 */
export function limbRings(len, rTop, rBot, { seg = 14, flat = 1.0, exp = 2.0, zOff = 0 } = {}) {
  const rings = [];
  const Lt = len + rTop + rBot;
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const y = -u * Lt;
    let r;
    if (y > -rTop) {
      const d = y + rTop; // from -rTop..0
      r = Math.sqrt(Math.max(0, rTop * rTop - d * d));
    } else if (y > -(len + rTop)) {
      const k = (-y - rTop) / len;
      r = rTop + (rBot - rTop) * k;
    } else {
      const d = y + (len + rTop); // 0..-rBot
      r = Math.sqrt(Math.max(0, rBot * rBot - d * d));
    }
    rings.push({ y, rx: Math.max(0.0008, r), rz: Math.max(0.0008, r * flat), exp, cz: zOff });
  }
  return rings;
}

export function limbGeometry(len, rTop, rBot, opts = {}) {
  const radial = opts.radial ?? 12;
  return loftRings(limbRings(len, rTop, rBot, opts), { radial });
}

/**
 * Curved tapered tube along sampled points (hair clumps, fingers, tethers).
 * radii: number | array | (u)=>radius. flatN / flatB scale the cross-section along the two frame axes
 * (use flatN < 1 for ribbon-like hair locks: thin along the surface normal frame, wide along binormal).
 */
export function tubeGeometry(points, radii, { radial = 7, flatN = 1, flatB = 1, capStart = true, capEnd = true } = {}) {
  const n = points.length;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  const N = [], B = [];
  const n0 = new THREE.Vector3(0, 0, 1);
  if (Math.abs(T[0].dot(n0)) > 0.92) n0.set(1, 0, 0);
  N[0] = new THREE.Vector3().crossVectors(T[0], n0).normalize();
  for (let i = 1; i < n; i++) {
    const q = new THREE.Quaternion().setFromUnitVectors(T[i - 1], T[i]);
    N[i] = N[i - 1].clone().applyQuaternion(q).normalize();
  }
  for (let i = 0; i < n; i++) B[i] = new THREE.Vector3().crossVectors(T[i], N[i]).normalize();

  const pos = [], uv = [], idx = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const r = typeof radii === 'function' ? radii(u) : Array.isArray(radii) ? radii[i] : radii;
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const p = points[i].clone()
        .addScaledVector(N[i], Math.cos(a) * r * flatN)
        .addScaledVector(B[i], Math.sin(a) * r * flatB);
      pos.push(p.x, p.y, p.z);
      uv.push(k / radial, u);
    }
  }
  const P = (i, k) => i * radial + (k % radial);
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < radial; k++) {
      idx.push(P(i, k), P(i + 1, k), P(i, k + 1), P(i, k + 1), P(i + 1, k), P(i + 1, k + 1));
    }
  }
  if (capStart) {
    const c = pos.length / 3; pos.push(points[0].x, points[0].y, points[0].z); uv.push(0.5, 0);
    for (let k = 0; k < radial; k++) idx.push(c, P(0, k + 1), P(0, k));
  }
  if (capEnd) {
    const c = pos.length / 3; pos.push(points[n - 1].x, points[n - 1].y, points[n - 1].z); uv.push(0.5, 1);
    for (let k = 0; k < radial; k++) idx.push(c, P(n - 1, k), P(n - 1, k + 1));
  }
  // Fix winding: the formula above produces outward normals for T points along -Y; for arbitrary
  // curve directions compute normals and verify orientation per-triangle against the curve axis.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Ensure outward orientation: compare vertex normals with the offset from the spine.
  const norm = g.attributes.normal;
  const posA = g.attributes.position;
  let dot = 0;
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 5))) {
    for (let k = 0; k < radial; k += Math.max(1, Math.floor(radial / 4))) {
      const vi = P(i, k);
      const off = new THREE.Vector3(posA.getX(vi), posA.getY(vi), posA.getZ(vi)).sub(points[i]);
      const nn = new THREE.Vector3(norm.getX(vi), norm.getY(vi), norm.getZ(vi));
      dot += off.dot(nn);
    }
  }
  if (dot < 0) {
    const ia = g.index.array;
    for (let t = 0; t < ia.length; t += 3) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * Solidify a curved panel grid ([rows][cols] of Vector3, rows top→bottom, cols left→right seen from +z)
 * into a closed shell with thickness. Returns BufferGeometry with smooth normals.
 */
export function solidifyGrid(grid, thickness = 0.008) {
  const R = grid.length, C = grid[0].length;
  const front = [], back = [], fnorm = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const p = grid[r][c];
      const du = grid[r][Math.min(C - 1, c + 1)].clone().sub(grid[r][Math.max(0, c - 1)]);
      const dv = grid[Math.min(R - 1, r + 1)][c].clone().sub(grid[Math.max(0, r - 1)][c]);
      const nn = new THREE.Vector3().crossVectors(dv, du).normalize();
      fnorm.push(nn);
      front.push(p.x, p.y, p.z);
      back.push(p.x - nn.x * thickness, p.y - nn.y * thickness, p.z - nn.z * thickness);
    }
  }
  const pos = [], idx = [], uv = [];
  const FI = (r, c) => r * C + c;
  const BI = (r, c) => R * C + r * C + c;
  pos.push(...front, ...back);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) uv.push(c / (C - 1), r / (R - 1));
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) uv.push(c / (C - 1), r / (R - 1));
  // front faces
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    idx.push(FI(r, c), FI(r + 1, c), FI(r, c + 1), FI(r, c + 1), FI(r + 1, c), FI(r + 1, c + 1));
    idx.push(BI(r, c), BI(r, c + 1), BI(r + 1, c), BI(r, c + 1), BI(r + 1, c + 1), BI(r + 1, c));
  }
  // border edges: two triangles per edge quad with outward winding
  const tri = (a, b, c) => idx.push(a, b, c);
  for (let c = 0; c < C - 1; c++) {
    // top edge (outward +y): front c → front c+1 → back c
    tri(FI(0, c), BI(0, c), FI(0, c + 1)); tri(FI(0, c + 1), BI(0, c), BI(0, c + 1));
    // bottom edge (outward -y)
    tri(FI(R - 1, c), FI(R - 1, c + 1), BI(R - 1, c)); tri(FI(R - 1, c + 1), BI(R - 1, c + 1), BI(R - 1, c));
  }
  for (let r = 0; r < R - 1; r++) {
    // left edge (outward -x)
    tri(FI(r, 0), FI(r + 1, 0), BI(r, 0)); tri(FI(r + 1, 0), BI(r + 1, 0), BI(r, 0));
    // right edge (outward +x)
    tri(FI(r, C - 1), BI(r, C - 1), FI(r + 1, C - 1)); tri(FI(r + 1, C - 1), BI(r, C - 1), BI(r + 1, C - 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Convenience: a flat-ish curved panel centred at the origin, hanging down along -Y. */
export function coatPanel({
  widthTop = 0.14, widthBottom = 0.2, length = 0.55, flare = 0.03, wrap = 0.04,
  rows = 9, cols = 6, thickness = 0.009, yTop = 0, zOffset = 0,
} = {}) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const w = widthTop + (widthBottom - widthTop) * Math.pow(t, 0.85);
    const row = [];
    for (let c = 0; c < cols; c++) {
      const k = c / (cols - 1) - 0.5;
      const x = k * w;
      const fold = (k * 2) * (k * 2); // 0 centre .. 1 edges
      const z = zOffset * (1 - t * 0.35) + wrap * (1 - fold) * -1 + flare * Math.pow(t, 1.6) + 0.018 * Math.sin(t * Math.PI) * fold;
      row.push(V(x, yTop - t * length, z));
    }
    grid.push(row);
  }
  return solidifyGrid(grid, thickness);
}

/** Low-poly sphere/ico helper for joint caps. */
export function jointBall(r, { ws = 14, hs = 10, flat = 1 } = {}) {
  return ellipsoid(r, r, r * flat, ws, hs);
}

export function transformGeos(list, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const m = new THREE.Matrix4().compose(
    V(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    V(scale[0], scale[1], scale[2])
  );
  return list.map((g) => { g.applyMatrix4(m); return g; });
}
