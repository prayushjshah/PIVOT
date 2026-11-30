// Run the PIVOT Studio fitting engine from the command line (same code as the app).
//   node tools/fit_cli.js <brief.json> <result.json> [--top N]
// brief.json: { site: [[x,y],...], edges: [{margin, auto, type}] | {default:{...}, road:{index, margin, auto}}, code, fsi, heightCap, ... }
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const APP = path.join(__dirname, '..');
const [briefPath, outPath] = process.argv.slice(2);
const top = process.argv.includes('--top') ? +process.argv[process.argv.indexOf('--top') + 1] : 6;
globalThis.window = globalThis; // the app's scripts attach to `window`; run them in this context (vm sandboxes are ~4x slower)
for (const f of ['data/rules.js', 'data/library.js', 'js/geom.js', 'js/rules-engine.js', 'js/fit.js']) vm.runInThisContext(fs.readFileSync(path.join(APP, f), 'utf8'), { filename: f });
const sb = globalThis;
const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'));
const { PG, PivotFit } = sb;
const P = PG.ccw(brief.site);
let edges = brief.edges;
if (!Array.isArray(edges)) { // {default:{margin,auto,type}, road:{at:'y=0'|index, margin, auto}}
  const d = edges.default || { margin: 6, auto: true, type: 'side' };
  edges = P.map(() => Object.assign({}, d));
  const r = edges.road ? null : null;
  if (brief.edges.road) {
    const R = brief.edges.road; let ri = R.index;
    if (ri === undefined && R.y !== undefined) ri = P.findIndex((a, i) => { const b = P[(i + 1) % P.length]; return Math.abs(a[1] - R.y) < 0.5 && Math.abs(b[1] - R.y) < 0.5; });
    if (ri >= 0) edges[ri] = { margin: R.margin, auto: !!R.auto, type: 'road' }, brief.entryEdge = brief.entryEdge ?? ri;
  }
}
const inp = Object.assign({ osMode: 'pct', osPct: 0, osWhere: 'end-b', osClear: 3, fsiBasis: 'gross', baseHeight: 4.5, f2f: 0, spacingAuto: true, maxTowers: 8, minFloors: 4,
  program: 'Residential', mix: [], preferred: [], cars: 0, basementOffset: 3, maxBasements: 3, parkMode: 'Ramp', carLifts: 2, allowPodium: true, maxOptions: 16 }, brief, { site: P, edges });
