"""PIVOT floor-plan toolkit: the drawn precedents, a plan format, geometry, and the edits an architect makes.

Pure Python 3.8+ (no dependencies). render.py needs matplotlib for PNG (SVG works without it); check.py uses shapely if
present for exact room widths.

A *plan* is a dict (saved as JSON), all coordinates in metres:

    {"pivot_plan": 1, "name": "...", "kind": "unit" | "plate",
     "outline": [[x, y], ...],                      # inside face of the external walls (unit) or the plate's outer face
     "facade":  [[[x, y], [x, y]], ...],            # outline segments on the open air (windows can go here)
     "rooms":   [{"name": "Bedroom 1", "type": "bedroom", "poly": [[x, y], ...]}, ...],
     "units":   [{"id": "U1", "type": "2BHK", "sqft": 775, "poly": [...]}],   # plates only
     "cores":   [{"box": [x0, y0, x1, y1], "lifts": 2, "stairs": 1}],          # plates only
     "lines":   [{"c": "wall", "p": [[x, y], ...], "cl": false}, ...],        # the drawn linework (optional)
     "texts":   [["BEDROOM 3.75 X 3.50", x, y], ...],
     "meta":    {...}}

Room types: see ROOM_TYPES. Line classes: wall, window, door, stair, lift, core, furniture, area, grid, other.
"""
import json, math, os, re, copy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, 'data')
SQFT = 10.7639  # sqft per sqm

ROOM_TYPES = ['bedroom', 'master_bedroom', 'living', 'dining', 'living_dining', 'kitchen', 'toilet', 'utility', 'balcony', 'foyer',
              'passage', 'study', 'pooja', 'store', 'dress', 'servant', 'pantry', 'studio', 'student_room', 'ward_room', 'hotel_room',
              'office', 'shop', 'lift_lobby', 'lift', 'staircase', 'refuge', 'shaft', 'room']
HABITABLE = {'bedroom', 'master_bedroom', 'living', 'dining', 'living_dining', 'kitchen', 'study', 'studio', 'student_room', 'ward_room', 'hotel_room', 'office', 'servant'}
_TYPE_RX = [  # room names on the drawings -> type (first match wins)
    ('lift_lobby', r'lift\s*lobby|stair(case)?\s*lobby|^lobby'), ('lift', r'\blift\b'), ('staircase', r'stair'), ('refuge', r'refuge'),
    ('master_bedroom', r'master\s*bed|\bm\.?\s*bed|\bmbr\b'), ('living_dining', r'living\s*[/&+-]\s*dining|livingdining'),
    ('bedroom', r'bed'), ('living', r'living|drawing\s*room|lounge|family'), ('dining', r'dining'), ('kitchen', r'kitchen'),
    ('toilet', r'toilet|bath|\bw\.?c\b|powder'), ('utility', r'utility|wash|dry\s*balc'), ('balcony', r'balcony|deck|sit\s*-?out|verandah'),
    ('foyer', r'foyer|entrance|entry'), ('passage', r'passage|corridor'), ('study', r'study'), ('pooja', r'pooja|puja|prayer'),
    ('store', r'store|storage'), ('dress', r'dress|walk\s*-?in|wardrobe'), ('servant', r'servant|maid|staff'), ('pantry', r'pantry'),
    ('studio', r'studio'), ('student_room', r'student'), ('ward_room', r'ward|patient|isolation'), ('hotel_room', r'hotel|suite|key'),
    ('office', r'office|cabin|workstation|conference'), ('shop', r'shop|retail'), ('shaft', r'shaft|duct'),
]


def room_type(name):
    """Room type from a room name ('BED RM.' -> 'bedroom', 'M. TOILET 1.82 X 2.45' -> 'toilet')."""
    s = str(name or '').lower()
    return next((t for t, rx in _TYPE_RX if re.search(rx, s)), 'room')


# ------------------------------------------------------------------ geometry (polygons are [[x, y], ...], open rings)

def area(P):
    return abs(sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P)))) / 2


def centroid(P):
    a = cx = cy = 0.0
    for i in range(len(P)):
        x0, y0 = P[i - 1]; x1, y1 = P[i]; f = x0 * y1 - x1 * y0; a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f
    if abs(a) < 1e-9:
        return [sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)]
    return [cx / (3 * a), cy / (3 * a)]


