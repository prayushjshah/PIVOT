# sheets_detect.py flat.pkl [--tol m] [--cell m] [--json out.json]
# Cluster flattened geometry into plans (connected components on a sparse occupancy grid), name them by nearby titles.
import sys, pickle, json, re, math, collections
import numpy as np

a = sys.argv
d = pickle.load(open(a[1], 'rb'))
TOL = float(a[a.index('--tol') + 1]) if '--tol' in a else 5.0
CELL = float(a[a.index('--cell') + 1]) if '--cell' in a else 2.5
SKIP_LAYERS = re.compile(r'^(defpoints|a - sheet|title|titleblock|sht1|title1|0-title)$', re.I)
polys = d['polys']
n = len(polys)
bb = np.zeros((n, 4))
for i, (lay, cl, pts, kind) in enumerate(polys):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    bb[i] = (min(xs), min(ys), max(xs), max(ys))
cx = (bb[:, 0] + bb[:, 2]) / 2; cy = (bb[:, 1] + bb[:, 3]) / 2
diag = np.hypot(bb[:, 2] - bb[:, 0], bb[:, 3] - bb[:, 1])
# robust extent
lo = np.percentile(np.c_[cx, cy], 0.2, axis=0); hi = np.percentile(np.c_[cx, cy], 99.8, axis=0)
ext_diag = float(np.hypot(*(hi - lo)))
use = np.ones(n, bool)
for i, (lay, cl, pts, kind) in enumerate(polys):
    if SKIP_LAYERS.match(lay):
        use[i] = False
big = diag > max(120.0, 0.35 * ext_diag)  # frames / borders / survey lines spanning many plans
use &= ~big
# sparse occupancy
occ = collections.defaultdict(list)
for i in np.nonzero(use)[0]:
    x0, y0, x1, y1 = bb[i]
    if (x1 - x0) / CELL * (y1 - y0) / CELL > 4000:  # very large element: mark only its outline cells
        cells = set()
        for (px, py) in polys[i][2]:
            cells.add((int(px // CELL), int(py // CELL)))
    else:
        cells = {(gx, gy) for gx in range(int(x0 // CELL), int(x1 // CELL) + 1) for gy in range(int(y0 // CELL), int(y1 // CELL) + 1)}
    for c in cells:
        occ[c].append(i)
R = max(1, int(math.ceil(TOL / CELL)))
cells = list(occ.keys())
cellset = set(cells)
lab = {}
comp = 0
for c in cells:
    if c in lab:
        continue
    comp += 1
    stack = [c]; lab[c] = comp
    while stack:
        gx, gy = stack.pop()
        for dx in range(-R, R + 1):
            for dy in range(-R, R + 1):
                nb = (gx + dx, gy + dy)
                if nb in cellset and nb not in lab:
                    lab[nb] = comp; stack.append(nb)
members = collections.defaultdict(set)
for c, ids in occ.items():
    members[lab[c]].update(ids)
comps = []
for k, ids in members.items():
    ids = np.fromiter(ids, int)
    x0, y0 = bb[ids, 0].min(), bb[ids, 1].min(); x1, y1 = bb[ids, 2].max(), bb[ids, 3].max()
    npts = int(sum(len(polys[i][2]) for i in ids))
    comps.append(dict(k=k, ids=ids, bbox=[x0, y0, x1, y1], npts=npts, nprim=len(ids)))
# drop specks; attach to nearest big comp if close
comps.sort(key=lambda c: -c['npts'])
mains = [c for c in comps if c['nprim'] >= 40 and (c['bbox'][2] - c['bbox'][0]) * (c['bbox'][3] - c['bbox'][1]) > 25]
texts = d['texts']
KEY = re.compile(r'plan|option|typology|floor|level|layout|site|stacking|villa|section|elevation|master|zone|ward|suite|refuge|cluster|concept|demarcation|proforma|package|ffl|basement|podium|sheet|scheme|tower', re.I)
STRONG = re.compile(r'plan|option|typology|floor|level|layout|stacking|ffl|refuge|ward|scheme|concept|demarcation|villas', re.I)
heights = sorted(t[4] for t in texts if t[4] > 0)
medh = heights[len(heights) // 2] if heights else 1
majors = sorted([t for t in texts if t[4] >= max(4 * medh, 0.6) and STRONG.search(t[1])], key=lambda t: -t[4])[:60]


def tscore(t, b):
    sc = t[4] * (3.0 if STRONG.search(t[1]) else 1.6 if KEY.search(t[1]) else 1.0)
    if re.search(r'title|anno-title', t[0], re.I):
        sc *= 3
    return sc


def title_for(b):
    w = b[2] - b[0]; h = b[3] - b[1]
    m = 0.3 * max(w, h) + 5
    cands = [t for t in texts if b[0] - m * 0.4 <= t[2] <= b[2] + m * 0.4 and b[1] - m <= t[3] <= b[3] + m and len(t[1]) < 120]
    best = max(cands, key=lambda t: tscore(t, b))[1] if cands else ''
    keys = []
    for t in sorted(cands, key=lambda t: -tscore(t, b)):
        if KEY.search(t[1]) and t[1] not in keys and len(t[1]) < 90:
            keys.append(t[1])
    # group title: nearest major title above / left of this plan
    cxp, cyp = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    grp = ''
    bestd = 1e18
    for t in majors:
        if t[1] == best:
            continue
        if t[3] < b[1] - 0.1 * h:
            continue
        dd = math.hypot(t[2] - cxp, (t[3] - cyp) * 1.5)
        if dd < bestd and dd < 6 * math.hypot(w, h) + 50:
            bestd = dd; grp = t[1]
    return best, keys[:6], grp


out = []
for c in mains:
    t, keys, grp = title_for(c['bbox'])
    b = c['bbox']
    out.append(dict(title=t, group=grp, keys=keys, bbox=[round(v, 2) for v in b], size=[round(b[2] - b[0], 1), round(b[3] - b[1], 1)], nprim=c['nprim'], npts=c['npts']))
out.sort(key=lambda o: (-o['bbox'][3], o['bbox'][0]))
print(f'{a[1].split("/")[-1]}: {len(out)} plans (tol {TOL} m), dropped {len(comps) - len(mains)} specks, {int(big.sum())} big frames')
for o in out:
    print(f"  {o['size'][0]:8.1f} x {o['size'][1]:7.1f}  prim={o['nprim']:6d} pts={o['npts']:7d}  @({o['bbox'][0]:.0f},{o['bbox'][1]:.0f})  [{o['group'][:40]}] {o['title'][:60]!r}")
if '--json' in a:
    json.dump(out, open(a[a.index('--json') + 1], 'w'), indent=0)
