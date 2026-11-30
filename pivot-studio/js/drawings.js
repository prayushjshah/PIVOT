// PIVOT Studio — Drawings mode: every plan from every project as real polylines, bound to rule-graph nodes.
(function (G) {
  'use strict';
  const { App, PivotPlan, PivotRules, PG } = G; const $ = s => document.querySelector(s); const { esc, fmt } = App;
  const CAT = G.PIVOT_CATALOG;
  const CLS_LABEL = { wall: 'Walls', door: 'Doors', window: 'Windows / glazing', stair: 'Stairs', lift: 'Lifts', core: 'Core / shafts', grid: 'Columns / grid', area: 'Area outlines',
    furniture: 'Furniture / sanitary', landscape: 'Landscape / open space', terrain: 'Contours / levels', boundary: 'Plot boundary', setback: 'Setback / building line',
    road: 'Roads / ramps / drives', parking: 'Parking', hatch: 'Hatching', text: 'Text', other: 'Other' };
  const ST = { sheet: null, sid: null, hidden: new Set(['hatch']), hl: null, texts: true, measure: false, mpts: [], showFp: true, selNode: null, index: null, hover: null };
  App.drawView = 'plan';
  const view = new PivotPlan.PlanView($('#cvDraw'));
  view.layers = [
    { draw: (c, v) => { if (ST.sheet) PivotPlan.drawSheet(c, v, ST.sheet, { hidden: ST.hidden, highlight: ST.hl, texts: ST.texts }); } },
    { draw: drawOverlay },
  ];
  // ---------- tree ----------
  function sheetLabel(s) { return s.title && s.title.length > 1 ? s.title : (s.group || 'Untitled plan'); }
  function renderTree() {
    const q = ($('#sheetSearch').value || '').toLowerCase();
    const byP = {};
    for (const s of CAT.sheets) {
      const hay = (s.id + ' ' + s.title + ' ' + s.group + ' ' + s.project + ' ' + s.file + ' ' + (s.meas || []).map(m => m.label).join(' ')).toLowerCase();
      if (q && !hay.includes(q)) continue;
      (byP[s.project] = byP[s.project] || []).push(s);
    }
    let h = '';
    for (const p of CAT.projects) {
      const L = byP[p.id]; if (!L) continue;
      const open = q || ST.openP === p.id || (ST.sheet && ST.sheet.project === p.id);
      h += `<div class="pj" data-p="${esc(p.id)}"><span>${open ? '▾' : '▸'} ${esc(p.name)}</span><span class="muted">${L.length}</span></div>`;
      if (open) for (const s of L) {
        const fp = (s.meas || []).find(m => m.k === 'footprints'); const cars = (s.meas || []).find(m => m.k === 'cars');
        h += `<div class="sh ${s.id === ST.sid ? 'sel' : ''}" data-s="${esc(s.id)}">${esc(sheetLabel(s)).slice(0, 70)}<div class="s2">${esc(s.group ? s.group.slice(0, 40) + ' · ' : '')}${fmt(s.size[0], 0)}×${fmt(s.size[1], 0)} m${fp ? ' · ' + fp.value + ' bldg' : ''}${cars ? ' · ' + cars.value + ' cars' : ''} · ${s.id}</div></div>`;
      }
    }
    $('#sheetTree').innerHTML = h || '<div class="pad muted">No sheet matches.</div>';
  }
  $('#sheetTree').onclick = e => {
    const pj = e.target.closest('.pj'), sh = e.target.closest('.sh');
    if (sh) openSheet(sh.dataset.s);
    else if (pj) { ST.openP = ST.openP === pj.dataset.p ? null : pj.dataset.p; renderTree(); }
  };
  $('#sheetSearch').oninput = renderTree;
  // ---------- open sheet ----------
  async function openSheet(id, opts) {
    opts = opts || {};
    ST.sid = id; renderTree(); $('#drawHud').innerHTML = 'Loading ' + esc(id) + '…';
    let s;
    try { s = await PivotPlan.loadSheet(id); } catch (e) { $('#drawHud').textContent = e.message; return; }
    if (ST.sid !== id) return;
    ST.sheet = s; ST.mpts = []; ST.hl = opts.cls ? new Set([opts.cls]) : null; ST.index = buildIndex(s); ST.openP = s.project; renderTree();
    const el = document.querySelector(`#sheetTree .sh[data-s="${CSS.escape(id)}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
    view.fit([0, 0, s.size[0], s.size[1]], 24);
    renderSide(); hud();
    if (App.drawView === 'graph') App.graph.highlight([...App.nodesForSheet(meta(id)).keys()], sheetLabel(meta(id)));
  }
  function meta(id) { return CAT.sheets.find(s => s.id === id); }
  App.openSheet = (id, opts) => { App.setMode('draw'); setDrawView('plan'); openSheet(id, opts); };
  // ---------- spatial index for hover ----------
  function buildIndex(s) {
    const n = 48; const cw = Math.max(s.size[0], s.size[1]) / n || 1; const cells = new Map();
    s._polys.forEach((p, i) => {
      const b = PG.bbox(p.pts); const i0 = Math.floor(b[0] / cw), i1 = Math.floor(b[2] / cw), j0 = Math.floor(b[1] / cw), j1 = Math.floor(b[3] / cw);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return;
      for (let a = i0; a <= i1; a++) for (let b2 = j0; b2 <= j1; b2++) { const k = a + ',' + b2; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    });
    return { cw, cells };
  }
  function nearest(w, tol) {
    const s = ST.sheet; if (!s || !ST.index) return null; const { cw, cells } = ST.index;
    const L = cells.get(Math.floor(w[0] / cw) + ',' + Math.floor(w[1] / cw)) || []; let best = null, bd = tol;
    for (const i of L) { const p = s._polys[i]; if (ST.hidden.has(p.c)) continue; for (let k = 0; k + 1 < p.pts.length; k++) { const d = PG.segPointDist(w, p.pts[k], p.pts[k + 1]); if (d < bd) { bd = d; best = p; } } if (p.closed && p.pts.length > 2) { const d = PG.segPointDist(w, p.pts[p.pts.length - 1], p.pts[0]); if (d < bd) { bd = d; best = p; } } }
    return best;
  }
  view.onHover = (w, sx, sy) => {
    const tip = $('#drawTip'); const p = nearest(w, view.px(6));
    if (ST.measure && ST.mpts.length === 1) { ST.mouse = w; view.draw(); }
    if (!p) { tip.style.display = 'none'; if (ST.hover) { ST.hover = null; view.draw(); } return; }
    ST.hover = p; view.draw();
    const layer = ST.sheet.layers[p.l]; const nodes = App.classNodes[p.c] || [];
    tip.innerHTML = `<b>${esc(layer ? layer[0] : '?')}</b><div class="muted">${esc(CLS_LABEL[p.c] || p.c)}${p.closed ? ' · closed, ' + fmt(PG.absArea(p.pts)) + ' sqm' : ''}</div>${nodes.length ? '<div style="margin-top:3px">Rule nodes: ' + nodes.map(n => esc((PivotRules.node(n) || {}).label || n)).join(', ') + '</div>' : ''}`;
    tip.style.display = 'block'; tip.style.left = Math.min(sx + 14, view.W - 300) + 'px'; tip.style.top = (sy + 14) + 'px';
  };
  view.onLeave = () => { $('#drawTip').style.display = 'none'; };
  view.onClick = w => {
    if (ST.measure) { ST.mpts.push(w); if (ST.mpts.length > 2) ST.mpts = [w]; view.draw(); hud(); return; }
    const p = nearest(w, view.px(6));
    if (p) { ST.hl = ST.hl && ST.hl.has(p.c) && ST.hl.size === 1 ? null : new Set([p.c]); renderSide(); view.draw(); }
  };
  // ---------- overlay: footprints, gaps, measure, hover ----------
  function closest(A, B) {
    let best = [Infinity, null, null];
    const test = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return [a[0] + t * dx, a[1] + t * dy]; };
    for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) for (let j = 0; j < Q.length; j++) { const q = test(p, Q[j], Q[(j + 1) % Q.length]); const d = PG.dist(p, q); if (d < best[0]) best = [d, p, q]; }
    return best;
  }
  function drawOverlay(c, v) {
    const s = ST.sheet; if (!s) return;
    v.apply(c);
    if (ST.hover) { c.strokeStyle = PivotPlan.cssVar('--accent'); c.lineWidth = 3 / v.tf.k; c.beginPath(); const P = ST.hover.pts; c.moveTo(P[0][0], P[0][1]); for (const p of P) c.lineTo(p[0], p[1]); if (ST.hover.closed) c.closePath(); c.stroke(); }
    const fp = s.meas.find(m => m.k === 'footprints');
    if (fp && ST.showFp) {
      const rings = fp.outlines.map(o => o.ring.map(p => [p[0] / 100, p[1] / 100]));
      c.lineWidth = 1.6 / v.tf.k; c.strokeStyle = PivotPlan.cssVar('--accent'); c.setLineDash([5 / v.tf.k, 4 / v.tf.k]);
      rings.forEach(r => { c.beginPath(); r.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.stroke(); });
      c.setLineDash([]);
      label(c, v, rings, fp.outlines);
      (fp.gaps || []).forEach(([a, b, d]) => {
        const [dd, p, q] = closest(rings[a], rings[b]); if (!p) return;
        c.strokeStyle = PivotPlan.cssVar('--bad'); c.lineWidth = 1.5 / v.tf.k; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
        txt(c, v, ((p[0] + q[0]) / 2), ((p[1] + q[1]) / 2), fmt(dd, 2) + ' m', '--bad');
      });
    }
    if (ST.mpts.length) {
      const a = ST.mpts[0], b = ST.mpts[1] || ST.mouse;
      c.fillStyle = PivotPlan.cssVar('--accent'); c.beginPath(); c.arc(a[0], a[1], 3 / v.tf.k, 0, 7); c.fill();
      if (b) { c.strokeStyle = PivotPlan.cssVar('--accent'); c.lineWidth = 2 / v.tf.k; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); txt(c, v, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, fmt(PG.dist(a, b), 2) + ' m', '--accent'); }
    }
  }
  function label(c, v, rings, outl) {
    rings.forEach((r, i) => { const ce = PG.centroid(r); txt(c, v, ce[0], ce[1], `${fmt(outl[i].area, 0)} sqm · ${fmt(outl[i].L, 1)}×${fmt(outl[i].W, 1)}`, '--accent'); });
  }
  function txt(c, v, x, y, s, col) {
    c.save(); c.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); const sp = v.toScreen([x, y]);
    c.font = '600 11.5px system-ui, sans-serif'; const w = c.measureText(s).width + 8;
    c.fillStyle = PivotPlan.cssVar('--panel'); c.globalAlpha = 0.92; c.fillRect(sp[0] - w / 2, sp[1] - 9, w, 17); c.globalAlpha = 1;
    c.fillStyle = PivotPlan.cssVar(col); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, sp[0], sp[1]); c.restore();
  }
  function hud() {
    const s = ST.sheet; if (!s) return;
    let h = `<b>${esc(sheetLabel(s))}</b> · ${esc(s.file)} · ${fmt(s.size[0], 1)} × ${fmt(s.size[1], 1)} m`;
    if (ST.measure) h += ST.mpts.length === 2 ? ` · measured <b>${fmt(PG.dist(ST.mpts[0], ST.mpts[1]), 2)} m</b>` : ' · Measure: click two points';
    $('#drawHud').innerHTML = h; $('#drawInfo').textContent = s.id;
  }
  // ---------- side panel ----------
  function renderSide() {
    const s = ST.sheet; if (!s) { $('#drawSide').innerHTML = '<div class="empty">Pick a sheet to see what it shows, what was measured on it and which rules it evidences.</div>'; return; }
    const m = meta(s.id); const counts = {}; s._polys.forEach(p => counts[p.c] = (counts[p.c] || 0) + 1);
    const nodes = App.nodesForSheet(m); const base = PivotRules.evaluate({});
    const fp = s.meas.find(x => x.k === 'footprints'); const labels = s.meas.find(x => x.k === 'labels');
    let h = `<div class="pad"><h3>${esc(sheetLabel(s))}</h3><div class="muted small">${esc((CAT.projects.find(p => p.id === s.project) || {}).name || s.project)} · ${esc(s.file)}${s.group ? '<br>' + esc(s.group) : ''}</div>
      <h4>Layers on this sheet</h4><div>${Object.keys(counts).sort((a, b) => counts[b] - counts[a]).map(c => `<span class="chip ${ST.hidden.has(c) ? 'off' : ''} ${ST.hl && ST.hl.has(c) ? 'hl' : ''}" data-cls="${c}" title="Click: show/hide · Shift+click: highlight"><i style="background:var(${(PivotPlan.CLASS_STYLE[c] || {}).c})"></i>${esc(CLS_LABEL[c] || c)} <span class="muted">${counts[c]}</span></span>`).join('')}</div>
      <div class="hint">Click a chip to hide/show · Shift+click or click a line on the plan to highlight that class.</div>
      <h4>Measured on this sheet</h4>`;
    for (const x of s.meas) {
      if (x.k === 'labels') continue;
      h += `<div class="card" style="padding:8px"><b>${esc(x.label)}</b>: ${fmt(x.value)} ${esc(x.unit || '')}${(x.nodes || []).length ? '<div class="small">→ ' + x.nodes.map(n => `<a class="nodelink" data-node="${esc(n)}">${esc((PivotRules.node(n) || {}).label || n)}</a>`).join(', ') + '</div>' : ''}
        ${x.k === 'footprints' ? '<div class="small muted" style="margin-top:4px">' + x.outlines.slice(0, 8).map((o, i) => `#${i + 1}: ${fmt(o.area, 0)} sqm, ${fmt(o.L, 2)} × ${fmt(o.W, 2)} m`).join('<br>') + '</div>' : ''}</div>`;
    }
    if (fp) h += `<label class="chip ${ST.showFp ? 'hl' : ''}" id="tgFp" style="margin-top:2px">Show footprints &amp; gaps</label>`;
    if (labels && labels.items.length) {
      h += `<h4>Area / count labels (${labels.items.length})</h4><div class="small">` + labels.items.slice(0, 40).map(it => `<div class="lab" data-t="${esc(it[0])}" style="cursor:pointer;padding:2px 0">• ${esc(it[0])} ${it[3] && it[3].length ? '<span class="muted">→ ' + it[3].map(n => esc((PivotRules.node(n) || {}).label || n)).join(', ') + '</span>' : ''}</div>`).join('') + '</div>';
    }
    h += `<h4>Rule nodes this sheet evidences (${nodes.size})</h4><div class="small">`;
    for (const [id, info] of nodes) {
      const n = PivotRules.node(id); if (!n) continue;
      h += `<div style="padding:3px 0;border-bottom:1px solid var(--line)"><a class="nodelink" data-node="${esc(id)}">${esc(n.label)}</a> <span class="muted">· ${esc(n.scale)}</span><div class="muted">graph value ${esc(fmt(base[id]))} ${esc(n.unit || '')} · via ${esc(info.via)}</div></div>`;
    }
    h += `</div><div class="hint" style="margin-top:8px">Switch to <b>Graph view</b> above to see these nodes lit up in the rule graph.</div></div>`;
    $('#drawSide').innerHTML = h;
  }
  $('#drawSide').addEventListener('click', e => {
    const chip = e.target.closest('.chip[data-cls]'); const nl = e.target.closest('[data-node]'); const lab = e.target.closest('.lab');
    if (chip) { const c = chip.dataset.cls; if (e.shiftKey) { ST.hl = ST.hl && ST.hl.has(c) ? null : new Set([c]); } else { ST.hidden.has(c) ? ST.hidden.delete(c) : ST.hidden.add(c); } renderSide(); view.draw(); return; }
    if (e.target.id === 'tgFp') { ST.showFp = !ST.showFp; renderSide(); view.draw(); return; }
    if (nl) { setDrawView('graph'); App.graph.select(nl.dataset.node); return; }
    if (lab && ST.sheet) { const t = ST.sheet._texts.find(x => x.s === lab.dataset.t); if (t) { view.fit([t.x - 12, t.y - 12, t.x + 12, t.y + 12]); } }
  });
  // ---------- toolbar ----------
  function setDrawView(v) {
    App.drawView = v;
    document.querySelectorAll('#drawViews button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    $('#drawPlanWrap').style.display = v === 'plan' ? '' : 'none'; $('#drawGraphWrap').style.display = v === 'graph' ? '' : 'none';
    App.graph.place();
    if (v === 'graph' && ST.sheet) App.graph.highlight([...App.nodesForSheet(meta(ST.sid)).keys()], sheetLabel(meta(ST.sid)));
    if (v === 'plan') view.draw();
  }
  document.querySelectorAll('#drawViews button').forEach(b => b.onclick = () => setDrawView(b.dataset.v));
  $('#tgTexts').onclick = () => { ST.texts = !ST.texts; $('#tgTexts').classList.toggle('on', ST.texts); view.draw(); };
  $('#tgMeasure').onclick = () => { ST.measure = !ST.measure; ST.mpts = []; $('#tgMeasure').classList.toggle('on', ST.measure); hud(); view.draw(); };
  $('#drawFit').onclick = () => { if (ST.sheet) view.fit([0, 0, ST.sheet.size[0], ST.sheet.size[1]], 24); };
  // graph selection -> highlight the classes that evidence the node on the open sheet
  App.graph.onSelected.push(id => {
    ST.selNode = id;
    const cls = Object.keys(App.classNodes).filter(c => App.classNodes[c].includes(id));
    if (cls.length) ST.hl = new Set(cls);
    if (App.mode === 'draw') { renderSide(); view.draw(); }
    renderGraphSide(id);
  });
  // ---------- graph mode side panel ----------
  function renderGraphSide(id) {
    const n = id && PivotRules.node(id);
    if (!n) { $('#graphSide').innerHTML = '<div class="empty">Select a node in the graph to see where it appears in the drawings.</div>'; return; }
    // the value for the iteration selected in Fit mode (its code, height, floors, plot), else the graph's own reference values
    const rc = App.ruleContext; const base = rc ? PivotRules.guide(rc.q).raw : PivotRules.evaluate({}); const L = App.sheetsForNode(id);
    const ev = (n.evidence || []);
    let h = `<div class="pad"><div class="muted small">${esc(n.scale)} · ${esc(n.group)} · ${esc(n.kind)}</div><h3 style="margin-top:4px">${esc(n.label)}</h3>
      <div>${rc ? 'value for the selected iteration' : 'graph value'} <b>${esc(fmt(base[id]))} ${esc(n.unit || '')}</b></div><div class="muted small">${rc ? esc(rc.label) : 'reference values in the graph (SilverSky, TNCDBR-2019); fit a site to see its own'}</div>${n.desc ? `<p class="small muted">${esc(n.desc)}</p>` : ''}
      ${ev.length ? '<h4>Evidence</h4>' + ev.map(e => `<div class="small" style="margin-bottom:4px"><b>${esc(e.project)}</b> ${esc(e.note)}</div>`).join('') : ''}
      <h4>Where it shows up in the drawings (${L.length})</h4>`;
    h += L.slice(0, 60).map(x => `<div class="sh" data-s="${esc(x.s.id)}" data-cls="${esc(x.cls || '')}" style="cursor:pointer;padding:5px 0;border-bottom:1px solid var(--line)"><b>${esc(sheetLabel(x.s)).slice(0, 60)}</b><div class="muted small">${esc(x.s.project)} · ${esc(x.via)}</div></div>`).join('') || '<div class="muted small">Not measured on any sheet yet.</div>';
    h += '</div>';
    $('#graphSide').innerHTML = h;
  }
  $('#graphSide').addEventListener('click', e => { const sh = e.target.closest('[data-s]'); if (sh) App.openSheet(sh.dataset.s, { cls: sh.dataset.cls || null }); });
  App.onMode.push(m => { if (m === 'draw') { renderTree(); view.draw(); } if (m === 'graph') renderGraphSide(ST.selNode); });
  App.onTheme = () => view.draw();
  renderTree(); renderSide(); renderGraphSide(null);
})(window);
