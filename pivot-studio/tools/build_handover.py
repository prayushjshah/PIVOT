"""Build the PIVOT floor-plan skill: everything PIVOT read from the drawings, packed for another Claude session.

    python -P tools/build_handover.py [out_dir]          # default ../handover/pivot-floorplans

Writes into out_dir (next to the hand-written SKILL.md, references/*.md and scripts/ already there):
  data/plates.json          the drawn tower floor plates: outline, units schedule, cores, common space, notes
  data/units.json           every drawn unit with its rooms (name, type, polygon), façade, frontage, depth, carpet
  data/linework/<plate>.json   the exact linework of each plate (walls, doors, windows, furniture...) and its texts
  data/room_sizes.json      room sizes read from every sized room label on the 445 sheets, by type
  data/room_labels.json     those labels themselves (project, sheet, text, type, size)
  data/unit_profiles.json   per unit type: carpet, frontage, depth, room counts across the drawn units
  data/rules/ data/knowledge/ data/approval/   the rule graph, the drawing digests, the approval-tower rule set
  images/plates/*.png, images/units/*.png, images/unit_drawings/*.png   the precedents, drawn
  references/catalogue-plates.md, catalogue-units.md, room-sizes.md, rule-graph.md, drawing-digests.md
  engine/                   the PIVOT Studio fitting engine (node), with its library, rules and the library's sheets
"""
import glob, json, math, os, re, shutil, statistics, sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE); PIVOT = os.path.dirname(APP)
sys.path.insert(0, HERE)
import plate_segment as PS  # noqa: E402
import room_labels as RL  # noqa: E402

OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(PIVOT, 'handover', 'pivot-floorplans')
sys.path.insert(0, os.path.join(OUT, 'scripts'))
import pivotlib as PL  # noqa: E402
import render as RD  # noqa: E402

SQFT = 10.7639
VILLA = {'nh5', 'pawna', 'goodwill'}


def dedupe_rooms(rooms):
    """Drop a room that lies mostly (over half its area) inside a larger room of the same unit: a face read twice."""
    from shapely.geometry import Polygon
    keep = []
    for r in sorted(rooms, key=lambda r: -r['area']):
        g = Polygon(r['poly']).buffer(0)
        if not any(g.intersection(Polygon(k['poly']).buffer(0)).area > 0.5 * max(g.area, 1e-6) for k in keep):
            keep.append(r)
    return keep


def js(path):
    s = open(path, encoding='utf-8').read(); return json.loads(s[s.index('=') + 1:].strip().rstrip(';'))


def sheet(sid):
    s = open(os.path.join(APP, 'data', 'sheets', sid + '.js'), encoding='utf-8').read(); return json.loads(s[len('PIVOT_SHEET('):s.rstrip().rfind(')')])


def r2(P, k=3):
    return [[round(p[0], k), round(p[1], k)] for p in P]


def ext(P, u):
    """Extent of a polygon along a direction (frontage: along the façade; depth: along its normal)."""
    v = [p[0] * u[0] + p[1] * u[1] for p in P]; return round(max(v) - min(v), 2)


def pct(v, q):
    v = sorted(v); return v[min(len(v) - 1, max(0, int(round(q * (len(v) - 1)))))] if v else None


