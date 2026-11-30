// PIVOT Studio engine tests: node pivot-studio/tests/engine.test.js   (Node 16+, no dependencies; exits non-zero on any failure)
// They load the same files the app loads (data/rules.js, data/library.js, js/geom.js, js/rules-engine.js, js/fit.js) and check:
//   - fits on sample sites and a large plot: results within Max towers, the page never blocked for long, cancellation
//   - one calculation: a no-op live edit gives exactly the fitted option; an edit undone gives it back; floors / parking overrides
//   - the user's limits and input ranges: height cap, Max basements 0, No margin edges, car lifts, open space in and out of the plot
//   - unit mix and swaps: duplicate mix rows, grouped stretch, swapped units clear of each other, the core and the plate outline
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const APP = path.join(__dirname, '..');
globalThis.window = globalThis; globalThis.performance = globalThis.performance || require('perf_hooks').performance;
for (const f of ['data/rules.js', 'data/library.js', 'js/geom.js', 'js/rules-engine.js', 'js/fit.js']) vm.runInThisContext(fs.readFileSync(path.join(APP, f), 'utf8'), { filename: f });
const { PG, PivotFit: PF, PIVOT_LIB: LIB } = globalThis;

let failed = 0, passed = 0;
const ok = (name, cond, info) => { cond ? passed++ : failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); };
const MIX = [{ type: '3BHK', sqft: 1200, pct: 70 }, { type: '2.5BHK', sqft: 980, pct: 30 }];
const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
function inputs(site, o) { // what the app passes for a site, with its defaults; the longest edge is the road
  const P = PG.ccw(site); let li = 0, ll = 0; P.forEach((a, i) => { const L = PG.dist(a, P[(i + 1) % P.length]); if (L > ll) { ll = L; li = i; } });
  const m = (o && o.margin) || 0; const edges = P.map((_, i) => ({ margin: m || 3, auto: !m, type: i === li ? 'road' : 'side' }));
  return Object.assign({ site: P, code: 'TNCDBR-2019', edges, osMode: 'pct', osPct: 10, osArea: 0, osWhere: 'end-b', osClear: 3, osPoly: null, aosArea: 0, aosPoly: null, aosWhere: 'end-a',
    fsi: 3, fsiBasis: 'gross', roadWidening: 0, osDeduct: true, heightCap: 70, baseHeight: 4.5, f2f: 0, spacingAuto: true, spacing: 12, maxTowers: 6, minFloors: 4, maxFloors: 0,
    program: 'Residential', mix: JSON.parse(JSON.stringify(MIX)), preferred: [], cars: 0, basementOffset: 3, osNatural: true, parkMode: 'Ramp', carLifts: 2, allowPodium: true,
    maxBasements: 3, entryEdge: li, maxOptions: 12, roadWidth: 18, fungible: true, aosAuto: false }, o || {});
}
const sig = o => JSON.stringify({ n: o.n, floors: o.floors, h: +o.height.toFixed(3), units: o.units, util: +o.util.toFixed(5), cars: o.carsRequired, park: o.parkSel, label: o.set.label,
  at: o.placed.map(t => t.c.map(v => +v.toFixed(3))), checks: o.checks.map(c => c.sev + c.label + c.why) });
async function timedRun(inp, stale) { let block = 0, last = Date.now(); const iv = setInterval(() => { const n = Date.now(); block = Math.max(block, n - last); last = n; }, 20);
  const t0 = Date.now(); try { const res = await PF.run(inp, null, stale); return { res, s: (Date.now() - t0) / 1000, block }; } finally { clearInterval(iv); } }
const over = (A, B) => { const b = PG.bbox(A), s = 0.25; let n = 0; for (let y = b[1] + s / 2; y < b[3]; y += s) for (let x = b[0] + s / 2; x < b[2]; x += s) if (PG.pointIn([x, y], A) && PG.pointIn([x, y], B)) n++; return n * s * s; };

