// PIVOT Studio — canvas plan viewer: pan/zoom, sheet decoding & drawing, overlays.
(function (G) {
  'use strict';
  const CLASS_STYLE = {
    wall: { c: '--k-wall', w: 1.4 }, door: { c: '--k-door', w: 0.7 }, window: { c: '--k-window', w: 0.8 }, stair: { c: '--k-stair', w: 0.8 },
    lift: { c: '--k-core', w: 0.9 }, core: { c: '--k-core', w: 0.9 }, grid: { c: '--k-grid', w: 0.5 }, area: { c: '--k-area', w: 0.8 },
    furniture: { c: '--k-furn', w: 0.45 }, landscape: { c: '--k-land', w: 0.7 }, terrain: { c: '--k-terrain', w: 0.5 }, boundary: { c: '--k-bound', w: 1.8 },
    setback: { c: '--k-setback', w: 1.1, dash: [6, 4] }, road: { c: '--k-road', w: 0.8 }, parking: { c: '--k-park', w: 0.6 }, hatch: { c: '--k-hatch', w: 0.4 },
    text: { c: '--k-text', w: 0.5 }, other: { c: '--k-other', w: 0.6 },
  };
  const FILL_CLASSES = { landscape: 0.18, wall: 0.55, core: 0.22, stair: 0.12, parking: 0.08, road: 0.10, boundary: 0.0, hatch: 0.12 };
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#555'; }

  // ---------- sheet loading ----------
  // decoded sheets, most recently used last; past KEEP the oldest are dropped (a sheet is 1-2 MB decoded, the library 445 sheets),
  // except the pinned ones (the plates of the iteration on screen), which Fit mode reads synchronously while drawing
  const sheetCache = new Map(), waiting = new Map(), KEEP = 40; let pinned = new Set();
  function trim() { for (const id of sheetCache.keys()) { if (sheetCache.size <= KEEP) break; if (!pinned.has(id)) sheetCache.delete(id); } }
  function pinSheets(ids) { pinned = new Set(ids); }
  G.PIVOT_SHEET = function (s) { decode(s); sheetCache.set(s.id, s); trim(); const w = waiting.get(s.id); if (w) { waiting.delete(s.id); w.forEach(f => f(s)); } };
  function loadSheet(id) {
    return new Promise((resolve, reject) => {
      if (sheetCache.has(id)) { const s = sheetCache.get(id); sheetCache.delete(id); sheetCache.set(id, s); return resolve(s); } // used again: now the newest
      if (waiting.has(id)) { waiting.get(id).push(resolve); return; }
      waiting.set(id, [resolve]);
      const sc = document.createElement('script'); sc.src = 'data/sheets/' + id + '.js'; sc.async = true;
      sc.onload = () => sc.remove(); // the data now lives in the cache; the script text can go
      sc.onerror = () => { waiting.delete(id); sc.remove(); reject(new Error('could not load sheet ' + id)); };
      document.head.appendChild(sc);
    });
  }
  // decode delta-encoded records into per-class Path2D + raw polylines (metres, sheet-local)
  function decode(s) {
    const D = s.data, cls = s.classes; const paths = {}, fills = {}, polys = [];
    let i = 0;
    while (i < D.length) {
      const ci = D[i], li = D[i + 1], fl = D[i + 2], n = D[i + 3]; let x = D[i + 4], y = D[i + 5]; i += 6;
      const pts = [[x / 100, y / 100]];
      for (let k = 1; k < n; k++) { x += D[i]; y += D[i + 1]; i += 2; pts.push([x / 100, y / 100]); }
      const c = cls[ci]; const closed = fl & 1, hatch = fl & 2;
      polys.push({ c, l: li, closed: !!closed, hatch: !!hatch, pts });
      const target = (hatch && FILL_CLASSES[c] !== undefined) ? (fills[c] = fills[c] || new Path2D()) : (paths[c] = paths[c] || new Path2D());
      target.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) target.lineTo(pts[k][0], pts[k][1]); if (closed) target.closePath();
    }
    s._paths = paths; s._fills = fills; s._polys = polys; s.data = null; // free the int array
    s._texts = s.texts.map(t => ({ s: t[0], x: t[1] / 100, y: t[2] / 100, h: t[3], r: t[4], c: t[5] }));
  }

  // ---------- generic pan/zoom canvas ----------
  class PlanView {
    constructor(canvas, opts) {
      this.cv = canvas; this.ctx = canvas.getContext('2d'); this.opts = opts || {};
      this.tf = { k: 1, x: 0, y: 0 }; this.layers = []; this.onClick = null; this.onHover = null; this.onDrag = null;
      this._dirty = true; this._resize(); this._bind();
      new ResizeObserver(() => { this._resize(); if (this._fitBox) this.fit(this._fitBox, this._fitPad, true); else this.draw(); }).observe(canvas.parentElement);
    }
    _resize() {
      const r = this.cv.parentElement.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
      this.W = Math.max(50, r.width); this.H = Math.max(50, r.height);
      this.cv.width = Math.round(this.W * dpr); this.cv.height = Math.round(this.H * dpr); this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px'; this.dpr = dpr;
    }
    toWorld(sx, sy) { return [(sx - this.tf.x) / this.tf.k, -(sy - this.tf.y) / this.tf.k]; }
    toScreen(p) { return [p[0] * this.tf.k + this.tf.x, -p[1] * this.tf.k + this.tf.y]; }
    fit(b, pad, keep) { // b = [x0,y0,x1,y1] world; the fit is re-applied on resize until the user pans or zooms
      pad = pad === undefined ? 30 : pad; this._fitBox = b; this._fitPad = pad;
      const w = Math.max(1e-6, b[2] - b[0]), h = Math.max(1e-6, b[3] - b[1]);
      const k = Math.min((this.W - 2 * pad) / w, (this.H - 2 * pad) / h); this.tf.k = k; this.tf.x = (this.W - w * k) / 2 - b[0] * k; this.tf.y = (this.H + h * k) / 2 + b[1] * k; this.draw();
    }
    zoom(f, sx, sy) { this._fitBox = null; sx = sx === undefined ? this.W / 2 : sx; sy = sy === undefined ? this.H / 2 : sy; const k2 = Math.max(1e-4, Math.min(1e5, this.tf.k * f)); this.tf.x = sx - (sx - this.tf.x) * k2 / this.tf.k; this.tf.y = sy - (sy - this.tf.y) * k2 / this.tf.k; this.tf.k = k2; this.draw(); }
    _bind() {
      const cv = this.cv; let drag = null;
      cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); this.zoom(Math.pow(1.0015, -e.deltaY), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
      cv.addEventListener('pointerdown', e => {
        const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const w = this.toWorld(sx, sy);
        const grab = this.onDragStart ? this.onDragStart(w, e) : false;
        drag = { sx, sy, tx: this.tf.x, ty: this.tf.y, moved: false, grab, w0: w }; cv.setPointerCapture(e.pointerId);
      });
      cv.addEventListener('pointermove', e => {
        const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
        if (drag) {
          if (Math.abs(sx - drag.sx) + Math.abs(sy - drag.sy) > 3) drag.moved = true;
          if (drag.grab && this.onDragMove) { this.onDragMove(this.toWorld(sx, sy), e); return; }
          this._fitBox = null; this.tf.x = drag.tx + sx - drag.sx; this.tf.y = drag.ty + sy - drag.sy; this.draw(); return;
        }
        if (this.onHover) this.onHover(this.toWorld(sx, sy), sx, sy, e);
      });
      cv.addEventListener('pointerup', e => {
        const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; const d = drag; drag = null;
        if (d && d.grab && this.onDragEnd) { this.onDragEnd(this.toWorld(sx, sy), e, d.moved); return; }
        if (d && !d.moved && this.onClick) this.onClick(this.toWorld(sx, sy), e);
      });
      cv.addEventListener('dblclick', e => { if (this.onDblClick) { const r = cv.getBoundingClientRect(); this.onDblClick(this.toWorld(e.clientX - r.left, e.clientY - r.top), e); } });
      cv.addEventListener('pointerleave', () => { if (this.onLeave) this.onLeave(); });
    }
    draw() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
    }
    _draw() {
      const c = this.ctx; const dpr = this.dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, this.W, this.H);
      c.fillStyle = cssVar('--canvas'); c.fillRect(0, 0, this.W, this.H);
      for (const L of this.layers) { if (L.visible === false) continue; c.save(); try { L.draw(c, this); } catch (e) { console.error(e); } c.restore(); }
    }
    // world transform helper: apply to ctx so world coords can be used directly (y up)
    apply(c) { c.setTransform(this.dpr * this.tf.k, 0, 0, -this.dpr * this.tf.k, this.dpr * this.tf.x, this.dpr * this.tf.y); }
    px(n) { return n / this.tf.k; } // n screen pixels in world units
  }

  // the sheet's linework inside o.clip, moved point by point by o.warp (a plate with its units stretched); cached per warpKey
  function warped(s, o) {
    s._warp = s._warp || new Map(); const key = o.warpKey + '|' + (o.clip || []).join(',');
    if (s._warp.has(key)) return s._warp.get(key);
    const paths = {}, fills = {}, cl = o.clip;
    for (const pl of s._polys) {
      if (cl && pl.pts.some(p => p[0] < cl[0] || p[0] > cl[2] || p[1] < cl[1] || p[1] > cl[3])) continue;
      const target = (pl.hatch && FILL_CLASSES[pl.c] !== undefined) ? (fills[pl.c] = fills[pl.c] || new Path2D()) : (paths[pl.c] = paths[pl.c] || new Path2D());
      const q = pl.pts.map(p => o.warp(p));
      if (o.skip) { // drop the segments under a swapped-in unit (tested at each segment's midpoint, before the warp)
        const P = pl.closed ? pl.pts.concat([pl.pts[0]]) : pl.pts, Q = pl.closed ? q.concat([q[0]]) : q; let pen = false;
        for (let k = 0; k + 1 < P.length; k++) { if (o.skip([(P[k][0] + P[k + 1][0]) / 2, (P[k][1] + P[k + 1][1]) / 2])) { pen = false; continue; } if (!pen) target.moveTo(Q[k][0], Q[k][1]); target.lineTo(Q[k + 1][0], Q[k + 1][1]); pen = true; }
        continue;
      }
      target.moveTo(q[0][0], q[0][1]); for (let k = 1; k < q.length; k++) target.lineTo(q[k][0], q[k][1]); if (pl.closed) target.closePath();
    }
    const texts = s._texts.filter(t => (!cl || (t.x >= cl[0] && t.x <= cl[2] && t.y >= cl[1] && t.y <= cl[3])) && !(o.skip && o.skip([t.x, t.y]))).map(t => { const q = o.warp([t.x, t.y]); return Object.assign({}, t, { x: q[0], y: q[1] }); });
    const r = { paths, fills, texts }; s._warp.set(key, r); if (s._warp.size > 80) s._warp.delete(s._warp.keys().next().value);
    return r;
  }
  // draw a decoded sheet. o: {origin:[x,y] world offset, rot (rad), at:[x,y], hidden:Set(class), highlight: Set(class)|null, alpha, texts:bool, mono:color,
  //   clip:[x0,y0,x1,y1] (sheet-local), clipPoly:[[x,y],...] (sheet-local), warp: fn(p) sheet -> sheet with warpKey (linework inside clip, moved)}
  function drawSheet(c, view, s, o) {
    o = o || {};
    view.apply(c);
    if (o.at) { c.translate(o.at[0], o.at[1]); if (o.rot) c.rotate(o.rot); if (o.affine) c.transform(...o.affine); else if (o.local) c.translate(-o.local[0], -o.local[1]); } // affine: this sheet -> the plate it is drawn into
    const W = o.warp ? warped(s, o) : null;
    if (o.clip && !W) { c.beginPath(); c.rect(o.clip[0], o.clip[1], o.clip[2] - o.clip[0], o.clip[3] - o.clip[1]); c.clip(); }
    if (o.clipPoly) { c.beginPath(); o.clipPoly.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.clip(); }
    const fills = W ? W.fills : s._fills, paths = W ? W.paths : s._paths, texts = W ? W.texts : s._texts;
    const k = view.tf.k; const hl = o.highlight;
    for (const cls in fills) {
      if (o.hidden && o.hidden.has(cls)) continue;
      const a = FILL_CLASSES[cls] || 0.1; if (!a) continue;
      c.globalAlpha = (hl && !hl.has(cls) ? 0.15 : 1) * a * (o.alpha === undefined ? 1 : o.alpha);
      c.fillStyle = o.mono || cssVar(CLASS_STYLE[cls].c); c.fill(fills[cls], 'evenodd');
    }
    const order = ['hatch', 'terrain', 'grid', 'furniture', 'parking', 'road', 'landscape', 'area', 'other', 'text', 'door', 'window', 'stair', 'core', 'lift', 'wall', 'setback', 'boundary'];
    for (const cls of order) {
      const p = paths[cls]; if (!p) continue; if (o.hidden && o.hidden.has(cls)) continue;
      const st = CLASS_STYLE[cls] || CLASS_STYLE.other;
      const dim = hl && !hl.has(cls);
      c.globalAlpha = (dim ? 0.12 : 1) * (o.alpha === undefined ? 1 : o.alpha);
      c.strokeStyle = o.mono || cssVar(st.c);
      c.lineWidth = (hl && hl.has(cls) ? st.w * 2.2 : st.w) * (o.lw || 1) / k;
      if (st.dash) c.setLineDash(st.dash.map(v => v / k)); else c.setLineDash([]);
      c.stroke(p);
    }
    c.setLineDash([]);
    if (o.texts !== false && texts.length && !(o.hidden && o.hidden.has('text'))) {
      c.globalAlpha = o.alpha === undefined ? 0.9 : o.alpha * 0.9; c.fillStyle = cssVar('--k-text');
      for (const t of texts) {
        if (o.clip && !W && (t.x < o.clip[0] || t.x > o.clip[2] || t.y < o.clip[1] || t.y > o.clip[3])) continue;
        const hs = t.h * k; if (hs < 3.2 || hs > 200) continue;
        c.save(); c.translate(t.x, t.y); c.scale(1, -1); if (t.r) c.rotate(-t.r * Math.PI / 180);
        c.font = `${t.h}px system-ui, sans-serif`; c.fillText(t.s, 0, 0); c.restore();
      }
    }
    c.globalAlpha = 1;
  }
  G.PivotPlan = { PlanView, loadSheet, pinSheets, drawSheet, CLASS_STYLE, cssVar, sheetCache };
})(window);