def main():
    L = js(os.path.join(APP, 'data', 'library.js')); CAT = js(os.path.join(APP, 'data', 'catalog.js'))
    for d in ('data/linework', 'data/rules', 'data/knowledge', 'data/approval', 'images/plates', 'images/units', 'images/unit_drawings', 'references', 'engine'):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)

    # ---- plates, units, linework
    plates, units = [], []
    for d in L['designs']:
        ring = d['ring']; redges = PL.edges(ring)
        plates.append(dict(id=d['id'], name=d['name'], typology=d['typology'], family=d['family'], program=d.get('program', 'Residential'), source=d['source'], project=d['project'],
                           sheet=d['sheet'], schedule=d['units'], units_per_floor=d['upf'], f2f=d['f2f'], lifts=d['lifts'], stairs=d['stairs'], n_cores=d['cores'],
                           outline=r2(ring), area_sqm=d['area'], length_m=d['L'], width_m=d['W'], carpet_sqm=d['carpet_sqm'], efficiency=d['efficiency'],
                           cores=[dict(box=[round(v, 3) for v in c['box']], lifts=c['lifts'], stairs=c['flights'], source=c['source']) for c in d['cores']],
                           common=[r2(p) for p in d.get('public', [])], stated=d.get('stated'), note=d['note'], how_read=d['segmented']['how'],
                           units=[f"{d['id']}:{s['id']}" for s in d['slots']]))
        for s in d['slots']:
            fac = [r2(e) for e in PL.edges(s['poly']) if math.dist(*e) > 0.2 and PL.shared_length([e], redges, tol=0.45) >= 0.5 * math.dist(*e)]
            rooms = []
            for r in s.get('rooms', []):
                nm = ' '.join(str(r.get('name') or '').split())
                if nm:
                    t = PL.room_type(nm)
                else:  # an unnamed room: a shaft when tiny, a passage when long and narrow, else just a room
                    w, l = PL.dims(r['poly'])
                    t = 'shaft' if r['area'] < 1.2 else 'passage' if w <= 1.5 and l >= 2.5 * w else 'room'
                rooms.append(dict(name=nm or f'({t if t != "room" else "unnamed"})', type=t, area=round(r['area'], 2), poly=r2(r['poly'])))
            rooms = [r for r in rooms if PL.inside(PL.centroid(r['poly']), s['clip'])]  # a room the segmentation also gave a neighbour
            rooms = dedupe_rooms(rooms)
            o_sq = PL.area(s['poly']) * SQFT; r_sq = sum(r['area'] for r in rooms if r['type'] != 'balcony') * SQFT
            basis = 'outline' if abs(o_sq / s['sqft'] - 1) <= abs(r_sq / s['sqft'] - 1) else 'rooms'  # how this drawing states carpet: whichever matches it
            units.append(dict(id=f"{d['id']}:{s['id']}", carpet_basis=basis, plate=d['id'], plate_name=d['name'], typology=d['typology'], program=d.get('program', 'Residential'),
                              project=d['project'], source=s.get('source', ''), type=s['type'], sqft=s['sqft'], carpet_sqm=s['carpet'], area_sqm=s['area'],
                              frontage_m=ext(s['poly'], (-s['g'][1], s['g'][0])), depth_m=ext(s['poly'], s['g']), facade_on_open_air_m=round(sum(math.dist(*e) for e in fac), 2), facade_normal=s['g'], poly=r2(s['poly']), clip=r2(s['clip']), facade=fac,
                              named_share=round(sum(r['area'] for r in rooms if not r['name'].startswith('(')) / max(1e-6, sum(r['area'] for r in rooms)), 2), rooms=rooms))
        P = PS.load_plate(d['id'])  # furniture on wall layers already set aside as furniture
        lines = [dict(c=p['c'], p=r2(p['p'], 2), cl=bool(p.get('cl'))) for p in P['prims'] if len(p['p']) >= 2]
        texts = [[t[0], round(t[1], 2), round(t[2], 2)] for t in P['texts']]
        json.dump(dict(plate=d['id'], frame='plate-local metres (origin = plate centroid), same as plates.json / units.json', lines=lines, texts=texts),
                  open(os.path.join(OUT, 'data', 'linework', d['id'] + '.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    json.dump(plates, open(os.path.join(OUT, 'data', 'plates.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(units, open(os.path.join(OUT, 'data', 'units.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    json.dump(dict(units=L['units'], sites=L['sites']), open(os.path.join(OUT, 'data', 'unit_drawings_and_sites.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print(f'{len(plates)} plates, {len(units)} units, {sum(len(u["rooms"]) for u in units)} rooms')

    # ---- room sizes from every sized room label on every sheet
    labels = []
    for f in sorted(glob.glob(os.path.join(APP, 'data', 'sheets', '*.js'))):
        s = sheet(os.path.basename(f)[:-3]); labels += RL.labels_of_sheet(s)
    for r in labels:
        r['context'] = 'villa' if r['project'] in VILLA else 'apartment'
    json.dump(labels, open(os.path.join(OUT, 'data', 'room_labels.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    sizes = {}
    for ctx in ('apartment', 'villa'):
        by = defaultdict(dict)
        for r in labels:
            if r['context'] == ctx:
                by[r['type']].setdefault((r['project'], r['w'], r['d']), r)  # each distinct size once per project
        sizes[ctx] = {}
        for t, D in by.items():
            v = list(D.values()); A = [x['area'] for x in v]; S = [x['w'] for x in v]; G = [x['d'] for x in v]
            sizes[ctx][t] = dict(n=len(v), area_p10=pct(A, .1), area_med=round(statistics.median(A), 2), area_p90=pct(A, .9), short_p10=pct(S, .1), short_med=round(statistics.median(S), 2),
                                 long_med=round(statistics.median(G), 2), projects=sorted({x['project'] for x in v}), examples=[x['text'] for x in sorted(v, key=lambda x: x['area'])[::max(1, len(v) // 6)]][:6])
    json.dump(sizes, open(os.path.join(OUT, 'data', 'room_sizes.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print(f'{len(labels)} sized room labels; apartment types {len(sizes["apartment"])}, villa types {len(sizes["villa"])}')

    # ---- unit type profiles (units whose rooms are mostly named)
    prof = {}
    byt = defaultdict(list)
    for u in units:
        byt[re.sub(r'\s+', '', u['type']).upper()].append(u)
    for k, U in byt.items():
        N = [u for u in U if u['named_share'] >= 0.6]
        cnt = lambda u, ts: sum(1 for r in u['rooms'] if r['type'] in ts)
        p = dict(n_units=len(U), plates=sorted({u['plate'] for u in U}), sqft_min=min(u['sqft'] for u in U), sqft_med=statistics.median(u['sqft'] for u in U), sqft_max=max(u['sqft'] for u in U),
                 frontage_med=round(statistics.median(u['frontage_m'] for u in U), 2), depth_med=round(statistics.median(u['depth_m'] for u in U), 2),
                 carpet_to_outline=round(statistics.median(u['carpet_sqm'] / max(1e-6, u['area_sqm']) for u in U), 3), n_named=len(N))
        if N:
            for nm, ts in (('bedrooms', ('bedroom', 'master_bedroom')), ('toilets', ('toilet',)), ('balconies', ('balcony',)), ('kitchens', ('kitchen',))):
                c = [cnt(u, ts) for u in N]; p[f'{nm}_min'] = min(c); p[f'{nm}_med'] = statistics.median(c); p[f'{nm}_max'] = max(c)
        prof[k] = p
    json.dump(prof, open(os.path.join(OUT, 'data', 'unit_profiles.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)

    # ---- rules, digests, approval set
    shutil.copy(os.path.join(PIVOT, 'pivot-rules', 'rules', 'pivot_rules.json'), os.path.join(OUT, 'data', 'rules', 'pivot_rules.json'))
    for f in glob.glob(os.path.join(PIVOT, 'pivot-rules', 'knowledge', '*.json')):
        shutil.copy(f, os.path.join(OUT, 'data', 'knowledge'))
    AP = os.path.join(PIVOT, 'approval-intervention')
    if os.path.isdir(AP):
        shutil.copy(os.path.join(AP, 'rules', 'approval_rules.json'), os.path.join(OUT, 'data', 'approval'))
        for f in glob.glob(os.path.join(AP, 'source', '*.json')) + glob.glob(os.path.join(AP, 'source', '*.png')):
            shutil.copy(f, os.path.join(OUT, 'data', 'approval'))

    # ---- images
    for p in plates:
        plan = PL.plate_plan(p['id'])
        RD.render_png(plan, os.path.join(OUT, 'images', 'plates', p['id'] + '.png'), title=f"{p['id']}: {p['name']} ({p['source']})", dpi=110)
    seen = set()
    for u in units:
        k = (u['plate'], re.sub(r'\s+', '', u['type']).upper(), u['sqft'])
        if k in seen:
            continue
        seen.add(k); u['image'] = f"images/units/{u['id'].replace(':', '_')}.png"
        RD.render_png(PL.unit_plan(u['id']), os.path.join(OUT, u['image']), dpi=100)
    json.dump(units, open(os.path.join(OUT, 'data', 'units.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    for ud in L['units']:
        draw_sheet(sheet(ud['sheet']), os.path.join(OUT, 'images', 'unit_drawings', ud['id'] + '.png'), f"{ud['id']}: {ud['name']} ({ud['source']})")
    print(f'images: {len(plates)} plates, {len(seen)} units, {len(L["units"])} unit drawings')

    # ---- engine (node): the app's fitting engine with its data
    E = os.path.join(OUT, 'engine')
    for sub in ('js', 'data', 'data/sheets', 'tools'):
        os.makedirs(os.path.join(E, sub), exist_ok=True)
    for f in ('js/geom.js', 'js/rules-engine.js', 'js/fit.js', 'data/library.js', 'data/rules.js', 'tools/fit_cli.js'):
        shutil.copy(os.path.join(APP, f), os.path.join(E, f))
    for sid in {d['sheet'] for d in L['designs']} | {s['sheet'] for s in L['sites'] if s.get('sheet')}:
        shutil.copy(os.path.join(APP, 'data', 'sheets', sid + '.js'), os.path.join(E, 'data', 'sheets'))
    test = os.path.join(PIVOT, 'test-sites', 'test-site-01.brief.json')
    if os.path.exists(test):
        shutil.copy(test, os.path.join(E, 'example-brief.json'))

    # ---- generated references
    write_refs(plates, units, sizes, prof, labels)


def draw_sheet(s, out, title):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    by = defaultdict(list)
    for c, cl, pts in decode(s):
        by[c].append(pts + ([pts[0]] if cl else []))
    W, H = s['size']; k = min(14, max(6, 0.25 * max(W, H)))
    fig, ax = plt.subplots(figsize=(k, k * H / max(W, 1) + 0.5))
    for c, segs in by.items():
        if c in ('hatch', 'text'):
            continue
        col, w = RD.LINE.get(c, ('#999', 0.35)); ax.add_collection(LineCollection(segs, colors=col, linewidths=w))
    for t in s['texts']:
        if PL.room_type(t[0]) != 'room' or RL.size_of(str(t[0])):
            ax.text(t[1] / 100, t[2] / 100, str(t[0])[:36], fontsize=5, color='#8a4b14')
    ax.set_xlim(0, W); ax.set_ylim(0, H); ax.set_aspect('equal'); ax.axis('off'); ax.set_title(title, fontsize=9, loc='left')
    fig.tight_layout(); fig.savefig(out, dpi=100); plt.close(fig)


def decode(s):
    D = s['data']; i = 0
    while i < len(D):
        ci, li, fl, n = D[i:i + 4]; x, y = D[i + 4], D[i + 5]; i += 6; pts = [(x / 100, y / 100)]
        for _ in range(n - 1):
            x += D[i]; y += D[i + 1]; i += 2; pts.append((x / 100, y / 100))
        yield s['classes'][ci], bool(fl & 1), pts


def md_table(rows, head):
    return '\n'.join(['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)] + ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows])


def write_refs(plates, units, sizes, prof, labels):
    R = os.path.join(OUT, 'references')
    # plates
    o = ['# Drawn floor plates (generated by build_handover.py)', '',
         'Every plate is a real typical floor from the drawing sets, read from its DXF vectors. Coordinates in `data/plates.json` are plate-local metres '
         '(origin = plate centroid). Load one with `pivotlib.plate_plan(id)`; its picture is `images/plates/<id>.png`.', '',
         md_table([(p['id'], p['typology'], p['program'], f"{p['length_m']:.1f} × {p['width_m']:.1f}", f"{p['area_sqm']:.0f}", p['units_per_floor'],
                    ' + '.join(f"{u['n']}×{u['type']} {u['sqft']}" for u in p['schedule']), f"{p['efficiency']:.2f}", f"{p['lifts']}/{p['stairs']}", p['f2f'], p['source'])
                   for p in plates], ['id', 'typology', 'programme', 'L × W m', 'plate m²', 'units/fl', 'schedule (sqft carpet)', 'carpet/plate', 'lifts/stairs', 'f2f m', 'source']), '']
    for p in plates:
        o += [f"## {p['id']} · {p['name']}", '', f"![{p['id']}](../images/plates/{p['id']}.png)", '',
              f"- **Typology:** {p['typology']} ({p['program']}), from {p['source']} (sheet `{p['sheet']}`).",
              f"- **Plate:** {p['length_m']:.2f} × {p['width_m']:.2f} m, {p['area_sqm']:.1f} m²; carpet {p['carpet_sqm']:.1f} m² ({p['efficiency']:.0%} of the plate); floor to floor {p['f2f']} m.",
              f"- **Units:** " + '; '.join(f"{u['n']} × {u['type']} {u['sqft']} sqft" + (f" ({u['note']})" if u.get('note') else '') for u in p['schedule']) + '.',
              f"- **Cores:** {p['lifts']} lifts, {p['stairs']} stairs drawn; read as " + '; '.join(f"{c['box'][2] - c['box'][0]:.1f} × {c['box'][3] - c['box'][1]:.1f} m ({c['lifts']} lift shafts, {c['stairs']} flights)" for c in p['cores']) + '.',
              f"- **Read from the drawing as:** {p['how_read']}.", f"- **Note:** {p['note']}", '']
    open(os.path.join(R, 'catalogue-plates.md'), 'w', encoding='utf-8').write('\n'.join(o))
    # units
    o = ['# Drawn units (generated by build_handover.py)', '',
         'Each row is one distinct drawn unit (identical repeats on a plate are listed once). `id` loads with `pivotlib.unit_plan(id)`. '
         'Frontage = façade length the unit takes; depth = from façade to corridor. Rooms list the drawing\'s own room names (unnamed rooms are omitted here).', '']
    seen = set(); rows = []
    for u in sorted(units, key=lambda u: (re.sub(r'\s+', '', u['type']).upper(), u['sqft'])):
        k = (u['plate'], u['type'], u['sqft'])
        if k in seen:
            continue
        seen.add(k)
        rr = ', '.join(f"{r['name'][:22]} {r['area']:.1f}" for r in u['rooms'] if not r['name'].startswith('('))
        rows.append((u['id'], u['type'], u['sqft'], f"{u['carpet_sqm']:.1f}", f"{u['frontage_m']:.1f}", f"{u['depth_m']:.1f}", u['typology'], rr or '(rooms unnamed on the drawing)', f"![](../{u['image']})" if u.get('image') else ''))
    o.append(md_table(rows, ['id', 'type', 'sqft', 'carpet m² (measured)', 'frontage m', 'depth m', 'typology', 'rooms (m²)', 'image']))
    o += ['', '## Unit type profiles', '', md_table([(k, p['n_units'], f"{p['sqft_min']}–{p['sqft_max']}", p['frontage_med'], p['depth_med'], p.get('bedrooms_med', '–'), p.get('toilets_med', '–'), p.get('balconies_med', '–'), p['n_named'])
                                                     for k, p in sorted(prof.items())], ['type', 'units', 'sqft', 'frontage med m', 'depth med m', 'bedrooms', 'toilets', 'balconies', 'units with named rooms'])]
    open(os.path.join(R, 'catalogue-units.md'), 'w', encoding='utf-8').write('\n'.join(o))
    # room sizes
    o = ['# Room sizes from the drawings (generated by build_handover.py)', '',
         f'{len(labels)} sized room labels ("BEDROOM 3.75 X 3.50", "LIVING" + "2.6x4.05", 12\'0" X 14\'0") were read from the 445 exported sheets. '
         'Each distinct size is counted once per project, so repeated sheets do not weigh more. Areas in m², sides in m. '
         'Apartment = the tower projects (SilverSky, Lokhandwala, Merwanbaug, Bandra, Khar, hospital, hotel); villa = NH5, Pawna, Good Will.', '',
         'Code minimums (NBC 2016 Part 3, used by `check.py`): main habitable room 9.5 m² and 2.4 m wide; other habitable rooms 7.5 m², 2.1 m; '
         'kitchen 5.0 m², 1.8 m (7.5 m², 2.1 m when it is also the dining); bath + WC 2.8 m², 1.2 m; WC 1.1 m², 0.9 m.', '']
    for ctx in ('apartment', 'villa'):
        o += [f'## {ctx.title()}s', '', md_table([(t, v['n'], v['area_p10'], v['area_med'], v['area_p90'], v['short_p10'], v['short_med'], v['long_med'], '; '.join(v['examples'][:3]))
                                                   for t, v in sorted(sizes[ctx].items(), key=lambda kv: -kv[1]['n'])],
                                                  ['type', 'distinct sizes', 'area p10', 'area median', 'area p90', 'short side p10', 'short median', 'long median', 'examples']), '']
    open(os.path.join(R, 'room-sizes.md'), 'w', encoding='utf-8').write('\n'.join(o))
    # rule graph
    G = json.load(open(os.path.join(PIVOT, 'pivot-rules', 'rules', 'pivot_rules.json'), encoding='utf-8'))
    N = {n['id']: n for n in G['nodes']}
    o = ['# PIVOT rule graph (generated by build_handover.py from data/rules/pivot_rules.json)', '', G['meta'].get('description', ''), '',
         'Scales: room → unit → floorplate → masterplan → regulation. Inputs are what the architect edits; derived nodes recompute from formulas; '
         'checks compare a derived value with a limit. Relations say what drives what, with evidence from the drawings.', '']
    for sc in G['scales']:
        o += [f"## {sc['label']} ({sc['id']})", '']
        for n in [n for n in G['nodes'] if n.get('scale') == sc['id']]:
            v = n.get('value'); f = n.get('formula')
            o.append(f"- **{n['label']}** `{n['id']}` ({n.get('kind', '')}{', ' + n['unit'] if n.get('unit') else ''})" + (f" = {v}" if v not in (None, '') else '') +
                     (f" — formula `{f}`" if f else '') + (f": {n['desc']}" if n.get('desc') else ''))
        o.append('')
    o += ['## Relations', '']
    for e in G['edges']:
        a, b = N.get(e['from'], {}).get('label', e['from']), N.get(e['to'], {}).get('label', e['to'])
        ev = '; '.join(f"{x.get('project', '')}: {x.get('note', '')}" for x in e.get('evidence', []))[:300]
        o.append(f"- {a} → {b} ({e['type']}{', ' + e['sign'] if e.get('sign') else ''}, {e.get('confidence', '')}): {e.get('rule', '')}" + (f" *Evidence:* {ev}" if ev else ''))
    o += ['', '## Projects', '']
    for p in G.get('projects', []):
        o.append(f"- **{p['name']}** ({p.get('location', '')}; {p.get('type', '')}): " + ' '.join(p.get('facts', [])))
    open(os.path.join(R, 'rule-graph.md'), 'w', encoding='utf-8').write('\n'.join(o))
    # digests
    o = ['# What was read from each drawing set (generated from data/knowledge/*.json)', '']
    for f in sorted(glob.glob(os.path.join(PIVOT, 'pivot-rules', 'knowledge', '*.json'))):
        K = json.load(open(f, encoding='utf-8')); o += [f'## {os.path.basename(f)[:-5]}', '']
        o += ['### Relationships found', ''] + [f"- **{r.get('from', '')} → {r.get('to', '')}** ({r.get('kind', '')}): {r.get('rule', '')}" + (f" `{r['numeric']}`" if r.get('numeric') else '') for r in K.get('relationships', [])]
        o += ['', '### What changed between options, and what changed because of it', ''] + [f"- {d.get('project', '')} {' vs '.join(map(str, d.get('options', [])))}: {d.get('changed', '')} → " + ' '.join(map(str, d.get('consequences', []))) for d in K.get('option_diffs', [])]
        o += ['', '### Notes', ''] + [f'- {n if isinstance(n, str) else json.dumps(n, ensure_ascii=False)}' for n in K.get('notes', [])] + ['']
    open(os.path.join(R, 'drawing-digests.md'), 'w', encoding='utf-8').write('\n'.join(o))


if __name__ == '__main__':
    main()