def bbox(P):
    xs = [p[0] for p in P]; ys = [p[1] for p in P]
    return [min(xs), min(ys), max(xs), max(ys)]


def inside(pt, P):
    x, y = pt; c = False
    for i in range(len(P)):
        x0, y0 = P[i - 1]; x1, y1 = P[i]
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-15) + x0:
            c = not c
    return c


def dims(P):
    """(short, long) side of the room's oriented bounding box, aligned with its longest edge."""
    best = None
    for i in range(len(P)):
        (x0, y0), (x1, y1) = P[i - 1], P[i]; L = math.hypot(x1 - x0, y1 - y0)
        if L > 1e-6 and (best is None or L > best[0]):
            best = (L, (x1 - x0) / L, (y1 - y0) / L)
    if not best:
        return (0.0, 0.0)
    _, ux, uy = best
    us = [p[0] * ux + p[1] * uy for p in P]; vs = [-p[0] * uy + p[1] * ux for p in P]
    a, b = max(us) - min(us), max(vs) - min(vs)
    return (round(min(a, b), 3), round(max(a, b), 3))


def edges(P):
    return [(P[i - 1], P[i]) for i in range(len(P))]


def shared_length(A, B, tol=0.3, ang=4.0):
    """Length along which two polygons (or a polygon and a list of segments) run side by side within `tol` m: a shared wall."""
    return sum(math.dist(p, q) for p, q in shared_segments(A, B, tol, ang))


def shared_segments(A, B, tol=0.3, ang=4.0):
    """The pieces of A's edges that run alongside B (a polygon or a list of segments) within `tol` m: [[p, q], ...] on A."""
    EA = edges(A) if A and not isinstance(A[0][0], (list, tuple)) else A
    EB = edges(B) if B and not isinstance(B[0][0], (list, tuple)) else B
    out = []
    for (a0, a1) in EA:
        dx, dy = a1[0] - a0[0], a1[1] - a0[1]; L = math.hypot(dx, dy)
        if L < 1e-6:
            continue
        ux, uy = dx / L, dy / L; spans = []
        for (b0, b1) in EB:
            ex, ey = b1[0] - b0[0], b1[1] - b0[1]; M = math.hypot(ex, ey)
            if M < 1e-6 or abs(ux * ey - uy * ex) / M > math.sin(math.radians(ang)):
                continue
            if abs(-(b0[0] - a0[0]) * uy + (b0[1] - a0[1]) * ux) > tol or abs(-(b1[0] - a0[0]) * uy + (b1[1] - a0[1]) * ux) > tol:
                continue
            s0 = (b0[0] - a0[0]) * ux + (b0[1] - a0[1]) * uy; s1 = (b1[0] - a0[0]) * ux + (b1[1] - a0[1]) * uy
            lo, hi = max(0.0, min(s0, s1)), min(L, max(s0, s1))
            if hi > lo:
                spans.append((lo, hi))
        spans.sort(); merged = []
        for lo, hi in spans:  # union of the overlaps on this edge
            if merged and lo <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], hi)
            else:
                merged.append([lo, hi])
        out += [[[a0[0] + ux * lo, a0[1] + uy * lo], [a0[0] + ux * hi, a0[1] + uy * hi]] for lo, hi in merged]
    return out


def offset(P, d):
    """Polygon offset by d metres (outward for d > 0), mitred corners. Good for the orthogonal / mildly angled outlines here."""
    sgn = 1 if sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P))) > 0 else -1  # CCW: outward = right of each edge
    L = []
    for (a, b) in edges(P):
        dx, dy = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx, dy) or 1; nx, ny = sgn * dy / n * d, -sgn * dx / n * d
        L.append(((a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny)))
    out = []
    for i in range(len(L)):
        (p1, p2), (p3, p4) = L[i - 1], L[i]
        den = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0])
        if abs(den) < 1e-9:
            out.append([round(p3[0], 4), round(p3[1], 4)]); continue
        t = ((p1[0] - p3[0]) * (p3[1] - p4[1]) - (p1[1] - p3[1]) * (p3[0] - p4[0])) / den
        out.append([round(p1[0] + t * (p2[0] - p1[0]), 4), round(p1[1] + t * (p2[1] - p1[1]), 4)])
    return out


def xform_pts(P, f):
    return [list(f(p[0], p[1])) for p in P]