(async () => {
  // ---- fits, and one calculation for a fit and a live edit
  const sites = [['Khar sample', LIB.sites.find(s => s.id === 'site-khar'), { code: 'DCPR-2034', fsi: 4, margin: 3 }], ['Test site 01', LIB.sites.find(s => s.id === 'site-test01'), { fsi: 3.25 }]];
  for (const [name, s, o] of sites) {
    const inp = inputs(s.poly, o); const { res, s: secs, block } = await timedRun(inp);
    ok(`${name}: the fit finds options`, res.options.length > 0, `${res.options.length} options in ${secs.toFixed(1)} s, longest block ${block} ms`);
    ok(`${name}: no option has more than Max towers`, res.options.every(x => x.n <= inp.maxTowers));
    const same = res.options.filter(x => sig(PF.relayout(x, inp)) === sig(x)).length;
    ok(`${name}: a no-op live edit gives exactly the fitted option`, same === res.options.length, `${same}/${res.options.length}`);
    const x = res.options[0], up = JSON.parse(JSON.stringify(inp)); up.mix[0].sqft = 1350;
    ok(`${name}: a size edit undone gives the fitted option back`, sig(PF.relayout(PF.relayout(x, up), inp)) === sig(x));
    const f = PF.relayout(x, inp, { floors: x.floors + 2 });
    ok(`${name}: floors set by hand recompute units, cars and checks`, f.floors === x.floors + 2 && f.units > x.units && f.carsRequired >= x.carsRequired && f.checks.some(c => c.label === 'Floors set by you'));
    const k = x.parking.configs.length - 1, p = PF.relayout(x, inp, { parkSel: k });
    ok(`${name}: the parking picked is the one checked`, p.parkSel === k && p.checks.find(c => c.label === 'Parking').why.includes(x.parking.configs[k].label));
    const lo = JSON.parse(JSON.stringify(inp)); lo.fsi = inp.fsi * 0.6;
    ok(`${name}: a live FSI edit changes the target`, PF.relayout(x, lo).target < x.target * 0.7);
  }
  // ---- a large plot: Max towers holds and the page keeps responding
  const big = await timedRun(inputs(rect(600, 400)));
  ok('600 x 400 m plot: fits within Max towers 6', big.res.options.length > 0 && big.res.options.every(x => x.n <= 6), `${big.s.toFixed(1)} s`);
  ok('600 x 400 m plot: the page is never blocked for more than 1.5 s', big.block < 1500, `longest block ${big.block} ms`);
  let stop = false; setTimeout(() => { stop = true; }, 200);
  let cancelled = false; try { await PF.run(inputs(rect(600, 400)), null, () => stop); } catch (e) { cancelled = !!e.cancelled; }
  ok('a superseded fit stops', cancelled);

  // ---- the user's limits and input ranges
  let c = PF.context(inputs(rect(120, 90), { heightCap: 0 }));
  ok('a blank Max height uses the rule graph cap', c.hCap === 120 && c.capFrom === 'rule', `cap ${c.hCap} from ${c.capFrom}`);
  c = PF.context(inputs(rect(100, 80), { baseHeight: -50, f2f: 0.5, osPct: 150, osClear: -5 }));
  ok('out-of-range inputs are held to their range', c.base === 0 && c.f2f === 2.4 && Math.abs(c.osArea - 8000) < 1 && c.osClear === 0);
  c = PF.context(inputs(rect(100, 80), { osPoly: [[60, -20], [100, -20], [100, 40], [60, 40]], osMode: 'area' }));
  const os = c.spaces.find(s => s.kind === 'OS');
  ok('a drawn open space counts only inside the plot', Math.abs(os.given - 1600) < 40 && Math.abs(os.outside - 800) < 40, `${Math.round(os.given)} in, ${Math.round(os.outside)} out`);
  c = PF.context(inputs(rect(130, 90), { code: 'DCPR-2034', aosAuto: true, osPoly: [[0, 0], [30, 0], [30, 90], [0, 90]], osMode: 'area' }));
  const aos = c.spaces.find(s => s.kind === 'AOS');
  ok('the amenity space keeps off a drawn open space', aos && aos.overlap < 1 && PG.centroid(aos.poly)[0] > 65);
  ok('a negative mix share cannot lift the mix score over 100%', PF.mixMatch([{ type: '3BHK', sqft: 1200, pct: -50 }, { type: '2.5BHK', sqft: 980, pct: 150 }], [LIB.designs[0]]).score <= 1);
  const nm = inputs(rect(100, 80)); nm.edges[1] = { margin: 6, auto: true, type: 'none' };
  let r = await PF.run(nm); ok('a No margin edge keeps no margin', r.options.length && r.options[0].margins[1] === 0);
  r = await PF.run(inputs(rect(100, 80), { maxBasements: 0 }));
  ok('Max basements 0 gives no basement', r.options.length && r.options.every(x => x.parking.configs.every(cf => cf.basements === 0)));
  r = await PF.run(inputs(rect(60, 45), { code: 'DCPR-2034', parkMode: 'Car lifts', carLifts: 0, maxTowers: 1 }));
  const L = r.options[0]; ok('car lifts: 0 reads as 1, the bank is placed and checked', L && L.parking.lifts === 1 && !!L.parking.liftBox && L.checks.some(x => x.label === 'Car lifts can handle the cars'));

  // ---- unit mix, stretch and swaps
  ok('two rows of one type: sizes averaged by share, 0% rows left out', PF.targetFor('3BHK', [{ type: '3BHK', sqft: 1200, pct: 50 }, { type: '3BHK', sqft: 1500, pct: 50 }]) === 1350 && PF.targetFor('3BHK', [{ type: '3BHK', sqft: 1200, pct: 0 }, { type: '3BHK', sqft: 1500, pct: 100 }]) === 1500);
  const ward = LIB.designs.find(d => d.id === 'kh-ward'), sc = PF.slotScales(ward, [{ type: 'Ward room', sqft: 235, pct: 85 }, { type: 'Twin ward room', sqft: 360, pct: 15 }]);
  ok('a unit already at its asked size is not stretched with its neighbours', ward.slots.every((x, i) => x.sqft !== 235 || sc[i] === 1));
  const MIXES = [[{ type: 'Studio', sqft: 300, pct: 50 }, { type: '1BHK', sqft: 450, pct: 50 }], [{ type: '1BHK', sqft: 450, pct: 60 }, { type: '2BHK', sqft: 700, pct: 40 }], [{ type: 'Hotel room', sqft: 300, pct: 60 }, { type: 'Hotel suite', sqft: 517, pct: 40 }]];
  let worst = { uu: 0, uc: 0, out: 0 }, nv = 0;
  for (const mix of MIXES) for (const d0 of LIB.designs) {
    const v = PF.remix(PF.adapt(d0, mix), mix); if (!v.swaps) continue; nv++;
    const TU = PF.towerUnits(v), U = TU.map(u => u.poly), sw = TU.map(u => u.kind === 'swap'), cores = (d0.cores || []).map(cr => PF.coreRect(cr, 0));
    for (let i = 0; i < U.length; i++) { if (!sw[i]) continue; for (let j = 0; j < U.length; j++) if (j !== i) worst.uu = Math.max(worst.uu, over(U[i], U[j])); for (const C of cores) worst.uc = Math.max(worst.uc, over(U[i], C)); for (const p of U[i]) if (!PG.pointIn(p, v.ring) && PG.polySegDist(v.ring, p, p) > 0.35) worst.out++; }
  }
  ok('swapped units stay clear of the other units', worst.uu < 2.5, `${nv} swapped plates, worst overlap ${worst.uu.toFixed(1)} sqm`);
  ok('swapped units stay clear of the cores', worst.uc < 2.5, `worst ${worst.uc.toFixed(1)} sqm`);
  ok('the plate outline holds every swapped unit', worst.out === 0, `${worst.out} corners outside`);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
