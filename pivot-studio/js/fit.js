// PIVOT Studio — fitting engine: adapts the drawn tower plates (data/library.js) to a new site, deterministically.
// Nothing is generated from scratch: every tower is a footprint + plan from the drawings, placed, rotated and stacked.
(function (G) {
  'use strict';
  const PG = G.PG, PR = G.PivotRules, LIB = G.PIVOT_LIB;
  const SQFT = 10.7639;
  const D2R = Math.PI / 180;
  const PROF = G.PIVOT_PROF = {}; const prof = (k, t) => { PROF[k] = (PROF[k] || 0) + (performance.now() - t); };

  // ---------------------------------------------------------------- site
  function siteInfo(P0) {
    const P = PG.ccw(P0); const area = PG.absArea(P); const mr = PG.minRect(P);
    const edges = P.map((a, i) => { const b = P[(i + 1) % P.length]; return { i, a, b, len: PG.dist(a, b), bearing: PG.bearing(a, b), n: PG.inwardNormal(P, i) }; });
    return { P, area, perim: PG.perimeter(P), mr, axis: mr.angle, edges, bbox: PG.bbox(P), centroid: PG.centroid(P) };
  }
  function cellFor(area) { return Math.max(0.25, Math.min(1.6, Math.sqrt(area) / 340)); }

  // ---------------------------------------------------------------- open spaces
  // auto-placed open space: slice the required area off one end / side of the site (along its principal axis)
  function autoOpenSpace(site, area, where) {
    if (!area || area <= 0) return null;
    const ax = site.axis; const dir = { 'end-a': ax, 'end-b': ax + Math.PI, 'side-a': ax + Math.PI / 2, 'side-b': ax - Math.PI / 2 }[where] ?? ax;
    const r = PG.sliceArea(site.P, dir, area);
    return r.piece && r.piece.length >= 3 ? r.piece : null;
  }

  // ---------------------------------------------------------------- envelope mask
  // cells whose centre is inside the plot, at least margin_i from every edge i, and clear of open spaces (+clearance)
  const envCache = new Map();
  function envelope(site, margins, spaces, clear, extraKey) {
    const key = JSON.stringify([site.P, margins.map(m => +m.toFixed(2)), spaces.map(s => s.poly), clear, extraKey || '']);
    if (envCache.has(key)) return envCache.get(key);
    const cell = cellFor(site.area);
    const build = d => { // d = safety band added to every clearance (0 for display, ~1 cell for placement)
      const g = PG.makeGrid(site.P, cell); PG.fillPoly(g, site.P, 1);
      if (d > 0) site.edges.forEach(e => PG.clearNearSeg(g, e.a, e.b, d));
      site.edges.forEach((e, i) => PG.clearNearSeg(g, e.a, e.b, (margins[i] || 0) + d));
      for (const s of spaces) { if (!s.poly) continue; PG.fillPoly(g, s.poly, 0); s.poly.forEach((a, i) => PG.clearNearSeg(g, a, s.poly[(i + 1) % s.poly.length], clear + d)); }
      return g;
    };
    const g = build(0), gp = build(cell * 1.15); // band covers sample spacing (0.8 cell) + cell quantisation
    const env = { g, gp, cell, area: PG.countCells(g) * cell * cell, rings: PG.contours(g) };
    if (envCache.size > 60) envCache.clear();
    envCache.set(key, env); return env;
  }
  function maskAt(g, x, y) { const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((y - g.y0) / g.cell); return i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.m[j * g.nx + i] === 1; }
  // samples along a footprint outline (relative to its centroid), rotated
  function samples(ring, ang, step) {
    const out = []; const s = Math.sin(ang), c = Math.cos(ang);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length]; const L = PG.dist(a, b); const n = Math.max(1, Math.ceil(L / step));
      for (let k = 0; k < n; k++) { const t = k / n; const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; out.push([x * c - y * s, x * s + y * c]); }
    }
    return out;
  }
  const candCache = new WeakMap();
  function candidates(env, d, ang) {
    let M = candCache.get(env); if (!M) { M = new Map(); candCache.set(env, M); }
    const key = d.id + '|' + ang.toFixed(4); if (M.has(key)) return M.get(key);
    const t0c = performance.now(); const g = env.gp; const S = samples(d.ring, ang, g.cell * 0.8); const step = Math.max(g.cell * 2, Math.sqrt(env.area) / 90, 0.75);
    const out = [];
    const b = [g.x0, g.y0, g.x0 + g.nx * g.cell, g.y0 + g.ny * g.cell];
    for (let y = b[1]; y <= b[3]; y += step) for (let x = b[0]; x <= b[2]; x += step) {
      if (!maskAt(g, x, y)) continue;
      let ok = true; for (const p of S) if (!maskAt(g, x + p[0], y + p[1])) { ok = false; break; }
      if (ok) out.push([x, y]);
    }
    prof('candidates', t0c);
    const r = { C: out, S, simple: PG.simplify(d.ring.concat([d.ring[0]]), 0.35).slice(0, -1) };
    M.set(key, r); return r;
  }

  // ---------------------------------------------------------------- designs
  function designById(id) { return LIB.designs.find(d => d.id === id); }
  function fsiPerFloor(d, gd) { const carpet = d.carpet_sqm; const f = carpet * gd.fsiRatio; return f + (gd.coreInFsi || 0) * Math.max(0, d.area - f); }
  function mixOf(designs) { // designs: list of design objects (one per tower)
    const m = {}; let n = 0;
    for (const d of designs) for (const u of d.units) { const k = normType(u.type); m[k] = m[k] || { n: 0, sqft: 0 }; m[k].n += u.n; m[k].sqft += u.sqft * u.n; n += u.n; }
    for (const k in m) { m[k].share = m[k].n / n; m[k].avg = m[k].sqft / m[k].n; }
    return { m, n };
  }
  function normType(t) { t = String(t).toUpperCase().replace(/\s+/g, ''); if (/^(1RK|STUDIO)/.test(t)) return 'STUDIO'; return t; }
  function mixMatch(target, designs) {
    if (!target || !target.length) return { score: 1, mixErr: 0, sizeErr: 0 };
    const pc = t => Math.max(0, +t.pct || 0); // a negative share counts as none
    const tot = target.reduce((s, t) => s + pc(t), 0) || 1; const dm = mixOf(designs).m;
    let mixErr = 0, sizeErr = 0; const keys = new Set([...target.map(t => normType(t.type)), ...Object.keys(dm)]);
    for (const k of keys) { const tp = target.filter(t => normType(t.type) === k).reduce((s, t) => s + pc(t), 0) / tot; mixErr += Math.abs(tp - (dm[k] ? dm[k].share : 0)); }
    mixErr /= 2;
    for (const k of new Set(target.map(t => normType(t.type)))) { // the size error per type, against the size the stretch aims for (rows of one type averaged by share)
      const w = target.filter(t => normType(t.type) === k).reduce((s, t) => s + pc(t), 0) / tot; if (!w) continue;
      if (!dm[k]) { sizeErr += w; continue; } const tg = targetFor(k, target); if (tg) sizeErr += w * Math.min(1, Math.abs(dm[k].avg - tg) / tg);
    }
    return { score: Math.max(0, 1 - (0.65 * mixErr + 0.35 * sizeErr)), mixErr, sizeErr };
  }

  // ---------------------------------------------------------------- parametric units
  // Every plate carries typed unit slots read from its own drawing (tools/plate_segment.py). A slot stretches along its façade
  // normal (away from the core, into open air) to the size asked for its type, between 0.85x and the room it has before it
  // would touch another unit (at most 1.2x). The core, lobby and corridors never move; every drawn point moves with the slot
  // it sits in, so the plan stays the drawn plan, adapted. Slots on one façade line (same axis, touching) that are asked for the
  // same stretch move together; a unit asked for another size (or none) keeps its own, and the façade steps between them.
  const SLOT_TOL = 0.35;
  function targetFor(type, mix) { // the size asked for a type: its row's size; several rows of one type are averaged by their shares (0% rows left out)
    const k = normType(type); const rows = (mix || []).filter(m => normType(m.type) === k && +m.sqft > 0); if (!rows.length) return null;
    const live = rows.filter(m => +m.pct > 0); if (!live.length) return +rows[0].sqft;
    return live.reduce((s, m) => s + m.sqft * m.pct, 0) / live.reduce((s, m) => s + +m.pct, 0);
  }
  function slotGroups(d, want) {
    const key = want.map(v => v.toFixed(3)).join(','); if (d._grp && d._grp.key === key) return d._grp.g;
    const sl = d.slots || []; const bb = sl.map(x => PG.bbox(x.poly)); const par = sl.map((_, i) => i);
    const f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    for (let i = 0; i < sl.length; i++) for (let j = i + 1; j < sl.length; j++) {
      const A = sl[i], B = sl[j]; if (A.g[0] !== B.g[0] || A.g[1] !== B.g[1] || Math.abs(A.a - B.a) > 1.5 || Math.abs(want[i] - want[j]) > 0.005) continue;
      const gap = Math.max(bb[i][0] - bb[j][2], bb[j][0] - bb[i][2], bb[i][1] - bb[j][3], bb[j][1] - bb[i][3]);
      if (gap < 0.6) par[f(i)] = f(j);
    }
    const g = sl.map((_, i) => f(i)); d._grp = { key, g }; return g;
  }
  function slotScales(d, mix) {
    const sl = d.slots || []; const want = sl.map(x => { if (!x.ok) return 1; const t = targetFor(x.type, mix); return t ? t / x.sqft : 1; });
    const grp = slotGroups(d, want); const out = sl.map(() => 1);
    for (const gi of new Set(grp)) {
      const ids = sl.map((_, i) => i).filter(i => grp[i] === gi && sl[i].ok); if (!ids.length) continue;
      let sc = want[ids[0]]; // one stretch for the group: all its units ask for it
      sc = Math.max(Math.max(...ids.map(i => sl[i].minS)), Math.min(Math.min(...ids.map(i => sl[i].maxS)), sc));
      for (const i of ids) out[i] = Math.round(sc * 1000) / 1000;
    }
    return out;
  }
  function warper(d, sc) { // plate-local point -> adapted point (null when nothing moves)
    const sl = d.slots || []; const act = sl.map((_, i) => Math.abs(sc[i] - 1) > 1e-3);
    if (!act.some(Boolean)) return null;
    // a slot owns the points in or near its outline, and the façade elements just beyond its outer face (window frames,
    // balconies, the plate outline) within its width, so the whole wing moves as one
    const ext = sl.map(x => { const n = [-x.g[1], x.g[0]]; const d = x.poly.map(p => p[0] * x.g[0] + p[1] * x.g[1]), l = x.poly.map(p => p[0] * n[0] + p[1] * n[1]); return { n, a1: Math.max(...d), b0: Math.min(...l), b1: Math.max(...l) }; });
    const bb = sl.map((x, i) => { const b = PG.bbox(x.poly), e = 4.5; return [b[0] - (x.g[0] < 0 ? e : 0), b[1] - (x.g[1] < 0 ? e : 0), b[2] + (x.g[0] > 0 ? e : 0), b[3] + (x.g[1] > 0 ? e : 0)]; });
    const inBox = (p, b, t) => p[0] >= b[0] - t && p[0] <= b[2] + t && p[1] >= b[1] - t && p[1] <= b[3] + t;
    const pb = sl.map(x => PG.bbox(x.poly));
    const coreB = (d.cores || []).map(c => c.box);
    const claims = p => { // the slots that move this point, with each one's move along its axis
      const out = [];
      if (coreB.some(b => inBox(p, b, 0))) return out; // the core never moves (lifts, stairs, its walls)
      if (coreB.some(b => inBox(p, b, 0.3)) && !sl.some((x, i) => inBox(p, pb[i], 0) && PG.pointIn(p, x.poly))) return out;
      // a point inside one unit moves with that unit only; walls between units and façade elements outside every unit can
      // belong to several (the largest move wins), and the outer wall one wall-thickness beside a unit moves with it
      let own = -1; for (let i = 0; i < sl.length; i++) if (inBox(p, pb[i], 0) && PG.pointIn(p, sl[i].poly)) { own = i; break; }
      const side = own < 0 ? 0.75 : 0.45;
      for (let i = 0; i < sl.length; i++) {
        if (!act[i] || (own >= 0 && own !== i)) continue; const b = bb[i];
        if (p[0] < b[0] - SLOT_TOL - side || p[0] > b[2] + SLOT_TOL + side || p[1] < b[1] - SLOT_TOL - side || p[1] > b[3] + SLOT_TOL + side) continue;
        const x = sl[i], E = ext[i]; const dp = p[0] * x.g[0] + p[1] * x.g[1], lp = p[0] * E.n[0] + p[1] * E.n[1];
        const beyond = dp >= E.a1 - 0.6 && dp <= E.a1 + 4.5 && lp >= E.b0 - side && lp <= E.b1 + side;
        const besideWall = own < 0 && dp >= x.a && dp <= E.a1 + 0.6 && ((lp >= E.b0 - side && lp < E.b0) || (lp > E.b1 && lp <= E.b1 + side));
        if (!beyond && !besideWall && own !== i && PG.polySegDist(x.poly, p, p) > SLOT_TOL) continue;
        out.push({ i, g: x.g, m: (sc[i] - 1) * Math.max(0, p[0] * x.g[0] + p[1] * x.g[1] - x.a) });
      }
      return out;
    };
    const W = (p, only) => { // only = a slot index: move the point with that slot alone (its own outline)
      const disp = {};
      for (const c of claims(p)) { if (only !== undefined && c.i !== only) continue; const key = c.g[0] + ',' + c.g[1]; if (disp[key] === undefined || Math.abs(c.m) > Math.abs(disp[key])) disp[key] = c.m; }
      let X = p[0], Y = p[1]; for (const key in disp) { const g = key.split(','); X += +g[0] * disp[key]; Y += +g[1] * disp[key]; }
      return [X, Y];
    };
    W.claims = claims;
    return W;
  }
  // the plate outline, adapted: where it passes a corner shared by units growing along different axes it takes a step (one
  // vertex per unit) instead of a slanted edge
  function warpRing(ring, W) {
    const C = ring.map(p => W.claims(p).filter(c => Math.abs(c.m) > 1e-4));
    const lead = k => { const c = C[(k + ring.length) % ring.length]; return c.length ? c.reduce((a, b) => Math.abs(b.m) > Math.abs(a.m) ? b : a).i : -1; };
    const out = [];
    ring.forEach((p, k) => {
      const moves = new Set(C[k].map(c => c.g.join(',') + ':' + c.m.toFixed(3)));
      if (moves.size < 2) { out.push(W(p)); return; }
      const a = lead(k - 1), b = lead(k + 1);
      if (a >= 0 && b >= 0 && a !== b && C[k].some(c => c.i === a) && C[k].some(c => c.i === b)) { out.push(W(p, a), W(p, b)); } else out.push(W(p));
    });
    return out.filter((p, k) => k === 0 || PG.dist(p, out[k - 1]) > 1e-3);
  }
  const variantCache = new Map();
  function adapt(d, mix) { // the plate with its units stretched to the asked sizes (or the plate itself when nothing changes)
    if (!d.slots || !d.slots.length) return d;
    const sc = slotScales(d, mix); if (sc.every(v => Math.abs(v - 1) < 1e-3)) return d;
    const key = d.id + '~' + sc.join(','); if (variantCache.has(key)) return variantCache.get(key);
    const W = warper(d, sc); const ring = warpRing(d.ring, W); const area = PG.absArea(ring);
    const units = d.units.map(u => { const ids = d.slots.map((x, i) => i).filter(i => d.slots[i].ok && d.slots[i].type === u.type && d.slots[i].sqft === u.sqft); const f = ids.length ? ids.reduce((a, i) => a + sc[i], 0) / ids.length : 1; return Object.assign({}, u, { sqft: Math.round(u.sqft * f), drawn: u.sqft }); });
    const carpet = units.reduce((a, u) => a + u.sqft * u.n, 0) / SQFT; const b = PG.bbox(ring);
    const v = Object.assign({}, d, { id: key, base: d, sc, warp: W, ring, area, units, carpet_sqm: carpet, efficiency: carpet / area, L: b[2] - b[0], W: b[3] - b[1], adapted: true });
    v.name = plateName(v); // the sizes it has now, not the drawn ones
    variantCache.set(key, v); if (variantCache.size > 400) variantCache.delete(variantCache.keys().next().value);
    return v;
  }
  // drawing coordinates -> adapted drawing coordinates (drawSheet passes only the point); a swapped plate always goes through
  // this path, even when nothing is stretched, so its own lines under the swapped units can be filtered
  function sheetWarp(d) { if (!d.warp) return d.swaps ? (p => p) : null; const o = d.origin; return p => { const q = d.warp([p[0] - o[0], p[1] - o[1]]); return [q[0] + o[0], q[1] + o[1]]; }; }
  function slotPoly(d, i) { const x = d.slots[i]; return d.warp ? x.poly.map(p => d.warp(p, i)) : x.poly; } // a unit's own outline moves with that unit alone

  // ---------------------------------------------------------------- unit-type swaps
  // A unit of a type the mix does not ask for is replaced by a drawn unit of a type it does ask for, taken from the library (this
  // plate's other units included): one unit, or 2-4 side by side when the slot's frontage allows. The donor keeps its own rooms
  // and walls; it is turned so its corridor side meets the slot's corridor side and its façade the slot's façade, fitted to the
  // slot's frontage wall to wall within +/-13% and sized along its depth (-15% / +20%) towards the size asked for. Each of several
  // units in one slot must reach the lobby / corridor along its corridor side (>= 1 m), so every unit keeps its own entrance, and
  // no donor may cover the core, the lobby or another unit of the plate.
  function frame(x, poly) { // a slot's axes and extents (of its inner outline, or of `poly`): g out through the façade, n along the frontage
    const g = x.g, n = [-g[1], g[0]], P = poly || x.poly; const u = P.map(p => p[0] * g[0] + p[1] * g[1]), v = P.map(p => p[0] * n[0] + p[1] * n[1]);
    return { g, n, a0: Math.min(...u), a1: Math.max(...u), b0: Math.min(...v), b1: Math.max(...v), get f() { return this.b1 - this.b0; }, get depth() { return this.a1 - this.a0; } };
  }
  let DONORS = null;
  function donors() { // every drawn unit in the library, by type, with its inner and wall-to-wall (clip) frames
    if (DONORS) return DONORS; DONORS = {};
    for (const d of LIB.designs) (d.slots || []).forEach((x, j) => { const k = normType(x.type); (DONORS[k] = DONORS[k] || []).push({ d, j, x, F: frame(x), Fc: frame(x, x.clip || x.poly) }); });
    return DONORS;
  }
  // donor-local -> target-local (p' = M p + t). Along the depth the inner outlines meet the corridor side; along the frontage the
  // parts tile the slot wall to wall, so neighbouring donors share a wall line instead of overlapping into each other's rooms
  function placeAffine(D, T, k, part, su, sv) {
    const { g: gD, n: nD } = D.F, { g: gT, n: nT } = T; const Tc = T.c || T, Dc = D.Fc || D.F;
    const cD = (Dc.b0 + Dc.b1) / 2, cj = Tc.b0 + (part + 0.5) * Tc.f / k;
    const M = [su * gT[0] * gD[0] + sv * nT[0] * nD[0], su * gT[1] * gD[0] + sv * nT[1] * nD[0], su * gT[0] * gD[1] + sv * nT[0] * nD[1], su * gT[1] * gD[1] + sv * nT[1] * nD[1]]; // [a, b, c, d] for canvas transform
    const t = [T.a0 * gT[0] + cj * nT[0] - su * D.F.a0 * gT[0] - sv * cD * nT[0], T.a0 * gT[1] + cj * nT[1] - su * D.F.a0 * gT[1] - sv * cD * nT[1]];
    return { M, t, ap: p => [M[0] * p[0] + M[2] * p[1] + t[0], M[1] * p[0] + M[3] * p[1] + t[1]] };
  }
  function reachesCommon(d, T, k, part) { // the part's corridor side runs along the lobby / corridor for >= 1 m
    if (k === 1) return true;
    const pub = d.public || []; const w = T.f / k; let hit = 0;
    for (let s = 0.25; s < w; s += 0.5) {
      const v = T.b0 + part * w + s, a = T.a0 - 0.45; const q = [a * T.g[0] + v * T.n[0], a * T.g[1] + v * T.n[1]];
      if (pub.some(r => PG.pointIn(q, r))) hit += 0.5;
    }
    return hit >= 1.0;
  }
  function overArea(P, B) { // area of P over any polygon of B, sampled on a 0.5 m grid
    const b = PG.bbox(P), s = 0.5; let n = 0; const near = B.filter(Q => { const q = PG.bbox(Q); return q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1]; }); if (!near.length) return 0;
    for (let y = b[1] + s / 2; y < b[3]; y += s) for (let x = b[0] + s / 2; x < b[2]; x += s) { const p = [x, y]; if (PG.pointIn(p, P) && near.some(Q => PG.pointIn(p, Q))) n++; }
    return n * s * s;
  }
  function remix(d, mix) {
    const want = {}; let tot = 0; for (const m of mix || []) { const k = normType(m.type); const p = Math.max(0, +m.pct || 0); want[k] = (want[k] || 0) + p; tot += p; }
    if (!tot || !d.slots || !d.slots.length) return d;
    for (const k in want) want[k] /= tot;
    const base = d.base || d; const D = donors(); const sz = t => targetFor(t, mix);
    const types = base.slots.map(x => normType(x.type)); const swaps = [];
    const counts = () => { const c = {}; let n = 0; base.slots.forEach((x, i) => { const sw = swaps.find(w => w.i === i); if (sw) { c[sw.type] = (c[sw.type] || 0) + sw.k; n += sw.k; } else { c[types[i]] = (c[types[i]] || 0) + 1; n++; } }); return { c, n }; };
    const err = () => { const { c, n } = counts(); let e = 0; for (const k of new Set([...Object.keys(want), ...Object.keys(c)])) e += Math.abs((want[k] || 0) - (c[k] || 0) / n); return e / 2; };
    const cores = (base.cores || []).map(c => coreRect(c, 0)), pub = base.public || [];
    const blocked = i => cores.concat(pub, base.slots.filter((y, j) => j !== i && !swaps.some(w => w.i === j)).map(y => y.poly), swaps.flatMap(w => w.placed)); // what a donor in slot i may not cover
    for (let it = 0; it < base.slots.length; it++) {
      const e0 = err(); const cands = [];
      const { c, n } = counts();
      base.slots.forEach((x, i) => {
        if (swaps.some(w => w.i === i) || !x.ok) return;
        const cur = types[i]; if ((want[cur] || 0) >= (c[cur] || 0) / n + 1e-9) return; // only units whose type is over-represented
        const T = frame(x); T.c = frame(x, x.clip || x.poly);
        for (const k of Object.keys(want)) {
          if (k === cur || !D[k] || (want[k] || 0) <= (c[k] || 0) / n) continue;
          for (const dn of D[k]) {
            if (dn.d.id === base.id && dn.j === i) continue;
            for (let parts = 1; parts <= 4; parts++) {
              const sv = T.c.f / (parts * dn.Fc.f); if (sv < 0.87 || sv > 1.15) continue;
              let ok = true; for (let q = 0; q < parts; q++) if (!reachesCommon(base, T, parts, q)) { ok = false; break; }
              if (!ok) continue;
              const tgt = sz(dn.x.type); const su = Math.max(0.85, Math.min(1.2, tgt ? tgt / (dn.x.sqft * sv) : 1)); // depth towards the size asked, within -15% / +20%
              if (dn.F.depth * su > 1.25 * T.depth) continue; // a donor much deeper than the slot would stand far out of the façade
              swaps.push({ i, k: parts, type: k }); const e1 = err(); swaps.pop();
              const got = dn.x.sqft * su * sv, miss = tgt ? Math.abs(got - tgt) / tgt : 0; // how far the delivered size stays from the one asked
              const gain = e0 - e1 - 0.02 * (Math.abs(sv - 1) + Math.abs(su - 1)) - 0.05 * miss - (parts > 1 ? 0.005 : 0);
              if (gain > 1e-6) cands.push({ gain, i, k: parts, type: k, dn, su, sv, T });
            }
          }
        }
      });
      cands.sort((a, b) => b.gain - a.gain);
      let best = null; // the best candidate that clears the core, the lobby and every other unit
      for (const cd of cands.slice(0, 60)) {
        const placed = Array.from({ length: cd.k }, (_, q) => { const A = placeAffine(cd.dn, cd.T, cd.k, q, cd.su, cd.sv); return cd.dn.x.poly.map(A.ap); });
        const B = blocked(cd.i); if (placed.every(P => overArea(P, B) < 1.5)) { best = Object.assign(cd, { placed }); break; }
      }
      if (!best) break;
      swaps.push(best);
    }
    if (!swaps.length) return d;
    // the adapted variant with these slots swapped: outline follows the donors; units and carpet follow the donors
    const sc = (d.sc || base.slots.map(() => 1)).slice();
    const out = swaps.map(w => {
      sc[w.i] = 1;
      const parts = Array.from({ length: w.k }, (_, q) => placeAffine(w.dn, w.T, w.k, q, w.su, w.sv));
      return { i: w.i, k: w.k, type: w.dn.x.type, sqft: Math.round(w.dn.x.sqft * w.su * w.sv), drawn: w.dn.x.sqft, su: w.su, sv: w.sv, donor: { id: w.dn.d.id, name: w.dn.d.name, source: w.dn.d.source, slot: w.dn.x.id, j: w.dn.j, sheet: w.dn.d.sheet, origin: w.dn.d.origin, clip: w.dn.d.clip }, parts: parts.map(q => ({ M: q.M, t: q.t })) };
    });
    const key = (d.id) + '|swap:' + out.map(w => w.i + '>' + w.donor.id + '.' + w.donor.slot + 'x' + w.k + '@' + w.su.toFixed(3) + '/' + w.sv.toFixed(3)).join(','); // the scales too: a new size asked for a swapped-in type is a new variant
    if (variantCache.has(key)) return variantCache.get(key);
    const W = warper(base, sc); const R = swapRing(base, sc, out); const ring = R.ring, area = R.area;
    const tally = {};
    base.slots.forEach((x, i) => {
      const w = out.find(q => q.i === i);
      const add = (type, sqft, drawn, n) => { const kk = type + '|' + sqft; tally[kk] = tally[kk] || { type, sqft, drawn, n: 0 }; tally[kk].n += n; };
      if (w) add(w.type, w.sqft, w.drawn, w.k); else add(x.type, Math.round(x.sqft * ((d.sc || [])[i] || 1)), x.sqft, 1);
    });
    const units = Object.values(tally); const carpet = units.reduce((a, u) => a + u.sqft * u.n, 0) / SQFT; const b = PG.bbox(ring);
    const upf = units.reduce((a, u) => a + u.n, 0), nsw = out.reduce((a, w) => a + w.k, 0);
    const v = Object.assign({}, d, { id: key, base, sc, warp: W, ring, area, units, upf, carpet_sqm: carpet, efficiency: carpet / area, L: b[2] - b[0], W: b[3] - b[1], adapted: true, swaps: out });
    v.name = plateName(v) + ' · ' + nsw + ' unit' + (nsw > 1 ? 's' : '') + ' swapped';
    variantCache.set(key, v); return v;
  }
  // a plate's name with the sizes and unit count it has now (the drawn name carries the drawn ones: "Cruciform 6-unit · 983 / 1107 sqft")
  function plateName(d) {
    const b = d.base || d, parts = b.name.split(' · '); if (!/sqft/.test(b.name) && d.upf === b.upf) return b.name;
    const head = parts[0].replace(/\d+(?=-unit)/, d.upf);
    if (!/sqft/.test(b.name)) return [head, ...parts.slice(1).map(s => s.replace(/\d+(?= (units|keys|rooms|tenancies))/, d.upf))].join(' · ');
    const sizes = [...new Set(d.units.map(u => u.sqft))].sort((x, y) => x - y);
    return head + ' · ' + (d.units.length === 1 ? `${d.upf > 1 ? d.upf + ' × ' : ''}${d.units[0].type} ${d.units[0].sqft} sqft` : `${sizes.slice(0, 3).join(' / ')}${sizes.length > 3 ? ' …' : ''} sqft`);
  }
  // every unit of a plate as it stands now: its own slots (adapted) and the units swapped into it, in plate-local coordinates
  function towerUnits(d) {
    const L = swapLayers(d); const out = [];
    (d.slots || []).forEach((x, i) => {
      if (!x.ok) return;
      const parts = L.filter(l => l.slot === i); const sc = (d.sc || [])[i] || 1;
      if (!parts.length) out.push({ key: d.id + '#' + i, kind: 'slot', i, id: x.id, type: x.type, sqft: Math.round(x.sqft * sc), drawn: x.sqft, sc, g: x.g, a: x.a, poly: slotPoly(d, i), rooms: (x.rooms || []).map(r => ({ name: r.name, poly: d.warp ? r.poly.map(p => d.warp(p, i)) : r.poly })) });
      else parts.forEach(l => { const w = d.swaps.find(q => q.i === i); out.push({ key: d.id + '#' + i + '.' + l.part, kind: 'swap', i, part: l.part, k: w.k, id: x.id + (w.k > 1 ? String.fromCharCode(97 + l.part) : ''), type: l.type, sqft: l.sqft, drawn: w.drawn, su: w.su, sv: w.sv, g: x.g, from: w.donor, layer: l, poly: l.polyLocal.map(l.local), rooms: (l.rooms || []).map(r => ({ name: r.name, poly: r.poly.map(l.local) })) }); });
    });
    return out;
  }
  // the outline of a plate with swapped units: its drawn outline (units adapted) less the swapped slots, plus the donor units
  // (union on a 10 cm grid, seams closed, then traced). It must enclose every unit, since margins and spacing are measured on it:
  // pieces the union leaves apart are joined by closing wider, and if they stay apart the outline is their hull (area = the pieces)
  function swapRing(base, sc, swaps) {
    const W = warper(base, sc); const ring0 = W ? warpRing(base.ring, W) : base.ring;
    const adds = [], cuts = [];
    for (const w of swaps) {
      const x = base.slots[w.i]; cuts.push(x.clip || x.poly, slotStrip(x));
      const dx = (LIB.designs.find(q => q.id === w.donor.id) || {}).slots[w.donor.j];
      for (const q of w.parts) { const ap = p => [q.M[0] * p[0] + q.M[2] * p[1] + q.t[0], q.M[1] * p[0] + q.M[3] * p[1] + q.t[1]]; adds.push((dx.clip || dx.poly).map(ap)); }
    }
    const all = [ring0].concat(adds); const bb = all.reduce((b, R) => { const r = PG.bbox(R); return [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])]; }, [Infinity, Infinity, -Infinity, -Infinity]);
    const g0 = PG.makeGrid([[bb[0] - 1.2, bb[1] - 1.2], [bb[2] + 1.2, bb[1] - 1.2], [bb[2] + 1.2, bb[3] + 1.2], [bb[0] - 1.2, bb[3] + 1.2]], 0.1);
    PG.fillPoly(g0, ring0, 1); for (const R of cuts) PG.fillPoly(g0, R, 0); for (const R of adds) PG.fillPoly(g0, R, 1);
    const filled = PG.countCells(g0) * 0.01;
    let rings = [];
    for (const r of [2, 4, 7, 10]) { // close seams of up to 2 r cells (0.4 - 2 m)
      const g = Object.assign({}, g0, { m: closeMask(g0, r) }); rings = PG.contours(g).filter(q => PG.absArea(q) >= 2);
      if (rings.length === 1) return { ring: PG.ccw(PG.simplify(rings[0].concat([rings[0][0]]), 0.12).slice(0, -1)), area: filled };
    }
    return { ring: PG.ccw(PG.hull(rings.flat())), area: filled };
  }
  function closeMask(g, r) { // morphological closing (dilate then erode by r cells, square neighbourhood)
    const { nx, ny } = g; let m = g.m;
    const pass = (src, grow) => { const out = new Uint8Array(src.length); // one cell, 8-neighbourhood: any (grow) / all (shrink)
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = grow ? 0 : 1;
        for (let dj = -1; dj <= 1 && (grow ? !v : v); dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; const s = a >= 0 && b >= 0 && a < nx && b < ny ? src[b * nx + a] : 0; if (grow && s) { v = 1; break; } if (!grow && !s) { v = 0; break; } }
        out[j * nx + i] = v; }
      return out; };
    for (let k = 0; k < r; k++) m = pass(m, true);
    for (let k = 0; k < r; k++) m = pass(m, false);
    return m;
  }
  function slotStrip(x) { // the facade strip beyond a unit's outer face (windows, railings, balcony edges)
    const F = frame(x); return [[F.a1 - 0.05, F.b0 - 0.3], [F.a1 + 1.0, F.b0 - 0.3], [F.a1 + 1.0, F.b1 + 0.3], [F.a1 - 0.05, F.b1 + 0.3]].map(([a, v]) => [a * F.g[0] + v * F.n[0], a * F.g[1] + v * F.n[1]]);
  }
  // which of the plate's own drawn lines a swapped unit replaces (plate-local point -> true): a point inside a swapped unit, on
  // its facade beyond it within its width, or within 1.2 m of it, nearer to it than to any other unit and not in the lobby
  function swapSkip(d) {
    if (!d.swaps || !d.swaps.length) return null;
    const base = d.base || d, S = base.slots, sw = new Set(d.swaps.map(w => w.i)); const F = S.map(x => frame(x)); const pub = base.public || [];
    const near = (p, i) => PG.pointIn(p, S[i].poly) ? 0 : PG.polySegDist(S[i].poly, p, p);
    return p => {
      let own = -1, bd = Infinity;
      for (let i = 0; i < S.length; i++) {
        const x = S[i], f = F[i]; const dp = p[0] * f.g[0] + p[1] * f.g[1], lp = p[0] * f.n[0] + p[1] * f.n[1];
        if (dp < f.a0 - 1.3 || dp > f.a1 + 4.6 || lp < f.b0 - 1.3 || lp > f.b1 + 1.3) continue;
        let dd = near(p, i);
        if (dd > 0 && x.clip && PG.pointIn(p, x.clip)) dd = Math.min(dd, 0.01);
        if (dd > 0 && dp >= f.a1 - 0.6 && lp >= f.b0 - 0.75 && lp <= f.b1 + 0.75) dd = Math.min(dd, 0.02); // facade beyond the unit
        if (dd < bd) { bd = dd; own = i; }
      }
      if (own < 0 || bd > 1.2 || !sw.has(own)) return false;
      return bd < 0.05 || !pub.some(r => PG.pointIn(p, r));
    };
  }
  function slotBlank(d, i) { // the area of a swapped slot to clear on the drawn plate (drawn unstretched): the unit with its walls, and the façade strip beyond it
    const x = d.slots[i]; const P = x.clip || slotPoly(d, i); const F = frame({ g: x.g, poly: x.poly });
    return [P, [[F.a1 - 0.05, F.b0 - 0.3], [F.a1 + 1.0, F.b0 - 0.3], [F.a1 + 1.0, F.b1 + 0.3], [F.a1 - 0.05, F.b1 + 0.3]].map(([a, v]) => [a * F.g[0] + v * F.n[0], a * F.g[1] + v * F.n[1]])];
  }
  // what to draw for a (possibly swapped) plate: the swapped slots' areas to blank on the base plate, and each donor unit with
  // the transform from its own sheet into this plate's local coordinates
  function swapLayers(d) {
    if (!d.swaps) return [];
    return d.swaps.flatMap(w => {
      const x = (LIB.designs.find(q => q.id === w.donor.id) || {}).slots[w.donor.j]; const F = frame(x); const o = w.donor.origin;
      const clip = (x.clip || x.poly).concat([]); // donor unit with its own walls, plus its façade strip (windows, railings, balcony edge)
      const strip = [[F.a1 - 0.05, F.b0], [F.a1 + 0.9, F.b0], [F.a1 + 0.9, F.b1], [F.a1 - 0.05, F.b1]].map(([a, v]) => [a * F.g[0] + v * F.n[0], a * F.g[1] + v * F.n[1]]);
      return w.parts.map((q, part) => ({ slot: w.i, part, sheet: w.donor.sheet, donor: w.donor, clipLocal: clip, stripLocal: strip, polyLocal: x.poly, // walls drawn by the clip, the unit itself by its inner outline
        // canvas transform from donor SHEET coordinates to target plate-local coordinates
        affine: [q.M[0], q.M[1], q.M[2], q.M[3], q.t[0] - (q.M[0] * o[0] + q.M[2] * o[1]), q.t[1] - (q.M[1] * o[0] + q.M[3] * o[1])],
        local: p => [q.M[0] * p[0] + q.M[2] * p[1] + q.t[0], q.M[1] * p[0] + q.M[3] * p[1] + q.t[1]], rooms: x.rooms, type: w.type, sqft: Math.round(w.sqft) }));
    });
  }

  // ---------------------------------------------------------------- placement
  const STRATS = [
    { id: 'row', label: 'Row along the long axis' },
    { id: 'row-r', label: 'Row from the other end' },
    { id: 'spread', label: 'Spread for views & light' },
    { id: 'stagger', label: 'Staggered (zig-zag)' },
    { id: 'edge', label: 'Pushed to the edges (central open space)' },
  ];
  // stamp cells closer than `s` to polygon F (its footprint dilated by the required spacing)
  function stamp(g, forb, F, s) { // interior by scanline, then a band of width s swept along each edge
    PG.fillPoly({ x0: g.x0, y0: g.y0, nx: g.nx, ny: g.ny, cell: g.cell, m: forb }, F, 1);
    for (let e = 0; e < F.length; e++) {
      const a = F[e], b = F[(e + 1) % F.length];
      const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - s - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.ceil((Math.max(a[0], b[0]) + s - g.x0) / g.cell));
      const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - s - g.y0) / g.cell)), j1 = Math.min(g.ny - 1, Math.ceil((Math.max(a[1], b[1]) + s - g.y0) / g.cell));
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12, s2 = s * s;
      for (let j = j0; j <= j1; j++) { const py = g.y0 + (j + 0.5) * g.cell; for (let i = i0; i <= i1; i++) {
        const k = j * g.nx + i; if (forb[k]) continue; const px = g.x0 + (i + 0.5) * g.cell;
        let t = ((px - a[0]) * dx + (py - a[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - a[0] - t * dx, ey = py - a[1] - t * dy; if (ex * ex + ey * ey < s2) forb[k] = 1;
      } }
    }
  }
  function placeTowers(env, site, designs, ang, spacing, strat) {
    const ax = site.axis; const u = [Math.cos(ax), Math.sin(ax)], v = [-u[1], u[0]]; const ce = site.centroid; const g = env.g;
    const forb = new Uint8Array(g.m.length); const placed = [];
    const free = (x, y) => { const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((y - g.y0) / g.cell); return !forb[j * g.nx + i]; };
    const proj = p => (p[0] - ce[0]) * u[0] + (p[1] - ce[1]) * u[1], projv = p => (p[0] - ce[0]) * v[0] + (p[1] - ce[1]) * v[1];
    for (let k = 0; k < designs.length; k++) {
      const d = designs[k]; const cd = candidates(env, d, ang); const C = cd.C; if (!C.length) return null;
      let order;
      if (strat === 'row') order = C.slice().sort((a, b) => proj(a) - proj(b) || projv(a) - projv(b));
      else if (strat === 'row-r') order = C.slice().sort((a, b) => proj(b) - proj(a) || projv(b) - projv(a));
      else if (strat === 'edge') order = C.slice().sort((a, b) => PG.dist(b, ce) - PG.dist(a, ce));
      else if (strat === 'stagger') { const sgn = k % 2 ? -1 : 1; order = C.slice().sort((a, b) => (Math.round(proj(a) / 8) - Math.round(proj(b) / 8)) || (sgn * (projv(b) - projv(a)))); }
      else { if (!placed.length) order = C.slice().sort((a, b) => proj(a) - proj(b)); else { const md = p => { let m = Infinity; for (const q of placed) m = Math.min(m, PG.dist(p, q.c)); return m; }; order = C.map(c => [md(c), c]).sort((a, b) => b[0] - a[0]).map(x => x[1]); } }
      let got = null;
      for (const c of order) {
        if (!free(c[0], c[1])) continue;
        let ok = true; for (const p of cd.S) if (!free(c[0] + p[0], c[1] + p[1])) { ok = false; break; }
        if (!ok) continue;
        const F = PG.place(d.ring, ang, c);
        if (placed.some(q => PG.pointIn(q.c, F))) continue;
        got = { d, c, F, ang }; break;
      }
      if (!got) return null;
      placed.push(got);
      const ts = performance.now(); if (k < designs.length - 1) stamp(g, forb, PG.place(cd.simple, ang, got.c), spacing + 0.45 + g.cell * 0.5); prof('stamp', ts);
    }
    return placed;
  }
  // exact clearances of a layout: margins per edge, gaps between towers, distance to open spaces
  function measure(site, placed, spaces) {
    const edgeClear = site.edges.map(e => Math.min(...placed.map(t => PG.polySegDist(t.F, e.a, e.b))));
    const gaps = [];
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) gaps.push({ i, j, d: PG.polyPolyDist(placed[i].F, placed[j].F) });
    const osClear = spaces.filter(s => s.poly).map(s => Math.min(...placed.map(t => PG.polyPolyDist(t.F, s.poly))));
    const nearest = placed.map((t, i) => Math.min(Infinity, ...gaps.filter(g => g.i === i || g.j === i).map(g => g.d)));
    return { edgeClear, gaps, osClear, minGap: gaps.length ? Math.min(...gaps.map(g => g.d)) : Infinity, nearest };
  }

  // ---------------------------------------------------------------- parking
  // deterministic stall packing: double-loaded bays (stall + 6.0 m aisle + stall) across a mask; stall size from the rule graph (TN 2.5 x 5.0, DCPR 2.5 x 5.5 m)
  let STALL = { w: 2.5, d: 5.0 };
  function packStalls(mask, ang, phase, obstacles) {
    const g = mask; const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]];
    const SW = STALL.w, SD = STALL.d, AI = 6.0, MOD = SD * 2 + AI;
    const corners = []; for (let x = g.x0; x <= g.x0 + g.nx * g.cell; x += g.cell * 8) for (let y = g.y0; y <= g.y0 + g.ny * g.cell; y += g.cell * 8) corners.push([x, y]);
    const pu = corners.map(p => p[0] * u[0] + p[1] * u[1]), pv = corners.map(p => p[0] * v[0] + p[1] * v[1]);
    const u0 = Math.min(...pu), u1 = Math.max(...pu), v0 = Math.min(...pv) + phase, v1 = Math.max(...pv);
    const stalls = [], aisles = [];
    const ok = (cu, cv, w, h) => { // rectangle centred (cu,cv) in (u,v) frame, size w x h: test 9 points on the mask
      for (const fu of [-0.45, 0, 0.45]) for (const fv of [-0.45, 0, 0.45]) { const qu = cu + fu * w, qv = cv + fv * h; const x = qu * u[0] + qv * v[0], y = qu * u[1] + qv * v[1]; if (!maskAt(g, x, y)) return false; }
      return true;
    };
    // along each strip: 3 stalls per 7.5 m column bay + 0.6 m columns; a 6 m cross-aisle every 6 bays
    const COL = 0.6, BAY = 3 * SW + COL, CROSS = 6.0, BAYS_PER_RUN = 6;
    const slots = []; for (let cu = u0, b = 0; cu <= u1; b++) { if (b && b % BAYS_PER_RUN === 0) cu += CROSS; for (let s = 0; s < 3; s++) slots.push(cu + COL + s * SW + SW / 2); cu += BAY; }
    for (let vb = v0; vb + MOD <= v1 + MOD; vb += MOD) {
      let rowStalls = 0;
      for (const side of [0, 1]) {
        const cv = vb + (side ? SD + AI + SD / 2 : SD / 2);
        for (const cu of slots) if (ok(cu, cv, SW, SD)) { stalls.push(toW(cu, cv, SW, SD)); rowStalls++; }
      }
      if (rowStalls) { const cv = vb + SD + AI / 2; let a = null; for (let cu = u0; cu <= u1; cu += 2) { const inside = ok(cu, cv, 2, AI * 0.9); if (inside && !a) a = cu; if ((!inside || cu + 2 > u1) && a !== null) { aisles.push(toW((a + cu) / 2, cv, cu - a, AI)); a = null; } } }
    }
    return { stalls, aisles, n: stalls.length };
    function toW(cu, cv, w, h) { const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]; return pts.map(([a, b]) => [(cu + a) * u[0] + (cv + b) * v[0], (cu + a) * u[1] + (cv + b) * v[1]]); }
  }
  function bestPack(mask, site, obstacles) {
    let m = mask;
    if (obstacles && obstacles.length) { m = Object.assign({}, mask, { m: new Uint8Array(mask.m) }); for (const o of obstacles) PG.fillPoly(m, o, 0); }
    let best = null;
    for (const ang of [site.axis, site.axis + Math.PI / 2]) for (const ph of [0, 4, 8, 12]) { const r = packStalls(m, ang, ph); if (!best || r.n > best.n) best = Object.assign(r, { ang, ph }); }
    return best;
  }
  function coreObstacles(placed) { // each tower's drawn cores (lift banks + stairs read from its plan) run down through every parking level
    return placed.flatMap(t => (t.d.cores && t.d.cores.length) ? t.d.cores.map(c => PG.place(coreRect(c), t.ang, t.c)) : [fallbackCore(t)]);
  }
  function coreRect(c, pad) { pad = pad === undefined ? 0.3 : pad; const b = c.box; return [[b[0] - pad, b[1] - pad], [b[2] + pad, b[1] - pad], [b[2] + pad, b[3] + pad], [b[0] - pad, b[3] + pad]]; }
  function fallbackCore(t) { // plates whose plan shows no lift / stair: a ~1:4 rectangle of ~14% of the plate along its long axis
    const mr = PG.minRect(t.F); const A = Math.max(60, 0.14 * PG.absArea(t.F)); const L = Math.min(mr.w * 0.6, Math.sqrt(A * 4)), W = A / L;
    const u = [Math.cos(mr.angle), Math.sin(mr.angle)], v = [-u[1], u[0]];
    return [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(([a, b]) => [t.c[0] + u[0] * a + v[0] * b, t.c[1] + u[1] * a + v[1] * b]);
  }
  function rampRect(site, mask, len, entryEdge, depth) { // the ramp (len x 7 m) or the car-lift bank (len x depth) along the entry edge
    depth = depth || 7; const e = site.edges[entryEdge] || site.edges.reduce((a, b) => (b.len > a.len ? b : a));
    const L = e.len; const t = [(e.b[0] - e.a[0]) / L, (e.b[1] - e.a[1]) / L];
    // slide the rectangle along the edge, inside the basement mask
    for (let off = Math.max(4, depth / 2 + 0.5); off < 40; off += 2) for (let s = 0.15; s <= 0.85; s += 0.05) {
      const m = [e.a[0] + t[0] * L * s + e.n[0] * off, e.a[1] + t[1] * L * s + e.n[1] * off];
      const R = [[-len / 2, -depth / 2], [len / 2, -depth / 2], [len / 2, depth / 2], [-len / 2, depth / 2]].map(([a, b]) => [m[0] + t[0] * a + e.n[0] * b, m[1] + t[1] * a + e.n[1] * b]);
      if (R.every(p => maskAt(mask, p[0], p[1]))) return R;
    }
    return null;
  }
  function code70(code) { return code === 'DCPR-2034'; } // codes with a distinct 70 m fire threshold in the rule graph
  function liftCheck(designs, code, height) { // lifts each plan has vs what the rule asks for that plate's units / floor; the worst plate decides
    let worst = null;
    for (const d of new Set(designs)) {
      const req = PR.guide({ code, height, upf: d.upf }).lifts, drawn = d.lifts || 0, short = req - drawn;
      if (!worst || short > worst.short) worst = { req, drawn, short, upf: d.upf, name: d.name };
    }
    return Object.assign(worst, { ok: worst.short <= 0 });
  }
  const maxBasementsOf = inp => inp.maxBasements === '' || inp.maxBasements == null || !isFinite(+inp.maxBasements) ? 3 : Math.max(0, Math.round(+inp.maxBasements)); // 0 = no basements
  const spacingReq = (inp, g) => Math.max(g.spacing || 0, +inp.spacingMin || 0); // the rule's tower-to-tower distance at a height (a manual spacing only changes where towers are placed)
  function parkingConfigs(site, opt, inp, gdFn) {
    const req = opt.carsRequired; const cell = cellFor(site.area); const h0 = opt.h0 ?? opt.height; const maxB = maxBasementsOf(inp);
    // basement mask: plot inset by the basement offset, optionally keeping open spaces on natural ground
    const B = PG.makeGrid(site.P, cell); PG.fillPoly(B, site.P, 1); site.edges.forEach(e => PG.clearNearSeg(B, e.a, e.b, +inp.basementOffset || 0));
    if (inp.osNatural) for (const s of opt.spaces) if (s.poly) PG.fillPoly(B, s.poly, 0);
    // stalls keep a 6 m perimeter drive inside the basement wall
    const Bp = PG.makeGrid(site.P, cell); Bp.m.set(B.m); { const rings = PG.contours(B); for (const r of rings) r.forEach((a, i) => PG.clearNearSeg(Bp, a, r[(i + 1) % r.length], 6.0)); }
    const rampLen = gdFn(h0).rampLen || 33;
    const ramp = inp.parkMode === 'Car lifts' ? null : rampRect(site, B, rampLen, inp.entryEdge);
    const lifts = inp.parkMode === 'Car lifts' ? Math.max(1, Math.round(+inp.carLifts) || 1) : 0;
    // car lifts: a bank of shafts (3.8 x 6.45 m each) with their waiting bay (x 1.6), along the entry edge, through every level (mp.ramp_area)
    const liftBox = lifts ? rampRect(site, B, lifts * 3.8, inp.entryEdge, 6.45 * 1.6) : null; const access = ramp || liftBox;
    const cores = coreObstacles(opt.placed);
    const obs = cores.concat(access ? [access] : []);
    const typ = bestPack(Bp, site, obs);
    const servicesArea = opt.placed.length * (200 + 90) / 3.5 + 180 / 3.5; // tanks per tower + STP, in B1
    const b1 = Math.max(0, typ.n - Math.ceil(servicesArea / 28));
    const basementArea = PG.countCells(B) * cell * cell;
    // stilt / podium decks: the buildable envelope, under the towers too (a stilt floor runs under the tower); only each tower's
    // drawn cores, with a 1.5 m entrance / fire lobby round them, and the ramp are kept clear
    const deck = PG.makeGrid(site.P, cell); deck.m.set(opt.env.g.m.length === deck.m.length ? opt.env.g.m : new Uint8Array(deck.m.length));
    for (const t of opt.placed) PG.fillPoly(deck, t.F, 1);
    const lobbies = opt.placed.flatMap(t => (t.d.cores && t.d.cores.length) ? t.d.cores.map(c => PG.place(coreRect(c, 1.5), t.ang, t.c)) : [fallbackCore(t)]);
    const deckPack = bestPack(deck, site, lobbies.concat(access ? [access] : []));
    const podH = 3.6;
    const g0 = gdFn(h0, opt.floors), L0 = liftCheck(opt.designs, inp.code, h0), stairsDrawn = Math.min(...opt.designs.map(d => d.stairs || 0));
    const mk = (label, ground, podiums) => {
      let remain = req - (ground ? deckPack.n : 0) - podiums * deckPack.n; const levels = [];
      if (ground) levels.push({ id: 'G', label: 'Ground (stilt)', n: deckPack.n, pack: deckPack, kind: 'deck' });
      for (let p = 1; p <= podiums; p++) levels.push({ id: 'P' + p, label: 'Podium ' + p, n: deckPack.n, pack: deckPack, kind: 'deck' });
      let b = 0; while (remain > 0 && b < maxB && typ.n > 0) { b++; const n = b === 1 ? b1 : typ.n; levels.push({ id: 'B' + b, label: 'Basement ' + b, n, pack: typ, kind: 'basement', b1: b === 1, services: b === 1 ? servicesArea : 0 }); remain -= n; }
      const needB = remain > 0 && typ.n > 0 ? b + Math.ceil(remain / typ.n) : b; // basements it would take, past Max basements
      const provided = levels.reduce((s, l) => s + l.n, 0);
      const addH = podiums * podH; const h2 = h0 + addH; const g2 = gdFn(h2, opt.floors);
      const capOk = !isFinite(opt.hCap) || h2 <= opt.hCap + 1e-6;
      const marginsOk = capOk && inp.edges.every((e, i) => e.type === 'none' || opt.margins[i] + 1e-6 >= (e.type === 'road' ? g2.front : g2.setback));
      const spacingOk = opt.n <= 1 || opt.ms.minGap + 1e-6 >= spacingReq(inp, g2);
      // the podium's extra height can push the tower into a new height class (e.g. past 70 m in Mumbai): re-check lifts and stairs
      const L2 = liftCheck(opt.designs, inp.code, h2), liftsReq = L2.req;
      // a podium only "breaks" lifts / stairs if the tower was compliant without it
      const liftsOk = L2.ok || !L0.ok, stairsOk = stairsDrawn >= g2.stairs || stairsDrawn < g0.stairs;
      const h70 = g2.h70 || 70, crosses70 = code70(inp.code) && h0 <= h70 && h2 > h70;
      return { label, levels, provided, required: req, basements: b, needB, maxB, perBasement: typ.n, podiums, ground, depth: b * (g2.raw['mp.base_f2f'] || 3.3), addHeight: addH, height: h2,
        setbackAfter: g2.setback, marginsOk, capOk, spacingOk, liftsOk, stairsOk, liftsReq, crosses70, rulesOk: marginsOk && spacingOk && liftsOk && stairsOk, cost: b * basementArea * 1.0 + podiums * PG.absArea(opt.env.rings[0] || [[0, 0]]) * 0.65, ok: provided >= req };
    };
    const out = [mk('Basements only', false, 0), mk('Stilt parking + basements', true, 0)];
    if (inp.allowPodium) { out.push(mk('1 podium + stilt + basements', true, 1)); out.push(mk('2 podiums + stilt + basements', true, 2)); }
    return { configs: out, basementMask: B, basementRings: PG.contours(B), basementArea, ramp, lifts, liftBox, cores, lobbies, typ, deckPack, rampLen };
  }
  function pickParking(cf) { // the cheapest configuration with enough cars that keeps every rule; failing that, never one over the height cap while one within it has the cars
    const cheapest = L => L.sort((a, b) => a.cost - b.cost)[0], most = L => L.sort((a, b) => b.provided - a.provided || a.cost - b.cost)[0], lowest = L => L.sort((a, b) => a.addHeight - b.addHeight || a.cost - b.cost)[0];
    return cheapest(cf.filter(c => c.ok && c.rulesOk)) || cheapest(cf.filter(c => c.ok && c.marginsOk && c.spacingOk)) || cheapest(cf.filter(c => c.ok && c.capOk)) || most(cf.filter(c => c.capOk))
      || lowest(cf.filter(c => c.ok)) || most(cf.slice()); // already over the cap: add no more height than the cars need
  }
  const parkOf = o => o.parking ? o.parking.configs[o.parkSel] || o.parking.best : null; // the configuration the option is shown with

  // ---------------------------------------------------------------- one calculation for a fit, a live edit and the user's floors / parking
  // A full fit and a live edit both go context -> floors (with the setback step-down) -> layout -> parking -> checks, so the card,
  // the KPIs and the checks always describe one option, whichever path made it.
  const CANCELLED = { cancelled: true, message: 'fit cancelled: the inputs changed' };
  function context(inp) { // everything that follows from the inputs alone: rule lookups, open spaces, the FSI target, the height limits
    const site = siteInfo(inp.site); const code = inp.code;
    const GX = o => PR.guide(Object.assign({ code, roadWidth: +inp.roadWidth || undefined, scheme: inp.scheme || undefined }, o)); // project-wide pins (road width, scheme) on every rule lookup
    const gdFn = (h, f) => GX(f ? { height: h, floors: f, plot: site.area } : { height: h, plot: site.area }); // pass floors so refuge counts use this option's storeys
    const g0 = gdFn(30);
    STALL = { w: 2.5, d: g0.stallLen || 5.0 };
    // open spaces: AOS first (DCPR deducts it from the plot), then the layout open space on what is left. Each space carries
    // `given`: the area that counts, i.e. inside the plot and, for the AOS, outside a drawn open space (no land counted twice)
    const clampA = a => Math.max(0, Math.min(site.area, a || 0));
    const aosArea = clampA(inp.aosAuto ? Math.round(g0.aosArea || 0) : +inp.aosArea || 0);
    const aosDeduct = inp.aosDeduct ?? code === 'DCPR-2034';
    const losReq = (g0.osrPct || 0) * (site.area - (aosDeduct ? aosArea : 0));
    const spaces = [];
    const drawnOS = inp.osPoly && inp.osPoly.length >= 3 ? inp.osPoly : null;
    const osInPlot = drawnOS ? PG.areaIn(drawnOS, [site.P]) : 0;
    const osArea = drawnOS ? osInPlot : clampA(inp.osMode === 'rule' ? Math.round(losReq) : inp.osMode === 'pct' ? site.area * Math.max(0, Math.min(100, +inp.osPct || 0)) / 100 : +inp.osArea || 0); // a drawn open space counts for its own area, whatever the mode
    if (osArea > 0) { const poly = drawnOS || autoOpenSpace(site, osArea, inp.osWhere || 'end-b'); spaces.push({ kind: 'OS', label: 'Open space', area: osArea, poly, given: drawnOS ? osInPlot : poly ? PG.absArea(poly) : 0, outside: drawnOS ? Math.max(0, PG.absArea(drawnOS) - osInPlot) : 0, drawn: !!drawnOS }); }
    if (aosArea > 0) {
      const dir = w => ({ 'end-a': site.axis, 'end-b': site.axis + Math.PI, 'side-a': site.axis + Math.PI / 2, 'side-b': site.axis - Math.PI / 2 })[w] ?? site.axis;
      let poly = inp.aosPoly && inp.aosPoly.length >= 3 ? inp.aosPoly : null, auto = !poly;
      if (!poly && drawnOS) { // a drawn open space: the amenity space goes to the end of the long axis away from it
        const u = [Math.cos(site.axis), Math.sin(site.axis)], c = PG.centroid(drawnOS), s = (c[0] - site.centroid[0]) * u[0] + (c[1] - site.centroid[1]) * u[1];
        poly = PG.sliceArea(site.P, s > 0 ? site.axis + Math.PI : site.axis, aosArea).piece; auto = false;
      }
      if (!poly) { const rest = spaces[0] && spaces[0].poly ? PG.sliceArea(site.P, dir(inp.osWhere || 'end-b'), osArea).rest : site.P; poly = rest && rest.length > 2 ? PG.sliceArea(rest, dir(inp.aosWhere || inp.osWhere || 'end-b'), aosArea).piece : null; }
      const given = !poly ? 0 : auto ? PG.absArea(poly) : PG.areaIn(poly, [site.P], drawnOS ? [drawnOS] : []);
      spaces.push({ kind: 'AOS', label: 'Amenity open space', area: aosArea, poly, given, overlap: poly && drawnOS ? Math.max(0, PG.areaIn(poly, [site.P]) - given) : 0 });
    }
    const net = inp.fsiBasis === 'net';
    const ded = { os: net && inp.osDeduct && osArea > 0 ? osArea : 0, road: net ? +inp.roadWidening || 0 : 0, aos: aosDeduct ? aosArea : 0 }; // what comes off the plot before the FSI
    const fsiBase = Math.max(0, site.area - ded.os - ded.road - ded.aos);
    const fungible = inp.fungible === false ? 0 : g0.fungible || 0; // DCPR 31(3): up to 35% on top of the FSI entered
    const target = (+inp.fsi || 0) * fsiBase * (1 + fungible);
    // the height cap: yours, else the rule graph's (reg.height_cap, a placeholder for the site's airport / road / zone limit)
    const capYours = +inp.heightCap > 0 ? +inp.heightCap : 0, capRule = +g0.heightCap > 0 ? +g0.heightCap : Infinity;
    return { inp, site, code, GX, gdFn, g0, gd: GX({ height: 50, plot: site.area }), aosArea, aosDeduct, losReq, osArea, spaces, ded, fsiBase, fungible, target,
      hCap: capYours || capRule, capFrom: capYours ? 'you' : 'rule', base: Math.max(0, +inp.baseHeight || 0), f2f: +inp.f2f > 0 ? Math.max(2.4, Math.min(6, +inp.f2f)) : 0,
      minFloors: Math.max(1, Math.round(+inp.minFloors) || 2), maxFloors: +inp.maxFloors > 0 ? Math.round(+inp.maxFloors) : Infinity, osClear: Math.max(0, +inp.osClear || 0) };
  }
  // the margin on each edge at a height: what you typed, raised to the rule's setback where Auto is on; 'No margin' edges keep none
  const marginsAt = (inp, g) => inp.edges.map(e => e.type === 'none' ? 0 : e.auto ? Math.max(+e.margin || 0, e.type === 'road' ? g.front : g.setback) : Math.max(0, +e.margin || 0));
  const spacingAt = (inp, g) => inp.spacingAuto ? Math.max(g.spacing, +inp.spacingMin || 0) : (+inp.spacing || 0); // the distance towers are placed at
  function floorsFor(ctx, designs, f2f, n) { // the floors that use up the FSI (within the height cap and Max floors), then the step-down list
    const inp = ctx.inp; const perFloor = designs.reduce((s, d) => s + fsiPerFloor(d, ctx.gd), 0);
    let floors = perFloor > 0 ? Math.floor(ctx.target / perFloor + 1e-9) : 0, capped = false; // never exceed the permissible FSI
    const fCap = Math.floor((ctx.hCap - ctx.base) / f2f + 1e-9); if (floors > fCap) { floors = fCap; capped = true; }
    if (floors > ctx.maxFloors) { floors = ctx.maxFloors; capped = true; }
    // floors to try: the FSI-consuming count first, then the tallest count in each lower setback / spacing class, so a tower pushed
    // off the site by the setbacks of its own height (e.g. Mumbai above 70 m, small plots) steps down instead of disappearing
    const list = [];
    if (floors >= ctx.minFloors) {
      const ruleAt = f => { const g = ctx.gdFn(ctx.base + f * f2f); return { m: Math.max(0, ...marginsAt(inp, g)), sp: spacingAt(inp, g) }; };
      list.push(floors); let last = ruleAt(floors);
      for (let f = floors - 1; f >= ctx.minFloors && list.length < 8; f--) { const q = ruleAt(f); if (last.m - q.m >= 1 || (n > 1 && last.sp - q.sp >= 2)) { list.push(f); last = q; } }
    }
    return { perFloor, floors, capped, list };
  }
  function holds(ctx, placed, ms, floors, f2f) { // these towers, where they stand, keep the margins and spacing the rules ask at this height
    const inp = ctx.inp, P = ctx.site.P; const g = ctx.gdFn(ctx.base + floors * f2f); const margins = marginsAt(inp, g), sp = spacingAt(inp, g);
    if (!ms.edgeClear.every((cl, i) => inp.edges[i].type === 'none' || cl + 0.02 >= margins[i])) return false;
    if (placed.length > 1 && ms.minGap + 1e-6 < sp) return false;
    if (ms.osClear.some(d => d + 0.05 < Math.max(ctx.osClear, 0.01))) return false;
    const inSite = p => PG.pointIn(p, P) || ctx.site.edges.some(e => PG.segPointDist(p, e.a, e.b) < 0.05);
    return placed.every(t => t.F.every(inSite));
  }
  function layoutAt(ctx, L, floors, F) { // a placed layout (set, designs, n, f2f, placed, strategy, ang) at a floor count: margins, envelope and every figure follow
    const height = ctx.base + floors * L.f2f, gdh = ctx.gdFn(height, floors);
    const margins = marginsAt(ctx.inp, gdh), spacing = spacingAt(ctx.inp, gdh);
    const env = envelope(ctx.site, margins, ctx.spaces, ctx.osClear);
    return assess(ctx, Object.assign({}, L, { floors, height, rules: gdh, margins, spacing, env, capped: F.capped && floors >= F.floors, setbackLimited: !L.userFloors && floors < F.floors }));
  }
  function assess(ctx, o) { // every figure and check of one layout at one height, before parking
    const { inp, site } = ctx; const designs = o.designs, floors = o.floors, height = o.height, gdh = o.rules;
    const perFloor = designs.reduce((s, d) => s + fsiPerFloor(d, ctx.gd), 0);
    const ms = o.ms || measure(site, o.placed, ctx.spaces);
    const fsiUsed = perFloor * floors, units = designs.reduce((s, d) => s + d.upf, 0) * floors;
    const carpetAll = designs.reduce((s, d) => s + d.carpet_sqm, 0) * floors, avgCarpet = carpetAll / Math.max(1, units);
    const carsRule = Math.ceil(units * ctx.GX({ height, carpet: avgCarpet }).parkPerUnit * (1 + (gdh.visitor || 0)) - 1e-9); // - 1e-9: 1.1 x 70 is 77.00000000000001
    const lifts = liftCheck(designs, ctx.code, height);
    const r = Object.assign({}, o, {
      h0: height, hCap: ctx.hCap, capFrom: ctx.capFrom, site, spaces: ctx.spaces, ms, fsiUsed, target: ctx.target, fungible: ctx.fungible, losReq: ctx.losReq, aosReq: ctx.aosDeduct ? Math.round(ctx.g0.aosArea || 0) : 0,
      util: ctx.target ? fsiUsed / ctx.target : 0, units, carpetAll, avgCarpet, carsRule, carsRequired: +inp.cars > 0 ? +inp.cars : carsRule, mix: mixMatch(inp.mix, designs),
      unitMix: Object.entries(mixOf(designs).m).map(([type, x]) => ({ type, n: x.n * floors, sqft: Math.round(x.avg), share: x.share })).sort((a, b) => b.n - a.n),
      coverage: o.placed.reduce((s, t) => s + t.d.area, 0) / site.area, lifts, liftsReq: lifts.req, refuge: gdh.refuge, stairsReq: gdh.stairs, fireLift: gdh.fireLift, spacingReq: spacingReq(inp, gdh),
      buaTotal: designs.reduce((s, d) => s + d.area, 0) * floors,
    });
    r.checks = checks(r, inp, site); r.score = score(r, inp);
    return r;
  }
  function withParking(ctx, r, parkSel) { // the basement / podium configurations, the one shown (yours, else the best) and the tower at its final height
    r.parking = parkingConfigs(ctx.site, r, ctx.inp, ctx.gdFn); const cf = r.parking.configs;
    r.parking.best = pickParking(cf);
    r.parkSel = parkSel != null && cf[parkSel] ? parkSel : cf.indexOf(r.parking.best);
    const pc = cf[r.parkSel];
    r.height = r.h0 + pc.addHeight; r.rules = ctx.gdFn(r.height, r.floors); // a podium raises the tower: every height rule is read at the built height
    r.lifts = liftCheck(r.designs, ctx.code, r.height); r.liftsReq = r.lifts.req; r.refuge = r.rules.refuge; r.stairsReq = r.rules.stairs; r.fireLift = r.rules.fireLift; r.spacingReq = spacingReq(ctx.inp, r.rules);
    r.checks = checks(r, ctx.inp, ctx.site); r.score = score(r, ctx.inp);
    return r;
  }

  // ---------------------------------------------------------------- live edit
  // The option on screen for the inputs as they are now: the same towers at the same positions and angles, each plate re-adapted
  // to the sizes asked (and re-swapped, if the fit swapped its units), then the same floors / step-down, parking and checks as a
  // full fit. It always starts from the option the fit found, so the same inputs give the same plan whatever was edited before.
  // opts.floors: floors you set (instead of the step-down); opts.parkSel: the parking configuration you picked.
  function relayout(o, inp, opts) {
    opts = opts || {}; const o0 = o.orig || o; const ctx = context(inp);
    const redo = d => { const a = adapt(d.base || d, inp.mix); return d.swaps ? remix(a, inp.mix) : a; };
    const designs = o0.placed.map(t => redo(t.d));
    const set = o0.set.ladder ? o0.set : Object.assign({}, o0.set, { label: [...new Set(designs)].map(d => d.name).join(' + ') });
    const f2f = ctx.f2f || o0.set.members[0].f2f || 3.1;
    const placed = o0.placed.map((t, k) => ({ d: designs[k], c: t.c, ang: t.ang, F: PG.place(designs[k].ring, t.ang, t.c) }));
    const ms = measure(ctx.site, placed, ctx.spaces);
    const F = floorsFor(ctx, designs, f2f, o0.n);
    let floors;
    if (opts.floors > 0) floors = Math.round(opts.floors);
    else floors = F.list.find(f => holds(ctx, placed, ms, f, f2f)) // the tallest floor count, down the step-down list, at which these towers still keep the rules
      ?? (F.list.length ? F.list.reduce((a, f) => Math.abs(f - o0.floors) < Math.abs(a - o0.floors) ? f : a) : Math.max(1, F.floors)); // none: the closest to the fitted floors (the checks show what breaks)
    const r = withParking(ctx, layoutAt(ctx, { set, designs, n: o0.n, f2f, placed, ms, strategy: o0.strategy, ang: o0.ang, id: o0.id, userFloors: opts.floors > 0, fitFloors: o0.floors }, floors, F), opts.parkSel);
    r.orig = o0; r.live = true; r.userFloors = opts.floors > 0 ? floors : null; r.userPark = opts.parkSel != null && r.parkSel === opts.parkSel ? opts.parkSel : null;
    return r;
  }
  // the layout recipe: tower count, plates (as drawn, * = units swapped in), strategy and angle; stable while sizes are edited
  const layoutKey = o => [o.n, o.placed.map(t => (t.d.base || t.d).id + (t.d.swaps ? '*' : '')).join(','), o.strategy.id, Math.round(o.ang / D2R)].join('|');

  async function run(inp, progress, stale) { // stale(): true once the inputs moved on, so a superseded fit stops at its next yield
    const t0 = performance.now(); let lastYield = performance.now();
    const tick = async (msg, frac) => { if (stale && stale()) throw CANCELLED; if (performance.now() - lastYield > 60) { if (progress) progress(msg, frac); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); if (stale && stale()) throw CANCELLED; } };
    const ctx = context(inp); const site = ctx.site;
    // designs
    let pool = LIB.designs.slice();
    if (inp.preferred && inp.preferred.length) pool = pool.filter(d => inp.preferred.includes(d.id));
    else { const prog = inp.program || 'Residential'; if (prog !== 'Any') pool = pool.filter(d => (d.program || 'Residential') === prog); }
    pool = pool.map(d => adapt(d, inp.mix)); // every plate with its units stretched to the sizes asked for
    const swapped = []; for (const d of pool) { await tick('Swapping units to the mix', 0); const v = remix(d, inp.mix); if (v.swaps) swapped.push(v); }
    pool = pool.concat(swapped); // ... and, where the mix asks for other types, with units swapped in
    const fam = {};
    pool.forEach(d => { if (!d.swaps) (fam[d.family] = fam[d.family] || []).push(d); }); // the size ladder stacks the drawn plates (adapted), not swapped ones
    const sets = pool.map(d => ({ key: d.id, label: d.name, members: [d] }));
    // plates of one family on one core (the cruciform T1-T4) can stack as a size ladder across the towers, if they still differ once adapted
    for (const f in fam) if (fam[f].length > 1 && f === 'Cruciform point tower') { const m = fam[f].slice().sort((a, b) => a.area - b.area); if (m[m.length - 1].area > m[0].area * 1.04) sets.push({ key: 'ladder:' + f, label: f + ' · size ladder (' + m.length + ' plates)', members: m, ladder: true }); }
    // unit-mix combinations: two plates across the towers when together they meet the asked mix better than either alone
    if ((inp.mix || []).filter(m => +m.pct > 0).length >= 2) {
      const pairs = [];
      for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
        const A = pool[i], B = pool[j]; if (A.family === B.family && A.units.every((u, k) => B.units[k] && B.units[k].type === u.type)) continue;
        let best = 0; for (let n = 2; n <= 6; n++) for (let k = 1; k < n; k++) best = Math.max(best, mixMatch(inp.mix, [...Array(k).fill(A), ...Array(n - k).fill(B)]).score);
        if (best > Math.max(mixMatch(inp.mix, [A]).score, mixMatch(inp.mix, [B]).score) + 0.04) pairs.push({ A, B, s: best });
      }
      pairs.sort((a, b) => b.s - a.s).slice(0, 4).forEach(q => sets.push({ key: 'mix:' + q.A.id + '+' + q.B.id, label: q.A.name + ' + ' + q.B.name, members: [q.A, q.B], combo: true }));
    }
    const pickDesigns = (set, n) => {
      if (set.ladder) return Array.from({ length: n }, (_, k) => set.members[Math.min(set.members.length - 1, Math.floor(k * set.members.length / n))]);
      if (!set.combo) return Array.from({ length: n }, () => set.members[0]);
      let best = null; const [A, B] = set.members;
      for (let k = 1; k < n; k++) { const ds = [...Array(k).fill(A), ...Array(n - k).fill(B)]; const sc = mixMatch(inp.mix, ds).score; if (!best || sc > best.sc) best = { sc, ds }; }
      return best ? best.ds : null;
    };
    const maxT = inp.maxTowers === '' || inp.maxTowers == null || !isFinite(+inp.maxTowers) ? 8 : Math.max(1, Math.floor(+inp.maxTowers));
    const why = { floors: 0, env: 0, place: 0, maxFloorsSeen: 0, smallest: Infinity, envMax: 0 }; // why layouts were dropped, for "Nothing fits"
    const results = []; let tries = 0; let si = 0;
    for (const set of sets) {
      si++;
      const f2f = ctx.f2f || set.members[0].f2f || 3.1;
      const fLim = Math.min(Math.floor((ctx.hCap - ctx.base) / f2f + 1e-9), ctx.maxFloors);
      const avgPF = set.members.reduce((s, d) => s + fsiPerFloor(d, ctx.gd), 0) / set.members.length;
      const nMin = Math.max(1, (isFinite(fLim) ? Math.ceil(ctx.target / (avgPF * Math.max(1, fLim))) : 1) - 1);
      // tower counts from the one that can consume the FSI upwards (never past Max towers); if none of them fits (height cap + wide
      // spacing), fall back to fewer towers
      const nStart = Math.min(nMin, maxT);
      const order = []; for (let n = nStart; n <= maxT; n++) order.push(n); for (let n = nStart - 1; n >= 1; n--) order.push(-n);
      let setPlaced = false, upDone = false;
      for (const nn of order) {
        if (nn < 0 && setPlaced) break;
        if (nn > 0 && upDone) continue;
        const n = Math.abs(nn);
        await tick(`Fitting ${set.label} × ${n}`, si / sets.length);
        const designs = pickDesigns(set, n); if (!designs) continue;
        const F = floorsFor(ctx, designs, f2f, n); why.maxFloorsSeen = Math.max(why.maxFloorsSeen, F.floors);
        if (!F.list.length) { why.floors++; continue; }
        let anyPlaced = false;
        for (let j = 0; j < F.list.length && !anyPlaced; j++) {
          const floorsTry = F.list[j];
          const gdh = ctx.gdFn(ctx.base + floorsTry * f2f, floorsTry);
          const margins = marginsAt(inp, gdh), spacing = spacingAt(inp, gdh);
          const te = performance.now(); const env = envelope(site, margins, ctx.spaces, ctx.osClear); prof('envelope', te);
          why.envMax = Math.max(why.envMax, env.area); why.smallest = Math.min(why.smallest, designs[0].area);
          if (env.area < designs[0].area) { why.env++; continue; }
          const angs = [site.axis, site.axis + Math.PI / 2].concat(inp.extraAngles ? [site.axis + Math.PI / 4] : []);
          for (const ang of angs) for (const st of STRATS) {
            tries++; await tick(`Fitting ${set.label} × ${n}`, si / sets.length);
            const tp = performance.now(); const placed = placeTowers(env, site, designs, ang, spacing, st.id); prof('place', tp);
            if (!placed) continue;
            anyPlaced = true;
            const tm = performance.now(); const ms = measure(site, placed, ctx.spaces); prof('measure', tm);
            const fBest = F.list.slice(0, j).find(f => holds(ctx, placed, ms, f, f2f)) ?? floorsTry; // found lower down but holds taller too: keep the taller height (as a live edit would)
            results.push(layoutAt(ctx, { set, designs, n, f2f, placed, ms, strategy: st, ang, id: set.key + '|' + n + '|' + Math.round(ang / D2R) + '|' + st.id }, fBest, F));
          }
        }
        if (anyPlaced) setPlaced = true;
        else { why.place++; if (n > 1 && nn > 0) upDone = true; } // more towers will not fit either
      }
    }
    // keep the best layout per (set, n, strategy family) and rank
    results.sort((a, b) => b.score - a.score);
    const top = [];
    const sameLayout = (a, b) => a.set.key === b.set.key && a.n === b.n && a.placed.every((t, i) => PG.dist(t.c, b.placed[i].c) < 2.5 && Math.abs(t.ang - b.placed[i].ang) < 0.01);
    for (const r of results) {
      const k = r.set.key + '|' + r.n;
      if (top.some(x => sameLayout(x, r))) continue;
      if (top.filter(x => x.set.key + '|' + x.n === k).length >= 2) continue;
      top.push(r); if (top.length >= (+inp.maxOptions || 14)) break;
    }
    for (let i = 0; i < top.length; i++) { await tick('Laying out basements & podiums', i / top.length); const tq = performance.now(); withParking(ctx, top[i]); prof('parking', tq); }
    top.sort((a, b) => b.score - a.score); // ranked again now that parking and the built height are known
    // the envelope shown before a fit and in "Nothing fits": margins at the lowest height tried, Auto raised to the rule there
    const hMin = ctx.base + ctx.minFloors * (ctx.f2f || 3.1), gMin = ctx.gdFn(hMin, ctx.minFloors);
    const env0 = envelope(site, marginsAt(inp, gMin), ctx.spaces, ctx.osClear);
    return { site, spaces: ctx.spaces, target: ctx.target, fsiBase: ctx.fsiBase, fungible: ctx.fungible, aosArea: ctx.aosArea, losReq: ctx.losReq, stall: STALL, options: top, evaluated: results.length, tries, ms: Math.round(performance.now() - t0), env0, env0h: hMin, why, minFloors: ctx.minFloors, maxFloors: ctx.maxFloors };
  }
  function checks(r, inp, site) {
    const C = []; const g = r.rules; const fm = (x, d) => (+x).toFixed(d === undefined ? 1 : d).replace(/\.0+$/, '');
    const add = (ok, label, why, node, sev) => C.push({ ok, label, why, node, sev: sev || (ok ? 'ok' : 'bad') });
    const live = r.margins.map((m, i) => ({ m, i, e: inp.edges[i] })).filter(x => x.e.type !== 'none'); // edges that carry a margin
    const minOf = road => { const L = live.filter(x => (x.e.type === 'road') === road); return L.length ? Math.min(...L.map(x => x.m)) : null; };
    const minSide = minOf(false), minFront = minOf(true), fr = +g.front.toFixed(1), sb = +g.setback.toFixed(1);
    add((minSide === null || minSide + 1e-6 >= g.setback) && (minFront === null || minFront + 1e-6 >= g.front), 'Setbacks for a ' + r.height.toFixed(1) + ' m tower',
      live.length ? `rule asks ${sb} m side / rear${fr !== sb ? `, ${fr} m front` : ''}; smallest margin applied: ${[minSide !== null ? fm(minSide) + ' m side' : '', minFront !== null ? fm(minFront) + ' m road' : ''].filter(Boolean).join(', ')}${live.some(x => x.e.auto) ? ' (Auto raises a margin to the rule)' : ''}` : 'every edge is set to No margin', 'reg.setback_req');
    const shortE = live.filter(x => r.ms.edgeClear[x.i] + 0.02 < x.m);
    add(!shortE.length, 'Margins held on every edge', shortE.length ? shortE.map(x => `edge ${x.i + 1}: ${r.ms.edgeClear[x.i].toFixed(2)} of ${fm(x.m)} m`).join(', ') : live.length ? `closest approach ${Math.min(...live.map(x => r.ms.edgeClear[x.i])).toFixed(1)} m to the plot line` : 'no edge has a margin', 'mp.setback');
    const spReq = r.spacingReq ?? spacingReq(inp, g);
    if (r.n > 1) add(r.ms.minGap + 1e-6 >= spReq, 'Tower-to-tower distance', `closest gap ${r.ms.minGap.toFixed(1)} m, rule asks ${spReq.toFixed(1)} m at ${r.height.toFixed(0)} m${inp.spacingAuto ? '' : ` (placed at the ${fm(+inp.spacing || 0)} m you set)`}`, 'reg.b2b_req');
    add(r.util <= 1.0001, 'FSI within permissible', `${(r.util * 100).toFixed(0)}% of ${Math.round(r.target).toLocaleString('en-IN')} sqm used${r.fungible ? ` (incl. ${Math.round(r.fungible * 100)}% fungible)` : ''}`, 'ck.fsi', r.util > 1.0001 ? 'bad' : r.util < 0.9 ? 'warn' : 'ok');
    if (isFinite(r.hCap)) add(r.height <= r.hCap + 1e-6, 'Height cap', `${r.height.toFixed(1)} m of ${fm(r.hCap)} m ${r.capFrom === 'rule' ? '(the rule graph’s placeholder cap: set Max height for this site)' : 'allowed'}`, 'ck.height_cap');
    add(r.coverage <= (g.maxCoverage || 1), 'Ground coverage', `${(r.coverage * 100).toFixed(0)}% vs ${(100 * (g.maxCoverage || 1)).toFixed(0)}% allowed`, 'reg.max_coverage');
    const L = r.lifts;
    const over70 = code70(inp.code) && r.height > (g.h70 || 70);
    const liftSev = L.ok ? 'ok' : over70 ? 'bad' : 'warn'; // a code-driven shortfall is a failure; a shortfall against the office standard is a note
    add(L.ok, 'Lifts', `${new Set(r.designs).size > 1 ? L.name + ': ' : ''}the plan has ${L.drawn}, rule asks ${L.req} for ${L.upf} units/floor at ${r.height.toFixed(0)} m${over70 && !L.ok ? ' (above 70 m Mumbai adds a passenger lift and larger stairs, as in the Bandra study: the drawn core would have to change)' : ''}`, 'fp.lifts', liftSev);
    const stairsDrawn = Math.min(...r.designs.map(d => d.stairs || 0));
    add(stairsDrawn >= g.stairs, 'Staircases', `the plan has ${stairsDrawn}, rule asks ${g.stairs}`, 'reg.stairs_req');
    if (g.refuge) add(true, 'Refuge floors', `${g.refuge} refuge floor(s) needed at ${r.floors} floors / ${r.height.toFixed(0)} m`, 'reg.refuge_req', 'info');
    const pc = parkOf(r);
    if (pc && r.parking.lifts) { // ck.carlift: each car lift serves roughly 40-50 cars at peak
      const deckCars = pc.levels.filter(l => l.kind === 'deck').reduce((a, l) => a + l.n, 0), below = Math.max(0, Math.min(pc.provided, r.carsRequired) - deckCars), cap = r.parking.lifts * 50;
      add(cap >= below && !!r.parking.liftBox, 'Car lifts can handle the cars', `${r.parking.lifts} car lift${r.parking.lifts > 1 ? 's serve' : ' serves'} about ${cap} cars at peak; ${below} park below ground${r.parking.liftBox ? '' : '; the lift bank does not fit along the entry edge'}`, 'ck.carlift', cap >= below && r.parking.liftBox ? 'ok' : 'warn');
    }
    if (pc) {
      add(pc.ok, 'Parking', `${pc.provided} of ${r.carsRequired} cars (${pc.label}, ${pc.basements} basement${pc.basements === 1 ? '' : 's'})${pc.ok ? '' : !pc.perBasement ? ': no stall fits in a basement here (offset, ramp and 6 m drive)' : pc.needB > pc.basements ? `: it would take ${pc.needB} basements, Max basements is ${pc.maxB}` : ''}`, 'mp.park_req');
      if (pc.addHeight) add(true, 'Podium parking', `+${fm(pc.addHeight)} m of podium: the tower is ${r.height.toFixed(1)} m tall, and the setbacks, spacing, lifts${+inp.heightCap > 0 ? ' and height cap' : ''} above are checked at that height${pc.crosses70 ? ' (it crosses the 70 m fire line)' : ''}`, 'mp.park_req', 'info');
    }
    const osReq = r.losReq ?? (g.osrPct || 0) * site.area; const sp = k => r.spaces.filter(s => s.kind === k); const given = k => sp(k).reduce((a, s) => a + (s.given ?? (s.poly ? PG.absArea(s.poly) : 0)), 0); const osGiven = given('OS');
    const outside = sp('OS').reduce((a, s) => a + (s.outside || 0), 0), overlap = sp('AOS').reduce((a, s) => a + (s.overlap || 0), 0);
    if (osReq > 0 || outside > 1) add(osGiven + 1 >= osReq, 'Open space reservation', `${Math.round(osGiven)} sqm given, rule asks ${Math.round(osReq)} sqm (${((g.osrPct || 0) * 100).toFixed(0)}%)${outside > 1 ? `; ${Math.round(outside)} sqm of the drawn outline is outside the plot and not counted` : ''}`, 'reg.osr_pct');
    if (r.aosReq > 0) add(given('AOS') + 1 >= r.aosReq, 'Amenity open space', `${Math.round(given('AOS'))} sqm given, rule asks ${r.aosReq} sqm (deducted from the plot for FSI)${overlap > 1 ? `; ${Math.round(overlap)} sqm overlaps the drawn open space and counts only once` : ''}`, 'reg.aos_area');
    const osC = +inp.osClear || 0; if (r.ms.osClear.length && osC > 0) { const oc = Math.min(...r.ms.osClear); add(oc + 0.05 >= osC, 'Towers clear of the open space', `closest tower ${oc.toFixed(1)} m from it, ${fm(osC)} m asked`, null); }
    if (r.buaTotal >= (g.eiaBua || 2e4)) add(true, 'Environmental clearance', `built-up ${Math.round(r.buaTotal).toLocaleString('en-IN')} sqm ≥ ${(g.eiaBua || 20000).toLocaleString('en-IN')}: EIA + greenbelt apply`, 'mp.eia', 'info');
    if (r.capped) add(false, 'FSI not fully used', 'height cap / floor limit reached before the FSI was consumed', 'mp.fsi_left', 'warn');
    if (r.setbackLimited) add(false, 'Height limited by setbacks', `at the FSI-consuming height the setbacks / tower spacing leave no room for ${r.n} tower${r.n > 1 ? 's' : ''} here; stepped down to ${r.floors} floors (${r.margins.length ? Math.max(...r.margins).toFixed(1) : '-'} m margins${r.n > 1 ? ', ' + r.spacing.toFixed(1) + ' m spacing' : ''})`, 'reg.setback_req', 'warn');
    if (r.userFloors) add(true, 'Floors set by you', `${r.floors} floors instead of the ${r.fitFloors} the fit found; every check here is for ${r.floors}`, null, 'info');
    return C;
  }
  function score(r, inp) {
    // FSI use and the unit mix asked for dominate; spacing beyond the rule, coverage and height are tie-breakers
    const sp = r.spacingReq ?? r.spacing;
    const util = Math.min(1, r.util); const gapSlack = r.n > 1 ? Math.min(1, Math.max(0, (r.ms.minGap - sp) / Math.max(4, sp))) : 0.6;
    const fails = r.checks.filter(c => c.sev === 'bad').length;
    return 0.44 * util + 0.32 * r.mix.score + 0.04 * gapSlack + 0.10 * (1 - Math.min(1, r.coverage / 0.5)) + 0.10 * (1 - Math.min(1, Math.max(0, r.height - 60) / 60)) - 0.18 * fails;
  }
  G.PivotFit = { run, context, relayout, layoutKey, parkOf, CANCELLED, targetFor, plateName, siteInfo, autoOpenSpace, envelope, STRATS, designById, fsiPerFloor, mixOf, mixMatch, normType, adapt, remix, swapLayers, towerUnits, slotBlank, swapSkip, slotScales, sheetWarp, slotPoly, coreRect, SQFT, cellFor };
})(window);
