# export_sheets.py <fileKey> <outdir>
# Turn a flattened drawing (flat/<key>.pkl) + detected plans (sheets/<key>.detect.json) into lazily loadable
# sheet files for the PIVOT studio: <outdir>/sheets/<key>-NNN.js  and a catalog fragment <outdir>/catalog/<key>.json
import sys, os, re, json, pickle, math, collections
import numpy as np
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

KEY, OUT = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..', '..', 'cad-build')  # Pivot/cad-build: flat/<key>.pkl and sheets/<key>.detect.json
d = pickle.load(open(os.path.join(ROOT, 'flat', KEY + '.pkl'), 'rb'))
plans = json.load(open(os.path.join(ROOT, 'sheets', KEY + '.detect.json')))
PROJECT = {'ss_pkg1': 'silversky', 'ss_pkg2': 'silversky', 'ss_big': 'silversky', 'lokhandwala': 'lokhandwala', 'merwanbaug': 'merwanbaug',
           'bandra': 'bandra', 'gridsel': 'bandra-gridsel', 'khar': 'khar-design', 'hospital': 'khar-hospital', 'nh5_units': 'nh5',
           'nh5_typ13': 'nh5', 'nh5_all': 'nh5', 'pawna': 'pawna', 'goodwill': 'goodwill', 'rnd_hotel': 'khar-hotel', 'rnd_bandra': 'bandra-concept'}[KEY]
FILE = os.path.basename(d['src'])

# semantic classes: (id, regex on layer name, rule-graph nodes this class evidences)
CLASSES = [
    ('boundary', r'bound|^plot|plot spa|fmb|stringent|demarc|^pl$|c-plot|site block|mr boundary|^bound', ['mp.plot_gross', 'mp.plot_net']),
    ('setback', r'setback|margin|building line|bldgline|podium line|envelope|^bl$|r\.l', ['mp.setback', 'reg.setback_req', 'mp.buildable']),
    ('road', r'road|drive|ramp|c-ramp|c-adj|gate|entry|exit|^ca$', ['reg.fire_drive', 'mp.ramp_len', 'mp.park_mode']),
    ('parking', r'park|car|small car|basement column|basement', ['mp.cars_level', 'mp.park_req', 'mp.ecs_area']),
    ('stair', r'stair|step', ['fp.stairs', 'fp.stair_each', 'fp.risers']),
    ('lift', r'lift', ['fp.lifts']),
    ('core', r'core|duct|shaft|z-mep|elv', ['fp.core_area']),
    ('wall', r'wall|cwall|hat wall|section-wall|build|a-wall|^wall', ['fp.bua', 'un.bua']),
    ('door', r'door', []),
    ('window', r'window|glaz|glass|wind|fins|railing|elevation', []),
    ('grid', r'grid|colum|colm|s-cols|s-arch|stru|pile|nta col', ['fp.col_bay']),
    ('area', r'area|carpet|construction|bua|calc|barea|a-room|room|z-', ['un.carpet', 'fp.carpet', 'fp.bua']),
    ('landscape', r'lawn|tree|green|landscape|hardscape|courtyard|pool|water|osr|lake|garden|aos|rg', ['mp.osr', 'mp.greenbelt']),
    ('terrain', r'contour|elev|esmajor|esminor|cvd|esgrid|escont|rock|spot|level|drain|lvl|sump|tbm', ['mp.v_slope', 'mp.z_steep_share']),
    ('furniture', r'furn|sani|fur|tub|^ac$|id_|tv|wardrob|kitchen|toilet', []),
    ('hatch', r'hatch|hacth|insul|\.$|^\.$', []),
    ('text', r'text|anno|tag|title|label|tex4|dim|attribute', []),
    ('other', r'', []),
]
CRE = [(c, re.compile(r, re.I), n) for c, r, n in CLASSES]
CLS_IDS = [c for c, _, _ in CLASSES]
_lc = {}


def cls_of(layer):
    if layer not in _lc:
        for c, rx, _ in CRE:
            if rx.search(layer):
                _lc[layer] = c
                break
    return _lc[layer]


