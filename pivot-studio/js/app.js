// PIVOT Studio — shell: modes, theme, flash, rule-graph bridge, project save/open.
(function (G) {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x, d) => { if (x === undefined || x === null || x === '' || (typeof x === 'number' && !isFinite(x))) return '—'; if (typeof x === 'boolean') return x ? 'yes' : 'no'; if (typeof x !== 'number') return String(x); const a = Math.abs(x); d = d === undefined ? (a >= 1000 ? 0 : a >= 100 ? 0 : a >= 10 ? 1 : 2) : d; return x.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 }); };
  function flash(msg, ms) { const f = $('#flash'); f.textContent = msg; f.style.display = 'block'; clearTimeout(flash._t); flash._t = setTimeout(() => f.style.display = 'none', ms || 2600); }
  const NS = new URLSearchParams(location.search).get('ns'); // ?ns=<name> keeps a separate saved state (several tabs / testers side by side)
  const key = k => NS ? k + ':' + NS : k;
  function lsGet(k) { try { return localStorage.getItem(key(k)); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(key(k), v); } catch (e) {} }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400); }

  // ---------- modes ----------
  const App = { mode: 'fit', onMode: [], esc, fmt, flash, download, lsGet, lsSet };
  function setMode(m) {
    App.mode = m;
    document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    document.querySelectorAll('section.mode').forEach(s => s.classList.toggle('on', s.id === 'mode-' + m));
    App.onMode.forEach(f => f(m));
    placeGraph();
  }
  document.querySelectorAll('#modes button').forEach(b => b.onclick = () => setMode(b.dataset.m));
  $('#btnTheme').onclick = () => {
    const r = document.documentElement; const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    r.dataset.theme = dark ? 'light' : 'dark'; lsSet('pivot-studio-theme', r.dataset.theme); App.onTheme && App.onTheme();
  };
  const th = lsGet('pivot-studio-theme'); if (th) document.documentElement.dataset.theme = th;

  // ---------- rule graph bridge (one iframe, overlaid on whichever container needs it) ----------
  const frame = $('#graphFrame');
  const GRAPH_URL = '../pivot-rules/PIVOT_rule_graph.html';
  let graphTarget = null, graphReady = false, pending = [];
  document.body.appendChild(frame);
  Object.assign(frame.style, { position: 'fixed', display: 'none', zIndex: 3, border: '0' });
  function ensureGraph() { if (!frame.src) { frame.src = GRAPH_URL; frame.onload = () => { graphReady = true; pending.forEach(m => post(m)); pending = []; }; } }
  function placeGraph() {
    let t = null;
    if (App.mode === 'graph') t = $('#graphStage');
    else if (App.mode === 'draw' && App.drawView === 'graph') t = $('#drawGraphWrap');
    graphTarget = t;
    if (!t) { frame.style.display = 'none'; return; }
    ensureGraph();
    const r = t.getBoundingClientRect();
    Object.assign(frame.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  window.addEventListener('resize', placeGraph);
  new ResizeObserver(placeGraph).observe(document.body);
  function post(m) { if (!graphReady) { ensureGraph(); pending.push(m); return; } frame.contentWindow.postMessage(Object.assign({ pivot: m.type }, m), '*'); }
  App.graph = {
    select: id => post({ type: 'select', id }),
    highlight: (ids, label) => post({ type: 'highlight', ids, label }),
    clear: () => post({ type: 'clear' }),
    place: placeGraph, onSelected: [],
  };
  window.addEventListener('message', ev => {
    const m = ev.data || {};
    if (m.pivot === 'selected') App.graph.onSelected.forEach(f => f(m.id));
  });

  // ---------- project save / open ----------
  $('#btnSave').onclick = () => { if (!App.getProject) return; App.download('pivot-project.json', JSON.stringify(App.getProject(), null, 1), 'application/json'); flash('Project saved as pivot-project.json'); };
  $('#btnLoad').onclick = () => $('#fileProject').click();
  $('#fileProject').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const p = JSON.parse(await f.text()); App.setProject && App.setProject(p); flash('Opened ' + f.name); } catch (err) { alert('Could not open: ' + err.message); } e.target.value = ''; };

  // nodes ↔ sheets index (which drawings evidence which rule node)
  const CAT = G.PIVOT_CATALOG;
  const classNodes = {}; (CAT.classes || []).forEach(c => classNodes[c.id] = c.nodes || []);
  function nodesForSheet(s) {
    const set = new Map();
    (s.classes || []).forEach(c => (classNodes[c] || []).forEach(n => { if (!set.has(n)) set.set(n, { via: 'layer: ' + c, cls: c }); }));
    (s.meas || []).forEach(m => (m.nodes || []).forEach(n => set.set(n, { via: m.label + ' = ' + fmt(m.value) + ' ' + (m.unit || ''), meas: m.k })));
    return set;
  }
  function sheetsForNode(id) {
    const out = [];
    for (const s of CAT.sheets) {
      const viaMeas = (s.meas || []).find(m => (m.nodes || []).includes(id));
      const viaCls = (s.classes || []).find(c => (classNodes[c] || []).includes(id));
      if (viaMeas || viaCls) out.push({ s, via: viaMeas ? viaMeas.label + ' = ' + fmt(viaMeas.value) + ' ' + (viaMeas.unit || '') : 'layer class: ' + viaCls, cls: viaCls, strong: !!viaMeas });
    }
    out.sort((a, b) => (b.strong - a.strong));
    return out;
  }
  App.nodesForSheet = nodesForSheet; App.sheetsForNode = sheetsForNode; App.classNodes = classNodes; App.setMode = setMode;
  G.App = App;
  setTimeout(() => setMode('fit'), 0);
})(window);