PivotFit.run(inp).then(res => {
  const r2 = n => Math.round(n * 100) / 100, pts = R => R.map(p => [r2(p[0]), r2(p[1])]);
  const out = {
    brief: Object.assign({}, brief, { site: undefined }), site: pts(P), area: r2(res.site.area), axisDeg: r2(res.site.axis * 180 / Math.PI), target: r2(res.target), fsiBase: r2(res.fsiBase), fungible: res.fungible, aosArea: r2(res.aosArea), losReq: r2(res.losReq), stall: res.stall, envelope: r2(res.env0.area),
    evaluated: res.evaluated, seconds: r2(res.ms / 1000), edges: edges,
    options: res.options.slice(0, top).map((o, rank) => {
      const pc = PivotFit.parkOf(o);
      const lvB = pc.levels.find(l => l.kind === 'basement'), lvD = pc.levels.find(l => l.kind === 'deck');
      return {
        rank: rank + 1, label: o.set.label, combo: !!o.set.combo, towers: o.n, floors: o.floors, f2f: o.f2f, height: r2(o.height), fsiUsed: r2(o.fsiUsed), util: r2(o.util),
        units: o.units, mix: r2(o.mix.score), strategy: o.strategy.label, rotationDeg: r2(o.ang * 180 / Math.PI), coverage: r2(o.coverage), score: r2(o.score),
        setbackRule: r2(o.rules.setback), spacing: r2(o.spacing), minGap: isFinite(o.ms.minGap) ? r2(o.ms.minGap) : null, margins: o.margins, edgeClear: o.ms.edgeClear.map(r2), gaps: o.ms.gaps.map(g => [g.i, g.j, r2(g.d)]),
        envelope: o.env.rings.map(pts), spaces: o.spaces.filter(s => s.poly).map(s => ({ kind: s.kind, area: r2(PG.absArea(s.poly)), poly: pts(s.poly) })),
        placed: o.placed.map(t => ({ design: (t.d.base || t.d).id, name: t.d.name, typology: t.d.typology, source: t.d.source, sheet: t.d.sheet, origin: t.d.origin, clip: t.d.clip, at: [r2(t.c[0]), r2(t.c[1])], ang: t.ang, ring: pts(t.F), upf: t.d.upf,
          sc: t.d.sc || null, units: t.d.units.map(u => [u.type, u.n, u.sqft, u.drawn || u.sqft]),
          swaps: (t.d.swaps || []).map(w => ({ slot: w.i, k: w.k, type: w.type, sqft: w.sqft, donor: w.donor.id, donorSlot: w.donor.j, sheet: w.donor.sheet, origin: w.donor.origin, parts: w.parts })),
          unitsDrawn: PivotFit.towerUnits(t.d).map(u => ({ type: u.type, sqft: u.sqft, kind: u.kind, ring: pts(PG.place(u.poly, t.ang, t.c)) })), cores: (t.d.cores || []).map(c => pts(PG.place(PivotFit.coreRect(c), t.ang, t.c))) })),
        unitMix: o.unitMix,
        carsRequired: o.carsRequired,
        parking: { chosen: pc.label, configs: o.parking.configs.map(c => ({ label: c.label, provided: c.provided, basements: c.basements, podiums: c.podiums, ground: c.ground, ok: c.ok, marginsOk: c.marginsOk, capOk: c.capOk, liftsOk: c.liftsOk, rulesOk: c.rulesOk, crosses70: c.crosses70, height: r2(c.height), addHeight: c.addHeight, setbackAfter: c.setbackAfter, levels: c.levels.map(l => [l.id, l.n]) })),
          basement: o.parking.basementRings.map(pts), ramp: o.parking.ramp ? pts(o.parking.ramp) : null, cores: o.parking.cores.map(pts), basementArea: r2(o.parking.basementArea),
          stallsB: lvB ? lvB.pack.stalls.slice(0, lvB.n).map(pts) : [], aislesB: lvB ? lvB.pack.aisles.map(pts) : [], stallsDeck: lvD ? lvD.pack.stalls.map(pts) : [], levels: pc.levels.map(l => [l.id, l.label, l.n]) },
        checks: o.checks.map(c => ({ sev: c.sev, label: c.label, why: c.why, node: c.node })),
      };
    }),
  };
  fs.writeFileSync(outPath, JSON.stringify(out));
  if (process.argv.includes('--dxf')) writeDxf(process.argv[process.argv.indexOf('--dxf') + 1], res.options[0], P, edges);
  console.log(`${out.options.length} options from ${res.evaluated} layouts in ${out.seconds} s · site ${out.area} sqm · FSI base ${out.fsiBase} sqm${out.fungible ? ' + ' + Math.round(out.fungible * 100) + '% fungible' : ''} → target ${out.target} sqm · LOS ${Math.round(out.losReq)} / AOS ${Math.round(out.aosArea)} sqm · stall ${out.stall.w} x ${out.stall.d} m · envelope ${out.envelope} sqm`);
  for (const o of out.options) console.log(`#${o.rank} ${o.label} | ${o.unitMix.map(u => `${u.type} ${Math.round(u.share * 100)}% @ ${u.sqft}`).join(' / ')} | ${o.towers} x ${o.floors} fl = ${o.height} m | FSI ${Math.round(o.util * 100)}% | ${o.units} units | mix ${Math.round(o.mix * 100)}% | gap ${o.minGap ?? '-'} / ${o.spacing} m | ${o.parking.chosen}: ${o.parking.configs.find(c => c.label === o.parking.chosen).provided}/${o.carsRequired} cars | fails: ${o.checks.filter(c => c.sev === 'bad').map(c => c.label).join(', ') || 'none'} | notes: ${o.checks.filter(c => c.sev === 'warn').map(c => c.label).join(', ') || 'none'}`);
}).catch(e => { console.error(e); process.exit(1); });