SIMPL = {'furniture': 0.05, 'terrain': 0.25, 'hatch': 0.04, 'landscape': 0.05, 'parking': 0.03}
BUDGET = 160000  # points per sheet


def dp(pts, tol):
    if len(pts) <= 2 or tol <= 0:
        return pts
    ls = LineString(pts).simplify(tol, preserve_topology=False)
    c = list(ls.coords)
    return c if len(c) >= 2 else pts[:1] + pts[-1:]


polys = d['polys']
# primitive bboxes / centres
cen = np.zeros((len(polys), 2)); dia = np.zeros(len(polys))
for i, (lay, cl, pts, kind) in enumerate(polys):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    cen[i] = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)
    dia[i] = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
texts = d['texts']
tpos = np.array([(t[2], t[3]) for t in texts]) if texts else np.zeros((0, 2))
ins = d['inserts']
ipos = np.array([(r[2], r[3]) for r in ins]) if ins else np.zeros((0, 2))
taken = np.zeros(len(polys), bool)
AREA_RX = re.compile(r'(\d[\d,]*\.?\d*)\s*(sq\.?\s*ft|sqft|sft|sq\.?\s*m|sqm|sq\.?\s*mt|m²|m2|m�)', re.I)
CAR_RX = re.compile(r'(\d+)\s*cars?\b', re.I)
SCALE_NOTE = re.compile(r'\s*SCALE\s*[=:-]?\s*1\s*:\s*\d+.*$', re.I)
UNIT_BLOCK_RX = re.compile(r'(\d{3,4})')
catalog = []
os.makedirs(os.path.join(OUT, 'sheets'), exist_ok=True)
os.makedirs(os.path.join(OUT, 'catalog'), exist_ok=True)
order = sorted(range(len(plans)), key=lambda i: (-round(plans[i]['bbox'][3] / 20), plans[i]['bbox'][0]))
for rank, pi in enumerate(order):
    pl = plans[pi]
    x0, y0, x1, y1 = pl['bbox']
    pad = 0.5
    sel = np.nonzero((cen[:, 0] >= x0 - pad) & (cen[:, 0] <= x1 + pad) & (cen[:, 1] >= y0 - pad) & (cen[:, 1] <= y1 + pad) & ~taken)[0]
    taken[sel] = True
    sid = f'{KEY}-{rank + 1:03d}'
    layers = []; lidx = {}
    recs = []
    by_cls_pts = collections.Counter()
    for i in sel:
        lay, closed, pts, kind = polys[i]
        if dia[i] < 0.03:
            continue
        c = cls_of(lay)
        if kind == 'h' and c not in ('landscape', 'wall', 'parking', 'road', 'core', 'stair', 'boundary', 'setback'):
            c2 = 'hatch'
        else:
            c2 = c
        pts2 = dp(pts, SIMPL.get(c2, 0.01))
        recs.append((c2, lay, closed, pts2, kind, dia[i]))
        by_cls_pts[c2] += len(pts2)
    total = sum(by_cls_pts.values())
    dropped = {}
    for victim in ('furniture', 'hatch', 'terrain', 'text', 'other', 'window', 'door'):
        if total <= BUDGET:
            break
        # drop smallest elements of the victim class first
        vs = sorted([r for r in recs if r[0] == victim], key=lambda r: r[5])
        k = 0
        while total > BUDGET and k < len(vs):
            total -= len(vs[k][3]); k += 1
        if k:
            drop = set(id(r) for r in vs[:k])
            recs = [r for r in recs if id(r) not in drop]
            dropped[victim] = k
    # encode
    ox, oy = x0, y0
    data = []
    for c2, lay, closed, pts2, kind, _ in recs:
        if lay not in lidx:
            lidx[lay] = len(layers); layers.append([lay, cls_of(lay)])
        q = [(int(round((p[0] - ox) * 100)), int(round((p[1] - oy) * 100))) for p in pts2]
        flat = [CLS_IDS.index(c2), lidx[lay], (1 if closed else 0) + (2 if kind == 'h' else 0), len(q), q[0][0], q[0][1]]
        px, py = q[0]
        for (qx, qy) in q[1:]:
            flat += [qx - px, qy - py]; px, py = qx, qy
        data += flat
    # texts inside plan (+ small margin for titles)
    m = 0.06 * max(x1 - x0, y1 - y0) + 2
    tsel = np.nonzero((tpos[:, 0] >= x0 - m) & (tpos[:, 0] <= x1 + m) & (tpos[:, 1] >= y0 - m) & (tpos[:, 1] <= y1 + m))[0] if len(tpos) else []
    tx = []
    for j in tsel:
        lay, s, tx_, ty_, h, rot = texts[j]
        if len(s) > 160:
            s = s[:157] + '...'
        tx.append([s, int(round((tx_ - ox) * 100)), int(round((ty_ - oy) * 100)), round(max(h, 0.05), 3), round(rot, 1), cls_of(lay)])
    if len(tx) > 5000:
        tx.sort(key=lambda t: -t[3]); tx = tx[:5000]
    # inserts / measurements
    isel = np.nonzero((ipos[:, 0] >= x0) & (ipos[:, 0] <= x1) & (ipos[:, 1] >= y0) & (ipos[:, 1] <= y1))[0] if len(ipos) else []
    bcount = collections.Counter(ins[j][0] for j in isel if ins[j][7] == 0)
    cars = sum(n for b, n in bcount.items() if re.search(r'car', b, re.I) and not re.search(r'lift', b, re.I))
    meas = []
    if cars:
        meas.append(dict(k='cars', label='Car stalls (blocks)', value=cars, unit='cars', nodes=['mp.cars_level', 'mp.upper_cars', 'mp.park_req']))
    # plot: largest closed boundary polygon
    best = None
    for c2, lay, closed, pts2, kind, _ in recs:
        if c2 == 'boundary' and closed and len(pts2) >= 3:
            try:
                a = Polygon(pts2).area
            except Exception:
                continue
            if best is None or a > best[0]:
                best = (a, pts2)
    if best and best[0] > 50:
        meas.append(dict(k='plot', label='Largest boundary polygon', value=round(best[0], 1), unit='sqm', nodes=['mp.plot_gross']))
    # building footprints from walls (skip huge sheets)
    wall_pts = sum(len(r[3]) for r in recs if r[0] in ('wall', 'window', 'door', 'core', 'stair', 'lift'))
    if 0 < wall_pts < 70000:
        segs = []
        for c2, lay, closed, pts2, kind, _ in recs:
            if c2 in ('wall', 'window', 'door', 'core', 'stair', 'lift') and kind != 'h':
                if len(pts2) >= 2:
                    segs.append(LineString(pts2).buffer(0.45, cap_style=2, join_style=2, resolution=2))
        if segs:
            try:
                U = unary_union(segs)
                parts = list(U.geoms) if hasattr(U, 'geoms') else [U]
                fps = []
                for pp in parts:
                    shell = Polygon(pp.exterior).buffer(-0.45, join_style=2)
                    if shell.is_empty or shell.area < 40:
                        continue
                    if shell.geom_type == 'MultiPolygon':
                        shell = max(shell.geoms, key=lambda g: g.area)
                    fps.append(shell.simplify(0.05))
                fps.sort(key=lambda g: -g.area)
                fps = fps[:24]
                if fps:
                    outl = []
                    for g in fps:
                        bx = g.minimum_rotated_rectangle
                        cs = list(bx.exterior.coords)
                        e1 = math.dist(cs[0], cs[1]); e2 = math.dist(cs[1], cs[2])
                        outl.append(dict(area=round(g.area, 1), L=round(max(e1, e2), 2), W=round(min(e1, e2), 2),
                                         ring=[[int(round((x - ox) * 100)), int(round((y - oy) * 100))] for x, y in list(g.exterior.coords)[:-1]]))
                    gaps = []
                    for a_ in range(len(fps)):
                        for b_ in range(a_ + 1, len(fps)):
                            dd = fps[a_].distance(fps[b_])
                            if dd < 40:
                                gaps.append([a_, b_, round(dd, 2)])
                    meas.append(dict(k='footprints', label='Building footprints (from walls)', value=len(fps), unit='nos', nodes=['fp.bua', 'fp.L', 'fp.W'], outlines=outl, gaps=gaps))
                    if gaps:
                        meas.append(dict(k='b2b', label='Smallest gap between buildings', value=min(g[2] for g in gaps), unit='m', nodes=['mp.b2b_avail', 'reg.b2b_req']))
            except Exception as ex:
                pass
    # text values
    vals = []
    for t in tx:
        s = t[0]
        mm = AREA_RX.search(s)
        if mm and len(s) < 90:
            num = float(mm.group(1).replace(',', '')) if mm.group(1).replace(',', '').replace('.', '', 1).isdigit() else None
            unit = 'sqft' if re.search(r'ft|sft', mm.group(2), re.I) else 'sqm'
            nodes = ['un.carpet_sqft'] if unit == 'sqft' and num and num < 6000 else ['mp.plot_gross'] if num and num > 5000 else ['un.carpet']
            if re.search(r'rera|carpet', s, re.I): nodes = ['un.carpet_sqft' if unit == 'sqft' else 'un.carpet']
            if re.search(r'fsi', s, re.I): nodes = ['fp.fsi', 'mp.fsi_area']
            if re.search(r'construction', s, re.I): nodes = ['fp.bua']
            if re.search(r'osr|o\.s\.r', s, re.I): nodes = ['mp.osr']
            if re.search(r'\brg\b|recreat', s, re.I): nodes = ['mp.osr']
            if re.search(r'aos|amenit', s, re.I): nodes = ['reg.aos_pct']
            if re.search(r'green', s, re.I): nodes = ['mp.greenbelt']
            if re.search(r'podium', s, re.I): nodes = ['mp.upper_cars']
            vals.append([s, num, unit, nodes])
        elif CAR_RX.search(s) and len(s) < 80:
            vals.append([s, float(CAR_RX.search(s).group(1)), 'cars', ['mp.upper_cars', 'mp.cars_level']])
    seen = set(); vals2 = []
    for v in vals:
        if v[0] not in seen:
            seen.add(v[0]); vals2.append(v)
    meas.append(dict(k='labels', label='Area / count labels on the sheet', value=len(vals2), unit='labels', items=vals2[:80]))
    cls_present = sorted({r[0] for r in recs}, key=CLS_IDS.index)
    title = pl.get('title') or ''
    if SCALE_NOTE.search(title):  # a scale caption is not a name: the floor label the sheet is grouped under is
        title = pl.get('group') or SCALE_NOTE.sub('', title).strip()
    sheet = dict(id=sid, project=PROJECT, file=FILE, title=title, group=pl.get('group', ''), keys=pl.get('keys', []),
                 origin=[round(ox, 3), round(oy, 3)], size=[round(x1 - x0, 2), round(y1 - y0, 2)],
                 layers=layers, classes=CLS_IDS, data=data, texts=tx, blocks=bcount.most_common(40), meas=meas, dropped=dropped,
                 npts=int(sum(len(r[3]) for r in recs)))
    with open(os.path.join(OUT, 'sheets', sid + '.js'), 'w', encoding='utf-8') as f:
        f.write('PIVOT_SHEET(' + json.dumps(sheet, separators=(',', ':'), ensure_ascii=False) + ');\n')
    catalog.append(dict(id=sid, project=PROJECT, file=FILE, title=title, group=pl.get('group', ''), size=sheet['size'], origin=sheet['origin'],
                        npts=sheet['npts'], classes=cls_present, meas=[dict(k=mm_['k'], label=mm_['label'], value=mm_['value'], unit=mm_['unit'], nodes=mm_.get('nodes', [])) for mm_ in meas],
                        kb=round(os.path.getsize(os.path.join(OUT, 'sheets', sid + '.js')) / 1024)))
json.dump(dict(classes=[dict(id=c, nodes=n) for c, _, n in CLASSES], sheets=catalog), open(os.path.join(OUT, 'catalog', KEY + '.json'), 'w'))
print(f'{KEY}: {len(catalog)} sheets, {sum(c["kb"] for c in catalog)} KB, pts {sum(c["npts"] for c in catalog)}')
