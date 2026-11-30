// PIVOT Studio — Fit-to-site mode: inputs, site editing, iterations, linked plan views.
(function (G) {
  'use strict';
  const { App, PG, PivotFit, PivotRules, PivotPlan } = G; const LIB = G.PIVOT_LIB; const $ = s => document.querySelector(s); const { esc, fmt } = App;
  const SQFT = 10.7639;
  const EDGE_TYPES = [['road', 'Road / front'], ['side', 'Side'], ['rear', 'Rear'], ['none', 'No margin']];
  const defaultMix = () => [{ type: '3BHK', sqft: 1200, pct: 70 }, { type: '2.5BHK', sqft: 980, pct: 30 }];
  const PROGRAM_MIX = { // a starting mix for each programme, used when the mix in hand has none of the programme's unit types
    Residential: defaultMix, 'Student housing': () => [{ type: 'Student room', sqft: 230, pct: 100 }], Office: () => [{ type: 'Office', sqft: 3000, pct: 100 }],
    Hospital: () => [{ type: 'Ward room', sqft: 240, pct: 85 }, { type: 'Twin ward room', sqft: 310, pct: 15 }], Hotel: () => [{ type: 'Hotel room', sqft: 300, pct: 85 }, { type: 'Hotel suite', sqft: 517, pct: 15 }],
  };
  const S = {
    site: null, siteName: '', edges: [], selEdge: null,
    code: 'TNCDBR-2019', fsi: 3.0, fsiBasis: 'gross', roadWidening: 0, heightCap: 70, baseHeight: 4.5, f2f: 0, roadWidth: 18, scheme: 'Fresh development', fungible: true, aosAuto: true,
    osMode: 'pct', osPct: 10, osArea: 1750, osWhere: 'end-b', osClear: 3, aosArea: 0, osPoly: null, aosPoly: null, osNatural: true,
    spacingAuto: true, spacing: 12, maxTowers: 6, minFloors: 4, maxFloors: 0,
    program: 'Residential', mix: defaultMix(), preferred: [],
    cars: 0, basementOffset: 3, maxBasements: 3, parkMode: 'Ramp', carLifts: 2, allowPodium: true, entryEdge: 0,
    autoFit: true, view: 'site', tool: 'select', sort: 'score',
    res: null, sel: 0, parkSel: null, parkLevel: 0, towerSel: 0, unitSel: 0, floorsSet: null, running: false, gen: 0, stale: true,
    pending: null, needsSearch: false, lastMixSig: null, mixByProgram: {}, // pending: the iteration to show once the next fit lands (opened project / reload)
  };
  const view = new PivotPlan.PlanView($('#cvFit'));
  // ============================================================ inputs panel
  const SAMPLE_EXTRA = { 'site-silversky': { margin: 13, baseHeight: 13.2 } }; // what the SilverSky drawings dimension: 13 m margins on a 13.2 m podium base
  const NEW_MARGIN = 3; // a new site's typed margin on every edge; Auto raises it to the rule's setback at the tower's height
  function checkSite(poly) { // the polygon as a site can use it (counter-clockwise, no repeated corners), or why it cannot be one
    if (!Array.isArray(poly) || poly.some(p => !Array.isArray(p) || p.length < 2 || p[0] === null || p[1] === null || !isFinite(+p[0]) || !isFinite(+p[1]))) return { error: 'some coordinates are not numbers' };
    const P = PG.dedupe(poly.map(p => [+p[0], +p[1]]), 0.01);
    if (P.length < 3) return { error: 'it needs at least 3 distinct corners' };
    const x = PG.selfCross(P); if (x) return { error: `its outline crosses itself (edges ${x[0] + 1} and ${x[1] + 1})` }; // before the area: a bow-tie's two lobes cancel out
    if (PG.absArea(P) < 10) return { error: 'it has no area (its corners lie on a line)' };
    return { P: PG.ccw(P), reversed: PG.area(P) < 0, dropped: poly.length - P.length };
  }
  const reverseEdges = (E, n) => E.map((_, j) => E[(2 * n - 2 - j) % n]); // edge i ran p[i] -> p[i+1]; with the corners reversed it is edge n-2-i
  // opts: keepEdges (the same site edited: its edge settings stay), ref (a DXF plot's place in its survey), msg (said with the result)
  function loadSite(poly, name, meta, opts) {
    opts = opts || {};
    const c = checkSite(poly); if (c.error) { App.flash(`Site not loaded: ${c.error}. The current site is unchanged.`, 6000); return false; }
    const P = c.P, keep = opts.keepEdges && S.edges.length === P.length;
    S.site = P; S.siteName = name || 'Custom site'; S.osPoly = null; S.aosPoly = null; S.siteRef = opts.ref || null; S.sampleId = meta && meta.sample ? meta.id : null;
    if (keep) { if (c.reversed) { S.edges = reverseEdges(S.edges, P.length); S.entryEdge = (2 * P.length - 2 - S.entryEdge) % P.length; } }
    else {
      const drawn = meta && meta.margin; // a sample's margins as its drawings dimension them; any other new site starts fresh (never the previous site's)
      S.edges = P.map(() => ({ margin: drawn || NEW_MARGIN, auto: !drawn, type: 'side' }));
      let li = 0, ll = 0; P.forEach((a, i) => { const L = PG.dist(a, P[(i + 1) % P.length]); if (L > ll) { ll = L; li = i; } }); // the longest edge defaults to the road
      S.edges[li].type = 'road'; S.entryEdge = li;
    }
    const told = [];
    if (meta && meta.sample) { // a sample brings what its drawings say, and says so
      if (meta.code) S.code = meta.code; told.push(S.code); if (meta.fsi) { S.fsi = meta.fsi; told.push('FSI ' + meta.fsi); }
      if (meta.os_pct !== undefined) { S.osMode = 'pct'; S.osPct = meta.os_pct;
        // drawn without a layout open space, on a plot where the rulebook asks for one: reserve it by rule, so the sample does not fail out of the box
        if (!meta.os_pct && (PivotRules.guide({ code: S.code, height: 30, plot: PG.absArea(P) }).osrPct || 0) > 0) S.osMode = 'rule';
        told.push(S.osMode === 'rule' ? 'open space by rule' : S.osPct + '% open space'); }
      S.baseHeight = meta.baseHeight ?? 4.5; S.baseFromSample = true; told.push('ground / stilt ' + S.baseHeight + ' m');
      told.push(meta.margin ? `margins ${meta.margin} m as drawn (Auto off)` : `margins ${NEW_MARGIN} m + Auto`);
    } else if (S.baseFromSample && !keep) { S.baseHeight = 4.5; S.baseFromSample = false; told.push('ground / stilt back to 4.5 m'); } // a sample's podium base does not follow you to another site
    if (!keep && !(meta && meta.margin) && !(meta && meta.sample)) told.push(`margins ${NEW_MARGIN} m + Auto on every edge`);
    if (S.preferred.length && !keep) told.push(`still trying only the ${S.preferred.length} preferred plate${S.preferred.length > 1 ? 's' : ''}`);
    S.selEdge = null; S.res = null; S.pending = null; S.floorsSet = null; S.parkSel = null; S.unitSel = 0; S._unitFitted = null; S.needsSearch = false;
    save(); renderInputs(); fitView();
    if (S.autoFit) refit(); else { S.stale = true; syncFitButton(); } // with Re-fit automatically off, a new site waits for Fit too
    renderOptions(); hud();
    const notes = [opts.msg, told.length ? `${S.siteName}: ${told.join(' · ')}` : '', c.dropped ? `${c.dropped} repeated corner${c.dropped > 1 ? 's' : ''} dropped` : ''].filter(Boolean);
    if (notes.length) App.flash(notes.join('. '), 7000);
    return true;
  }
  function loadSample(s) { return loadSite(s.poly, s.name, Object.assign({ sample: true }, s, SAMPLE_EXTRA[s.id] || {})); }
  function inputs() { // a copy: a fit runs for seconds, and edits made meanwhile must not leak into it
    return JSON.parse(JSON.stringify({
      site: S.site, code: S.code, edges: S.edges, osMode: S.osMode, osPct: S.osPct, osArea: S.osArea, osWhere: S.osWhere, osClear: S.osClear, osPoly: S.osPoly,
      aosArea: S.aosArea, aosPoly: S.aosPoly, aosWhere: S.osWhere === 'end-b' ? 'end-a' : 'end-b', fsi: S.fsi, fsiBasis: S.fsiBasis, roadWidening: S.roadWidening, osDeduct: true,
      heightCap: S.heightCap, baseHeight: S.baseHeight, f2f: S.f2f, spacingAuto: S.spacingAuto, spacing: S.spacing, maxTowers: S.maxTowers, minFloors: S.minFloors, maxFloors: S.maxFloors,
      program: S.program, mix: S.mix, preferred: S.preferred, cars: S.cars, basementOffset: S.basementOffset, osNatural: S.osNatural, parkMode: S.parkMode, carLifts: S.carLifts,
      allowPodium: S.allowPodium, maxBasements: S.maxBasements, entryEdge: S.entryEdge, maxOptions: 16,
      roadWidth: S.roadWidth, scheme: S.code === 'DCPR-2034' ? S.scheme : undefined, fungible: S.fungible, aosAuto: S.code === 'DCPR-2034' && S.aosAuto,
    }));
  }
  const fld = (label, html, hint) => `<div class="f"><label>${label}</label>${html}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  const num = (k, v, step, extra) => `<input type="number" data-k="${k}" value="${esc(v)}" step="${step || 'any'}" ${extra || ''}>`;
  const sel = (k, v, opts) => `<select data-k="${k}">${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
  const chk = (k, v, label) => `<label style="display:flex;gap:7px;align-items:center;font-size:12.5px;margin:4px 0"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}> ${label}</label>`;
  // permissible FSI area from the engine's own sums (PivotFit.context): DCPR deducts the amenity space, net plots the open space and
  // road widening, and fungible FSI goes on top, exactly as the fit counts them
  function fsiArea(info) {
    const none = { target: 0, base: 0, aos: 0, los: 0, fung: 0, ded: {} };
    if (!info) return none;
    try { const c = PivotFit.context(inputs()); return { target: c.target, base: c.fsiBase, aos: c.ded.aos, los: c.losReq, fung: c.fungible, ded: c.ded, plot: c.site.area }; } catch (e) { return none; }
  }
  function renderInputs() {
    const info = S.site ? PivotFit.siteInfo(S.site) : null; const o = cur();
    const hAt = o ? o.height : Math.min(S.heightCap || 70, 120); // the rules quoted here: at the selected iteration's height, else at the cap
    const gd = PivotRules.guide({ code: S.code, height: hAt, plot: info ? info.area : 0, roadWidth: S.roadWidth, scheme: S.scheme });
    const dc = S.code === 'DCPR-2034'; const fsiA = fsiArea(info);
    const curSample = LIB.sites.find(s => s.id === S.sampleId) || (S.sampleId === undefined ? LIB.sites.find(s => s.name === S.siteName) : null); // older saves name the sample only
    const step = (n, title, sum, body, open) => `<details class="step" ${open ? 'open' : ''} data-step="${n}"><summary><span class="n">${n}</span>${title}<span class="sum">${sum || ''}</span></summary><div class="body">${body}</div></details>`;
    const opens = {}; document.querySelectorAll('#fitInputs details.step').forEach(d => opens[d.dataset.step] = d.open);
    const isOpen = (n, dflt) => opens[n] === undefined ? dflt : opens[n];
    let h = '';
    h += step(1, 'Site', info ? fmt(info.area, 0) + ' sqm' : 'none', `
      ${fld('Start from', `<select id="siteSample"><option value="">${S.site && !curSample ? 'Current: ' + esc(S.siteName) : '— pick a site —'}</option>${LIB.sites.map(s => `<option value="${esc(s.id)}" ${curSample === s ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="rect">Rectangle (enter size)</option></select>`, 'Real plots from your drawings, or draw / import your own.')}
      <div class="row" style="margin-bottom:8px"><button class="btn small" data-act="draw">✎ Draw site</button><button class="btn small" data-act="dxf">Import DXF</button><button class="btn small" data-act="coords">Coordinates</button>${curSample ? '<button class="btn small ghost" data-act="reloadSample" title="Load this sample again, with its own margins, rulebook, FSI and open space">↺ Reload sample</button>' : ''}</div>
      <input type="file" id="dxfIn" accept=".dxf" hidden>
      ${info ? `<div class="small">${esc(S.siteName)}<br><b>${fmt(info.area, 0)} sqm</b> (${fmt(info.area / 4046.86, 2)} ac) · perimeter ${fmt(info.perim, 0)} m · ${info.P.length} edges · long axis ${fmt((info.mr.w), 0)} × ${fmt(info.mr.h, 0)} m</div>` : '<div class="muted small">No site yet.</div>'}`, isOpen(1, true));
    const ruleSet = gd.setback;
    const withM = S.edges.filter(e => e.type !== 'none');
    h += step(2, 'Margins per edge', S.edges.length ? (withM.length ? 'min ' + fmt(Math.min(...withM.map(e => +e.margin)), 1) + ' m' : 'no margins') : '', `
      <div class="hint" style="margin-bottom:6px">Click an edge on the plan (or a row) to select it. <b>Auto</b> raises the margin to the setback the rule graph asks for at the tower's height (${esc(S.code)}: ${fmt(ruleSet, 1)} m side / rear${Math.abs(gd.front - ruleSet) > 0.05 ? ', ' + fmt(gd.front, 1) + ' m on road edges' : ''} at ${fmt(hAt, 1)} m, ${o ? 'the selected iteration' : 'the height cap'}).</div>
      <div class="row" style="margin-bottom:6px"><input type="number" id="allMargin" class="btn" style="text-align:left" placeholder="set all to… m" step="0.5"><button class="btn small" data-act="allMargin">Apply to all</button></div>
      <div style="max-height:260px;overflow:auto"><table class="t"><thead><tr><th>#</th><th>Length</th><th>Type</th><th>Margin m</th><th title="Auto: at least the rule setback for the tower height">Auto</th></tr></thead><tbody>
      ${S.edges.map((e, i) => { const L = info ? info.edges[i].len : 0; return `<tr data-edge="${i}" class="${S.selEdge === i ? 'sel' : ''}"><td>${i + 1}</td><td class="num">${fmt(L, 1)}</td><td><select data-edge-f="type" data-i="${i}">${EDGE_TYPES.map(([v, l]) => `<option value="${v}" ${e.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td><input type="number" step="0.5" data-edge-f="margin" data-i="${i}" value="${esc(e.margin)}"></td><td style="text-align:center"><input type="checkbox" data-edge-f="auto" data-i="${i}" ${e.auto ? 'checked' : ''}></td></tr>`; }).join('')}
      </tbody></table></div>`, isOpen(2, false));
    h += step(3, 'Open space', (S.osMode === 'rule' ? 'by rule' : S.osMode === 'pct' ? S.osPct + '% OS' : fmt(S.osArea) + ' sqm') + (fsiA.aos ? ' + AOS' : ''), `
      <div class="row">${fld('Open space required', sel('osMode', S.osMode, [['rule', 'by rule'], ['pct', '% of plot'], ['area', 'sqm']]))}${S.osMode === 'rule' ? fld('sqm', `<input type="number" value="${Math.round(fsiA.los)}" disabled>`) : fld(S.osMode === 'pct' ? '%' : 'sqm', num(S.osMode === 'pct' ? 'osPct' : 'osArea', S.osMode === 'pct' ? S.osPct : S.osArea, 1))}</div>
      <div class="hint" style="margin:-4px 0 8px">Rule graph asks ${fmt((gd.osrPct || 0) * 100, 0)}% (${esc(S.code)})${info ? ' = ' + fmt(fsiA.los, 0) + ' sqm' : ''}${dc ? ', on the plot after the amenity space' : ''}.</div>
      ${fld('Place it', sel('osWhere', S.osWhere, [['end-a', 'One end of the long axis'], ['end-b', 'Other end of the long axis'], ['side-a', 'One long side'], ['side-b', 'Other long side']]) + `<div class="row" style="margin-top:5px"><button class="btn small" data-act="drawOS">✎ Draw it instead</button>${S.osPoly ? '<button class="btn small" data-act="clearOS">Use auto placement</button>' : ''}</div>`)}
      ${dc ? chk('aosAuto', S.aosAuto, `Amenity space by rule: <b>${fmt(gd.aosArea, 0)} sqm</b> (deducted from the plot for FSI)`) : ''}
      ${dc && S.aosAuto ? '' : fld('Amenity open space (AOS)', num('aosArea', S.aosArea, 10), 'sqm, placed at the opposite end' + (dc ? '' : '. Mumbai DCPR asks 5% above 4000 sqm, 500 sqm + 10% beyond 10000 sqm.'))}
      ${fld('Keep towers away from open space by', num('osClear', S.osClear, 0.5), 'metres')}
      ${chk('osNatural', S.osNatural, 'No basement under open space (natural ground)')}`, isOpen(3, false));
    h += step(4, 'FSI & height', 'FSI ' + S.fsi + (S.heightCap ? ' · ' + S.heightCap + ' m' : ''), `
      ${fld('Rulebook', sel('code', S.code, PivotRules.codes()), 'Setbacks, spacing, refuge, lifts and parking norms come from the rule graph for this code.')}
      <div class="row">${fld('Total FSI', num('fsi', S.fsi, 0.05))}${fld('FSI on', sel('fsiBasis', S.fsiBasis, [['gross', 'gross plot'], ['net', 'net plot']]))}</div>
      ${S.fsiBasis === 'net' ? fld('Road widening / reservation deducted', num('roadWidening', S.roadWidening, 10), 'sqm; open space is also deducted on net') : ''}
      ${dc ? `<div class="row">${fld('Road width', num('roadWidth', S.roadWidth, 0.5), 'm; sets the front open space')}${fld('Scheme', sel('scheme', S.scheme, ['Fresh development', 'Redevelopment 33(x)']))}</div>${chk('fungible', S.fungible, `Add ${fmt(gd.fungible * 100, 0)}% fungible FSI on top`)}` : ''}
      ${info ? (() => { const less = [fsiA.ded.os ? fmt(fsiA.ded.os, 0) + ' sqm open space' : '', fsiA.ded.road ? fmt(fsiA.ded.road, 0) + ' sqm road widening' : '', fsiA.ded.aos ? fmt(fsiA.ded.aos, 0) + ' sqm amenity' : ''].filter(Boolean);
        return `<div class="card" style="padding:8px">Permissible FSI area <b>${fmt(fsiA.target, 0)} sqm</b>${less.length || fsiA.fung ? `<div class="hint">${fmt(S.fsi, 2)} × ${fmt(fsiA.base, 0)} sqm${less.length ? ' (plot ' + fmt(fsiA.plot, 0) + ' sqm less ' + less.join(', ') + ')' : ''}${fsiA.fung ? ' + ' + fmt(fsiA.fung * 100, 0) + '% fungible' : ''}</div>` : ''}</div>`; })() : ''}
      <div class="row">${fld('Max height (optional)', num('heightCap', S.heightCap || '', 0.5, `placeholder="rule graph: ${fmt(PivotRules.guide({ code: S.code }).heightCap, 0)}" min="0"`), 'm; blank = the rule graph’s cap (reg.height_cap), a placeholder for the site’s limit')}${fld('Ground / stilt + decks', num('baseHeight', S.baseHeight, 0.1), 'm below the 1st typical floor; podiums are added by the parking step')}</div>
      <div class="row">${fld('Floor-to-floor', num('f2f', S.f2f || '', 0.05, 'placeholder="as drawn" min="0"'), 'm (2.4–6); blank = each plate’s own')}${fld('Max towers', num('maxTowers', S.maxTowers, 1, 'min="1"'))}</div>
      <div class="row">${fld('Min floors', num('minFloors', S.minFloors, 1))}${fld('Max floors', num('maxFloors', S.maxFloors || '', 1, 'placeholder="none"'))}</div>
      ${chk('spacingAuto', S.spacingAuto, 'Tower-to-tower distance from the rule graph (by height)')}
      ${S.spacingAuto ? '' : fld('Tower-to-tower distance', num('spacing', S.spacing, 0.5), 'm')}`, isOpen(4, false));
    const typos = [...new Set(LIB.designs.map(d => d.typology || d.family))];
    const typoCards = typos.map(ty => { const ds = LIB.designs.filter(d => (d.typology || d.family) === ty); const all = ds.every(d => S.preferred.includes(d.id));
      return `<div class="small" style="display:flex;align-items:center;gap:6px;margin:6px 0 3px;font-weight:600"><input type="checkbox" data-typo-group="${esc(ty)}" ${all ? 'checked' : ''}>${esc(ty)}<span class="muted" style="font-weight:400">· ${ds.length} plate${ds.length > 1 ? 's' : ''}</span></div>` +
        ds.map(d => `<label class="${S.preferred.includes(d.id) ? 'on' : ''}" title="${esc(d.note || '')}"><input type="checkbox" data-typo="${esc(d.id)}" ${S.preferred.includes(d.id) ? 'checked' : ''}><canvas width="44" height="44" data-ring="${esc(d.id)}" style="width:44px;height:44px;flex:0 0 auto"></canvas><span><b>${esc(d.name)}</b>${S.program !== 'Any' && (d.program || 'Residential') !== S.program ? ` <span class="pill warn" title="ticked, it is tried as it is, outside the ${esc(S.program)} programme">${esc(d.program || 'Residential')}</span>` : ''}<br><span class="muted">${d.upf} units · ${fmt(d.area, 0)} sqm · ${(d.units.map(u => u.n + '×' + u.type).join(', ')).slice(0, 44)}</span><br><span class="muted" style="font-size:10.5px">from ${esc(d.source || d.project)}${d.segmented ? ` · ${d.segmented.ok}/${d.segmented.schedule} units read from the plan` : ''}</span></span></label>`).join(''); }).join('');
    h += step(5, 'Units & typology', S.preferred.length ? S.preferred.length + ' preferred' : S.program, `
      ${fld('Programme', sel('program', S.program, ['Residential', 'Student housing', 'Office', 'Hospital', 'Hotel', 'Any']))}
      <label class="f" style="display:block;margin-bottom:3px;font-size:11.5px;color:var(--ink2)">Unit mix you want</label>
      <table class="t" style="margin-bottom:6px"><thead><tr><th>Type</th><th>Size sqft</th><th>Mix %</th><th></th></tr></thead><tbody>
      ${S.mix.map((m, i) => `<tr><td><select data-mix="type" data-i="${i}">${MIX_TYPES.map(t => `<option value="${esc(t)}" ${t === m.type ? 'selected' : ''}>${esc(t)}${LIB_TYPES.has(PivotFit.normType(t)) ? '' : ' (none drawn)'}</option>`).join('')}</select></td><td><input type="number" data-mix="sqft" data-i="${i}" value="${esc(m.sqft)}" step="5"></td><td><input type="number" data-mix="pct" data-i="${i}" value="${esc(m.pct)}" step="5"></td><td><button class="btn small ghost" data-act="delMix" data-i="${i}">✕</button></td></tr>`).join('')}
      </tbody></table>${mixNotes()}${(() => { const tot = S.mix.reduce((s, m) => s + (+m.pct || 0), 0); return S.mix.length && Math.abs(tot - 100) > 0.5 ? `<div class="hint" style="margin:-2px 0 6px">The shares add up to ${fmt(tot, 0)}%: they are read as proportions${tot > 0 ? ' (' + S.mix.map(m => esc(m.type) + ' ' + fmt((+m.pct || 0) / tot * 100, 0) + '%').join(', ') + ')' : ''}.</div>` : ''; })()}<button class="btn small" data-act="addMix">+ unit type</button>
      <h4>Typologies from the drawings</h4><div class="hint" style="margin-bottom:6px">Tick a typology or single plates (none ticked = try all). Each plate is the drawn plan: its core and corridors stay as drawn, and every unit stretches along its façade (−15% to +20%) to the size you set above for its type, as far as the room it has before it would touch another unit (some units have less). Two plates can be mixed across towers to meet the mix.</div>
      <div class="typo">${typoCards}</div>`, isOpen(5, false));
    h += step(6, 'Parking', (S.cars ? S.cars + ' cars' : 'by rule') + ' · ' + S.parkMode, `
      <div class="row">${fld('Car parks required', num('cars', S.cars || '', 1, 'placeholder="by rule"'), 'blank = units × rule-graph norm')}${fld('Max basements', num('maxBasements', S.maxBasements, 1, 'min="0"'), '0 = no basements')}</div>
      <div class="row">${fld('Basement offset from boundary', num('basementOffset', S.basementOffset, 0.5), 'm')}${fld('Access', sel('parkMode', S.parkMode, ['Ramp', 'Car lifts']))}</div>
      ${S.parkMode === 'Car lifts' ? fld('Car lifts', num('carLifts', S.carLifts, 1, 'min="1" max="12"'), 'each about 50 cars at peak; shafts + waiting bays along the entry edge on every level') : ''}
      ${fld('Ramp / entry from edge', `<select data-k="entryEdge">${S.edges.map((e, i) => `<option value="${i}" ${+S.entryEdge === i ? 'selected' : ''}>Edge ${i + 1}${e.type === 'road' ? ' (road)' : ''}</option>`).join('')}</select>`)}
      ${chk('allowPodium', S.allowPodium, 'Also try podium parking (adds height → setbacks re-checked)')}`, isOpen(6, false));
    h += `<div class="pad" style="position:sticky;bottom:0;background:var(--panel);border-top:1px solid var(--line)"><button class="btn primary" style="width:100%;padding:10px" data-act="fit">${S.running ? 'Fitting…' : S.stale && S.res ? 'Re-fit with these inputs' : 'Fit the drawn towers to this site'}</button>${chk('autoFit', S.autoFit, 'Re-fit automatically when inputs change')}</div>`;
    const ae = document.activeElement; const keep = ae && $('#fitInputs').contains(ae) ? { sel: ['data-k', 'data-mix', 'data-i', 'data-edge-f', 'data-typo', 'data-typo-group'].filter(a => ae.hasAttribute(a)).map(a => `[${a}="${CSS.escape(ae.getAttribute(a))}"]`).join(''), tag: ae.tagName, a: ae.selectionStart, b: ae.selectionEnd } : null;
    $('#fitInputs').innerHTML = h;
    if (keep && keep.sel) { const el = $('#fitInputs').querySelector(keep.tag.toLowerCase() + keep.sel); if (el) { el.focus(); try { if (keep.a != null) el.setSelectionRange(keep.a, keep.b); } catch (e) {} } }
    document.querySelectorAll('#fitInputs canvas[data-ring]').forEach(cv => drawRingThumb(cv, LIB.designs.find(d => d.id === cv.dataset.ring)));
  }
  function drawRingThumb(cv, d) {
    const c = cv.getContext('2d'); const b = PG.bbox(d.ring); const k = 40 / Math.max(b[2] - b[0], b[3] - b[1]);
    c.clearRect(0, 0, 44, 44); c.translate(22, 22); c.scale(k, -k); c.beginPath(); d.ring.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath();
    c.fillStyle = PivotPlan.cssVar('--accent2'); c.fill(); c.lineWidth = 1.2 / k; c.strokeStyle = PivotPlan.cssVar('--ink'); c.stroke(); c.setTransform(1, 0, 0, 1, 0, 0);
  }
  function typeName(k) { // the engine keys unit types as 'HOTELROOM', '2.5BHK'...: show them as the brief / drawings name them
    const m = S.mix.find(x => PivotFit.normType(x.type) === k) || LIB.designs.flatMap(d => d.units).find(u => PivotFit.normType(u.type) === k);
    return m ? m.type : k;
  }
  // switching programme: each programme keeps its own mix and gets it back; a programme met for the first time keeps the rows its
  // plates can deliver, else starts from its own mix; preferred plates of other programmes are dropped
  function fitMixToProgram(prog, prev) {
    const copy = m => JSON.parse(JSON.stringify(m));
    if (prev && prev !== prog) S.mixByProgram[prev] = copy(S.mix);
    if (prog !== 'Any') S.preferred = S.preferred.filter(id => { const d = LIB.designs.find(x => x.id === id); return d && (d.program || 'Residential') === prog; });
    if (S.mixByProgram[prog]) { S.mix = copy(S.mixByProgram[prog]); return; }
    if (!PROGRAM_MIX[prog]) return;
    const types = new Set(LIB.designs.filter(d => (d.program || 'Residential') === prog).flatMap(d => d.units.map(u => PivotFit.normType(u.type))));
    const keep = S.mix.filter(m => types.has(PivotFit.normType(m.type)));
    if (keep.length && keep.length < S.mix.length) App.flash(`${prog}: kept the mix rows its plates have; set aside ${S.mix.filter(m => !keep.includes(m)).map(m => m.type).join(', ')} (they come back when you switch back)`, 6000);
    S.mix = keep.length ? keep : PROGRAM_MIX[prog]();
  }
  const MIX_TYPES = [...new Set(['Studio', '1BHK', '2BHK', '2.5BHK', '3BHK', '3.5BHK', '4BHK', 'Student room', 'Office', 'Ward room', 'Twin ward room', 'Hotel room', 'Hotel suite', ...LIB.designs.flatMap(d => d.units.map(u => u.type))])];
  const LIB_TYPES = new Set(LIB.designs.flatMap(d => (d.slots || []).map(x => PivotFit.normType(x.type)).concat(d.units.map(u => PivotFit.normType(u.type)))));
  function mixNotes() { // two rows of one type, a type no plate has, plates ticked outside the programme
    const by = {}; S.mix.forEach(m => { const k = PivotFit.normType(m.type); (by[k] = by[k] || []).push(m); });
    const notes = Object.values(by).filter(L => L.length > 1).map(L => `${L.length} ${esc(L[0].type)} rows: the stretch aims for their sizes averaged by share, ${fmt(PivotFit.targetFor(L[0].type, S.mix) || 0, 0)} sqft`);
    for (const k in by) if (!LIB_TYPES.has(k) && by[k].some(m => +m.pct > 0)) notes.push(`${esc(by[k][0].type)}: no plate in the library has one, so it cannot be delivered`);
    const off = S.program === 'Any' ? [] : S.preferred.map(id => LIB.designs.find(d => d.id === id)).filter(d => d && (d.program || 'Residential') !== S.program);
    if (off.length) notes.push(`Ticked outside the ${esc(S.program)} programme, tried as drawn: ${off.map(d => esc(d.name)).join(', ')}`);
    return notes.length ? `<div class="hint" style="margin:-2px 0 6px">${notes.join('<br>')}</div>` : '';
  }
  const NOUNS = { Hotel: 'keys', Hospital: 'rooms', 'Student housing': 'rooms', Office: 'tenancies' }; // what a "unit" is in each programme
  const noun = () => NOUNS[S.program] || 'units';
  const beds = o => o.units + o.designs.reduce((a, d) => a + d.units.filter(u => /twin/i.test(u.type)).reduce((b, u) => b + u.n, 0), 0) * o.floors; // a twin ward room has 2 beds
  $('#fitInputs').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'siteSample') { const v = t.value; if (v === 'rect') rectDialog(); else { const s = LIB.sites.find(x => x.id === v); if (s) loadSample(s); } renderInputs(); return; }
    if (t.dataset.k) { const k = t.dataset.k; let v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? (BLANK_OK.includes(k) ? 0 : S[k]) : +t.value) : t.value; if (k === 'entryEdge') v = +v;
      let fix = false; if (t.type === 'number') { const r = inRange(k, v); if (r.note) { App.flash(r.note, 4500); fix = true; } v = r.v; }
      if (OS_SIZE.includes(k) && S.osPoly) { S.osPoly = null; App.flash('Open space placed automatically again: the outline you drew was cleared', 4500); } // a new size for the open space replaces the drawn one
      if (k === 'baseHeight') S.baseFromSample = false;
      const prevK = S[k]; S[k] = v; if (k === 'program') fitMixToProgram(v, prevK);
      if (['osMode', 'fsiBasis', 'spacingAuto', 'parkMode', 'code', 'program', 'scheme', 'aosAuto', 'fungible', 'osPct', 'osArea'].includes(k) || (t.type === 'number' && t.value === '') || fix) renderInputs();
      const live = !NEEDS_SEARCH.includes(k) && k !== 'autoFit'; if (NEEDS_SEARCH.includes(k)) S.needsSearch = true; changed({ live }); return; }
    if (t.dataset.edgeF) { const i = +t.dataset.i, f = t.dataset.edgeF; let v = f === 'auto' ? t.checked : f === 'margin' ? (t.value === '' ? S.edges[i].margin : +t.value) : t.value;
      if (f === 'margin') { const r = inRange('margin', v); if (r.note) App.flash(r.note, 4500); v = r.v; }
      S.edges[i][f] = v; if (t.value === '' || f !== 'auto') renderInputs(); changed({ live: true }); view.draw(); return; }
    if (t.dataset.mix) { const i = +t.dataset.i, f = t.dataset.mix; let v = f === 'type' ? t.value : t.value === '' ? S.mix[i][f] : +t.value;
      if (f !== 'type') { const r = inRange('mix_' + f, v); if (r.note) App.flash(r.note, 4500); v = r.v; }
      S.mix[i][f] = v; renderInputs(); changed({ live: true }); return; }
    if (t.dataset.typoGroup) { const ids = LIB.designs.filter(d => (d.typology || d.family) === t.dataset.typoGroup).map(d => d.id); S.preferred = t.checked ? [...new Set([...S.preferred, ...ids])] : S.preferred.filter(x => !ids.includes(x)); S.needsSearch = true; renderInputs(); changed({ now: true }); return; }
    if (t.dataset.typo) { const id = t.dataset.typo; S.preferred = t.checked ? [...new Set([...S.preferred, id])] : S.preferred.filter(x => x !== id); S.needsSearch = true; renderInputs(); changed({ now: true }); return; }
    if (t.id === 'dxfIn') { importDxf(t.files[0]); t.value = ''; }
  });
  const BLANK_OK = ['heightCap', 'f2f', 'maxFloors', 'cars']; // fields where blank means none / as drawn / by rule; any other blank keeps its value
  const NEEDS_SEARCH = ['program', 'maxTowers']; // inputs the towers on screen cannot follow: only a new search can answer them
  const OS_SIZE = ['osMode', 'osPct', 'osArea']; // the open space's size: changing it hands the open space back to the automatic placement
  // what each number can be; 0 still means none / as drawn / by rule where the field says so. null = up to the plot area
  const RANGES = { fsi: [0.1, 30, 'Total FSI'], roadWidening: [0, null, 'Road widening'], heightCap: [3, 1000, 'Max height'], baseHeight: [0, 60, 'Ground / stilt height'], f2f: [2.4, 6, 'Floor-to-floor'],
    roadWidth: [0, 200, 'Road width'], osPct: [0, 100, 'Open space %'], osArea: [0, null, 'Open space'], osClear: [0, 50, 'Distance from open space'], aosArea: [0, null, 'Amenity open space'],
    spacing: [0, 100, 'Tower-to-tower distance'], maxTowers: [1, 20, 'Max towers'], minFloors: [1, 150, 'Min floors'], maxFloors: [1, 150, 'Max floors'], cars: [1, 100000, 'Car parks'],
    basementOffset: [0, 30, 'Basement offset'], maxBasements: [0, 8, 'Max basements'], carLifts: [1, 12, 'Car lifts'], margin: [0, 200, 'A margin'], mix_sqft: [100, 20000, 'A unit size'], mix_pct: [0, 100, 'A mix share'] };
  const ZERO_OK = ['heightCap', 'f2f', 'maxFloors', 'cars'], INTS = ['maxTowers', 'minFloors', 'maxFloors', 'cars', 'maxBasements', 'carLifts'];
  function inRange(k, v) { // the value an input can take, clamped, with a note when it had to be
    const R = RANGES[k]; if (!R || typeof v !== 'number' || !isFinite(v)) return { v };
    if (v === 0 && ZERO_OK.includes(k)) return { v };
    const lo = R[0], hi = R[1] === null ? (S.site ? Math.round(PG.absArea(S.site)) : Infinity) : R[1]; if (INTS.includes(k)) v = Math.round(v);
    const w = Math.max(lo, Math.min(hi, v)); return { v: w, note: w !== v ? `${R[2]} must be between ${fmt(lo)} and ${fmt(hi)}${ZERO_OK.includes(k) ? ' (or blank)' : ''}: set to ${fmt(w)}` : '' };
  }
  $('#fitInputs').addEventListener('input', e => { // every keystroke in a number field: the plan follows at once (within each field's range), the full search after you pause
    const t = e.target; if (t.type !== 'number' || t.value === '' || isNaN(+t.value)) return;
    if (t.dataset.mix) { S.mix[+t.dataset.i][t.dataset.mix] = inRange('mix_' + t.dataset.mix, +t.value).v; changed({ live: !(t.dataset.mix === 'sqft' && +t.value < 150) }); return; } // a size under 150 sqft is still being typed
    if (t.dataset.edgeF === 'margin') { S.edges[+t.dataset.i].margin = inRange('margin', +t.value).v; changed({ live: true }); view.draw(); return; }
    if (t.dataset.k && t.dataset.k in S && typeof S[t.dataset.k] === 'number') { const k = t.dataset.k; if (OS_SIZE.includes(k) && S.osPoly) return; // a drawn open space: wait for the change event
      S[k] = inRange(k, +t.value).v; if (k === 'baseHeight') S.baseFromSample = false; if (NEEDS_SEARCH.includes(k)) S.needsSearch = true; changed({ live: !NEEDS_SEARCH.includes(k) }); }
  });
  $('#fitInputs').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); const row = e.target.closest('tr[data-edge]');
    if (row && !e.target.closest('input,select')) { S.selEdge = +row.dataset.edge; renderInputs(); view.draw(); return; }
    if (!b) return; const a = b.dataset.act;
    if (a === 'fit') refit(true);
    else if (a === 'draw') setTool('draw');
    else if (a === 'drawOS') setTool('os');
    else if (a === 'clearOS') { S.osPoly = null; changed(); renderInputs(); }
    else if (a === 'dxf') $('#dxfIn').click();
    else if (a === 'coords') coordsDialog();
    else if (a === 'reloadSample') { const s = LIB.sites.find(x => x.id === S.sampleId); if (s) loadSample(s); }
    else if (a === 'allMargin') { const raw = $('#allMargin').value.trim(), v = +raw; if (raw === '' || !isFinite(v)) { App.flash('Type a margin in metres first'); return; }
      const r = inRange('margin', v); if (r.note) App.flash(r.note, 4500); S.edges.forEach(e => { if (e.type !== 'none') e.margin = r.v; }); renderInputs(); changed({ live: true }); view.draw(); }
    else if (a === 'addMix') { S.mix.push({ type: '2BHK', sqft: 750, pct: 10 }); renderInputs(); changed({ live: true }); }
    else if (a === 'delMix') { S.mix.splice(+b.dataset.i, 1); renderInputs(); changed({ live: true }); }
  });
  function rectDialog() { // a rectangular plot: Cancel or an unreadable size changes nothing
    const ask = (q, d) => { const a = prompt(q, d); if (a === null) return null; const x = +String(a).trim().replace(',', '.'); return isFinite(x) && x > 0 ? x : NaN; };
    const w = ask('Plot width (m)', '80'); if (w === null) return;
    if (!(w > 0)) return App.flash('The width must be a positive number of metres: nothing changed', 5000);
    const hh = ask('Plot depth (m)', '120'); if (hh === null) return;
    if (!(hh > 0)) return App.flash('The depth must be a positive number of metres: nothing changed', 5000);
    loadSite([[0, 0], [w, 0], [w, hh], [0, hh]], `Rectangle ${fmt(w)} × ${fmt(hh)} m`);
  }
  function changed(o) {
    o = o || {}; S.stale = true; save();
    if (o.live) liveEdit();
    if (S.autoFit) { clearTimeout(changed._t); changed._t = setTimeout(() => refit(), o.now ? 0 : 900); } else { syncFitButton(); if (!o.live) renderOptions(); }
  }
  // the option on screen, redone for the inputs as they are now: same towers and positions, plates re-adapted / re-swapped, then the
  // same floors, parking and checks as a full fit (PivotFit.relayout), keeping the floors and parking you set on it
  function liveEdit() {
    if (liveEdit._q) return; liveEdit._q = setTimeout(() => { // one relayout per burst of keystrokes
      liveEdit._q = 0; if (!cur() || !S.site) return;
      try { relayoutCur(); preloadSheets(); renderOptions(); view.draw(); hud(); }
      catch (e) { console.error(e); }
    }, 0);
  }
  function relayoutCur() { S.res.options[S.sel] = PivotFit.relayout(cur(), inputs(), { floors: S.floorsSet, parkSel: S.parkSel }); }
  function applyChoice() { if (!cur()) return; relayoutCur(); save(); renderOptions(); view.draw(); hud(); } // your floors / parking on the selected iteration
  const inputSig = () => JSON.stringify(inputs());
  function syncFitButton() { const b = $('#fitInputs [data-act="fit"]'); if (b) b.textContent = S.running ? 'Fitting…' : S.stale && S.res ? 'Re-fit with these inputs' : 'Fit the drawn towers to this site'; }
  // ============================================================ site import
  function parseCoords(txt) { // rows of "x, y" (or "x y", "x;y" rows, "12,5 34,7" with decimal commas, one flat list x1 y1 x2 y2 ...); a third number (z) is ignored
    let rows = txt.split(/[;\n\r]+/).map(s => s.trim()).filter(Boolean);
    const toks = r => { const w = r.split(/\s+/); // "12,5 30" (2-3 numbers between spaces, commas inside them): decimal commas
      return (w.length >= 2 && w.length <= 3 && w.every(s => /^[-+]?\d+(,\d+)?$/.test(s)) && w.some(s => s.includes(',')) ? w.map(s => s.replace(',', '.')) : r.split(/[\s,]+/)).filter(Boolean); };
    const num = s => /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? +s : NaN;
    if (rows.length === 1) { const t = toks(rows[0]); if (t.length >= 6 && t.length % 2 === 0) rows = Array.from({ length: t.length / 2 }, (_, i) => t[2 * i] + ' ' + t[2 * i + 1]); }
    const pts = [], bad = []; let z = 0;
    rows.forEach((r, i) => { const t = toks(r).map(num); if (t.length < 2 || t.length > 3 || t.some(v => !isFinite(v))) bad.push(`row ${i + 1} “${r.slice(0, 30)}”`); else { if (t.length === 3) z++; pts.push([t[0], t[1]]); } });
    return { pts, bad, z };
  }
  function coordsDialog() {
    const now = (S.site || []).map(p => p[0].toFixed(2) + ', ' + p[1].toFixed(2)).join('; ');
    const txt = prompt('Site vertices in metres, one "x, y" per row (rows separated by ; or new lines)', now);
    if (txt === null || !txt.trim()) return;
    const r = parseCoords(txt);
    if (r.bad.length) return App.flash(`Could not read ${r.bad.slice(0, 3).join(', ')}${r.bad.length > 3 ? ` and ${r.bad.length - 3} more` : ''}: nothing changed. Give one "x, y" pair per row.`, 7000);
    if (r.pts.length < 3) return App.flash('Need at least 3 vertices: nothing changed', 4000);
    const P = PG.ccw(r.pts), same = S.site && P.length === S.site.length && P.every((p, i) => PG.dist(p, S.site[i]) < 0.005);
    if (same) return App.flash('Same coordinates: nothing changed', 3000);
    // the same corners in the same order, moved: an edit of this site, so its edge types, margins and Auto stay
    const edit = S.site && r.pts.length === S.site.length && PG.area(r.pts) > 0;
    loadSite(r.pts, edit ? S.siteName : 'Custom site', null, { keepEdges: edit, ref: edit ? S.siteRef : null, msg: r.z ? `${r.z} third value${r.z > 1 ? 's' : ''} (z) ignored` : '' });
  }
  const DXF_UNITS = { 1: ['inches', 0.0254], 2: ['feet', 0.3048], 4: ['millimetres', 0.001], 5: ['centimetres', 0.01], 6: ['metres', 1], 7: ['kilometres', 1000], 10: ['yards', 0.9144], 14: ['decimetres', 0.1] };
  async function importDxf(f) {
    if (!f) return; const txt = await f.text(); const L = txt.split(/\r?\n/); const polys = [], skipped = {};
    // group codes: LWPOLYLINE carries its vertices as 10/20 pairs (42 = bulge of the segment that starts there); POLYLINE is followed by
    // VERTEX entities until SEQEND; 70 bit 1 = closed; 230 = extrusion z (-1: drawn in a flipped UCS); the HEADER's $INSUNITS = drawing units
    let sec = null, hv = null, insunits = 0, ent = null, pl = null, x = null;
    const finish = () => { if (pl && pl.pts.length > 2) polys.push(pl); pl = null; };
    for (let i = 0; i + 1 < L.length; i += 2) {
      const code = L[i].trim(), val = L[i + 1].trim();
      if (code === '0' && val === 'SECTION') { sec = null; continue; }
      if (code === '2' && sec === null) { sec = val; continue; }
      if (code === '0' && val === 'ENDSEC') { if (sec === 'ENTITIES') finish(); sec = '-'; continue; }
      if (sec === 'HEADER') { if (code === '9') hv = val; else if (hv === '$INSUNITS' && code === '70') insunits = +val; continue; }
      if (sec !== 'ENTITIES') continue;
      if (code === '0') {
        x = null;
        if (val === 'LWPOLYLINE' || val === 'POLYLINE') { finish(); ent = val === 'LWPOLYLINE' ? 'LW' : 'PL'; pl = { pts: [], bulge: [], closed: false, nz: 1 }; }
        else if (val === 'VERTEX' && pl && ent !== 'LW') ent = 'VX';
        else if (val === 'SEQEND') { finish(); ent = null; }
        else { if (ent === 'LW') finish(); ent = 'other'; skipped[val] = (skipped[val] || 0) + 1; }
        continue;
      }
      if (!pl) continue;
      if (code === '70' && (ent === 'LW' || ent === 'PL')) pl.closed = (+val & 1) === 1;
      if (code === '230' && (ent === 'LW' || ent === 'PL')) pl.nz = +val;
      if ((ent === 'LW' || ent === 'VX') && code === '10') x = +val;
      if ((ent === 'LW' || ent === 'VX') && code === '20' && x !== null) { pl.pts.push([x, +val]); pl.bulge.push(0); x = null; }
      if ((ent === 'LW' || ent === 'VX') && code === '42' && pl.pts.length) pl.bulge[pl.pts.length - 1] = +val || 0;
    }
    finish();
    const tess = p => { // arcs (bulges) as 10° chords; an extrusion of (0,0,-1) mirrors x
      const n = p.pts.length, out = [];
      for (let k = 0; k < n; k++) {
        const a = p.pts[k], b = p.pts[(k + 1) % n], bu = p.bulge[k]; out.push(a); if (!bu || k === n - 1 && !p.closed) continue;
        const th = 4 * Math.atan(bu), c = PG.dist(a, b); if (c < 1e-9) continue;
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nl = [-(b[1] - a[1]) / c, (b[0] - a[0]) / c], dd = (c / 2) / Math.tan(th / 2), ce = [m[0] + nl[0] * dd, m[1] + nl[1] * dd];
        const r = PG.dist(a, ce), a0 = Math.atan2(a[1] - ce[1], a[0] - ce[0]), steps = Math.max(2, Math.ceil(Math.abs(th) / (Math.PI / 18)));
        for (let s = 1; s < steps; s++) { const t = a0 + th * s / steps; out.push([ce[0] + r * Math.cos(t), ce[1] + r * Math.sin(t)]); }
      }
      return p.nz < 0 ? out.map(q => [-q[0], q[1]]) : out;
    };
    const usable = polys.filter(p => p.pts.every(q => isFinite(q[0]) && isFinite(q[1])));
    const shut = p => p.closed || PG.dist(p.pts[0], p.pts[p.pts.length - 1]) <= 1e-6 * (1 + Math.abs(p.pts[0][0]) + Math.abs(p.pts[0][1])); // open, but ending where it starts
    const closed = usable.filter(shut).map(p => tess(Object.assign({}, p, { closed: true }))), open = usable.length - usable.filter(shut).length;
    const what = Object.entries(skipped).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${n} ${k}`).join(', ');
    if (!closed.length) return App.flash(`No closed polyline in ${f.name}${open ? ` (only ${open} open one${open > 1 ? 's' : ''})` : ''}${what ? `; it has ${what}` : ''}. Join the plot boundary into one closed polyline (PEDIT / JOIN; explode blocks) and import again. Nothing changed.`, 9000);
    const best = closed.map(pts => ({ pts, a: PG.absArea(pts) })).sort((a, b) => b.a - a.a)[0];
    // units: $INSUNITS when it gives a plausible plot (50 sqm to 400 ha; the source drawings do not always set it right), else the first of metres, millimetres, feet, cm, inches that does
    const ok = s => { const a = best.a * s * s; return a >= 50 && a <= 4e6; }; let unit = DXF_UNITS[insunits], how;
    if (unit && ok(unit[1])) how = `read as ${unit[0]} ($INSUNITS)`;
    else { const cand = [6, 4, 2, 5, 1].map(k => [k, DXF_UNITS[k]]).find(([, u]) => ok(u[1])); if (!cand) return App.flash(`The largest closed polyline in ${f.name} is no plausible plot in metres, millimetres or feet (${fmt(best.a, 0)} square drawing units): nothing changed`, 7000);
      how = `read as ${cand[1][0]}${unit ? ` ($INSUNITS says ${unit[0]}, which would give ${fmt(best.a * unit[1] * unit[1], 0)} sqm)` : ' (the file sets no units)'}`; insunits = cand[0]; unit = cand[1]; }
    const sc = unit[1]; let pts = best.pts.map(p => [p[0] * sc, p[1] * sc]); const b = PG.bbox(pts); pts = pts.map(p => [p[0] - b[0], p[1] - b[1]]); // plot moved to (0, 0); the export puts it back
    loadSite(pts, f.name.replace(/\.dxf$/i, ''), null, { ref: { origin: [b[0], b[1]], scale: sc, units: unit[0], insunits: +insunits, file: f.name },
      msg: `Imported the largest closed polyline from ${f.name}: ${fmt(PG.absArea(pts), 0)} sqm, ${how}${open ? `; ${open} open polyline${open > 1 ? 's' : ''} ignored` : ''}${usable.some(p => p.bulge.some(Boolean)) ? '; arcs followed as 10° chords' : ''}` });
  }
  // ============================================================ fit
  async function refit(force) {
    if (!S.site) return;
    const gen = ++S.gen; S.running = true; S.needsSearch = false; syncFitButton(); $('#fitBusy').style.display = 'grid'; $('#fitBusy').textContent = 'Fitting the drawn towers…';
    const sig = inputSig(); let res;
    // a newer fit (or a site change) supersedes this one: it stops at its next pause instead of running on in the background
    try { res = await PivotFit.run(inputs(), (m, f) => { if (gen === S.gen) $('#fitBusy').textContent = m + '…'; }, () => gen !== S.gen); }
    catch (e) { if (e && e.cancelled) return; console.error(e); App.flash('Fit failed: ' + e.message, 5000); }
    if (gen !== S.gen) return;
    S.running = false; S.stale = inputSig() !== sig; $('#fitBusy').style.display = 'none'; // an edit made while it ran leaves the result stale
    if (res) {
      const restoring = !!S.pending, want = S.pending || (cur() ? chosenOf(cur()) : null); S.pending = null; // what is on screen now (a pick made while the fit ran counts)
      let keepAt = want ? findSame(res.options, want) : -1; // stay on the layout you were looking at ...
      const mixSig = JSON.stringify([S.mix, S.preferred, S.program]);
      if (!restoring && keepAt > 0 && S.lastMixSig !== null && S.lastMixSig !== mixSig && res.options[0].mix.score - res.options[keepAt].mix.score >= 0.08) { App.flash('Switched to #1: it meets the new unit mix better (' + Math.round(res.options[0].mix.score * 100) + '% vs ' + Math.round(res.options[keepAt].mix.score * 100) + '%)', 4000); keepAt = 0; } // ... unless the mix you just changed is clearly better met elsewhere
      if (restoring && keepAt < 0 && want) App.flash('The saved iteration is not among the results for these inputs: showing #1', 5000);
      S.lastMixSig = mixSig; S.res = res; S.sel = Math.max(0, keepAt);
      const o = cur(); S.floorsSet = null; S.parkSel = null;
      if (o && keepAt >= 0 && want) { // your floors and parking choice come back with the layout
        // null = the fit's own choice; files saved before these fields existed carry only the floors and the parking label
        S.floorsSet = 'userFloors' in want ? want.userFloors : restoring && want.floors && want.floors !== o.floors ? want.floors : null;
        const pi = 'parkSel' in want ? (want.parkSel ?? -1) : restoring && want.parking ? o.parking.configs.findIndex(c => c.label === want.parking) : -1; S.parkSel = pi >= 0 && pi !== o.parkSel ? pi : null;
        if (S.floorsSet != null || S.parkSel != null) relayoutCur();
      }
      S.parkLevel = 0; S.towerSel = Math.min(S.towerSel, (cur() ? cur().placed.length : 1) - 1); if (keepAt < 0) { S.unitSel = 0; S._unitFitted = null; } preloadSheets(); save(); }
    if ($('#fitInputs').contains(document.activeElement)) syncFitButton(); else renderInputs();
    renderOptions(); view.draw(); hud();
  }
  // an iteration as saved / on screen: its layout recipe, its towers, and the floors and parking you set on it
  function chosenOf(o) { return { key: PivotFit.layoutKey(o), design: o.set.label, towers: o.placed.map(t => ({ design: (t.d.base || t.d).id, at: t.c, rotationDeg: t.ang * 180 / Math.PI })), floors: o.floors, height: o.height, parking: (PivotFit.parkOf(o) || {}).label, userFloors: S.floorsSet, parkSel: S.parkSel }; }
  function findSame(L, w) { // the same layout recipe, else the same plates at (nearly) the same spots
    if (w.key) { const i = L.findIndex(o => PivotFit.layoutKey(o) === w.key); if (i >= 0) return i; }
    if (!Array.isArray(w.towers) || !w.towers.length) return -1;
    const base = id => String(id).split(/[~|]/)[0]; let best = -1, bd = Infinity;
    L.forEach((o, i) => {
      if (o.placed.length !== w.towers.length) return;
      let d = 0; for (const t of w.towers) { const m = o.placed.filter(p => (p.d.base || p.d).id === base(t.design)).map(p => PG.dist(p.c, t.at || [0, 0])); if (!m.length) return; d += Math.min(...m); }
      d /= w.towers.length; if (d < bd) { bd = d; best = i; }
    });
    return bd < 6 ? best : -1;
  }
  function preloadSheets() { const opt = cur(); if (!opt) return; const ids = [...new Set(opt.designs.flatMap(d => [d.sheet, ...(d.swaps || []).map(w => w.donor.sheet)]))]; PivotPlan.pinSheets(ids); ids.forEach(id => PivotPlan.loadSheet(id).then(() => view.draw()).catch(() => {})); }
  function cur() { return S.res && S.res.options[S.sel]; }
  // ============================================================ options panel
  function sorted() {
    if (!S.res) return [];
    const L = S.res.options.map((o, i) => ({ o, i }));
    const key = { score: o => -o.score, fsi: o => -o.util, units: o => -o.units, height: o => o.height, basements: o => (PivotFit.parkOf(o) ? PivotFit.parkOf(o).basements : 9), mix: o => -o.mix.score }[S.sort] || (o => -o.score);
    return L.sort((a, b) => key(a.o.orig || a.o) - key(b.o.orig || b.o)); // ranked as the search found them: your edits on one iteration do not move it in the list
  }
  const hasMix = () => S.mix.some(m => +m.pct > 0);
  function nothingWhy(R) { // what actually stopped every layout
    const w = R.why || {}; const pref = S.preferred.length ? `, trying only the ${S.preferred.length} preferred plate${S.preferred.length > 1 ? 's' : ''} ticked under Units &amp; typology` : '';
    if (R.minFloors > R.maxFloors) return `Min floors (${R.minFloors}) is above Max floors (${R.maxFloors}): no tower can meet both. Lower Min floors or raise Max floors.`;
    if (w.floors && !w.place) return `At this FSI${S.heightCap ? ' and height cap' : ''} a tower gets at most ${fmt(w.maxFloorsSeen, 0)} floor${w.maxFloorsSeen === 1 ? '' : 's'}, fewer than Min floors (${R.minFloors})${pref}. Raise the FSI${S.heightCap ? ' or the height cap' : ''}, or lower Min floors.`;
    const env = `the buildable envelope (${fmt(R.env0.area, 0)} sqm with the margins at ${fmt(R.env0h, 0)} m, Auto raised to the rule, less the open space)`;
    if (w.envMax < w.smallest) return `${env[0].toUpperCase() + env.slice(1)} is smaller than the smallest plate tried (${fmt(w.smallest, 0)} sqm)${pref}. Try smaller margins or less open space${S.preferred.length ? ', or clear the preferred plates' : ''}.`;
    return `No drawn plate fits inside ${env} with the tower spacing${pref}. Try smaller margins, ${S.preferred.length ? 'clearing the preferred plates' : 'a different typology'}, or fewer towers.`;
  }
  const ruleContext = o => o ? { label: `${S.code} · ${fmt(o.height, 1)} m · ${o.floors} floors · ${fmt(o.site.area, 0)} sqm plot`, q: { code: S.code, height: o.height, floors: o.floors, plot: o.site.area, upf: o.designs[0].upf, carpet: o.avgCarpet, roadWidth: +S.roadWidth || undefined, scheme: S.code === 'DCPR-2034' ? S.scheme : undefined, heightCap: +S.heightCap > 0 ? +S.heightCap : undefined } } : null;
  function renderOptions() {
    const R = S.res; App.ruleContext = null;
    if (!R) { $('#fitOptions').innerHTML = S.running ? `<div class="empty"><div><h3>Fitting…</h3><p>Placing the drawn towers on ${esc(S.siteName || 'the site')}. The iterations appear here when the search ends.</p></div></div>` : `<div class="empty"><div><h3>No iterations yet</h3><p>Pick a site (or draw one), set the margins and FSI, then press <b>Fit</b>. PIVOT places the towers from your drawings exactly as drawn and tries several arrangements.</p></div></div>`; return; }
    if (!R.options.length) { $('#fitOptions').innerHTML = `<div class="pad"><h3>Nothing fits</h3><p class="muted">${nothingWhy(R)}</p></div>`; return; }
    const o = cur(); App.ruleContext = ruleContext(o);
    let h = `<div class="pad" style="padding-bottom:6px"><div style="display:flex;align-items:center;gap:8px"><h3 style="margin:0">${R.options.length} iterations</h3><span class="muted small">${R.evaluated} layouts in ${(R.ms / 1000).toFixed(1)} s</span><div class="sp" style="flex:1"></div>
      <select id="optSort" class="btn small">${[['score', 'Best overall'], ['fsi', 'FSI use'], ['units', 'Most units'], ['height', 'Lowest'], ['basements', 'Fewest basements'], ['mix', 'Unit-mix match']].map(([v, l]) => `<option value="${v}" ${S.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="muted small">Target FSI area ${fmt(R.target, 0)} sqm · envelope of the selected iteration ${fmt(o.env.area, 0)} sqm (margins at ${fmt(o.h0, 1)} m)</div>
      ${S.needsSearch ? `<div class="small" style="margin-top:6px;padding:6px 8px;border-radius:6px;background:color-mix(in srgb,var(--warn) 16%,transparent)">The programme, typology ticks or Max towers changed: these iterations are from the previous search. ${S.autoFit ? 'Re-fitting…' : 'Press <b>Re-fit</b> to search again.'}</div>` : ''}</div><div class="pad opts" style="padding-top:0">`;
    for (const { o: x, i } of sorted()) {
      const bad = x.checks.filter(c => c.sev === 'bad').length, warn = x.checks.filter(c => c.sev === 'warn').length, pc = PivotFit.parkOf(x);
      h += `<div class="opt ${i === S.sel ? 'sel' : ''}" data-opt="${i}"><canvas width="152" height="152" data-thumb="${i}"></canvas><div><div class="t1">${esc(x.set.label)}</div>
        <div class="t2">${x.n} tower${x.n > 1 ? 's' : ''} × ${x.floors} floors · ${fmt(x.height, 1)} m · ${x.units} ${noun()}</div>
        <div class="t2">FSI ${fmt(x.util * 100, 0)}% · mix ${hasMix() ? fmt(x.mix.score * 100, 0) + '%' : '—'} · ${esc(x.strategy.label.toLowerCase())}</div>
        <div style="margin-top:3px">${bad ? `<span class="pill bad">${bad} fail</span>` : '<span class="pill ok">rules ok</span>'}${warn ? `<span class="pill warn">${warn} note</span>` : ''}<span class="pill">${pc ? pc.basements + 'B' + (pc.podiums ? '+' + pc.podiums + 'P' : '') + (pc.ground ? '+stilt' : '') : '—'}</span></div></div></div>`;
      if (i === S.sel) h += detail(x);
    }
    h += '</div>';
    $('#fitOptions').innerHTML = h;
    document.querySelectorAll('#fitOptions canvas[data-thumb]').forEach(cv => drawThumb(cv, R.options[+cv.dataset.thumb]));
    const sc = $('#fitOptions .opt.sel'); if (sc && sc.scrollIntoView) sc.scrollIntoView({ block: 'nearest' }); // a live edit can re-rank it: keep it in view
  }
  function bar(v, col) { return `<div class="bar"><i style="width:${Math.max(0, Math.min(100, v * 100))}%;${col ? 'background:' + col : ''}"></i></div>`; }
  const floorLimits = () => ({ lo: Math.max(1, +S.minFloors || 2), hi: +S.maxFloors > 0 ? +S.maxFloors : Infinity }); // Floors − / + stay within Min / Max floors
  function detail(o) { // one option, as computed: the card, the KPIs, the checks and the parking all read it
    const pc = PivotFit.parkOf(o); const FL = floorLimits();
    const mixD = PivotFit.mixOf(o.designs).m; const tot = S.mix.reduce((s, m) => s + (+m.pct || 0), 0) || 1;
    const rows = [...new Set([...S.mix.map(m => m.type.toUpperCase().replace(/\s+/g, '')), ...Object.keys(mixD)])];
    const col = c => c.sev === 'ok' ? 'var(--ok)' : c.sev === 'bad' ? 'var(--bad)' : c.sev === 'warn' ? 'var(--warn)' : 'var(--ink3)';
    return `<div class="card" style="margin-top:-2px">
      <div class="kpis"><div class="kpi"><b>${o.n} × ${o.floors}</b><span>towers × floors</span></div><div class="kpi"><b>${fmt(o.height, 1)} m</b><span>height${pc && pc.addHeight ? ' incl. podium' : ''}</span></div><div class="kpi"><b>${fmt(o.units, 0)}</b><span>${noun()}${S.program === 'Hospital' ? ' · ' + fmt(beds(o), 0) + ' beds' : ''}</span></div>
      <div class="kpi"><b>${fmt(o.util * 100, 0)}%</b><span>FSI used</span>${bar(o.util)}</div><div class="kpi"><b>${fmt(o.coverage * 100, 0)}%</b><span>coverage</span></div><div class="kpi"><b>${pc ? pc.provided : '—'}</b><span>cars / ${o.carsRequired}</span></div></div>
      <div class="row" style="align-items:center;margin-bottom:6px"><span class="small">Floors</span><button class="btn small" data-act="floors" data-d="-1" ${o.floors <= FL.lo ? `disabled title="Min floors is ${FL.lo}"` : ''}>−</button><b style="flex:none;min-width:2.4ch;text-align:center">${o.floors}</b><button class="btn small" data-act="floors" data-d="1" ${o.floors >= FL.hi ? `disabled title="Max floors is ${FL.hi}"` : ''}>+</button>${o.userFloors ? '<button class="btn small ghost" data-act="floorsAuto" title="back to the floors the fit found">auto</button>' : ''}<span class="muted small" style="flex:3">${o.userFloors ? `set by you (the fit found ${o.fitFloors}); every figure and check below is for ${o.floors}` : 're-checks everything below on this layout'}</span></div>
      <h4>Unit mix: wanted vs delivered</h4>
      <div class="small muted" style="margin:-2px 0 4px">${o.unitMix.map(u => `${fmt(u.n, 0)} × ${esc(typeName(u.type))} @ ${fmt(u.sqft, 0)} sqft`).join(' · ')}${hasMix() ? '' : ' · no mix asked for'}</div>
      ${rows.map(k => { const want = S.mix.filter(m => m.type.toUpperCase().replace(/\s+/g, '') === k).reduce((s, m) => s + (+m.pct || 0), 0) / tot; const got = mixD[k] ? mixD[k].share : 0; const ws = Math.round(PivotFit.targetFor(k, S.mix) || 0); return `<div class="small" style="display:grid;grid-template-columns:96px 1fr 1fr;gap:6px;align-items:center"><span>${esc(typeName(k))}</span><span title="wanted">${fmt(want * 100, 0)}%${ws ? ' · ' + ws : ''}${bar(want, 'var(--ink3)')}</span><span title="delivered">${fmt(got * 100, 0)}%${mixD[k] ? ' · ' + fmt(mixD[k].avg, 0) : ''}${bar(got)}</span></div>`; }).join('')}
      <h4>Rule checks</h4><ul class="checks">${o.checks.map(c => `<li><span class="dot" style="background:${col(c)}"></span><div><b>${esc(c.label)}</b> ${c.node ? `<a class="nodelink small" data-node="${esc(c.node)}">rule</a>` : ''}<div class="why">${esc(c.why)}</div></div></li>`).join('')}</ul>
      <h4>Basement &amp; podium configurations</h4>
      ${o.parking.configs.map((c, ci) => `<label style="display:flex;gap:8px;align-items:flex-start;padding:5px 0;border-bottom:1px solid var(--line);cursor:pointer"><input type="radio" name="pc" data-pc="${ci}" ${o.parkSel === ci ? 'checked' : ''}><span class="small"><b>${esc(c.label)}</b> · ${c.provided}/${c.required} cars · ${c.basements} basement${c.basements === 1 ? '' : 's'} (${fmt(c.depth, 1)} m deep)${c.podiums ? ' · +' + fmt(c.addHeight, 1) + ' m height' : ''}${c === o.parking.best ? ' · <span class="muted">best</span>' : ''}<br>${c.ok ? '<span class="pill ok">enough parking</span>' : `<span class="pill bad">short by ${c.required - c.provided}</span>`}${!c.ok && c.needB > c.basements ? `<span class="pill bad">needs ${c.needB} basements (max ${c.maxB})</span>` : ''}${c.capOk === false ? `<span class="pill bad">over ${S.heightCap} m cap</span>` : ''}${c.marginsOk || c.capOk === false ? '' : `<span class="pill bad">setback → ${fmt(c.setbackAfter, 1)} m</span>`}${c.spacingOk === false ? '<span class="pill bad">spacing short at this height</span>' : ''}</span></label>`).join('')}
      <h4>Towers</h4>${o.placed.map((t, ti) => `<div class="small" style="padding:3px 0;cursor:pointer" data-tower="${ti}">T${ti + 1} · ${esc(t.d.name)}${t.d.adapted ? ' · units adapted' : ''} · nearest ${fmt(o.ms.nearest[ti], 1)} m <span class="muted">· from ${esc(t.d.source || t.d.project)}</span></div>`).join('')}
      <div class="row" style="margin-top:8px"><button class="btn small" data-act="exportDxf">Export masterplan DXF</button><button class="btn small" data-act="toRules">Open rules</button></div></div>`;
  }
  $('#fitOptions').addEventListener('click', e => {
    const card = e.target.closest('.opt[data-opt]'); const b = e.target.closest('[data-act]'); const nl = e.target.closest('[data-node]'); const tw = e.target.closest('[data-tower]');
    if (nl) { App.setMode('graph'); App.graph.select(nl.dataset.node); return; }
    if (b) { const a = b.dataset.act;
      if (a === 'floors') { const o = cur(), L = floorLimits(); const f = Math.max(L.lo, Math.min(L.hi, o.floors + +b.dataset.d)); if (f !== o.floors) { S.floorsSet = f; applyChoice(); } }
      else if (a === 'floorsAuto') { S.floorsSet = null; applyChoice(); }
      else if (a === 'exportDxf') exportDxf(); else if (a === 'toRules') App.setMode('graph'); return; }
    if (tw) { S.towerSel = +tw.dataset.tower; setView('tower'); return; }
    if (card && !e.target.closest('input')) { const i = +card.dataset.opt; if (i !== S.sel) { // each iteration keeps the floors and parking you set on it
      S.sel = i; const o = cur(); S.floorsSet = o.userFloors ?? null; S.parkSel = o.userPark ?? null; S.towerSel = 0; S.unitSel = 0; S._unitFitted = null; S.parkLevel = 0;
      preloadSheets(); save(); renderOptions(); if (!$('#fitInputs').contains(document.activeElement)) renderInputs(); S.view === 'site' || S.view === 'park' ? view.draw() : fitView(); hud(); } }
  });
  $('#fitOptions').addEventListener('change', e => {
    if (e.target.id === 'optSort') { S.sort = e.target.value; renderOptions(); }
    if (e.target.dataset.pc !== undefined) { S.parkSel = +e.target.dataset.pc; S.parkLevel = 0; applyChoice(); }
  });
  function drawThumb(cv, o) {
    const c = cv.getContext('2d'); const P = o.site.P; const b = PG.bbox(P); const k = 140 / Math.max(b[2] - b[0], b[3] - b[1]);
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 152, 152);
    c.translate(76 - (b[0] + b[2]) / 2 * k, 76 + (b[1] + b[3]) / 2 * k); c.scale(k, -k);
    const path = R => { c.beginPath(); R.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
    path(P); c.fillStyle = PivotPlan.cssVar('--panel'); c.fill(); c.lineWidth = 1.5 / k; c.strokeStyle = PivotPlan.cssVar('--s-plot'); c.stroke();
    for (const s of o.spaces) if (s.poly) { path(s.poly); c.fillStyle = PivotPlan.cssVar(s.kind === 'OS' ? '--s-os' : '--s-aos'); c.globalAlpha = 0.35; c.fill(); c.globalAlpha = 1; }
    for (const r of o.env.rings) { path(r); c.fillStyle = PivotPlan.cssVar('--s-env'); c.globalAlpha = 0.10; c.fill(); c.globalAlpha = 1; }
    for (const t of o.placed) { path(t.F); c.fillStyle = PivotPlan.cssVar('--s-tower'); c.fill(); }
  }
  // ============================================================ canvas: views
  function setView(v) { S.view = v; document.querySelectorAll('#fitViews button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('#siteTools').style.display = v === 'site' ? '' : 'none'; $('#siteToolsLbl').style.display = v === 'site' ? '' : 'none'; fitView(); hud(); }
  document.querySelectorAll('#fitViews button').forEach(b => b.onclick = () => setView(b.dataset.v));
  function setTool(t) { S.tool = t; S.drawPts = []; document.querySelectorAll('#siteTools button').forEach(b => b.classList.toggle('on', b.dataset.t === (t === 'os' ? 'draw' : t))); if (S.view !== 'site') setView('site'); hud(); view.draw(); }
  document.querySelectorAll('#siteTools button').forEach(b => b.onclick = () => setTool(b.dataset.t));
  $('#fitFit').onclick = fitView;
  function fitView() {
    if (S.view === 'site' || S.view === 'park') { if (S.site) { const b = PG.bbox(S.site); const m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.06; view.fit([b[0] - m, b[1] - m, b[2] + m, b[3] + m], 30); } }
    else if (S.view === 'tower') { const o = cur(); if (o) { const d = o.placed[Math.min(S.towerSel, o.placed.length - 1)].d; const b = PG.bbox(d.ring); view.fit([b[0] - 4, b[1] - 6, b[2] + 4, b[3] + 4], 30); } }
    else if (S.view === 'unit') { const o = cur(); const u = o && unitPick(o); const sh = u && u.kind === 'drawing' && PivotPlan.sheetCache.get(u.sheet);
      if (u && u.u) { const b = PG.bbox(u.u.poly); view.fit([b[0] - 3, b[1] - 4, b[2] + 3, b[3] + 3], 40); S._unitFitted = u.key; }
      else if (sh) { view.fit([0, 0, sh.size[0], sh.size[1]], 30); S._unitFitted = u.key; }
      else { if (u) S._unitFitted = u.key; view.fit([-15, -15, 15, 15], 30); } } // never leaves the unit view un-fitted: drawUnit would ask again every frame
    view.draw();
  }
  view.layers = [{ draw: drawMain }];
  function path(c, R) { c.beginPath(); R.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); }
  function tag(c, v, x, y, s, col, bg) {
    c.save(); c.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); const sp = v.toScreen([x, y]);
    c.font = '600 11.5px system-ui, sans-serif'; const w = c.measureText(s).width + 8;
    c.globalAlpha = 0.92; c.fillStyle = bg || PivotPlan.cssVar('--panel'); c.fillRect(sp[0] - w / 2, sp[1] - 9, w, 17); c.globalAlpha = 1;
    c.fillStyle = PivotPlan.cssVar(col || '--ink'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, sp[0], sp[1]); c.restore();
  }
  function drawMain(c, v) {
    if (!S.site) return;
    if (S.view === 'tower') return drawTower(c, v);
    if (S.view === 'unit') return drawUnit(c, v);
    const o = cur(); const info = PivotFit.siteInfo(S.site); const k = v.tf.k;
    v.apply(c);
    // plot
    path(c, info.P); c.fillStyle = PivotPlan.cssVar('--panel'); c.fill();
    if (S.view === 'park') return drawPark(c, v, o, info);
    // envelope
    const env = o ? o.env : (S.res ? S.res.env0 : null);
    if (env) { c.fillStyle = PivotPlan.cssVar('--s-env'); c.globalAlpha = 0.10; for (const r of env.rings) { path(c, r); c.fill(); } c.globalAlpha = 0.9; c.strokeStyle = PivotPlan.cssVar('--s-env'); c.lineWidth = 1.3 / k; c.setLineDash([6 / k, 4 / k]); for (const r of env.rings) { path(c, r); c.stroke(); } c.setLineDash([]); c.globalAlpha = 1; }
    // open spaces
    const spaces = o ? o.spaces : S.res ? S.res.spaces : [];
    for (const s of spaces) if (s.poly) { path(c, s.poly); c.fillStyle = PivotPlan.cssVar(s.kind === 'OS' ? '--s-os' : '--s-aos'); c.globalAlpha = 0.28; c.fill(); c.globalAlpha = 1; c.strokeStyle = PivotPlan.cssVar(s.kind === 'OS' ? '--s-os' : '--s-aos'); c.lineWidth = 1.2 / k; c.stroke(); const ce = PG.centroid(s.poly); tag(c, v, ce[0], ce[1], `${s.kind} ${fmt(PG.absArea(s.poly), 0)} sqm`, s.kind === 'OS' ? '--s-os' : '--s-aos'); }
    // basement outline
    if (o && o.parking) { c.strokeStyle = PivotPlan.cssVar('--s-base'); c.lineWidth = 1 / k; c.setLineDash([2 / k, 3 / k]); for (const r of o.parking.basementRings) { path(c, r); c.stroke(); } c.setLineDash([]); }
    // edges + margins
    info.edges.forEach((e, i) => {
      const E = S.edges[i] || {}; const m = o ? o.margins[i] : +E.margin; const selE = S.selEdge === i;
      c.strokeStyle = PivotPlan.cssVar(E.type === 'road' ? '--k-setback' : '--s-plot'); c.lineWidth = (selE ? 5 : E.type === 'road' ? 3 : 2) / k; if (selE) c.strokeStyle = PivotPlan.cssVar('--accent');
      c.beginPath(); c.moveTo(e.a[0], e.a[1]); c.lineTo(e.b[0], e.b[1]); c.stroke();
      if (E.type !== 'none' && m > 0) { c.strokeStyle = PivotPlan.cssVar(selE ? '--accent' : '--k-setback'); c.lineWidth = 0.9 / k; c.setLineDash([4 / k, 4 / k]); for (const [p, q] of PG.edgeOffsetLine(info.P, i, m)) { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); } c.setLineDash([]); }
      if (e.len * k > 46 || selE) { const mid = [(e.a[0] + e.b[0]) / 2 + e.n[0] * Math.max(3, m / 2), (e.a[1] + e.b[1]) / 2 + e.n[1] * Math.max(3, m / 2)]; tag(c, v, mid[0], mid[1], `${i + 1}: ${E.type === 'none' ? '—' : fmt(m, 1) + ' m'}`, selE ? '--accent' : '--k-setback'); }
    });
    // towers
    if (o) {
      o.placed.forEach((t, ti) => {
        const sh = PivotPlan.sheetCache.get(t.d.sheet);
        path(c, t.F); c.fillStyle = PivotPlan.cssVar('--panel'); c.fill();
        if (sh) drawPlate(c, v, t.d, t.c, t.ang, { hidden: new Set(['furniture', 'hatch', 'text', 'grid', 'terrain', 'area', 'other']), texts: false, lw: 0.8 });
        else { c.fillStyle = PivotPlan.cssVar('--s-tower'); c.globalAlpha = 0.85; path(c, t.F); c.fill(); c.globalAlpha = 1; }
        c.strokeStyle = PivotPlan.cssVar(ti === S.towerSel ? '--accent' : '--s-tower'); c.lineWidth = (ti === S.towerSel ? 2.4 : 1.4) / k; path(c, t.F); c.stroke();
        tag(c, v, t.c[0], t.c[1], `T${ti + 1} · ${o.floors} fl · ${fmt(o.height, 0)} m`, '--ink');
      });
      // gaps, against the rule's spacing at the built height (the same number as the Tower-to-tower check)
      const sp = o.spacingReq;
      for (const g of o.ms.gaps) {
        if (g.d > sp * 2.2) continue;
        const A = o.placed[g.i].F, B = o.placed[g.j].F; const [dd, p, q] = closestPts(A, B); if (!p) continue;
        const bad = dd + 1e-6 < sp; c.strokeStyle = PivotPlan.cssVar(bad ? '--bad' : '--ok'); c.lineWidth = 1.4 / k; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
        tag(c, v, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, fmt(dd, 1) + ' m', bad ? '--bad' : '--ok');
      }
      for (const R of o.parking ? [o.parking.ramp, o.parking.liftBox].filter(Boolean) : []) { path(c, R); c.fillStyle = PivotPlan.cssVar('--k-road'); c.globalAlpha = 0.35; c.fill(); c.globalAlpha = 1; }
    }
    // site editing overlays
    if (S.tool === 'edit') { c.fillStyle = PivotPlan.cssVar('--accent'); for (const p of info.P) { c.beginPath(); c.arc(p[0], p[1], 4 / k, 0, 7); c.fill(); } }
    if ((S.tool === 'draw' || S.tool === 'os') && S.drawPts && S.drawPts.length) { c.strokeStyle = PivotPlan.cssVar('--accent'); c.lineWidth = 2 / k; c.beginPath(); S.drawPts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); if (S.mouse) c.lineTo(S.mouse[0], S.mouse[1]); c.stroke(); for (const p of S.drawPts) { c.beginPath(); c.arc(p[0], p[1], 3.5 / k, 0, 7); c.fill(); } }
    northArrow(c, v);
  }
  // a plate as it stands: the drawn plate (units adapted), each swapped slot cleared, and the donor units drawn in from their own sheets
  function drawPlate(c, v, d, at, rot, o) {
    o = o || {}; const sh = PivotPlan.sheetCache.get(d.sheet); if (!sh) return false;
    const sk = PivotFit.swapSkip(d); const skip = sk ? (p => sk([p[0] - d.origin[0], p[1] - d.origin[1]])) : null; // the plate's own lines a swapped-in unit replaces
    c.save(); PivotPlan.drawSheet(c, v, sh, Object.assign({ at, rot, local: d.origin, clip: d.clip, warp: PivotFit.sheetWarp(d), warpKey: d.id, skip }, o)); c.restore();
    const L = PivotFit.swapLayers(d); if (!L.length) { v.apply(c); return true; }
    for (const l of L) {
      const ds = PivotPlan.sheetCache.get(l.sheet); if (!ds) { PivotPlan.loadSheet(l.sheet).then(() => view.draw()).catch(() => {}); continue; }
      const toSheet = p => [p[0] + l.donor.origin[0], p[1] + l.donor.origin[1]];
      for (const clip of [l.clipLocal, l.stripLocal]) { c.save(); PivotPlan.drawSheet(c, v, ds, Object.assign({}, o, { at, rot, affine: l.affine, clipPoly: clip.map(toSheet), warp: null, clip: null, local: null })); c.restore(); }
    }
    v.apply(c); return true;
  }
  function closestPts(A, B) {
    let best = [Infinity, null, null];
    const proj = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return [a[0] + t * dx, a[1] + t * dy]; };
    for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) for (let j = 0; j < Q.length; j++) { const q = proj(p, Q[j], Q[(j + 1) % Q.length]); const d = PG.dist(p, q); if (d < best[0]) best = [d, p, q]; }
    return best;
  }
  function northArrow(c, v) {
    c.save(); c.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); const x = v.W - 34, y = 40; c.strokeStyle = PivotPlan.cssVar('--ink2'); c.fillStyle = PivotPlan.cssVar('--ink2'); c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x, y - 18); c.lineTo(x - 7, y + 8); c.lineTo(x, y + 3); c.lineTo(x + 7, y + 8); c.closePath(); c.stroke(); c.font = '600 11px system-ui'; c.textAlign = 'center'; c.fillText('N', x, y - 22);
    // scale bar
    const m = [5, 10, 20, 50, 100, 200].find(m => m * v.tf.k > 60) || 200; const L = m * v.tf.k; const sx = 16, sy = v.H - 54;
    c.fillRect(sx, sy, L, 3); c.textAlign = 'left'; c.fillText(m + ' m', sx + L + 6, sy + 4); c.restore();
  }
  // ---- unit-type colours (fills at low alpha, same in both themes)
  const UCOL = { STUDIO: '#4cc9f0', '1BHK': '#43aa8b', '2BHK': '#90be6d', '2.5BHK': '#f9c74f', '3BHK': '#f8961e', '3.5BHK': '#f3722c', '4BHK': '#e63946', OFFICE: '#577590', STUDENTROOM: '#4895ef', WARDROOM: '#9d4edd', TWINWARDROOM: '#c77dff', HOTELROOM: '#2a9d8f', HOTELSUITE: '#e76f51' };
  const ucol = t => UCOL[PivotFit.normType(t)] || '#adb5bd';
  function dimLine(c, v, a, b, off, label) { // a dimension line between a and b, offset by `off` metres to its left, with ticks and a centred label
    const k = v.tf.k; const L = PG.dist(a, b); if (L < 0.5) return; const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    const A = [a[0] + n[0] * off, a[1] + n[1] * off], B = [b[0] + n[0] * off, b[1] + n[1] * off];
    c.strokeStyle = PivotPlan.cssVar('--ink2'); c.lineWidth = 0.9 / k; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]);
    for (const [p, q] of [[a, A], [b, B]]) { c.moveTo(p[0] + n[0] * off * 0.2, p[1] + n[1] * off * 0.2); c.lineTo(q[0] + n[0] * 0.4 * Math.sign(off), q[1] + n[1] * 0.4 * Math.sign(off)); }
    c.stroke(); tag(c, v, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, label, '--ink2');
  }
  function drawTower(c, v) {
    const o = cur(); if (!o) return emptyMsg(c, v, 'Fit the towers first, then pick an option to see its tower plan.');
    const t = o.placed[Math.min(S.towerSel, o.placed.length - 1)]; const d = t.d; const sh = PivotPlan.sheetCache.get(d.sheet); const k = v.tf.k;
    if (!sh) { PivotPlan.loadSheet(d.sheet).then(() => view.draw()); return emptyMsg(c, v, 'Loading the plate…'); }
    v.apply(c);
    // circulation (lobby / corridors) and units underneath the linework
    c.fillStyle = PivotPlan.cssVar('--ink3'); c.globalAlpha = 0.10; for (const r of d.public || []) { path(c, r); c.fill(); } c.globalAlpha = 1;
    const TU = PivotFit.towerUnits(d);
    drawPlate(c, v, d, [0, 0], 0, { hidden: new Set(['hatch']) });
    for (const u of TU) { path(c, u.poly); c.fillStyle = ucol(u.type); c.globalAlpha = S.slotHover === u.key ? 0.36 : 0.18; c.fill(); c.globalAlpha = 1; c.strokeStyle = ucol(u.type); c.lineWidth = (u.kind === 'swap' ? 2.6 : 2) / k; if (u.kind === 'swap') c.setLineDash([7 / k, 3 / k]); c.stroke(); c.setLineDash([]); }
    for (const cr of d.cores || []) { path(c, PivotFit.coreRect(cr)); c.strokeStyle = PivotPlan.cssVar('--k-core'); c.lineWidth = 2.2 / k; c.setLineDash([5 / k, 3 / k]); c.stroke(); c.setLineDash([]); }
    c.strokeStyle = PivotPlan.cssVar('--accent'); c.lineWidth = 1.6 / k; path(c, d.ring); c.stroke();
    for (const u of TU) { const ce = PG.centroid(u.poly);
      tag(c, v, ce[0], ce[1], u.kind === 'swap' ? `${u.type} · ${fmt(u.sqft, 0)} sqft · from ${u.from.name.split(' · ')[0]} ${u.from.slot}${Math.abs(u.su - 1) > 0.004 ? ` (${u.su > 1 ? '+' : ''}${fmt((u.su - 1) * 100, 0)}%)` : ''}` : `${u.type} · ${fmt(u.sqft, 0)} sqft${Math.abs(u.sc - 1) > 0.004 ? ' (' + (u.sc > 1 ? '+' : '') + fmt((u.sc - 1) * 100, 0) + '%)' : ''}`); }
    // one count for lifts and stairs: the plate's own (what the Lifts and Staircases checks use); a plate with several cores gives its total in the HUD
    (d.cores || []).forEach(cr => { const b = cr.box; tag(c, v, (b[0] + b[2]) / 2, b[3] + 0.9, `core${d.cores.length === 1 ? ` · ${d.lifts} lifts · ${d.stairs} stair${d.stairs === 1 ? '' : 's'}` : ''}`, '--k-core'); });
    const b = PG.bbox(d.ring); dimLine(c, v, [b[0], b[1]], [b[2], b[1]], -2.5, fmt(b[2] - b[0], 2) + ' m'); dimLine(c, v, [b[2], b[1]], [b[2], b[3]], -2.5, fmt(b[3] - b[1], 2) + ' m');
    northArrow(c, v);
  }
  function roomDims(name) { // the size written in a room's name, in metres: "BEDROOM 3.75 X 3.50", "2400x3600" (mm), "12'0" X 11'6"", or null
    const s = String(name || ''); const ft = s.match(/(\d+)\s*'\s*(\d+(?:\.\d+)?)?\s*"?\s*[xX×]\s*(\d+)\s*'\s*(\d+(?:\.\d+)?)?/);
    if (ft) return [(+ft[1] + (+ft[2] || 0) / 12) * 0.3048, (+ft[3] + (+ft[4] || 0) / 12) * 0.3048];
    const m = s.match(/(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)/); if (!m) return null; let w = +m[1], h = +m[2]; if (w > 100 || h > 100) { w /= 1000; h /= 1000; }
    return w > 0.5 && h > 0.5 && w < 30 && h < 30 ? [w, h] : null;
  }
  function drawUnit(c, v) {
    const o = cur(); if (!o) return emptyMsg(c, v, 'Fit the towers first, then pick an option to see its units.');
    const u = unitPick(o); if (!u) return emptyMsg(c, v, 'No unit drawing available');
    const sh = PivotPlan.sheetCache.get(u.sheet);
    if (!sh) { PivotPlan.loadSheet(u.sheet).then(() => { const s2 = PivotPlan.sheetCache.get(u.sheet); if (u.kind === 'drawing') view.fit([0, 0, s2.size[0], s2.size[1]], 30); view.draw(); }); return emptyMsg(c, v, 'Loading ' + u.name + '…'); }
    if (u.kind === 'drawing') { if (S._unitFitted !== u.key) { S._unitFitted = u.key; view.fit([0, 0, sh.size[0], sh.size[1]], 30); return; } PivotPlan.drawSheet(c, v, sh, { hidden: new Set(['hatch']) }); return; }
    if (S._unitFitted !== u.key) { fitView(); return; }
    const d = u.d, U2 = u.u, i = U2.i, x = d.slots[i], k = v.tf.k; const P = U2.poly; const sc = U2.kind === 'slot' ? U2.sc : U2.su; // the depth stretch: the slot's own, or the swapped-in donor's
    drawPlate(c, v, d, [0, 0], 0, { alpha: 0.13, texts: false, hidden: new Set(['hatch', 'furniture']) });
    v.apply(c); path(c, P); c.fillStyle = ucol(U2.type); c.globalAlpha = 0.14; c.fill(); c.globalAlpha = 1;
    if (U2.kind === 'slot') { const Ps = P.map(p => [p[0] + d.origin[0], p[1] + d.origin[1]]); c.save(); PivotPlan.drawSheet(c, v, sh, { at: [0, 0], rot: 0, local: d.origin, clip: d.clip, warp: PivotFit.sheetWarp(d), warpKey: d.id, clipPoly: Ps, hidden: new Set(['hatch']) }); c.restore(); }
    else { const l = U2.layer, ds = PivotPlan.sheetCache.get(l.sheet); if (ds) { c.save(); PivotPlan.drawSheet(c, v, ds, { at: [0, 0], rot: 0, affine: l.affine, clipPoly: l.clipLocal.map(p => [p[0] + l.donor.origin[0], p[1] + l.donor.origin[1]]), hidden: new Set(['hatch']) }); c.restore(); } else PivotPlan.loadSheet(l.sheet).then(() => view.draw()).catch(() => {}); }
    v.apply(c); path(c, P); c.strokeStyle = ucol(U2.type); c.lineWidth = 2.6 / k; c.stroke();
    // frontage along the façade and depth along the growth axis
    const g = x.g, n = [-g[1], g[0]]; const pr = P.map(p => [p[0] * g[0] + p[1] * g[1], p[0] * n[0] + p[1] * n[1]]);
    const a0 = Math.min(...pr.map(q => q[0])), a1 = Math.max(...pr.map(q => q[0])), b0 = Math.min(...pr.map(q => q[1])), b1 = Math.max(...pr.map(q => q[1]));
    const W = (a, bq) => [a * g[0] + bq * n[0], a * g[1] + bq * n[1]];
    dimLine(c, v, W(a1, b1), W(a1, b0), -1.6, 'frontage ' + fmt(b1 - b0, 2) + ' m'); dimLine(c, v, W(a0, b0), W(a1, b0), 1.6, 'depth ' + fmt(a1 - a0, 2) + ' m');
    if (Math.abs(sc - 1) > 0.004) { // the stretch: drawn depth vs adapted depth, along the façade normal
      const aS = U2.kind === 'slot' ? x.a : a0, drawnEnd = aS + (a1 - aS) / sc; // the façade line as drawn, before the stretch
      c.strokeStyle = PivotPlan.cssVar('--accent'); c.lineWidth = 1.4 / k; c.setLineDash([4 / k, 3 / k]); const D0 = W(drawnEnd, b0 - 0.6), D1 = W(drawnEnd, b1 + 0.6); c.beginPath(); c.moveTo(D0[0], D0[1]); c.lineTo(D1[0], D1[1]); c.stroke(); c.setLineDash([]);
      tag(c, v, W(drawnEnd, b1 + 1.2)[0], W(drawnEnd, b1 + 1.2)[1], `drawn façade · ${sc > 1 ? '+' : ''}${fmt((sc - 1) * 100, 0)}%${U2.kind === 'swap' ? `, frontage ×${fmt(U2.sv, 2)}` : ''} → ${fmt(U2.sqft, 0)} sqft`, '--accent');
    }
    const asked = PivotFit.targetFor(U2.type, S.mix), reach = asked ? asked / U2.drawn : 1; // the stretch stops where the unit would touch its neighbour, the core or the lobby
    if (U2.kind === 'slot' && reach > sc + 0.01) tag(c, v, W(a1, (b0 + b1) / 2)[0], W(a1, (b0 + b1) / 2)[1] + 1.6, `${fmt(asked, 0)} sqft asked: stops at ${sc > 1 ? '+' : ''}${fmt((sc - 1) * 100, 0)}%, the room this unit has before the next`, '--warn');
    // rooms: the area read from the plan, unless it disagrees with the size written in the name (a merged or split polygon), when the
    // drawing's own size stands; unnamed rooms of 4 m² or more with their area; nothing whose centre lies outside this unit
    const rf = U2.kind === 'slot' ? sc : U2.su * U2.sv;
    for (const r of U2.rooms || []) { const rc = PG.centroid(r.poly); if (!PG.pointIn(rc, P)) continue; const a = PG.absArea(r.poly), dm = roomDims(r.name);
      if (!r.name) { if (a >= 4) tag(c, v, rc[0], rc[1], fmt(a, 1) + ' m²', '--ink3'); continue; }
      tag(c, v, rc[0], rc[1], dm && Math.abs(a / rf - dm[0] * dm[1]) > 0.25 * dm[0] * dm[1] ? `${r.name} (as drawn)` : `${r.name} · ${fmt(a, 1)} m²`, '--ink2'); }
    const ce = PG.centroid(P); tag(c, v, ce[0], ce[1] - 1.2, `${U2.type} · ${fmt(U2.sqft, 0)} sqft carpet${U2.kind === 'swap' ? ' · swapped in' : ''} · outline ${fmt(PG.absArea(P), 1)} sqm with its inner walls`);
    northArrow(c, v);
  }
  function unitPick(o) { const U = unitChoices(o); if (!U[S.unitSel]) { S.unitSel = 0; S._unitFitted = null; } return U[S.unitSel]; } // the unit shown; a stale pick falls back to the first
  function unitChoices(o) { // every distinct unit slot of the chosen option (adapted), then matching unit drawings from the library
    const out = []; const seen = new Set();
    o.placed.forEach((t, ti) => { const d = t.d; if (seen.has(d.id)) return; seen.add(d.id); const tw = o.placed.map((q, qi) => q.d.id === d.id ? 'T' + (qi + 1) : null).filter(Boolean).join(',');
      for (const u of PivotFit.towerUnits(d)) out.push({ kind: u.kind, key: u.key, d, u, i: u.i, sheet: u.kind === 'swap' ? u.layer.sheet : d.sheet, name: `${tw} · ${u.id} · ${u.type} ${fmt(u.sqft, 0)} sqft`,
        label: u.kind === 'swap' ? `swapped in: ${u.from.name} ${u.from.slot} (drawn ${u.drawn} sqft${u.k > 1 ? ', ' + u.k + ' side by side' : ''}; frontage ×${fmt(u.sv, 2)}, depth ×${fmt(u.su, 2)}) · from ${u.from.source}` : `${d.name} · drawn ${u.drawn} sqft${Math.abs(u.sc - 1) > 0.004 ? ', stretched ' + fmt((u.sc - 1) * 100, 0) + '% along its façade' : ', as drawn'} · from ${d.source || d.project}` }); });
    const types = new Set(o.placed.flatMap(t => t.d.units.map(u => PivotFit.normType(u.type))).concat(S.mix.map(m => PivotFit.normType(m.type))));
    for (const u of LIB.units) if (types.has(PivotFit.normType(u.type))) out.push({ kind: 'drawing', key: 'drw:' + u.id, sheet: u.sheet, name: u.name, label: u.type + ' · ' + u.sqft + ' sqft · unit drawing from ' + (u.source || u.project) });
    return out;
  }
  function drawPark(c, v, o, info) {
    if (!o) return;
    const k = v.tf.k; const pc = PivotFit.parkOf(o); if (!pc) return;
    const lv = pc.levels[Math.min(S.parkLevel, pc.levels.length - 1)];
    if (lv.kind === 'basement') { c.fillStyle = PivotPlan.cssVar('--s-base'); c.globalAlpha = 0.08; for (const r of o.parking.basementRings) { path(c, r); c.fill(); } c.globalAlpha = 1; c.strokeStyle = PivotPlan.cssVar('--s-base'); c.lineWidth = 1.6 / k; for (const r of o.parking.basementRings) { path(c, r); c.stroke(); } }
    else { c.fillStyle = PivotPlan.cssVar('--s-pod'); c.globalAlpha = 0.08; for (const r of o.env.rings) { path(c, r); c.fill(); } c.globalAlpha = 1; c.strokeStyle = PivotPlan.cssVar('--s-pod'); c.lineWidth = 1.6 / k; for (const r of o.env.rings) { path(c, r); c.stroke(); } }
    const pack = lv.pack;
    c.fillStyle = PivotPlan.cssVar('--k-road'); c.globalAlpha = 0.18; for (const a of pack.aisles) { path(c, a); c.fill(); } c.globalAlpha = 1;
    const nStalls = lv.n; let drawn = 0;
    c.strokeStyle = PivotPlan.cssVar('--k-park'); c.lineWidth = 0.8 / k;
    for (const s of pack.stalls) { if (drawn >= nStalls) break; path(c, s); c.stroke(); drawn++; }
    c.fillStyle = PivotPlan.cssVar('--k-core'); c.globalAlpha = 0.16; for (const cr of o.parking.cores) { path(c, cr); c.fill(); } c.globalAlpha = 1;
    o.placed.forEach((t, ti) => { // the same lift banks and stairs as the tower plan, drawn from the tower's own linework
      const sh = PivotPlan.sheetCache.get(t.d.sheet);
      for (const cr of t.d.cores || []) {
        const R = PivotFit.coreRect(cr); if (sh) { c.save(); PivotPlan.drawSheet(c, v, sh, { at: t.c, rot: t.ang, local: t.d.origin, clipPoly: R.map(p => [p[0] + t.d.origin[0], p[1] + t.d.origin[1]]), hidden: new Set(['hatch', 'furniture', 'text', 'grid', 'area', 'other', 'window']), texts: false, lw: 0.9 }); c.restore(); v.apply(c); }
        const Rw = PG.place(R, t.ang, t.c); path(c, Rw); c.strokeStyle = PivotPlan.cssVar('--k-core'); c.lineWidth = 1.8 / k; c.stroke();
        const ce = PG.centroid(Rw); tag(c, v, ce[0], ce[1], `T${ti + 1} core${t.d.cores.length === 1 ? ' · ' + t.d.lifts + ' lifts' : ''}`, '--k-core'); // the plate's lift count, the one the Lifts check uses
      }
    });
    if (lv.kind === 'deck') { for (const t of o.placed) { c.strokeStyle = PivotPlan.cssVar('--s-tower'); c.lineWidth = 1.2 / k; c.setLineDash([3 / k, 3 / k]); path(c, t.F); c.stroke(); c.setLineDash([]); } c.strokeStyle = PivotPlan.cssVar('--k-core'); c.lineWidth = 1 / k; c.setLineDash([2 / k, 2 / k]); for (const L of o.parking.lobbies || []) { path(c, L); c.stroke(); } c.setLineDash([]); } // tower above (dashed) and its ground lobby round the core
    if (S.osNatural) for (const s of o.spaces) if (s.poly) { path(c, s.poly); c.strokeStyle = PivotPlan.cssVar(s.kind === 'OS' ? '--s-os' : '--s-aos'); c.lineWidth = 1.4 / k; c.setLineDash([5 / k, 3 / k]); c.stroke(); c.setLineDash([]); const ce = PG.centroid(s.poly); tag(c, v, ce[0], ce[1], `${s.kind}: natural ground, no basement`, s.kind === 'OS' ? '--s-os' : '--s-aos'); }
    if (o.parking.liftBox) { const R = o.parking.liftBox; path(c, R); c.fillStyle = PivotPlan.cssVar('--k-road'); c.globalAlpha = 0.5; c.fill(); c.globalAlpha = 1; c.strokeStyle = PivotPlan.cssVar('--k-core'); c.lineWidth = 1.4 / k; c.stroke(); const ce = PG.centroid(R); tag(c, v, ce[0], ce[1], `${o.parking.lifts} car lift${o.parking.lifts > 1 ? 's' : ''} + waiting bay`, '--ink2'); }
    if (o.parking.ramp) { path(c, o.parking.ramp); c.fillStyle = PivotPlan.cssVar('--k-road'); c.globalAlpha = 0.5; c.fill(); c.globalAlpha = 1; const ce = PG.centroid(o.parking.ramp); tag(c, v, ce[0], ce[1], `ramp ${fmt(o.parking.rampLen, 0)} m`, '--ink2'); }
    if (lv.b1) { const ce = info.centroid; tag(c, v, ce[0], ce[1] - 8, `B1 also holds tanks / STP ≈ ${fmt(lv.services, 0)} sqm`, '--k-core'); }
    path(c, info.P); c.strokeStyle = PivotPlan.cssVar('--s-plot'); c.lineWidth = 2 / k; c.stroke();
    northArrow(c, v);
  }
  function emptyMsg(c, v, s) { c.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); c.fillStyle = PivotPlan.cssVar('--ink3'); c.font = '14px system-ui'; c.textAlign = 'center'; c.fillText(s, v.W / 2, v.H / 2); }
  // ============================================================ HUD / legend
  function hud() {
    const o = cur(); let h = '';
    if (S.tool === 'draw') h = '<b>Draw site:</b> click vertices, double-click (or click the first point) to close. Esc cancels.';
    else if (S.tool === 'os') h = '<b>Draw open space:</b> click vertices inside the plot, double-click to close.';
    else if (S.tool === 'edit') h = '<b>Edit vertices:</b> drag the blue points. Margins stay with their edges.';
    else if (S.view === 'site') h = o ? `<b>${esc(o.set.label)}</b> · ${o.n} × ${o.floors} floors · ${fmt(o.height, 1)} m · click an edge to set its margin` : (S.site ? `<b>${esc(S.siteName)}</b> · click an edge to set its margin` : 'Pick or draw a site');
    else if (S.view === 'tower' && o) { const t = o.placed[Math.min(S.towerSel, o.placed.length - 1)]; const d = t.d; // the rule at this option's built height and floors, as in its checks
      const g = PivotRules.guide({ code: S.code, height: o.height, floors: o.floors, upf: d.upf, plot: o.site.area, roadWidth: +S.roadWidth || undefined, scheme: S.code === 'DCPR-2034' ? S.scheme : undefined });
      const sum = Object.values(PivotFit.towerUnits(d).reduce((m, u) => { const key = u.type + ' ' + fmt(u.sqft, 0); m[key] = m[key] || { s: key, n: 0 }; m[key].n++; return m; }, {})).map(x => x.n + ' × ' + x.s).join(', ');
      h = `<b>T${S.towerSel + 1}: ${esc(d.name)}</b> · ${d.adapted ? 'units adapted to your sizes' : 'units as drawn'} (${esc(sum)} sqft) · plate ${fmt(d.area, 0)} sqm · efficiency ${fmt(d.efficiency * 100, 0)}% · lifts ${d.lifts} / rule ${g.lifts} · stairs ${d.stairs} / rule ${o.stairsReq}${o.refuge ? ' · ' + o.refuge + ' refuge floors' : ''} at ${fmt(o.height, 1)} m · <span class="muted">from ${esc(d.source || d.project)}</span> · click a unit to open it` + (o.placed.length > 1 ? `<br>Towers: ${o.placed.map((x, i) => `<a class="nodelink" data-tw="${i}" style="pointer-events:auto">T${i + 1}</a>`).join(' ')}` : ''); }
    else if (S.view === 'unit' && o) { const U = unitChoices(o); const u = unitPick(o); h = u ? `<b>${esc(u.name)}</b> · ${esc(u.label)}<br>` + U.map((x, i) => `<a class="nodelink" data-unit="${i}" style="pointer-events:auto;${i === S.unitSel ? 'font-weight:700' : ''}">${esc(x.kind === 'drawing' ? 'drawing: ' + x.name : x.name).slice(0, 44)}</a>`).join(' · ') : 'No units'; }
    else if (S.view === 'park' && o) { const pc = PivotFit.parkOf(o); const lv = Math.min(S.parkLevel, pc.levels.length - 1); h = `<b>${esc(pc.label)}</b> · ${pc.provided}/${pc.required} cars · ` + pc.levels.map((l, i) => `<a class="nodelink" data-lv="${i}" style="pointer-events:auto;${i === lv ? 'font-weight:700' : ''}">${l.id} ${l.n}</a>`).join(' · ') + (pc.basements ? ` · ${fmt(o.parking.basementArea, 0)} sqm per basement` : ' · no basement'); }
    $('#fitHud').innerHTML = h; $('#fitHud').style.pointerEvents = 'auto';
    if (S.view === 'tower' && o) { const d = o.placed[Math.min(S.towerSel, o.placed.length - 1)].d; const ts = [...new Set(PivotFit.towerUnits(d).map(u => u.type))]; $('#fitLegend').innerHTML = ts.map(t => `<span><i class="f" style="background:${ucol(t)}"></i>${esc(t)}</span>`).join('') + '<span><i style="border-color:var(--k-core)"></i>core (lifts + stairs)</span><span><i class="f" style="background:var(--ink3);opacity:.4"></i>lobby / corridor</span>'; $('#fitLegend').style.display = 'flex'; return; }
    const lg = S.view === 'park' ? [['--k-park', 'stall ' + ((S.res && S.res.stall) ? S.res.stall.w + ' × ' + S.res.stall.d : '2.5 × 5') + ' m'], ['--k-road', S.parkMode === 'Car lifts' ? 'aisle / car lifts' : 'aisle / ramp', 1], ['--k-core', 'tower cores (as drawn)', 1], ['--s-base', 'basement']].concat(S.osNatural ? [['--s-os', 'open space kept on natural ground']] : []) : [['--s-plot', 'plot'], ['--k-setback', 'margins / road edge'], ['--s-env', 'buildable envelope', 1], ['--s-os', 'open space', 1], ['--s-aos', 'AOS', 1], ['--s-tower', 'towers (drawn plans, units adapted)', 1], ['--s-base', 'basement']];
    $('#fitLegend').innerHTML = S.view === 'site' || S.view === 'park' ? lg.map(([c, l, f]) => `<span><i class="${f ? 'f' : ''}" style="${f ? 'background' : 'border-color'}:var(${c})"></i>${l}</span>`).join('') : '';
    $('#fitLegend').style.display = (S.view === 'site' || S.view === 'park') ? 'flex' : 'none';
  }
  $('#fitHud').addEventListener('click', e => {
    const a = e.target.closest('[data-tw],[data-unit],[data-lv]'); if (!a) return;
    if (a.dataset.tw !== undefined) { S.towerSel = +a.dataset.tw; fitView(); }
    if (a.dataset.unit !== undefined) { S.unitSel = +a.dataset.unit; S._unitFitted = null; fitView(); view.draw(); }
    if (a.dataset.lv !== undefined) { S.parkLevel = +a.dataset.lv; view.draw(); }
    hud();
  });
  // ============================================================ canvas interaction
  let dragV = -1;
  let dragFrom = null, dragRes = null;
  view.onDragStart = w => { if (S.view === 'site' && S.tool === 'edit' && S.site) { const i = S.site.findIndex(p => PG.dist(p, w) < view.px(8)); if (i >= 0) { dragV = i; dragFrom = S.site.map(p => p.slice()); dragRes = S.res; return true; } } return false; };
  view.onDragMove = w => { if (dragV >= 0) { S.site[dragV] = w; S.res = null; view.draw(); } };
  view.onDragEnd = () => { if (dragV < 0) return; dragV = -1;
    const c = checkSite(S.site); // a corner dragged across an edge or onto another corner is put back
    if (c.error || c.dropped) { S.site = dragFrom; S.res = dragRes; App.flash(`Corner not moved: ${c.error || 'it would sit on another corner'}`, 4500); view.draw(); return; }
    if (c.reversed) { S.edges = reverseEdges(S.edges, c.P.length); S.entryEdge = (2 * c.P.length - 2 - S.entryEdge) % c.P.length; } // the outline turned over: each edge keeps its settings
    S.site = c.P; renderInputs(); changed(); };
  const slotAt = w => { const o = cur(); if (!o || S.view !== 'tower') return null; const d = o.placed[Math.min(S.towerSel, o.placed.length - 1)].d; const u = PivotFit.towerUnits(d).find(q => PG.pointIn(w, q.poly)); return u ? u.key : null; };
  view.onClick = w => {
    if (S.view === 'tower') { const key = slotAt(w); if (key) { const j = unitChoices(cur()).findIndex(u => u.key === key); if (j >= 0) { S.unitSel = j; S._unitFitted = null; setView('unit'); } } return; }
    if (S.view !== 'site') return;
    if (S.tool === 'draw' || S.tool === 'os') {
      S.drawPts = S.drawPts || []; if (S.drawPts.length > 2 && PG.dist(w, S.drawPts[0]) < view.px(10)) return closeDraw();
      S.drawPts.push(w); view.draw(); return;
    }
    if (S.tool === 'select' && S.site) {
      const info = PivotFit.siteInfo(S.site); let bi = -1, bd = view.px(10);
      info.edges.forEach((e, i) => { const d = PG.segPointDist(w, e.a, e.b); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) { S.selEdge = bi; const d = document.querySelector('#fitInputs details.step[data-step="2"]'); renderInputs(); const d2 = document.querySelector('#fitInputs details.step[data-step="2"]'); if (d2) { d2.open = true; const inp = d2.querySelector(`input[data-edge-f="margin"][data-i="${bi}"]`); if (inp) { inp.focus(); inp.select(); inp.scrollIntoView({ block: 'center' }); } } view.draw(); return; }
      const o = cur(); if (o) { const ti = o.placed.findIndex(t => PG.pointIn(w, t.F)); if (ti >= 0) { S.towerSel = ti; view.draw(); hud(); } }
    }
  };
  view.onDblClick = () => { if ((S.tool === 'draw' || S.tool === 'os') && S.drawPts && S.drawPts.length > 2) closeDraw(); };
  view.onHover = (w, sx, sy) => {
    S.mouse = w; if (S.tool === 'draw' || S.tool === 'os') view.draw();
    const tip = $('#fitTip'); const o = cur();
    if (S.view === 'tower') { const key = slotAt(w); if (key !== (S.slotHover ?? null)) { S.slotHover = key; view.draw(); } view.cv.style.cursor = key ? 'pointer' : ''; }
    if (S.view === 'site' && o && S.tool === 'select') { const ti = o.placed.findIndex(t => PG.pointIn(w, t.F)); if (ti >= 0) { const t = o.placed[ti]; tip.innerHTML = `<b>T${ti + 1} · ${esc(t.d.name)}</b><div class="muted">${fmt(t.d.area, 0)} sqm plate · ${t.d.upf} units/floor · nearest tower ${fmt(o.ms.nearest[ti], 1)} m</div><div class="small">${esc(t.d.units.map(u => u.n + ' × ' + u.type + ' ' + u.sqft + (u.drawn && u.drawn !== u.sqft ? ' (drawn ' + u.drawn + ')' : '')).join(', '))}</div><div class="small muted">from ${esc(t.d.source || t.d.project)}</div>`; tip.style.display = 'block'; tip.style.left = Math.min(sx + 14, view.W - 310) + 'px'; tip.style.top = (sy + 14) + 'px'; return; } }
    tip.style.display = 'none';
  };
  view.onLeave = () => { $('#fitTip').style.display = 'none'; };
  function closeDraw() {
    const pts = PG.dedupe(S.drawPts || [], view.px(3)); S.drawPts = []; // a double-click lands two clicks on the last corner
    if (S.tool === 'os') { // an open space: a simple outline with an area, inside the plot line
      setTool('select'); const c = checkSite(pts);
      if (c.error) return App.flash(`Open space not drawn: ${c.error}`, 5000);
      const P = S.site, onLine = p => PivotFit.siteInfo(P).edges.some(e => PG.segPointDist(p, e.a, e.b) < 0.05);
      const inside = c.P.every(p => PG.pointIn(p, P) || onLine(p)) && !c.P.some((a, i) => { const b = c.P[(i + 1) % c.P.length]; return P.some((q, j) => PG.segsIntersect(a, b, q, P[(j + 1) % P.length])); });
      if (!inside) return App.flash('Open space not drawn: part of it is outside the plot. Draw it inside the plot line.', 5000);
      S.osPoly = c.P; S.osMode = 'area'; S.osArea = Math.round(PG.absArea(c.P)); renderInputs(); changed(); return;
    }
    setTool('select'); loadSite(pts, 'Drawn site');
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && App.mode === 'fit') { S.drawPts = []; setTool('select'); } });
  // ============================================================ DXF export of the chosen masterplan
  async function exportDxf() {
    const o0 = cur(); if (!o0) return;
    const need = [...new Set(o0.designs.flatMap(d => [d.sheet, ...(d.swaps || []).map(w => w.donor.sheet)]))]; // every plate's linework, loaded before writing
    if (need.some(id => !PivotPlan.sheetCache.get(id))) { App.flash('Loading the plates’ linework…'); try { await Promise.all(need.map(id => PivotPlan.loadSheet(id))); } catch (e) { return App.flash('Could not load a plate drawing: ' + e.message, 5000); } }
    const o = cur(); if (o !== o0) return; // the option changed while loading
    const missing = need.filter(id => !PivotPlan.sheetCache.get(id));
    // a plot imported from a DXF goes back where it sits in that survey, in its units, so the masterplan overlays the survey; any other site is in metres
    const ref = S.siteRef, X = ref ? p => [(p[0] + ref.origin[0]) / ref.scale, (p[1] + ref.origin[1]) / ref.scale] : p => p, hs = ref ? 1 / ref.scale : 1;
    const L = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', String(ref ? ref.insunits || 6 : 6), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES']; // R12 entities (POLYLINE/VERTEX/SEQEND, TEXT): readable by every CAD program
    const poly = (layer, R, closed) => { L.push('0', 'POLYLINE', '8', layer, '66', '1', '70', closed ? '1' : '0', '10', '0', '20', '0', '30', '0'); for (const p0 of R) { const p = X(p0); L.push('0', 'VERTEX', '8', layer, '10', p[0].toFixed(3), '20', p[1].toFixed(3), '30', '0'); } L.push('0', 'SEQEND', '8', layer); };
    const text = (layer, s, p0, h) => { const p = X(p0); L.push('0', 'TEXT', '8', layer, '10', p[0].toFixed(3), '20', p[1].toFixed(3), '30', '0', '40', String((h || 1.5) * hs), '1', s.replace(/[^\x20-\x7e]/g, '-')); };
    poly('PIVOT-PLOT', o.site.P, true);
    o.site.edges.forEach((e, i) => { for (const [p, q] of PG.edgeOffsetLine(o.site.P, i, o.margins[i])) poly('PIVOT-MARGIN', [p, q], false); });
    for (const r of o.env.rings) poly('PIVOT-ENVELOPE', r, true);
    for (const s of o.spaces) if (s.poly) { poly('PIVOT-' + s.kind, s.poly, true); text('PIVOT-' + s.kind, s.kind + ' ' + Math.round(PG.absArea(s.poly)) + ' sqm', PG.centroid(s.poly), 2); }
    o.placed.forEach((t, i) => { poly('PIVOT-TOWER', t.F, true); text('PIVOT-TOWER', `T${i + 1} ${t.d.name} ${o.floors} floors ${o.height.toFixed(1)} m`, t.c, 1.5);
      const sh = PivotPlan.sheetCache.get(t.d.sheet);
      for (const u of PivotFit.towerUnits(t.d)) { const U = PG.place(u.poly, t.ang, t.c); poly('PIVOT-T' + (i + 1) + '-UNITS', U, true); text('PIVOT-T' + (i + 1) + '-UNITS', `${u.type} ${u.sqft} sqft${u.kind === 'swap' ? ' (swapped in)' : ''}`, PG.centroid(U), 0.8); }
      const skipL = PivotFit.swapSkip(t.d); const place = q => [t.c[0] + q[0] * Math.cos(t.ang) - q[1] * Math.sin(t.ang), t.c[1] + q[0] * Math.sin(t.ang) + q[1] * Math.cos(t.ang)];
      for (const l of PivotFit.swapLayers(t.d)) { const ds = PivotPlan.sheetCache.get(l.sheet); if (!ds) continue; const o2 = l.donor.origin;
        for (const pl of ds._polys) { if (pl.c === 'furniture' || pl.c === 'hatch' || pl.c === 'text') continue; const q0 = [pl.pts[0][0] - o2[0], pl.pts[0][1] - o2[1]]; if (!PG.pointIn(q0, l.clipLocal) && !PG.pointIn(q0, l.stripLocal)) continue; poly('PIVOT-T' + (i + 1) + '-SWAP-' + pl.c.toUpperCase(), pl.pts.map(p => place(l.local([p[0] - o2[0], p[1] - o2[1]]))), pl.closed); } }
      for (const cr of t.d.cores || []) poly('PIVOT-CORE', PG.place(PivotFit.coreRect(cr), t.ang, t.c), true);
      if (sh) { const s = Math.sin(t.ang), cs = Math.cos(t.ang); const Wp = PivotFit.sheetWarp(t.d) || (p => p); const tf = p0 => { const p = Wp(p0); return [t.c[0] + (p[0] - t.d.origin[0]) * cs - (p[1] - t.d.origin[1]) * s, t.c[1] + (p[0] - t.d.origin[0]) * s + (p[1] - t.d.origin[1]) * cs]; };
        for (const pl of sh._polys) { if (pl.c === 'furniture' || pl.c === 'hatch' || pl.c === 'text') continue; const b = PG.bbox(pl.pts); if (b[0] < t.d.clip[0] || b[2] > t.d.clip[2] || b[1] < t.d.clip[1] || b[3] > t.d.clip[3]) continue; if (skipL) { const P = pl.closed ? pl.pts.concat([pl.pts[0]]) : pl.pts; let run = []; const flush = () => { if (run.length > 1) poly('PIVOT-T' + (i + 1) + '-' + pl.c.toUpperCase(), run.map(tf), false); run = []; };
          for (let k = 0; k + 1 < P.length; k++) { const m = [(P[k][0] + P[k + 1][0]) / 2 - t.d.origin[0], (P[k][1] + P[k + 1][1]) / 2 - t.d.origin[1]]; if (skipL(m)) { flush(); continue; } if (!run.length) run.push(P[k]); run.push(P[k + 1]); } flush(); continue; }
          poly('PIVOT-T' + (i + 1) + '-' + pl.c.toUpperCase(), pl.pts.map(tf), pl.closed); } } });
    const pc = PivotFit.parkOf(o);
    if (pc && pc.basements) for (const r of o.parking.basementRings) poly('PIVOT-BASEMENT', r, true);
    if (o.parking.ramp && pc && pc.basements) poly('PIVOT-RAMP', o.parking.ramp, true);
    if (o.parking.liftBox) poly('PIVOT-CARLIFTS', o.parking.liftBox, true);
    L.push('0', 'ENDSEC', '0', 'EOF');
    App.download('pivot-masterplan.dxf', L.join('\n'), 'application/dxf');
    App.flash(missing.length ? `Exported pivot-masterplan.dxf, but ${missing.length} plate drawing(s) did not load: their linework is missing` : `Exported pivot-masterplan.dxf (plot, margins, envelope, open spaces, towers with their adapted linework, unit outlines, cores${pc && pc.basements ? ', basement, ramp' : ''})${ref ? `, in ${ref.file || 'the survey'}’s own coordinates and ${ref.units}` : ', in metres'}`, missing.length ? 5000 : 3500);
  }
  // ============================================================ persistence
  const KEEP = ['site', 'siteName', 'edges', 'code', 'fsi', 'fsiBasis', 'roadWidening', 'roadWidth', 'scheme', 'fungible', 'aosAuto', 'heightCap', 'baseHeight', 'f2f', 'osMode', 'osPct', 'osArea', 'osWhere', 'osClear', 'aosArea', 'osPoly', 'aosPoly', 'osNatural', 'spacingAuto', 'spacing', 'maxTowers', 'minFloors', 'maxFloors', 'program', 'mix', 'preferred', 'cars', 'basementOffset', 'maxBasements', 'parkMode', 'carLifts', 'allowPodium', 'entryEdge', 'autoFit', 'siteRef', 'sampleId', 'baseFromSample', 'mixByProgram'];
  function save() { // every input, and the iteration on screen with the floors / parking you set on it (so a reload or an opened project comes back to it)
    const keep = {}; for (const k of KEEP) keep[k] = S[k];
    const o = cur(); if (o) keep.chosen = chosenOf(o); else if (S.pending) keep.chosen = S.pending;
    App.lsSet('pivot-studio-fit', JSON.stringify(keep)); return keep;
  }
  // a saved session or an opened file, checked field by field before anything changes: { state } or { error }
  const NUM = ['fsi', 'roadWidening', 'heightCap', 'baseHeight', 'f2f', 'roadWidth', 'osPct', 'osArea', 'osClear', 'aosArea', 'spacing', 'maxTowers', 'minFloors', 'maxFloors', 'cars', 'basementOffset', 'maxBasements', 'carLifts', 'entryEdge'];
  const BOOL = ['fungible', 'aosAuto', 'osNatural', 'spacingAuto', 'allowPodium', 'autoFit', 'baseFromSample'];
  const PICK = { code: () => PivotRules.codes(), fsiBasis: ['gross', 'net'], osMode: ['rule', 'pct', 'area'], osWhere: ['end-a', 'end-b', 'side-a', 'side-b'], parkMode: ['Ramp', 'Car lifts'], program: ['Residential', 'Student housing', 'Office', 'Hospital', 'Hotel', 'Any'], scheme: ['Fresh development', 'Redevelopment 33(x)'] };
  const ptsOf = a => Array.isArray(a) && a.length >= 3 && a.every(p => Array.isArray(p) && p.length >= 2 && isFinite(+p[0]) && isFinite(+p[1]) && p[0] !== null && p[1] !== null) ? a.map(p => [+p[0], +p[1]]) : null;
  function cleanState(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return { error: 'this is not a PIVOT Studio project' };
    let site = ptsOf(f.site); if (!site) return { error: 'the project has no site polygon (it needs 3 or more [x, y] points)' };
    const cs = checkSite(site); if (cs.error) return { error: 'the site polygon cannot be used: ' + cs.error }; // the same check as every other way a site comes in
    const n = cs.P.length, rev = cs.reversed; site = cs.P; // the app keeps sites counter-clockwise
    const out = { site, siteName: typeof f.siteName === 'string' && f.siteName ? f.siteName : 'Opened site' };
    for (const k of NUM) if (f[k] !== undefined && f[k] !== null && f[k] !== '' && isFinite(+f[k])) out[k] = k === 'entryEdge' ? +f[k] : inRange(k, +f[k]).v; // within each field's range
    for (const k of BOOL) if (typeof f[k] === 'boolean') out[k] = f[k];
    for (const k in PICK) { const opts = typeof PICK[k] === 'function' ? PICK[k]() : PICK[k]; if (opts.includes(f[k])) out[k] = f[k]; }
    // one edge setting per site edge: a file with fewer keeps what it has and fills the rest; a brief's {default, road} form is spread out
    let E = Array.isArray(f.edges) ? f.edges : [];
    if (!Array.isArray(f.edges) && f.edges && typeof f.edges === 'object') { const d = f.edges.default || {}; E = site.map(() => d); if (f.edges.road && isFinite(+f.edges.road.index)) E[+f.edges.road.index] = Object.assign({ type: 'road' }, f.edges.road); }
    E = Array.from({ length: n }, (_, i) => { const e = E[i] && typeof E[i] === 'object' ? E[i] : {}; return { margin: isFinite(+e.margin) && e.margin !== null && e.margin !== '' ? Math.max(0, +e.margin) : 6, auto: typeof e.auto === 'boolean' ? e.auto : true, type: EDGE_TYPES.some(t => t[0] === e.type) ? e.type : 'side' }; });
    if (rev) { E = E.map((_, j) => E[(2 * n - 2 - j) % n]); if (out.entryEdge !== undefined) out.entryEdge = (2 * n - 2 - Math.round(out.entryEdge)) % n; } // edge i ran p[i] -> p[i+1]; reversed, it is edge n-2-i
    out.edges = E;
    if (out.entryEdge !== undefined) out.entryEdge = Math.max(0, Math.min(n - 1, Math.round(out.entryEdge)));
    out.osPoly = ptsOf(f.osPoly); out.aosPoly = ptsOf(f.aosPoly);
    const r = f.siteRef; out.siteRef = r && typeof r === 'object' && Array.isArray(r.origin) && r.origin.length === 2 && r.origin.every(v => isFinite(+v)) && +r.scale > 0 ? { origin: r.origin.map(Number), scale: +r.scale, units: String(r.units || 'metres'), insunits: +r.insunits || 6, file: String(r.file || '') } : null;
    out.sampleId = LIB.sites.some(s => s.id === f.sampleId) ? f.sampleId : null;
    const rows = L => L.filter(m => m && typeof m === 'object' && typeof m.type === 'string').map(m => ({ type: m.type, sqft: inRange('mix_sqft', isFinite(+m.sqft) && +m.sqft > 0 ? +m.sqft : 1000).v, pct: inRange('mix_pct', isFinite(+m.pct) ? +m.pct : 0).v }));
    out.mixByProgram = {}; if (f.mixByProgram && typeof f.mixByProgram === 'object') for (const p of PICK.program) if (Array.isArray(f.mixByProgram[p])) out.mixByProgram[p] = rows(f.mixByProgram[p]);
    if (Array.isArray(f.mix)) out.mix = f.mix.filter(m => m && typeof m === 'object' && typeof m.type === 'string').map(m => ({ type: m.type, sqft: inRange('mix_sqft', isFinite(+m.sqft) && +m.sqft > 0 ? +m.sqft : 1000).v, pct: inRange('mix_pct', isFinite(+m.pct) ? +m.pct : 0).v }));
    if (Array.isArray(f.preferred)) out.preferred = f.preferred.filter(id => LIB.designs.some(d => d.id === id));
    if (f.chosen && typeof f.chosen === 'object' && !Array.isArray(f.chosen)) out.chosen = f.chosen;
    return { state: out };
  }
  function applyState(st) {
    const { chosen, ...rest } = st; Object.assign(S, rest);
    S.res = null; S.pending = chosen || null; S.floorsSet = null; S.parkSel = null; S.unitSel = 0; S._unitFitted = null; S.selEdge = null; S.towerSel = 0; S.needsSearch = false; S.lastMixSig = null;
  }
  App.getProject = () => ({ pivotStudio: 1, savedAt: new Date().toISOString(), fit: save() });
  App.setProject = p => { // nothing changes unless the whole file reads: a bad file is refused with the reason
    const c = cleanState(p && typeof p === 'object' && p.fit ? p.fit : p); if (c.error) throw new Error(c.error);
    applyState(c.state); save(); renderInputs(); fitView(); refit(); renderOptions(); hud();
  };
  App.onMode.push(m => { if (m === 'fit') { view.draw(); } });
  App.onTheme = (prev => () => { prev && prev(); view.draw(); renderOptions(); })(App.onTheme);
  G.PivotFitUI = { S, view, refit, loadSite }; // console / test hook
  // ============================================================ boot
  (function boot() {
    let saved = null; try { saved = JSON.parse(App.lsGet('pivot-studio-fit') || 'null'); } catch (e) {}
    const c = saved ? cleanState(saved) : null; let ok = false;
    if (c && c.state) { try { applyState(c.state); renderInputs(); setView('site'); refit(); ok = true; } catch (e) { console.error(e); } }
    if (!ok) { // first visit, or a saved session that does not read: start from the SilverSky sample
      if (saved) App.flash('The saved session could not be read' + (c && c.error ? ' (' + c.error + ')' : '') + ': starting from the SilverSky sample', 6000);
      S.edges = []; setView('site'); loadSample(LIB.sites[0]); }
    renderOptions(); hud();
    G.PivotFitUI.ready = true;
  })();
})(window);