# ------------------------------------------------------------------ plans: load, save, transform

def load(path):
    return json.load(open(path, encoding='utf-8'))


def save(plan, path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    json.dump(plan, open(path, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    return path


def _map(plan, f):
    """Apply a point map f(x, y) -> (x, y) to every coordinate of a plan (returns a new plan)."""
    q = copy.deepcopy(plan)
    for k in ('outline',):
        if q.get(k):
            q[k] = xform_pts(q[k], f)
    if q.get('facade'):
        q['facade'] = [xform_pts(s, f) for s in q['facade']]
    for r in q.get('rooms', []) + q.get('units', []):
        r['poly'] = xform_pts(r['poly'], f)
    for l in q.get('lines', []):
        l['p'] = xform_pts(l['p'], f)
    for c in q.get('cores', []):
        x0, y0, x1, y1 = c['box']; pts = xform_pts([[x0, y0], [x1, y1], [x0, y1], [x1, y0]], f); b = bbox(pts); c['box'] = b
    q['texts'] = [[t[0]] + list(f(t[1], t[2])) for t in q.get('texts', [])]
    for d in q.get('doors', []):
        d['p'] = list(f(*d['p']))
    if q.get('entry'):
        q['entry'] = list(f(*q['entry']))
    return q


def translate(plan, dx, dy):
    return _map(plan, lambda x, y: (round(x + dx, 4), round(y + dy, 4)))


def rotate(plan, deg, about=(0, 0)):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg)); ox, oy = about
    return _map(plan, lambda x, y: (round(ox + (x - ox) * c - (y - oy) * s, 4), round(oy + (x - ox) * s + (y - oy) * c, 4)))


def mirror(plan, axis='x', at=0.0):
    """Mirror across the line x = at (axis 'x': left-right flip) or y = at (axis 'y'). Polygon order is reversed to stay CCW."""
    f = (lambda x, y: (round(2 * at - x, 4), y)) if axis == 'x' else (lambda x, y: (x, round(2 * at - y, 4)))
    q = _map(plan, f)
    for r in q.get('rooms', []) + q.get('units', []):
        r['poly'] = r['poly'][::-1]
    if q.get('outline'):
        q['outline'] = q['outline'][::-1]
    return q


_SIZE_IN_NAME = re.compile(r"\s*-?\s*\d{1,2}(?:\.\d{1,3})?\s*[xX×]\s*\d{1,2}(?:\.\d{1,3})?.*$")


def stretch(plan, axis, at, delta):
    """The architect's stretch: everything beyond the cut line moves by `delta` m; rooms the line crosses grow (or shrink).
    axis 'x': cut line x = at, points with x > at move by delta in x.  axis 'y': same in y.
    A resized room loses the drawn size written in its name ('BEDROOM 3.75 X 3.50' -> 'BEDROOM'), which no longer holds."""
    if axis == 'x':
        q = _map(plan, lambda x, y: (round(x + delta, 4) if x > at else x, y))
    else:
        q = _map(plan, lambda x, y: (x, round(y + delta, 4) if y > at else y))
    for r0, r1 in zip(plan.get('rooms', []), q.get('rooms', [])):
        if abs(area(r1['poly']) - area(r0['poly'])) > 0.02 * max(area(r0['poly']), 1e-6):
            r1['name'] = _SIZE_IN_NAME.sub('', r1['name']).strip() or r1['name']; r1['resized'] = True
    return q


def carpet(plan, types=None):
    """Sum of room areas (sqm); `types` limits it (e.g. exclude balconies for a RERA-style figure)."""
    return sum(area(r['poly']) for r in plan.get('rooms', []) if types is None or r.get('type') in types)


def stretch_to_area(plan, target_sqm, axis, at=None, measure=None):
    """Stretch along one axis (cut line through the middle by default) until the plan measures `target_sqm`.
    measure: 'outline' = the area inside the external walls (RERA carpet; how the Lokhandwala / SilverSky-slab / ward / office
    drawings state carpet), 'rooms' = the room polygons less balconies (how the SilverSky-tower and Khar unit blocks state it).
    Default: the plan's meta.carpet_basis, else 'outline' when there is one."""
    measure = measure or plan.get('meta', {}).get('carpet_basis') or ('outline' if plan.get('outline') else 'rooms')
    if measure == 'outline' and not plan.get('outline'):
        measure = 'rooms'
    if at is None:
        b = bbox(plan['outline'] if plan.get('outline') else [p for r in plan['rooms'] for p in r['poly']])
        at = (b[0] + b[2]) / 2 if axis == 'x' else (b[1] + b[3]) / 2
    keep = [t for t in ROOM_TYPES if t != 'balcony']
    size = (lambda q: area(q['outline'])) if measure == 'outline' else (lambda q: carpet(q, keep))
    a0 = size(plan); rate = size(stretch(plan, axis, at, 1.0)) - a0  # a stretch changes the area linearly: chord length x delta
    if rate <= 1e-6:
        raise ValueError('the cut line crosses nothing: pick another `at`')
    return stretch(plan, axis, at, (target_sqm - a0) / rate)


def rename(plan, old, new, typ=None):
    for r in plan['rooms']:
        if r['name'] == old:
            r['name'] = new; r['type'] = typ or room_type(new)
    return plan


def split_room(plan, name, axis, at, names):
    """Split a rectangular-ish room by the line x = at / y = at into two rooms named names[0] (low side), names[1] (high side)."""
    r = next(r for r in plan['rooms'] if r['name'] == name)
    lo, hi = _clip_half(r['poly'], axis, at, True), _clip_half(r['poly'], axis, at, False)
    plan['rooms'].remove(r)
    plan['rooms'] += [dict(name=names[0], type=room_type(names[0]), poly=lo), dict(name=names[1], type=room_type(names[1]), poly=hi)]
    return plan


def _clip_half(P, axis, at, low):
    k = 0 if axis == 'x' else 1; keep = (lambda p: p[k] <= at) if low else (lambda p: p[k] >= at); out = []
    for i in range(len(P)):
        a, b = P[i - 1], P[i]
        if keep(b):
            if not keep(a):
                out.append(_cut(a, b, k, at))
            out.append(list(b))
        elif keep(a):
            out.append(_cut(a, b, k, at))
    return out


def _cut(a, b, k, at):
    t = (at - a[k]) / (b[k] - a[k]); return [round(a[0] + t * (b[0] - a[0]), 4), round(a[1] + t * (b[1] - a[1]), 4)]


def rect(x, y, w, d):
    """A rectangle room polygon from its lower-left corner, width (x) and depth (y)."""
    return [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]


def new_plan(name, outline, rooms, facade=None, **meta):
    """Start a plan from scratch: rooms = [(name, poly) or dict]. facade defaults to every outline edge."""
    R = [r if isinstance(r, dict) else dict(name=r[0], type=room_type(r[0]), poly=r[1]) for r in rooms]
    return dict(pivot_plan=1, name=name, kind='unit', outline=outline, facade=facade if facade is not None else [list(e) for e in edges(outline)],
                rooms=R, lines=[], texts=[], meta=meta)


def summary(plan):
    """Room table: name, type, area sqm / sqft, short x long side."""
    rows = []
    for r in plan.get('rooms', []):
        a = area(r['poly']); w, d = dims(r['poly'])
        rows.append((r['name'], r.get('type', ''), round(a, 2), round(a * SQFT), w, d))
    return rows


def print_summary(plan):
    print(f"{plan.get('name', '')}  ({plan.get('kind', 'unit')})")
    for n, t, a, s, w, d in summary(plan):
        print(f'  {n[:28]:28s} {t:14s} {a:7.2f} sqm {s:6d} sqft  {w:5.2f} x {d:5.2f} m')
    c = carpet(plan, [t for t in ROOM_TYPES if t not in ('balcony',)])
    print(f'  rooms total (less balconies) {c:.2f} sqm = {c * SQFT:.0f} sqft' + (f"; outline {area(plan['outline']):.2f} sqm" if plan.get('outline') else ''))


def _room(plan, name):
    r = next((r for r in plan['rooms'] if r['name'] == name), None)
    if r is None:
        raise KeyError(f'no room {name!r}; rooms: {[x["name"] for x in plan["rooms"]]}')
    return r


def add_door(plan, a, b=None, width=0.9, tol=0.35):
    """A door swing from room b into room a (b None: the entrance, through the outline edges that are not façade).
    Drawn on the longest wall they share, a centred opening hinged at one end, swinging into room a."""
    A = _room(plan, a)['poly']
    if b:
        segs = shared_segments(A, _room(plan, b)['poly'], tol)
    else:
        fac = [tuple(tuple(p) for p in f) for f in plan.get('facade', [])]
        inner = [e for e in edges(plan['outline']) if tuple(tuple(p) for p in e) not in fac and tuple(tuple(p) for p in e[::-1]) not in fac]
        segs = shared_segments(A, inner or edges(plan['outline']), tol)
    if not segs:
        raise ValueError(f'{a} and {b or "the corridor side of the outline"} share no wall')
    p, q = max(segs, key=lambda s: math.dist(*s)); L = math.dist(p, q); w = min(width, L - 0.2)
    if w < 0.6:
        raise ValueError(f'the wall {a} / {b} share is only {L:.2f} m long')
    ux, uy = (q[0] - p[0]) / L, (q[1] - p[1]) / L; m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
    nx, ny = -uy, ux
    if not inside((m[0] + nx * 0.2, m[1] + ny * 0.2), A):
        nx, ny = -nx, -ny
    h = (m[0] - ux * w / 2, m[1] - uy * w / 2)
    leaf = [list(h), [h[0] + nx * w, h[1] + ny * w]]
    arc = [[h[0] + w * (math.cos(t) * ux + math.sin(t) * nx), h[1] + w * (math.cos(t) * uy + math.sin(t) * ny)] for t in [i * math.pi / 16 for i in range(9)]]
    r3 = lambda P: [[round(x, 3), round(y, 3)] for x, y in P]
    plan.setdefault('lines', []).extend([dict(c='door', p=r3(leaf), cl=False), dict(c='door', p=r3(arc), cl=False)])
    plan.setdefault('doors', []).append(dict(p=[round(m[0], 3), round(m[1], 3)], w=round(w, 2), rooms=[a, b]))
    return plan


def draft(plan, doors=(), ext_wall=0.23, windows=True):
    """Turn a room diagram into a drawing: wall lines on every room face (the gaps between rooms read as internal walls), the
    external wall outside the outline, windows where rooms meet the façade, and door swings.
    doors: [(room, other_room or None, width?), ...]; None = the entrance from the corridor side."""
    L = plan.setdefault('lines', [])
    for r in plan['rooms']:
        L.append(dict(c='wall', p=[list(p) for p in r['poly']], cl=True))
    if plan.get('outline'):
        L.append(dict(c='wall', p=offset(plan['outline'], ext_wall), cl=True))
    if windows and plan.get('facade'):
        for r in plan['rooms']:
            if r.get('type') not in HABITABLE | {'balcony', 'utility', 'toilet'}:
                continue
            for p, q in shared_segments(r['poly'], plan['facade'], 0.35):
                Ls = math.dist(p, q)
                if Ls < 0.9:
                    continue
                wl = min(0.6, Ls - 0.3) if r.get('type') == 'toilet' else min(Ls - 0.3, max(0.9, 0.6 * Ls))
                ux, uy = (q[0] - p[0]) / Ls, (q[1] - p[1]) / Ls; m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); nx, ny = -uy, ux
                if inside((m[0] + nx * 0.2, m[1] + ny * 0.2), r['poly']):
                    nx, ny = -nx, -ny
                a = (m[0] - ux * wl / 2, m[1] - uy * wl / 2); b = (m[0] + ux * wl / 2, m[1] + uy * wl / 2)
                for k in (0.0, 0.5, 1.0):
                    L.append(dict(c='window', p=[[round(a[0] + nx * ext_wall * k, 3), round(a[1] + ny * ext_wall * k, 3)], [round(b[0] + nx * ext_wall * k, 3), round(b[1] + ny * ext_wall * k, 3)]], cl=False))
    for d in doors:
        d = list(d) if isinstance(d, (list, tuple)) else [d, None]
        a, b = d[0], d[1] if len(d) > 1 else None
        w = d[2] if len(d) > 2 else (1.0 if b is None else 0.75 if _room(plan, a).get('type') == 'toilet' else 0.9)
        add_door(plan, a, b, w)
    return plan


