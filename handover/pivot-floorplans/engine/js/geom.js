// PIVOT Studio — plane geometry. Polygons are arrays of [x, y] in metres, counter-clockwise or not.
(function (G) {
  'use strict';
  const EPS = 1e-9;

  function area(P) { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return a / 2; } // signed shoelace: > 0 for counter-clockwise
  function absArea(P) { return Math.abs(area(P)); }
  function perimeter(P) { let s = 0; for (let i = 0; i < P.length; i++) s += dist(P[i], P[(i + 1) % P.length]); return s; }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function centroid(P) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const f = P[j][0] * P[i][1] - P[i][0] * P[j][1]; a += f; cx += (P[j][0] + P[i][0]) * f; cy += (P[j][1] + P[i][1]) * f; }
    if (Math.abs(a) < EPS) { const b = bbox(P); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
    return [cx / (3 * a), cy / (3 * a)];
  }
  function bbox(P) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of P) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; }
  function ccw(P) { return area(P) > 0 ? P.slice() : P.slice().reverse(); }
  function pointIn(p, P) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function segPointDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy;
    let t = L > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function segsIntersect(a, b, c, d) {
    const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
    return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
  }
  function segSegDist(a, b, c, d) {
    if (segsIntersect(a, b, c, d)) return 0;
    return Math.min(segPointDist(a, c, d), segPointDist(b, c, d), segPointDist(c, a, b), segPointDist(d, a, b));
  }
  function polySegDist(P, a, b) { let m = Infinity; for (let i = 0; i < P.length; i++) { const v = segSegDist(P[i], P[(i + 1) % P.length], a, b); if (v < m) m = v; } return m; }
  function polysIntersect(A, B) {
    const ba = bbox(A), bb = bbox(B);
    if (ba[2] < bb[0] || bb[2] < ba[0] || ba[3] < bb[1] || bb[3] < ba[1]) return false;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segsIntersect(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
    return pointIn(A[0], B) || pointIn(B[0], A);
  }
  function polyPolyDist(A, B) {
    if (polysIntersect(A, B)) return 0;
    let m = Infinity;
    for (let i = 0; i < A.length; i++) { const a = A[i], b = A[(i + 1) % A.length]; for (let j = 0; j < B.length; j++) { const v = segSegDist(a, b, B[j], B[(j + 1) % B.length]); if (v < m) m = v; } }
    return m;
  }
  // bbox-pruned distance, returns Infinity quickly when farther than `cap`
  function polyPolyDistCap(A, B, cap) {
    const ba = bbox(A), bb = bbox(B);
    const gx = Math.max(0, bb[0] - ba[2], ba[0] - bb[2]), gy = Math.max(0, bb[1] - ba[3], ba[1] - bb[3]);
    if (Math.hypot(gx, gy) > cap) return Infinity;
    return polyPolyDist(A, B);
  }
  function rot(P, ang, c) { const s = Math.sin(ang), k = Math.cos(ang), cx = c ? c[0] : 0, cy = c ? c[1] : 0; return P.map(p => [cx + (p[0] - cx) * k - (p[1] - cy) * s, cy + (p[0] - cx) * s + (p[1] - cy) * k]); }
  function place(P, ang, at) { const s = Math.sin(ang), k = Math.cos(ang); return P.map(p => [at[0] + p[0] * k - p[1] * s, at[1] + p[0] * s + p[1] * k]); }
  function hull(pts) {
    const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    up.pop(); lo.pop(); return lo.concat(up);
  }
  // minimum-area rectangle: {angle, w, h, center, rect}
  function minRect(pts) {
    const H = hull(pts); let best = null;
    for (let i = 0; i < H.length; i++) {
      const a = H[i], b = H[(i + 1) % H.length]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const R = rot(H, -ang); const bb = bbox(R); const ar = (bb[2] - bb[0]) * (bb[3] - bb[1]);
      if (!best || ar < best.ar) best = { ar, ang, bb };
    }
    const { ang, bb } = best;
    const c = rot([[(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2]], ang)[0];
    let w = bb[2] - bb[0], h = bb[3] - bb[1], angle = ang;
    if (h > w) { [w, h] = [h, w]; angle += Math.PI / 2; }
    return { angle, w, h, center: c, rect: rot([[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]], ang) };
  }
  // keep the part of polygon P on the left of directed line a->b (Sutherland–Hodgman)
  function clipHalf(P, a, b) {
    const side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const cur = P[i], prv = P[(i + P.length - 1) % P.length]; const sc = side(cur), sp = side(prv);
      if (sc >= 0) { if (sp < 0) out.push(inter(prv, cur, sp, sc)); out.push(cur); }
      else if (sp >= 0) out.push(inter(prv, cur, sp, sc));
    }
    return out;
    function inter(p, q, sp, sq) { const t = sp / (sp - sq); return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; }
  }
  // slice a piece of area `target` off polygon P, from the side facing direction `dir` (radians): returns {piece, rest}
  // piece = the part beyond a cut line perpendicular to `dir`, on the far side in direction `dir`; rest = the remainder
  function sliceArea(P, dir, target) {
    const u = [Math.cos(dir), Math.sin(dir)], d = [u[1], -u[0]]; // left normal of d is u
    const proj = P.map(p => p[0] * u[0] + p[1] * u[1]); let lo = Math.min(...proj), hi = Math.max(...proj);
    const total = absArea(P); if (target >= total) return { piece: P, rest: [] };
    const cut = t => { const A = [u[0] * t - d[0] * 1e4, u[1] * t - d[1] * 1e4], B = [u[0] * t + d[0] * 1e4, u[1] * t + d[1] * 1e4]; return { piece: clipHalf(P, A, B), rest: clipHalf(P, B, A) }; };
    for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; const ar = absArea(cut(m).piece); if (ar > target) lo = m; else hi = m; }
    return cut((lo + hi) / 2);
  }
  // Douglas–Peucker
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
    while (st.length) { const [i, j] = st.pop(); let m = -1, md = 0; for (let k = i + 1; k < j; k++) { const d = segPointDist(pts[k], pts[i], pts[j]); if (d > md) { md = d; m = k; } } if (md > tol && m > 0) { keep[m] = 1; st.push([i, m], [m, j]); } }
    return pts.filter((_, i) => keep[i]);
  }
  // ---- raster masks -------------------------------------------------------------------------------
  function makeGrid(P, cell) {
    const b = bbox(P); const x0 = b[0] - cell, y0 = b[1] - cell;
    const nx = Math.ceil((b[2] - b[0]) / cell) + 3, ny = Math.ceil((b[3] - b[1]) / cell) + 3;
    return { x0, y0, nx, ny, cell, m: new Uint8Array(nx * ny) };
  }
  function cellCenter(g, i, j) { return [g.x0 + (i + 0.5) * g.cell, g.y0 + (j + 0.5) * g.cell]; }
  // fill cells whose centre is inside P (scanline)
  function fillPoly(g, P, val) {
    for (let j = 0; j < g.ny; j++) {
      const y = g.y0 + (j + 0.5) * g.cell; const xs = [];
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const a = P[k], b = P[i]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - g.x0) / g.cell - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((xs[q + 1] - g.x0) / g.cell - 0.5));
        for (let i = i0; i <= i1; i++) g.m[j * g.nx + i] = val;
      }
    }
  }
  // clear cells within distance r of segment a-b
  function clearNearSeg(g, a, b, r) {
    if (r <= 0) return;
    const x0 = Math.min(a[0], b[0]) - r, x1 = Math.max(a[0], b[0]) + r, y0 = Math.min(a[1], b[1]) - r, y1 = Math.max(a[1], b[1]) + r;
    const i0 = Math.max(0, Math.floor((x0 - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.ceil((x1 - g.x0) / g.cell));
    const j0 = Math.max(0, Math.floor((y0 - g.y0) / g.cell)), j1 = Math.min(g.ny - 1, Math.ceil((y1 - g.y0) / g.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * g.nx + i; if (g.m[k] && segPointDist(cellCenter(g, i, j), a, b) < r) g.m[k] = 0; }
  }
  function countCells(g) { let n = 0; for (let k = 0; k < g.m.length; k++) if (g.m[k]) n++; return n; }
  // marching squares -> list of closed rings (cells with value 1 inside)
  function contours(g) {
    const { nx, ny, m } = g; const at = (i, j) => (i >= 0 && j >= 0 && i < nx && j < ny) ? m[j * nx + i] : 0;
    const segs = new Map(); const key = (x, y) => x + ',' + y; // corner -> outgoing edges (two where regions touch at a corner)
    const add = (a, b) => { const k = key(a[0], a[1]); const L = segs.get(k); if (L) L.push(b); else segs.set(k, [b]); };
    const take = (k, from) => { // the next edge out of corner k: at a pinch, the sharpest right turn keeps touching regions apart
      const L = segs.get(k); if (!L) return null; let j = 0;
      if (L.length > 1 && from) { const c = k.split(',').map(Number); const din = [c[0] - from[0], c[1] - from[1]]; let best = Infinity;
        L.forEach((n, q) => { const dout = [n[0] - c[0], n[1] - c[1]]; const t = Math.atan2(din[0] * dout[1] - din[1] * dout[0], din[0] * dout[0] + din[1] * dout[1]); if (t < best) { best = t; j = q; } }); }
      const n = L.splice(j, 1)[0]; if (!L.length) segs.delete(k); return n;
    };
    // edges between cell corners: corner (i,j) at grid line coordinates; boundary between inside cell and outside cell
    for (let j = -1; j < ny; j++) for (let i = -1; i < nx; i++) {
      const c = at(i, j);
      if (c && !at(i, j - 1)) add([i + 1, j], [i, j]);       // bottom edge, going left (CCW around inside)
      if (c && !at(i + 1, j)) add([i + 1, j + 1], [i + 1, j]); // right edge, going down
      if (c && !at(i, j + 1)) add([i, j + 1], [i + 1, j + 1]); // top edge, going right
      if (c && !at(i - 1, j)) add([i, j], [i, j + 1]);       // left edge, going up
    }
    const rings = [];
    while (segs.size) {
      const k0 = segs.keys().next().value; const s0 = k0.split(',').map(Number); const first = take(k0, null);
      const ring = [s0]; let prev = s0, cur = first, guard = 0;
      while (guard++ < 1e6) { const k = key(cur[0], cur[1]); ring.push(cur); if (cur[0] === s0[0] && cur[1] === s0[1]) break; const nxt = take(k, prev); if (!nxt) break; prev = cur; cur = nxt; }
      ring.pop();
      const P = ring.map(p => [g.x0 + p[0] * g.cell, g.y0 + p[1] * g.cell]);
      if (P.length > 3) rings.push(simplify(P.concat([P[0]]), g.cell * 0.75).slice(0, -1));
    }
    return rings.filter(r => r.length >= 3 && absArea(r) > g.cell * g.cell * 2);
  }
  // inward offset line of each edge (for drawing per-edge margins), clipped to the polygon
  function edgeOffsetLine(P, i, m) {
    const Q = ccw(P); const idx = P === Q ? i : i; // caller passes CCW polygon
    const a = Q[idx], b = Q[(idx + 1) % Q.length]; const L = dist(a, b) || 1;
    const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; // left normal = inside for CCW
    const ext = 0.25 * L;
    const p = [a[0] + nx * m - (b[0] - a[0]) / L * ext, a[1] + ny * m - (b[1] - a[1]) / L * ext];
    const q = [b[0] + nx * m + (b[0] - a[0]) / L * ext, b[1] + ny * m + (b[1] - a[1]) / L * ext];
    return clipSegToPoly(p, q, Q);
  }
  function clipSegToPoly(p, q, P) {
    const ts = [0, 1];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const r = [q[0] - p[0], q[1] - p[1]], s = [b[0] - a[0], b[1] - a[1]]; const den = r[0] * s[1] - r[1] * s[0];
      if (Math.abs(den) < EPS) continue;
      const t = ((a[0] - p[0]) * s[1] - (a[1] - p[1]) * s[0]) / den, u = ((a[0] - p[0]) * r[1] - (a[1] - p[1]) * r[0]) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
    ts.sort((x, y) => x - y); const out = [];
    for (let k = 0; k + 1 < ts.length; k++) { const tm = (ts[k] + ts[k + 1]) / 2; const pm = [p[0] + (q[0] - p[0]) * tm, p[1] + (q[1] - p[1]) * tm]; if (pointIn(pm, P)) out.push([[p[0] + (q[0] - p[0]) * ts[k], p[1] + (q[1] - p[1]) * ts[k]], [p[0] + (q[0] - p[0]) * ts[k + 1], p[1] + (q[1] - p[1]) * ts[k + 1]]]); }
    return out;
  }
  function inwardNormal(P, i) { // P is CCW
    const a = P[i], b = P[(i + 1) % P.length]; const L = dist(a, b) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  }
  function bearing(a, b) { let d = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI; if (d < 0) d += 360; return d; }
  // ---- input checks -------------------------------------------------------------------------------
  function dedupe(P, tol) { // drop vertices within tol of the one before (a double-click, a DXF closing vertex, a repeated row), and a last one back on the first
    tol = tol === undefined ? 0.01 : tol; const out = [];
    for (const p of P) if (!out.length || dist(p, out[out.length - 1]) > tol) out.push(p);
    while (out.length > 1 && dist(out[0], out[out.length - 1]) <= tol) out.pop();
    return out;
  }
  function selfCross(P) { // the first pair of non-adjacent edges that cross (or touch), else null
    const n = P.length;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // these two share vertex 0
      const a = P[i], b = P[(i + 1) % n], c = P[j], d = P[(j + 1) % n];
      if (segsIntersect(a, b, c, d) || segSegDist(a, b, c, d) < 1e-6) return [i, j];
    }
    return null;
  }
  // area of P that lies inside every polygon of `inside` and outside every polygon of `outside` (raster, ~0.5% of P's size)
  function areaIn(P, inside, outside) {
    const b = bbox(P); const cell = Math.max(0.05, Math.max(b[2] - b[0], b[3] - b[1]) / 220); const g = makeGrid(P, cell); let n = 0;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const c = cellCenter(g, i, j); if (!pointIn(c, P)) continue;
      if ((inside || []).every(Q => pointIn(c, Q)) && !(outside || []).some(Q => pointIn(c, Q))) n++;
    }
    return n * cell * cell;
  }
  G.PG = { area, absArea, perimeter, dist, centroid, bbox, ccw, pointIn, segPointDist, segsIntersect, segSegDist, polySegDist, polysIntersect, polyPolyDist, polyPolyDistCap,
    rot, place, hull, minRect, clipHalf, sliceArea, simplify, makeGrid, fillPoly, clearNearSeg, countCells, contours, edgeOffsetLine, clipSegToPoly, inwardNormal, bearing, cellCenter, dedupe, selfCross, areaIn };
})(window);