function readSheet(sid) { // [class, points (sheet coords), closed] for every polyline of an exported sheet
  const s = JSON.parse(fs.readFileSync(path.join(APP, 'data', 'sheets', sid + '.js'), 'utf8').replace(/^PIVOT_SHEET\(/, '').replace(/\);\s*$/, ''));
  const D = s.data; const out = []; let k = 0;
  while (k < D.length) { const ci = D[k], fl = D[k + 2], n = D[k + 3]; let x = D[k + 4], y = D[k + 5]; k += 6; const pts = [[x / 100, y / 100]]; for (let m = 1; m < n; m++) { x += D[k]; y += D[k + 1]; k += 2; pts.push([x / 100, y / 100]); } out.push([s.classes[ci], pts, !!(fl & 1)]); }
  return out;
}
// Same R12 layout as the app's "Export masterplan DXF": plot, margins, envelope, open spaces, towers with their drawn linework (units adapted / swapped), basement.
function writeDxf(file, o, P, edges) {
  const { PG } = sb; const L = ['0', 'SECTION', '2', 'ENTITIES'];
  const poly = (layer, R, closed) => { L.push('0', 'POLYLINE', '8', layer, '66', '1', '70', closed ? '1' : '0', '10', '0', '20', '0', '30', '0'); for (const p of R) L.push('0', 'VERTEX', '8', layer, '10', p[0].toFixed(3), '20', p[1].toFixed(3), '30', '0'); L.push('0', 'SEQEND', '8', layer); };
  const text = (layer, s, p, h) => L.push('0', 'TEXT', '8', layer, '10', p[0].toFixed(3), '20', p[1].toFixed(3), '30', '0', '40', String(h || 1.5), '1', s.replace(/[^\x20-\x7e]/g, '-'));
  poly('PIVOT-PLOT', P, true);
  P.forEach((_, i) => { for (const [p, q] of PG.edgeOffsetLine(P, i, o.margins[i])) poly('PIVOT-MARGIN', [p, q], false); });
  for (const r of o.env.rings) poly('PIVOT-ENVELOPE', r, true);
  for (const s of o.spaces) if (s.poly) { poly('PIVOT-' + s.kind, s.poly, true); text('PIVOT-' + s.kind, s.kind + ' ' + Math.round(PG.absArea(s.poly)) + ' sqm', PG.centroid(s.poly), 2); }
  o.placed.forEach((t, i) => {
    poly('PIVOT-TOWER', t.F, true); text('PIVOT-TOWER', `T${i + 1} ${t.d.name} ${o.floors} floors ${o.height.toFixed(1)} m`, t.c, 1.5);
    for (const u of sb.PivotFit.towerUnits(t.d)) { const U = PG.place(u.poly, t.ang, t.c); poly('PIVOT-T' + (i + 1) + '-UNITS', U, true); text('PIVOT-T' + (i + 1) + '-UNITS', `${u.type} ${u.sqft} sqft${u.kind === 'swap' ? ' (swapped in)' : ''}`, PG.centroid(U), 0.8); }
    const skipL = sb.PivotFit.swapSkip(t.d); // the plate's own lines a swapped-in unit replaces
    for (const l of sb.PivotFit.swapLayers(t.d)) { // swapped-in units: the donor's own linework, placed into the slot
      const ds = readSheet(l.sheet); const o2 = l.donor.origin;
      for (const [c, pts, closed] of ds) { if (c === 'furniture' || c === 'hatch' || c === 'text') continue; const q0 = [pts[0][0] - o2[0], pts[0][1] - o2[1]]; if (!PG.pointIn(q0, l.clipLocal) && !PG.pointIn(q0, l.stripLocal)) continue; poly('PIVOT-T' + (i + 1) + '-SWAP-' + c.toUpperCase(), pts.map(p => PG.place([l.local([p[0] - o2[0], p[1] - o2[1]])], t.ang, t.c)[0]), closed); }
    }
    for (const c of t.d.cores || []) poly('PIVOT-CORE', PG.place(sb.PivotFit.coreRect(c), t.ang, t.c), true);
    const s = JSON.parse(fs.readFileSync(path.join(APP, 'data', 'sheets', t.d.sheet + '.js'), 'utf8').replace(/^PIVOT_SHEET\(/, '').replace(/\);\s*$/, ''));
    const D = s.data; let k = 0; const sn = Math.sin(t.ang), cs = Math.cos(t.ang); const W = sb.PivotFit.sheetWarp(t.d) || (p => p); // units stretched to the asked sizes
    const tf = p0 => { const p = W(p0); return [t.c[0] + (p[0] - t.d.origin[0]) * cs - (p[1] - t.d.origin[1]) * sn, t.c[1] + (p[0] - t.d.origin[0]) * sn + (p[1] - t.d.origin[1]) * cs]; };
    while (k < D.length) {
      const ci = D[k], fl = D[k + 2], n = D[k + 3]; let x = D[k + 4], y = D[k + 5]; k += 6; const pts = [[x / 100, y / 100]];
      for (let m = 1; m < n; m++) { x += D[k]; y += D[k + 1]; k += 2; pts.push([x / 100, y / 100]); }
      const c = s.classes[ci]; if (c === 'furniture' || c === 'hatch' || c === 'text') continue;
      const b = PG.bbox(pts); const cl = t.d.clip; if (b[0] < cl[0] || b[2] > cl[2] || b[1] < cl[1] || b[3] > cl[3]) continue;
      if (skipL) { const P = (fl & 1) ? pts.concat([pts[0]]) : pts; let run = []; const flush = () => { if (run.length > 1) poly('PIVOT-T' + (i + 1) + '-' + c.toUpperCase(), run.map(tf), false); run = []; };
        for (let m = 0; m + 1 < P.length; m++) { if (skipL([(P[m][0] + P[m + 1][0]) / 2 - t.d.origin[0], (P[m][1] + P[m + 1][1]) / 2 - t.d.origin[1]])) { flush(); continue; } if (!run.length) run.push(P[m]); run.push(P[m + 1]); } flush(); continue; }
      poly('PIVOT-T' + (i + 1) + '-' + c.toUpperCase(), pts.map(tf), !!(fl & 1));
    }
  });
  for (const r of o.parking.basementRings) poly('PIVOT-BASEMENT', r, true);
  if (o.parking.ramp) poly('PIVOT-RAMP', o.parking.ramp, true);
  L.push('0', 'ENDSEC', '0', 'EOF');
  fs.writeFileSync(file, L.join('\n') + '\n');
  console.log('wrote DXF', file);
}
