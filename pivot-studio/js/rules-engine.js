// PIVOT Studio — evaluates the PIVOT rule graph (data/rules.js) with any nodes pinned to given values.
// Same formula language as the rule editor: [node.id] references, helpers ceil floor round min max clamp step pick sqft sqm.
(function (G) {
  'use strict';
  const R = G.PIVOT_RULES;
  const FN = {
    ceil: Math.ceil, floor: Math.floor, round: (x, d) => { const p = Math.pow(10, d || 0); return Math.round(x * p) / p; },
    min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow,
    clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
    pick: (key, obj, dflt) => (obj && key in obj) ? obj[key] : dflt,
    step: (x, table) => { let r = table[0][1]; for (const [k, v] of table) if (x > k) r = v; return r; },
    sqft: x => x * 10.7639, sqm: x => x / 10.7639,
  };
  const NAMES = Object.keys(FN), ARGS = NAMES.map(k => FN[k]);
  const REF = /\[\s*([A-Za-z][\w-]*\.[\w.-]+)\s*\]/g;
  const byId = {};
  const fns = [];
  for (const n of R.nodes) {
    byId[n.id] = n;
    if (n.formula && n.kind !== 'input' && n.kind !== 'decision' && n.status !== 'rejected') {
      try { fns.push([n.id, new Function('v', ...NAMES, 'return (' + n.formula.replace(REF, (m, id) => 'v[' + JSON.stringify(id) + ']') + ');')]); }
      catch (e) { console.warn('rule formula error', n.id, e.message); }
    }
  }
  const cache = new Map();
  function evaluate(pins) {
    const key = JSON.stringify(pins || {});
    if (cache.has(key)) return cache.get(key);
    const v = {};
    for (const n of R.nodes) v[n.id] = n.value !== undefined ? n.value : 0;
    Object.assign(v, pins || {});
    const run = fns.filter(([id]) => !(pins && id in pins));
    for (let pass = 0; pass < 40; pass++) {
      let moved = 0;
      for (const [id, f] of run) {
        let r; try { r = f(v, ...ARGS); } catch (e) { continue; }
        const o = v[id];
        if (typeof r === 'number' && typeof o === 'number') { if (isFinite(r)) moved = Math.max(moved, Math.abs(r - o) / (Math.abs(o) + 1e-9)); }
        else if (r !== o) moved = 1;
        v[id] = r;
      }
      if (moved < 1e-9) break;
    }
    if (cache.size > 4000) cache.clear();
    cache.set(key, v);
    return v;
  }
  // convenience: guideline values for a tower of a given height under a code
  function guide(o) {
    const pins = { 'reg.code': o.code || 'TNCDBR-2019' };
    if (o.height !== undefined) pins['fp.height'] = o.height;
    if (o.floors !== undefined) pins['fp.floors'] = o.floors;
    if (o.f2f !== undefined) pins['fp.f2f'] = o.f2f;
    if (o.upf !== undefined) pins['fp.upf'] = o.upf;
    if (o.plot !== undefined) { pins['mp.plot_net'] = o.plot; pins['mp.plot_gross'] = o.plot; }
    if (o.carpet !== undefined) pins['un.carpet'] = o.carpet;
    if (o.baseF2F !== undefined) pins['mp.base_f2f'] = o.baseF2F;
    if (o.roadWidth) pins['mp.road_width'] = o.roadWidth;
    if (o.scheme) pins['reg.scheme'] = o.scheme;
    if (o.heightCap) pins['reg.height_cap'] = o.heightCap;
    const v = evaluate(pins);
    return {
      setback: v['reg.setback_req'], front: v['reg.front_req'] ?? v['reg.setback_req'], spacing: v['reg.b2b_req'], refuge: v['reg.refuge_req'], stairs: v['reg.stairs_req'],
      fungible: v['reg.fungible'] || 0, aosArea: v['reg.aos_area'] || 0, stallLen: v['reg.stall_len'] || 5.0,
      fireLift: !!v['reg.fire_lift_req'], lifts: v['fp.lifts'], stairEach: v['fp.stair_each'], risers: v['fp.risers'],
      parkPerUnit: v['reg.park_per_unit'], visitor: v['reg.visitor_pct'], osrPct: v['reg.osr_pct'], aosPct: v['reg.aos_pct'],
      rampLen: v['mp.ramp_len'], rampSlope: v['reg.ramp_slope'], ecs: v['mp.ecs_area'], highrise: v['reg.highrise_h'], h70: v['reg.h_70'],
      maxCoverage: v['reg.max_coverage'], eiaBua: v['reg.eia_bua'], fsiRatio: v['un.fsi_ratio'], coreInFsi: v['fp.common_fsi'],
      fsiPerm: v['reg.fsi_perm'], fsiGross: !!v['reg.fsi_gross'], fireDrive: v['reg.fire_drive'], heightCap: v['reg.height_cap'],
      greenbeltPct: v['reg.greenbelt_pct'], raw: v,
    };
  }
  function node(id) { return byId[id]; }
  function codes() { const n = byId['reg.code']; return n ? n.options : ['TNCDBR-2019']; }
  G.PivotRules = { evaluate, guide, node, codes, nodes: R.nodes, edges: R.edges, meta: R.meta };
})(window);