# ------------------------------------------------------------------ the precedent library (data/)

_cache = {}


def _j(name):
    if name not in _cache:
        _cache[name] = json.load(open(os.path.join(DATA, name), encoding='utf-8'))
    return _cache[name]


def plates():
    """The drawn tower floor plates (dicts with outline, units, cores, schedule, notes)."""
    return _j('plates.json')


def units():
    """Every drawn unit on every plate, with its rooms (see data/README.md for the fields)."""
    return _j('units.json')


def find_units(type=None, sqft=None, typology=None, program=None, n=10):
    """Closest drawn units: same unit type (normalised, '2.5BHK' == '2.5 BHK'), ranked by carpet closeness to sqft."""
    norm = lambda t: re.sub(r'\s+', '', str(t or '')).upper()
    U = [u for u in units() if (type is None or norm(u['type']) == norm(type)) and (typology is None or typology.lower() in (u['typology'] or '').lower())
         and (program is None or (u.get('program') or 'Residential').lower() == program.lower())]
    if sqft:
        U.sort(key=lambda u: abs(u['sqft'] - sqft))
    return U[:n]


def unit_plan(unit_id, with_lines=True):
    """Plan dict of one drawn unit ('lk-twin:U3'): its outline, rooms, façade and (optionally) the drawn linework inside it."""
    u = next((x for x in units() if x['id'] == unit_id), None)
    if u is None:
        raise KeyError(f'no unit {unit_id}: see units() / find_units()')
    plan = dict(pivot_plan=1, name=f"{u['type']} {u['sqft']} sqft ({u['plate_name']}, {u['id']})", kind='unit', outline=u['poly'], facade=u['facade'],
                rooms=copy.deepcopy(u['rooms']), lines=[], texts=[], meta=dict(source=u['source'], unit_id=u['id'], plate=u['plate'], typology=u['typology'],
                scheduled_sqft=u['sqft'], carpet_basis=u.get('carpet_basis', 'outline'), measured_carpet_sqm=u['carpet_sqm'], frontage_m=u['frontage_m'], depth_m=u['depth_m']))
    if with_lines:
        L = linework(u['plate']); clip = u['clip']
        plan['lines'] = [l for l in L['lines'] if all(inside(p, clip) for p in l['p'][::max(1, len(l['p']) // 4)])]
        plan['texts'] = [t for t in L['texts'] if inside((t[1], t[2]), clip)]
    return plan


def plate_plan(plate_id, with_lines=True):
    """Plan dict of a whole drawn floor plate: outline, every unit with its rooms, cores, common space and linework."""
    d = next((x for x in plates() if x['id'] == plate_id), None)
    if d is None:
        raise KeyError(f'no plate {plate_id}: see plates()')
    U = [u for u in units() if u['plate'] == plate_id]
    rooms, seen = [], set()
    for u in U:  # a shaft between two units is listed with both: keep it once
        for r in copy.deepcopy(u['rooms']):
            k = tuple(tuple(round(v, 2) for v in p) for p in r['poly'])
            if k not in seen:
                seen.add(k); rooms.append(dict(r, unit=u['id'].split(':')[1]))
    plan = dict(pivot_plan=1, name=d['name'], kind='plate', outline=d['outline'], facade=[list(e) for e in edges(d['outline'])],
                rooms=rooms,
                units=[dict(id=u['id'].split(':')[1], type=u['type'], sqft=u['sqft'], poly=u['poly']) for u in U],
                cores=copy.deepcopy(d['cores']), common=d.get('common', []), lines=[], texts=[],
                meta=dict(source=d['source'], typology=d['typology'], floor_to_floor_m=d['f2f'], lifts=d['lifts'], stairs=d['stairs'], efficiency=d['efficiency']))
    if with_lines:
        L = linework(plate_id); plan['lines'] = L['lines']; plan['texts'] = L['texts']
    return plan


def linework(plate_id):
    """The exact drawn linework of a plate, plate-local metres: {'lines': [{c, p, cl}], 'texts': [[s, x, y]]}.
    Empty when data/linework/ is not shipped (the lite package): plans then carry rooms only."""
    f = os.path.join(DATA, 'linework', plate_id + '.json')
    if not os.path.exists(f):
        return dict(lines=[], texts=[], missing=True)
    return json.load(open(f, encoding='utf-8'))


def room_sizes():
    """Room-size statistics from the drawings (data/room_sizes.json): per context ('apartment' / 'villa') and room type."""
    return _j('room_sizes.json')


def unit_profiles():
    """Per unit type: carpet, frontage, depth and room counts across the drawn units (data/unit_profiles.json)."""
    return _j('unit_profiles.json')
