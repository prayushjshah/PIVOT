"""Read the units, rooms and cores of a drawn tower plate from its vector DXF linework.

The input is data/plates/<id>.json, written by extract_plates.py. Nothing is rasterised: every outline below is either
drawn geometry or a polygon formed from drawn lines.

Units, taken from what the drawing itself states, in this order:
  1. Drawn unit outlines: closed polylines / hatch boundaries, one per unit, whose areas sit in the plate's schedule range.
     Examples: the carpet outlines on the Lokhandwala and SilverSky slab sheets, the ward's patient-room zones.
  2. Unit blocks: each unit drawn once and inserted as a block, for example SilverSky 'T1-1107' or Khar '1BHK STUDIO'.
     A block holding several units (Khar 'STUDIO+1BHK UNIT', student room sets) is split along its own rooms.
  3. Rooms: the wall / window lines are closed at every door (hinge to the closed end of its swing arc) and at plain openings
     under 1.3 m, then polygonised into rooms. Rooms joined through doors and openings form units, once the lobby /
     corridors (the rooms a core sits in, and long narrow rooms) are taken out.

Cores: a core block where one is drawn (SilverSky 'CORE REDESIGNED'); otherwise lift shafts (boxes crossed by an X, or the
lift layer) and stair flights, clustered. Common space (lobby, corridors, services) is the plate outline less units and cores.

    python -P tools/plate_segment.py <design_id> <out.png>     draws one plate
"""
import json, math, os, re, sys
from shapely.geometry import Polygon, MultiPolygon, Point, LineString, MultiLineString, box
from shapely.ops import unary_union, polygonize
from shapely.strtree import STRtree
import shapely

SQFT = 10.7639
HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(os.path.dirname(HERE), 'data')
WALLS = {'wall', 'window', 'stair', 'lift', 'core'}  # lines that bound rooms (doors are closed separately)
ROOM_WORDS = re.compile(r'bed|living|dining|kitchen|toilet|wc|bath|foyer|balcony|utility|dress|study|master|lobby|passage|deck|'
                        r'pooja|store|servant|family|guest|drawing|terrace|wash|room|studio|office|ward|nurse|pantry|sluice', re.I)


FIXTURE_LAYER = re.compile(r'equip|fixture|applian', re.I)


def load_plate(pid):
    """The plate record, with furniture drawn on wall / other layers marked as furniture: lines on equipment layers, and
    small blocks made of many short strokes (beds, sofas, sanitary fittings; the Khar hotel draws its beds on the wall layer)."""
    P = json.load(open(os.path.join(DATA, 'plates', pid + '.json'), encoding='utf-8'))
    st = {}
    for p in P['prims']:
        if p['ch'] and p['c'] in ('wall', 'other'):
            s = st.setdefault(p['ch'][-1], [1e9, 1e9, -1e9, -1e9, 0, 0.0])
            for (x0, y0), (x1, y1) in zip(p['p'], p['p'][1:]):
                s[0] = min(s[0], x0, x1); s[1] = min(s[1], y0, y1); s[2] = max(s[2], x0, x1); s[3] = max(s[3], y0, y1); s[4] += 1; s[5] += math.hypot(x1 - x0, y1 - y0)
    fixtures = {i for i, s in st.items() if s[4] >= 30 and max(s[2] - s[0], s[3] - s[1]) <= 3.2 and s[5] / s[4] < 0.25}
    for p in P['prims']:
        if p['c'] in ('wall', 'other') and (FIXTURE_LAYER.search(p['l']) or any(i in fixtures for i in p['ch'])):
            p['c'] = 'furniture'
    return P


def segs_of(prims):
    for p in prims:
        P = p['p']
        for a, b in zip(P, P[1:]):
            if a != b:
                yield p['c'], tuple(a), tuple(b)


# ------------------------------------------------------------------ cores (vector: shafts and treads)
def lift_boxes(lines, lo=1.2, hi=3.8):
    """Lift shafts: two crossing diagonals spanning a lo-hi m box (the 'X' of a shaft), or closed lift-layer rectangles."""
    diag = []
    for c, pts in lines:
        if c not in ('wall', 'lift', 'core', 'other'):
            continue
        for a, b in zip(pts, pts[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
            if 1.6 <= L <= hi * 1.5 and 25 <= abs(math.degrees(math.atan2(dy, dx))) % 90 <= 65:
                diag.append((a, b))
    boxes = []
    for i in range(len(diag)):
        for j in range(i + 1, len(diag)):
            l1, l2 = LineString(diag[i]), LineString(diag[j])
            if not l1.crosses(l2):
                continue
            bx = l1.union(l2).bounds; w, h = bx[2] - bx[0], bx[3] - bx[1]
            if lo <= w <= hi and lo <= h <= hi and 0.4 <= w / h <= 2.5:
                q = l1.intersection(l2); cx, cy = (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2
                if abs(q.x - cx) < 0.25 * w and abs(q.y - cy) < 0.25 * h:
                    boxes.append(bx)
    if hi <= 3.8:
        for c, pts in lines:
            if c == 'lift' and len(pts) >= 4:
                xs = [p[0] for p in pts]; ys = [p[1] for p in pts]; w, h = max(xs) - min(xs), max(ys) - min(ys)
                if 1.2 <= w <= 3.8 and 1.2 <= h <= 3.8:
                    boxes.append((min(xs), min(ys), max(xs), max(ys)))
    return dedupe(boxes)


def stair_flights(lines, classes=(), tread_max=2.6):
    """Stair flights: >= 5 parallel treads 0.7-2.6 m long (tread_max: a dog-leg drawn with one line across both flights), 0.18-0.38 m
    apart, on the stair / wall / other / core layers plus `classes` (a plan that draws its stair on another layer)."""
    tr = {'h': [], 'v': []}
    for c, pts in lines:
        if c not in ('stair', 'wall', 'other', 'core') + tuple(classes):
            continue
        for a, b in zip(pts, pts[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
            if 0.7 <= L <= tread_max:
                if abs(dy) < 0.02:
                    tr['h'].append((min(a[0], b[0]), max(a[0], b[0]), a[1]))
                elif abs(dx) < 0.02:
                    tr['v'].append((min(a[1], b[1]), max(a[1], b[1]), a[0]))
    flights = []
    for o, T in tr.items():
        used = [False] * len(T)
        for i, t in enumerate(T):
            if used[i]:
                continue
            same = sorted((u[2], j) for j, u in enumerate(T) if not used[j] and abs(u[0] - t[0]) < 0.15 and abs(u[1] - t[1]) < 0.15)
            run = [same[0]]
            for z, j in same[1:]:
                if 0.18 <= z - run[-1][0] <= 0.38:
                    run.append((z, j))
                elif z - run[-1][0] > 0.38:
                    if len(run) >= 5:
                        break
                    run = [(z, j)]
            if len(run) >= 5:
                for _, j in run:
                    used[j] = True
                a0 = min(T[j][0] for _, j in run); a1 = max(T[j][1] for _, j in run); b0, b1 = run[0][0], run[-1][0]
                flights.append((a0, b0, a1, b1) if o == 'h' else (b0, a0, b1, a1))
    return dedupe(flights)


def dedupe(boxes, tol=0.3):
    out = []
    for b in boxes:
        if not any(all(abs(b[k] - o[k]) < tol for k in range(4)) for o in out):
            out.append(b)
    return out


def cluster_boxes(items, gap):
    n = len(items); parent = list(range(n))
    def f(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]; i = parent[i]
        return i
    for i in range(n):
        for j in range(i + 1, n):
            a, b = items[i][1], items[j][1]
            if math.hypot(max(0, max(a[0], b[0]) - min(a[2], b[2])), max(0, max(a[1], b[1]) - min(a[3], b[3]))) <= gap:
                parent[f(i)] = f(j)
    groups = {}
    for i in range(n):
        groups.setdefault(f(i), []).append(items[i])
    return list(groups.values())


def bbox_of(boxes):
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def find_cores(P, exclude=None, opts=None):
    """Core blocks where drawn; else drawn core zones (opts['layers']); else lift banks + stair flights. exclude: shapely geometry
    (units) the core cannot sit in. opts per plate (build_library.py): layers, stair_classes, tread_max, lifts_in_units."""
    opts = opts or {}; I = P['insts']; cores = []
    lines_all = [(p['c'], p['p']) for p in P['prims'] if p['c'] != 'furniture']
    sc, tm = opts.get('stair_classes', ()), opts.get('tread_max', 2.6)
    if opts.get('layers'):  # the plan's own core zones (closed polygons on core layers), clustered into cores
        zones = [box(*bbox_of([[min(q[0] for q in p['p']), min(q[1] for q in p['p']), max(q[0] for q in p['p']), max(q[1] for q in p['p'])]]))
                 for p in P['prims'] if p.get('l') in opts['layers'] and len(p['p']) >= 4]
        zones = [z for z in zones if z.area >= 4]
        L = lift_boxes(lines_all); F = stair_flights(lines_all, sc, tm)
        for g in cluster_boxes([('z', z.bounds) for z in zones], 0.6):
            b = bbox_of([q for _, q in g]); inside = lambda q: b[0] - 0.3 <= (q[0] + q[2]) / 2 <= b[2] + 0.3 and b[1] - 0.3 <= (q[1] + q[3]) / 2 <= b[3] + 0.3
            cores.append(dict(box=b, lifts=sum(1 for q in L if inside(q)), flights=sum(1 for q in F if inside(q)), source='drawn core zones (' + ', '.join(opts['layers']) + ')'))
        if cores:
            return cores
    for i, x in enumerate(I):
        if re.search(r'core', x['name'], re.I) and x['depth'] <= 1:
            pts = [q for p in P['prims'] if i in p['ch'] for q in p['p']]
            if pts:
                xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
                lines = [(p['c'], p['p']) for p in P['prims'] if i in p['ch']]
                cores.append(dict(box=(min(xs), min(ys), max(xs), max(ys)), lifts=len(lift_boxes(lines)), flights=len(stair_flights(lines)), source='core block ' + x['name']))
    if cores:
        return cores
    lines = lines_all
    lifts = lift_boxes(lines); flights = stair_flights(lines, sc, tm)
    for s, x, y, *_ in P['texts']:  # a LIFT label marks a shaft; "ex-lift" (a slot that was one) and lift lobbies do not
        if re.search(r'\bLIFT\b', s, re.I) and not re.search(r'ex-?\s*lift|lift\s+lobby', s, re.I) and not any(b[0] - 1 <= x <= b[2] + 1 and b[1] - 1 <= y <= b[3] + 1 for b in lifts):
            lifts.append((x - 0.9, y - 0.9, x + 0.9, y + 0.9))
    if exclude is not None and not opts.get('lifts_in_units'):  # shafts inside a unit are its ducts, not the core (a one-flat plate's unit wraps its core)
        lifts = [b for b in lifts if not exclude.contains(box(*b).centroid)]
        flights = [b for b in flights if not exclude.contains(box(*b).centroid)]
    near = lambda A, B, g: math.hypot(max(0, max(A[0], B[0]) - min(A[2], B[2])), max(0, max(A[1], B[1]) - min(A[3], B[3]))) <= g
    groups = [list(g) for g in cluster_boxes([('lift', b) for b in lifts], 1.2)]
    groups = [g for g in groups if len(g) >= 2 or any(near(bbox_of([b for _, b in g]), f, 4.0) for f in flights)] or groups
    for f in flights:
        best = min(range(len(groups)), key=lambda i: math.dist(Point(*((lambda B: ((B[0] + B[2]) / 2, (B[1] + B[3]) / 2))(bbox_of([b for _, b in groups[i]])))).coords[0], ((f[0] + f[2]) / 2, (f[1] + f[3]) / 2))) if groups else None
        if best is not None and near(bbox_of([b for _, b in groups[best]]), f, 5.0):
            groups[best].append(('stair', f))
        else:
            groups.append([('stair', f)])
    out = []
    for g in sorted(groups, key=lambda g: -len(g)):
        c = dict(box=bbox_of([b for _, b in g]), lifts=sum(1 for k, _ in g if k == 'lift'), flights=sum(1 for k, _ in g if k == 'stair'), source='lift shafts + stair flights')
        o = next((m for m in out if near(m['box'], c['box'], 1.5)), None)
        if o:
            o['box'] = bbox_of([o['box'], c['box']]); o['lifts'] += c['lifts']; o['flights'] += c['flights']
        else:
            out.append(c)
    return out


# ------------------------------------------------------------------ rooms (vector)
def door_closures(prims):
    """For every door swing arc: the line from the hinge (arc centre) to the arc end the leaf is not drawn at, i.e. the door shut.
    A door drawn without an arc closes along the long side of its leaf."""
    doors = [p for p in prims if p['c'] == 'door']
    arcs = [p for p in doors if 'arc' in p]; leaves = [p for p in doors if 'arc' not in p]
    leaf_pts = [q for p in leaves for q in p['p']]
    tree = STRtree([Point(q) for q in leaf_pts]) if leaf_pts else None
    out = []
    for a in arcs:
        cx, cy, r = a['arc']
        if not (0.45 <= r <= 1.6):
            continue
        e1, e2 = a['p'][0], a['p'][-1]
        def leafy(e):
            if tree is None:
                return False
            return any(Point(leaf_pts[i]).distance(Point(e)) < 0.06 for i in tree.query(Point(e).buffer(0.06)))
        l1, l2 = leafy(e1), leafy(e2)
        ends = [e2] if l1 and not l2 else [e1] if l2 and not l1 else [e1, e2]
        for e in ends:  # drawn doors are a little narrower than their openings: run the line 15 cm past both ends, noding trims it at the jambs
            L = math.dist((cx, cy), e) or 1; ux, uy = (e[0] - cx) / L, (e[1] - cy) / L
            out.append(((cx - ux * 0.15, cy - uy * 0.15), (e[0] + ux * 0.15, e[1] + uy * 0.15)))
    return out


def plain_openings(wall_lines, tree_lines):
    """Openings drawn as plain gaps: two loose wall ends 0.6-1.3 m apart, with nothing drawn between them."""
    ends = []
    for L in wall_lines:
        c = list(L.coords)
        ends += [c[0], c[-1]]
    tree = STRtree(tree_lines)
    loose = []
    for e in ends:
        P = Point(e); n = sum(1 for i in tree.query(P.buffer(0.004)) if tree_lines[i].distance(P) < 0.004)
        if n <= 1:
            loose.append(e)
    out = []; et = STRtree([Point(e) for e in loose])
    for i, e in enumerate(loose):
        for j in et.query(Point(e).buffer(1.3)):
            if j <= i:
                continue
            f = loose[j]; d = math.dist(e, f)
            if 0.6 <= d <= 1.3:
                s = LineString([e, f]); mid = s.interpolate(0.5, normalized=True)
                if not any(tree_lines[k].distance(mid) < 0.02 for k in tree.query(s.buffer(0.01))):
                    out.append((e, f))
    return out


def jamb_openings(wall_lines, tree_lines):
    """Doorways drawn as openings with jambs: two short parallel lines across the wall (the wall thickness, 8-35 cm), facing each
    other 0.6-1.3 m apart along the wall, with nothing drawn between them -> the line joining their middles."""
    J = []
    for L in wall_lines:
        c = list(L.coords)
        for a, b in zip(c, c[1:]):
            l = math.dist(a, b)
            if 0.08 <= l <= 0.35:
                J.append(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / l, (b[1] - a[1]) / l))
    if len(J) < 2:
        return []
    tree = STRtree(tree_lines); jt = STRtree([Point(j[0], j[1]) for j in J]); out = []
    for i, (mx, my, ux, uy) in enumerate(J):
        for k in jt.query(Point(mx, my).buffer(1.3)):
            if k <= i:
                continue
            nx, ny, vx, vy = J[k]
            if abs(ux * vx + uy * vy) < 0.98:
                continue
            dx, dy = nx - mx, ny - my
            along = abs(dx * ux + dy * uy); across = abs(-dx * uy + dy * ux)  # along the jamb (across the wall) / along the wall
            if along > 0.05 or not (0.6 <= across <= 1.3):
                continue
            s = LineString([(mx, my), (nx, ny)]); inner = s.interpolate(0.15, normalized=True), s.interpolate(0.85, normalized=True)
            if any(tree_lines[q].distance(Point(p)) < 0.02 for p in inner for q in tree.query(Point(p).buffer(0.03))):
                continue
            out.append(((mx, my), (nx, ny)))
    return out


def rooms_of(prims, region=None, shell=None):
    """Rooms (polygons) bounded by walls, windows, closed doors and closed openings, and the closures joining them.
    shell: the outer face of the walls (unit / plate outline), which closes rooms at window gaps."""
    wl = [LineString(p['p']) for p in prims if p['c'] in WALLS and len(p['p']) >= 2]
    dc = [LineString(s) for s in door_closures(prims)]
    oc = [LineString(s) for s in plain_openings(wl, wl) + jamb_openings(wl, wl)] if wl else []
    sh = [LineString(g.exterior.coords) for g in getattr(shell, 'geoms', [shell])] if shell is not None and not shell.is_empty else []
    noded = unary_union(shapely.set_precision(MultiLineString(wl + dc + oc + sh), 0.002))
    faces = [f for f in polygonize(noded) if f.area >= 0.8 and not f.buffer(-0.15).is_empty]
    if region is not None:
        faces = [f for f in faces if f.intersection(region).area > 0.5 * f.area]
    return faces, dc, oc


def split_necks(faces, r=0.55):
    """Rooms joined through a doorway drawn with no door and no jambs come out of the polygoniser as one face: shrink each large
    face by r (anything joined through an opening under ~2r falls apart), grow each part back inside the face, and give every
    sliver left over (the doorway itself) to the part it shares the longest edge with."""
    out = []
    for f in faces:
        if f.area < 12:
            out.append(f); continue
        core = f.buffer(-r, join_style=2)
        parts = [g for g in getattr(core, 'geoms', [core]) if g.area >= 2.5]
        if len(parts) < 2:
            out.append(f); continue
        grown = [g.buffer(r, join_style=2).intersection(f) for g in parts]
        rest = f.difference(unary_union(grown))
        for piece in getattr(rest, 'geoms', [rest]):
            if piece.area < 1e-4:
                continue
            j = max(range(len(grown)), key=lambda k: grown[k].buffer(0.02).intersection(piece).area)
            grown[j] = grown[j].union(piece)
        clean = []
        for g in grown:
            g = g.difference(unary_union([h for h in clean])) if clean else g
            clean.append(max(getattr(g, 'geoms', [g]), key=lambda q: q.area))
        out += [g for g in clean if g.area >= 1.0]
    return out


def room_graph(faces, closures):
    """Faces joined through a closure (door or opening): a short probe across the closure's middle lands in both faces."""
    tree = STRtree(faces); edges = set()
    for s in closures:
        (ax, ay), (bx, by) = s.coords[0], s.coords[-1]; L = math.hypot(bx - ax, by - ay) or 1
        mx, my = (ax + bx) / 2, (ay + by) / 2; nx, ny = -(by - ay) / L, (bx - ax) / L
        hit = []
        for d in (0.12, -0.12):
            q = Point(mx + nx * d, my + ny * d)
            hit += [i for i in tree.query(q) if faces[i].contains(q)]
        hit = sorted(set(hit))
        for i in hit:
            for j in hit:
                if i < j:
                    edges.add((i, j))
    return edges


def components(n, edges, skip=()):
    par = list(range(n))
    def f(i):
        while par[i] != i:
            par[i] = par[par[i]]; i = par[i]
        return i
    for i, j in edges:
        if i in skip or j in skip:
            continue
        par[f(i)] = f(j)
    g = {}
    for i in range(n):
        if i not in skip:
            g.setdefault(f(i), []).append(i)
    return list(g.values())


def corridor_like(f):
    """Long and under ~2.8 m wide: a corridor, not a room."""
    return f.area >= 10 and f.buffer(-1.4).is_empty and (f.length / 2) ** 2 / max(f.area, 1e-6) >= 8


def footprint(geoms, pad=0.12):
    """Solid outline around a group of rooms / lines: grow by the half wall, merge, fill holes, shrink back."""
    u = unary_union([g.buffer(pad, join_style=2, cap_style=2) for g in geoms])
    polys = list(getattr(u, 'geoms', [u]))
    P = max(polys, key=lambda q: q.area)
    return Polygon(P.exterior).buffer(-pad, join_style=2)


# ------------------------------------------------------------------ units
def schedule(design):
    return sorted([(u['sqft'], u['type']) for u in design['units'] for _ in range(u['n'])])


def drawn_outlines(P, design, ring):
    """Closed drawn polygons, one per scheduled unit, sitting in the schedule's size range (carpet outlines, unit zones)."""
    S = schedule(design); lo, hi = min(s for s, _ in S) / SQFT * 0.6, max(s for s, _ in S) / SQFT * 1.25
    plate = Polygon(ring).buffer(0.3)
    cand = {}
    for p in P['prims']:
        if not p['cl'] or len(p['p']) < 4 or p['c'] in ('furniture', 'door', 'stair'):
            continue
        g = Polygon(p['p']).buffer(0)
        if g.is_empty or not (lo <= g.area <= hi) or not plate.contains(g.representative_point()):
            continue
        cand.setdefault(p['l'], []).append(g)
    best = None
    for layer, G in cand.items():  # one layer holding exactly one outline per scheduled unit, none overlapping
        G = [g for i, g in enumerate(G) if not any(i != j and g.equals_exact(h, 0.01) and j < i for j, h in enumerate(G))]
        if not (0.6 * len(S) <= len(G) <= len(S)) or any(G[i].intersection(G[j]).area > 0.5 for i in range(len(G)) for j in range(i + 1, len(G))):
            continue
        err = (len(S) - len(G)) + sum(abs(a - b) for a, b in zip(sorted(g.area * SQFT for g in G), [s for s, _ in S])) / sum(s for s, _ in S)
        if best is None or err < best[0]:
            best = (err, layer, G)
    if best:
        return [dict(poly=g, carpet=g.area, source=f'drawn outline ({best[1]})') for g in best[2]], best[1]
    return None, None


def unit_blocks(P, design):
    """Block instances that are units: the shallowest instances holding walls and doors at unit size (a block that wraps the
    whole plate is looked inside)."""
    I = P['insts']; S = schedule(design); lo = min(s for s, _ in S) / SQFT * 0.5; hi = max(s for s, _ in S) / SQFT * 2.6
    stats = {}
    for p in P['prims']:
        for i in p['ch']:
            st = stats.setdefault(i, dict(wall=0, door=0, pts=[]))
            if p['c'] == 'wall':
                st['wall'] += 1
            if p['c'] == 'door':
                st['door'] += 1
            if p['c'] in WALLS | {'door'}:
                st['pts'] += p['p']
    def size(i):
        q = stats[i]['pts'];
        if not q:
            return 0
        xs = [a for a, _ in q]; ys = [b for _, b in q]; return (max(xs) - min(xs)) * (max(ys) - min(ys))
    good = lambda i: i in stats and stats[i]['wall'] >= 8 and stats[i]['door'] >= 2 and not re.search(r'core|door', I[i]['name'], re.I)
    for depth in range(0, 4):
        U = [i for i, x in enumerate(I) if x['depth'] == depth and good(i) and lo <= size(i) <= hi]
        if len(U) >= 2 or (len(U) == 1 and len(S) == 1):
            return U
    return []


def split_by_rooms(prims, region, k, tags, shell=None, unit_max=None):
    """Split one region (a block holding several units, or the whole plate) into k units along its rooms: rooms joined
    through doors / openings, lobby and corridors taken out; if tags are given, every tag seeds one unit.
    unit_max (sqm): the largest unit of the schedule; a long face well over twice that is the lobby + corridor, even where
    the lobby is too wide to read as a corridor."""
    faces, dc, oc = rooms_of(prims, region, shell)
    if not faces:
        return []
    E = room_graph(faces, dc + oc)
    common = lambda f: corridor_like(f) or (unit_max is not None and f.area > 2.5 * unit_max and (f.length / 2) ** 2 / f.area >= 8)
    comps = components(len(faces), E, skip={i for i, f in enumerate(faces) if common(f)})
    comps = [c for c in comps if sum(faces[i].area for i in c) >= 8]
    if tags:  # tags: [(x, y, type, sqft)] -> assign each component to the tag inside it; merge untagged leftovers into neighbours
        by = {}
        for t in tags:
            ci = next((n for n, c in enumerate(comps) if any(faces[i].contains(Point(t[0], t[1])) for i in c)), None)
            if ci is not None:
                by.setdefault(ci, []).append(t)
        out = []
        for n, c in enumerate(comps):
            if n in by:
                out.append(dict(rooms=[faces[i] for i in c], label=by[n][0][2:4]))
        return out
    comps.sort(key=lambda c: -sum(faces[i].area for i in c))
    while k and len(comps) > k:  # merge the smallest into the neighbour it touches most (k None: keep the rooms' own grouping)
        c = comps.pop(); g = unary_union([faces[i] for i in c]).buffer(0.3)
        j = max(range(len(comps)), key=lambda n: unary_union([faces[i] for i in comps[n]]).intersection(g).area)
        comps[j] += c
    return [dict(rooms=[faces[i] for i in c]) for c in comps]


def unit_tags(P):
    """'STUDIO' / '1BHK' with an 'NNN SQ.FT' line next to it, or ward tags 'R08 Twin room + WC 27.2 m2 | 2 beds'."""
    T = P['texts']; out = []
    sq = [(float(m.group(1)), t[1], t[2]) for t in T for m in [re.search(r'(\d{3,4})\s*SQ\.?\s*FT', t[0].upper())] if m]
    for s, x, y, *_ in T:
        u = s.strip().upper()
        if re.fullmatch(r'STUDIO|1RK|\d(\.5)?\s*BHK', u):
            near = [(math.hypot(x - a, y - b), v) for v, a, b in sq if math.hypot(x - a, y - b) < 1.5]
            if near:
                out.append((x, y, 'Studio' if u == 'STUDIO' else u.replace(' ', ''), int(min(near)[1])))
        m = re.match(r'^[A-Z]{1,2}\d{2}\s+(Twin|Single|Isolation)\s+room.*?(\d+\.\d)\s*m', s.strip(), re.I)
        if m:
            out.append((x + 1.0, y - 0.2, 'Twin ward room' if m.group(1).lower() == 'twin' else 'Ward room', int(round(float(m.group(2)) * SQFT))))
    return out


def block_units(P, design, prims):
    """Units from unit blocks: one per block, or a block split along its rooms when it holds several units."""
    B = unit_blocks(P, design); S = schedule(design)
    if not B:
        return []
    tags = unit_tags(P); units = []
    for i in B:
        bp = [p for p in prims if i in p['ch']]
        fp = footprint([LineString(p['p']) for p in bp if p['c'] in WALLS | {'door'} and len(p['p']) >= 2])
        bt = [t for t in tags if fp.buffer(0.2).contains(Point(t[0], t[1]))]
        nm = P['insts'][i]['name']; m = re.search(r'(\d{3,4})', nm)
        sq = int(m.group(1)) if m and any(abs(int(m.group(1)) - s) <= 0.1 * s for s, _ in S) else None
        big = fp.area > 1.45 * max(q for q, _ in S) / SQFT  # too large to be one unit of the schedule
        parts = split_by_rooms(bp, fp.buffer(0.2), len(bt) or None, bt, fp) if len(bt) >= 2 or (len(B) < len(S) and not bt) else []
        whole = (lambda f: sum(g.area for g in f))(rooms_of(bp, fp.buffer(0.2), fp)[0]) if len(parts) == 1 else 0
        if parts and (len(bt) >= 2 or big or (len(parts) == 1 and sum(r.area for r in parts[0]['rooms']) >= 0.85 * whole)):  # split along its rooms
            for q in parts:
                q['poly'] = footprint(q['rooms']); q['carpet'] = sum(r.area for r in q['rooms']); q['source'] = f'block "{nm}", split along its rooms'
            units += parts
        else:
            faces, _, _ = rooms_of(bp, fp.buffer(0.2), fp)
            u = dict(poly=fp, rooms=faces, carpet=sum(f.area for f in faces), source=f'block "{nm}"')
            if sq:
                u['label'] = (None, sq)
            elif len(bt) == 1:
                u['label'] = bt[0][2:4]
            units.append(u)
    return units


COMMON_WORDS = re.compile(r'LIFT|LOBBY|STAIR|TREAD|REFUGE|SHAFT|DUCT|FIRE CHECK', re.I)


def single_unit(P, prims, plate):
    """The one unit of a plate holding a single flat: every room except those labelled lift / lobby / stair / refuge and
    those inside a core."""
    faces = rooms_of(prims, plate.buffer(0.2), plate)[0]
    labels = [(Point(x, y), s) for s, x, y, *_ in P['texts'] if COMMON_WORDS.search(s)]
    cores = [box(*c['box']) for c in find_cores(P)]
    out = [f for f in faces if any(f.contains(q) for q, _ in labels) or any(f.intersection(c).area > 0.5 * f.area for c in cores)]
    keep = [f for f in faces if f not in out]
    if not keep:
        return None
    poly = footprint(keep).intersection(plate)
    lines = [(p['c'], p['p']) for p in P['prims'] if p['c'] != 'furniture']
    shafts = [box(*b) for b in lift_boxes(lines) + stair_flights(lines)]
    if out or shafts:  # cut the lobby, lift shafts and stair flights out again where the outline closed over them
        cut = unary_union(out + shafts).buffer(0.6, join_style=2).buffer(-0.5, join_style=2)
        poly = poly.difference(cut)
        poly = max(getattr(poly, 'geoms', [poly]), key=lambda g: g.area)
    return dict(poly=poly, rooms=keep, carpet=sum(f.area for f in keep), source='rooms less core, lobby and refuge')


def mirror_fill(U, prims, plate, need):
    """Units the drawing left without an outline: a mirror of a drawn outline (about the plate's centre lines, or through its
    centre) or a repeat of one (by the offset between two identical drawn outlines, as in towers joined end to end) that sits on
    the drawn walls (>= 70% of its edge within 12 cm of a wall line), inside the plate and clear of every other unit."""
    from shapely import affinity
    walls = unary_union([LineString(p['p']) for p in prims if p['c'] in WALLS and len(p['p']) >= 2]).buffer(0.12)
    x0, y0, x1, y1 = plate.bounds; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    taken = [u['poly'] for u in U]; out = []
    cands = []
    moves = [('mirror', fx, fy) for fx, fy in ((-1, 1), (1, -1), (-1, -1))]
    for i, a in enumerate(U):  # repeats: the offset between two identical drawn outlines (a plate made of joined towers)
        for b in U[i + 1:]:
            if abs(a['poly'].area - b['poly'].area) < 0.005 * a['poly'].area:
                dx, dy = b['poly'].centroid.x - a['poly'].centroid.x, b['poly'].centroid.y - a['poly'].centroid.y
                if math.hypot(dx, dy) > 5:
                    moves += [('shift', dx, dy), ('shift', -dx, -dy)]
    for u in U:
        for kind, fx, fy in moves:
            g = affinity.scale(u['poly'], xfact=fx, yfact=fy, origin=(cx, cy)) if kind == 'mirror' else affinity.translate(u['poly'], fx, fy)
            if g.intersection(plate.buffer(0.3)).area >= 0.93 * g.area:
                al = g.exterior.intersection(walls).length / g.exterior.length
                if al >= 0.7:
                    cands.append((-al, g, u, kind))
    cands.sort(key=lambda c: c[0])
    cands = [(g, u, k) for _, g, u, k in cands]
    for g, u, kind in cands:
        if len(out) >= need:
            break
        if all(g.intersection(t).area < 0.02 * g.area for t in taken):
            g = g.intersection(plate.buffer(0.05)); g = max(getattr(g, 'geoms', [g]), key=lambda q: q.area)
            taken.append(g); out.append(dict(poly=g, carpet=u['carpet'], source=u['source'] + (', mirrored' if kind == 'mirror' else ', repeated') + ' (no outline drawn for this unit)'))
    return out


def segment(design):
    """Units (polygons with rooms), cores and common space of one plate, in plate-local metres."""
    P = load_plate(design['id']); ring = design['ring']; plate = Polygon(ring).buffer(0)
    S = schedule(design); prims = [p for p in P['prims'] if p['c'] != 'furniture']
    units, how = None, ''
    U, layer = drawn_outlines(P, design, ring)
    if U:
        units, how = U, f'drawn outlines on layer "{layer}"'
        if len(U) < len(S):  # some units drawn without an outline: a mirror of a drawn one that lands on the drawn walls
            extra = mirror_fill(U, prims, plate, len(S) - len(U))
            if extra:
                how += f' + {len(extra)} repeated / mirrored'
            units = U = U + extra
        if len(units) < len(S):  # ... or the unit blocks, if they find more units (taking the drawn outline where one coincides)
            Bu = block_units(P, design, prims)
            if len(S) >= len(Bu) > len(units):
                for b in Bu:
                    o = max(units, key=lambda u: u['poly'].intersection(b['poly']).area / max(1e-6, u['poly'].union(b['poly']).area))
                    if o['poly'].intersection(b['poly']).area / max(1e-6, o['poly'].union(b['poly']).area) >= 0.5:
                        b.update(poly=o['poly'], carpet=o['carpet'], source=o['source'] + ' in ' + b['source'])
                units, how = Bu, how + ' + unit blocks'
        if len(units) < len(S):  # ... or the rooms left over
            U = units
            rest = plate.difference(unary_union([u['poly'].buffer(0.3) for u in U]))
            near = rest.buffer(0.35)  # the walls shared with the units found already close the rooms left over
            pp = [p for p in prims if len(p['p']) >= 2 and near.intersects(LineString(p['p']))]
            parts = split_by_rooms(pp, rest, None, [], plate, max(q for q, _ in S) / SQFT); faces = rooms_of(pp, rest, plate)[0]
            # the schedule sizes no unit found covers, each matched to the group of rooms closest to it in carpet; when none is
            # close, the largest group short of it grows by the rooms it touches (a foyer read as corridor, a bath), never by
            # a room bigger than the unit itself (the corridor)
            area = lambda rs: sum(r.area for r in rs) * SQFT
            miss = sorted(q for q, _ in S)
            for u in U:
                miss.remove(min(miss, key=lambda q: abs(q - u['carpet'] * SQFT)))
            pick, used = [], set()
            for q in sorted(miss, reverse=True):
                c = [x for x in parts if not any(id(r) in used for r in x['rooms']) and 0.6 * q <= area(x['rooms']) <= 1.4 * q]
                if c:
                    x = min(c, key=lambda x: abs(area(x['rooms']) - q))
                else:
                    c = [x for x in parts if not any(id(r) in used for r in x['rooms']) and area(x['rooms']) < 0.6 * q]
                    if not c:
                        continue
                    x = dict(rooms=list(max(c, key=lambda x: area(x['rooms']))['rooms']))
                    while area(x['rooms']) < 0.85 * q:
                        g = unary_union(x['rooms']).buffer(0.3)
                        nb = [f for f in faces if all(not f.equals(r) for r in x['rooms']) and id(f) not in used and f.area * SQFT < q
                              and area(x['rooms'] + [f]) <= 1.15 * q and g.intersection(f).area > 0.05]
                        if not nb:
                            break
                        x['rooms'].append(max(nb, key=lambda f: g.intersection(f).area))
                    if area(x['rooms']) < 0.6 * q:
                        continue
                used |= {id(r) for r in x['rooms']} | {id(f) for f in faces if any(f.equals(r) for r in x['rooms'])}; pick.append(x)
            parts = pick
            for q in parts:
                q['poly'] = footprint(q['rooms']).intersection(plate); q['carpet'] = sum(r.area for r in q['rooms']); q['source'] = 'rooms joined through doors'
            units += parts; how += f' + {len(parts)} from rooms'
    else:
        units = block_units(P, design, prims)
        if units:
            how = f'{len(unit_blocks(P, design))} unit blocks'
        if not units:
            tags = unit_tags(P)
            parts = split_by_rooms(prims, plate.buffer(0.2), len(S), tags if len(tags) == len(S) else [], plate, max(q for q, _ in S) / SQFT)
            for q in parts:
                q['poly'] = footprint(q['rooms']).intersection(plate); q['carpet'] = sum(r.area for r in q['rooms']); q['source'] = 'rooms joined through doors'
            units, how = parts, 'rooms joined through doors'
            if len(S) == 1:  # one flat per floor: everything but the core, lobby and refuge, if that reads closer to the schedule
                alt = single_unit(P, prims, plate)
                if alt and (not units or abs(alt['carpet'] * SQFT - S[0][0]) < abs(units[0]['carpet'] * SQFT - S[0][0])):
                    units, how = [alt], 'rooms less the core, lobby and refuge (by their labels)'
    allu = unary_union([u['poly'] for u in units]) if units else None
    cores = find_cores(P, exclude=allu.buffer(-0.3) if allu is not None else None, opts=design.get('core_opts'))
    core_polys = [box(*c['box']).buffer(0.3, join_style=2) for c in cores]
    common = plate.difference(unary_union([u['poly'].buffer(0.05) for u in units] + core_polys)) if units else plate
    common = [g for g in getattr(common, 'geoms', [common]) if g.area > 2]
    for u in units:  # rooms of each unit (exact polygons), named from the plan's texts where it has them
        if 'rooms' not in u:
            u['rooms'] = rooms_of([p for p in prims if u['poly'].buffer(0.3).contains(Point(p['p'][0]))], u['poly'].buffer(0.05), plate)[0]
        named = []
        labels = [t for t in P['texts'] if ROOM_WORDS.search(t[0]) and len(t[0]) < 40]
        faces = []
        small = re.compile(r'toilet|wc|bath|utility|balcony|dress|duct|shaft', re.I)
        for f in split_necks(u['rooms']):  # a room holding two room names, or a 'toilet' far too big, is two rooms behind a tighter opening
            inside = [t for t in labels if f.contains(Point(t[1], t[2]))]
            if len(inside) >= 2 or (len(inside) == 1 and small.search(inside[0][0]) and f.area > 9):
                parts = split_necks([f], 0.42)
                faces += parts if len(parts) > 1 else split_necks([f], 0.35)
            else:
                faces.append(f)
        # names: one label per room, matched as a whole. A label's anchor (its insertion corner) can sit just inside the next room,
        # so each pair is scored by distance (0 inside) plus a size penalty: a 'toilet' does not name a 20 sqm room, a 'living' not a 3 sqm one
        big = re.compile(r'living|dining|bed|kitchen|study|family|drawing|office|ward|room', re.I)
        pairs = []
        for fi, f in enumerate(faces):
            for li, t in enumerate(labels):
                q = Point(t[1], t[2]); dd = 0.0 if f.contains(q) else f.distance(q)
                if dd > 1.0:
                    continue
                pen = (3.0 if small.search(t[0]) and f.area > 9 else 0.0) + (3.0 if big.search(t[0]) and not small.search(t[0]) and f.area < 4 else 0.0)
                pairs.append((dd + pen + 0.01 * f.representative_point().distance(q), fi, li))
        name = {}; taken = set()
        for sc, fi, li in sorted(pairs):
            if fi in name or li in taken or sc >= 3.0:
                continue
            name[fi] = labels[li][0]; taken.add(li)
        for fi, f in enumerate(faces):
            named.append(dict(poly=f, name=name.get(fi, '')))
        u['rooms'] = named
    return dict(units=units, cores=cores, core_polys=core_polys, common=common, how=how, plate=P)


def unhole(pg):
    """A polygon with holes (a one-flat unit round its core) as one ring: each hole opened to the outline through a 2 cm slit."""
    from shapely.ops import nearest_points
    for _ in range(len(pg.interiors)):
        if not len(pg.interiors):
            break
        h = Polygon(pg.interiors[0]); a, b = nearest_points(h.exterior, pg.exterior)
        q = pg.difference(LineString([a.coords[0], b.coords[0]]).buffer(0.01, cap_style=2))
        pg = max(getattr(q, 'geoms', [q]), key=lambda g: g.area)
    return pg


def slots(seg, design):
    """Typed unit slots: outline, rooms, measured carpet, the axis each unit grows along (its façade normal, away from the core
    into open air) and how far it may stretch before touching another unit. Plate-local coordinates."""
    ring = design['ring']; P = Polygon(ring).buffer(0); facade = P.exterior.buffer(0.5)
    S = schedule(design); U = sorted(seg['units'], key=lambda u: u['carpet'])
    sched = list(S)
    norm = lambda t: str(t).upper().replace(' ', '')
    if any(u.get('label') for u in U):  # labelled units (tags, block names) take their own label, spelled as in the schedule
        free = list(S); sched = [None] * len(U)
        for k, u in enumerate(U):
            if not u.get('label'):
                continue
            typ, sq = u['label']; cand = [s for s in free if (typ is None or norm(s[1]) == norm(typ))]
            if cand:
                s = min(cand, key=lambda s: abs(s[0] - sq)); free.remove(s); sched[k] = s
        rest = iter(sorted(free))
        sched = [s if s else next(rest, (round(u['carpet'] * SQFT), 'Unit')) for s, u in zip(sched, U)]
    elif len(S) != len(U):
        sched = [S[min(len(S) - 1, int(i * len(S) / max(1, len(U))))] for i in range(len(U))]
    others = [u['poly'] for u in U] + list(seg['core_polys']) + list(seg['common'])
    out = []
    for i, (u, (sqft, typ)) in enumerate(zip(U, sched)):
        pg = u['poly']
        if isinstance(pg, MultiPolygon):
            pg = max(pg.geoms, key=lambda q: q.area)
        pg = shapely.geometry.polygon.orient(unhole(pg.simplify(0.02)), 1.0)
        C = list(pg.exterior.coords)[:-1]; nx = ny = fac = 0.0
        for a, b in zip(C, C[1:] + C[:1]):
            s_ = LineString([a, b]); L = s_.length
            if L < 0.2 or not facade.contains(s_.interpolate(0.5, normalized=True)):
                continue
            nx += (b[1] - a[1]); ny += -(b[0] - a[0]); fac += L
        if math.hypot(nx, ny) < 1.0:
            c = pg.centroid; nx, ny = c.x - P.centroid.x, c.y - P.centroid.y
        g = (1.0 if nx > 0 else -1.0, 0.0) if abs(nx) >= abs(ny) else (0.0, 1.0 if ny > 0 else -1.0)
        dots = [p[0] * g[0] + p[1] * g[1] for p in C]; a0, a1 = min(dots), max(dots)
        stretched = lambda sf: Polygon([(p[0] + g[0] * (sf - 1) * ((p[0] * g[0] + p[1] * g[1]) - a0), p[1] + g[1] * (sf - 1) * ((p[0] * g[0] + p[1] * g[1]) - a0)) for p in C]).buffer(0)
        block = unary_union([o for o in others if o is not u['poly']]).buffer(-0.3)
        lo, hi = 1.0, 1.25
        for _ in range(12):
            mid = (lo + hi) / 2
            if stretched(mid).difference(pg).intersection(block).area > 0.3:
                hi = mid
            else:
                lo = mid
        r3 = lambda q: [round(q[0], 3), round(q[1], 3)]
        rooms = [dict(name=r['name'], area=round(r['poly'].area, 2), poly=[r3(q) for q in list(shapely.geometry.polygon.orient(r['poly'].simplify(0.01), 1.0).exterior.coords)[:-1]]) for r in u['rooms']]
        cl = pg.buffer(0.3, join_style=2).intersection(P.buffer(0.1)); cl = max(getattr(cl, 'geoms', [cl]), key=lambda q: q.area)  # the unit with its own walls
        out.append(dict(id=f'U{i + 1}', type=typ, sqft=sqft, ok=True, carpet=round(u['carpet'], 2), area=round(pg.area, 2), source=u.get('source', ''),
                        poly=[r3(q) for q in C], clip=[r3(q) for q in list(shapely.geometry.polygon.orient(cl.simplify(0.02), 1.0).exterior.coords)[:-1]], rooms=rooms, g=list(g), a=round(a0, 3), depth=round(a1 - a0, 2), facade=round(fac, 2), maxS=round(min(1.2, lo), 3), minS=0.85))
    return out


# ------------------------------------------------------------------ debug view
def draw(design, seg, out):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    from matplotlib.patches import Polygon as MP
    P = seg['plate']; fig, ax = plt.subplots(figsize=(9, 9))
    ax.add_collection(LineCollection([p['p'] for p in P['prims'] if p['c'] in WALLS | {'door'}], colors='#333', linewidths=0.35))
    cols = plt.cm.tab20.colors
    for i, u in enumerate(sorted(seg['units'], key=lambda u: u['carpet'])):
        for r in u['rooms']:
            ax.add_patch(MP(list(r['poly'].exterior.coords), closed=True, fc=cols[i % 20], alpha=0.35, ec='none'))
        pg = u['poly'] if not isinstance(u['poly'], MultiPolygon) else max(u['poly'].geoms, key=lambda q: q.area)
        ax.add_patch(MP(list(pg.exterior.coords), closed=True, fill=False, ec=cols[i % 20], lw=1.6))
        c = pg.representative_point(); ax.text(c.x, c.y, f"U{i + 1}\n{u['carpet']:.1f} sqm\n{u['carpet'] * SQFT:.0f} sft\n{len(u['rooms'])} rooms", ha='center', va='center', fontsize=7)
    for g in seg['common']:
        ax.add_patch(MP(list(g.exterior.coords), closed=True, fc='#999', alpha=0.18, ec='none'))
    for c in seg['core_polys']:
        ax.add_patch(MP(list(c.exterior.coords), closed=True, fill=False, ec='#c2185b', lw=2))
    R = design['ring']; ax.plot([p[0] for p in R + R[:1]], [p[1] for p in R + R[:1]], color='#1f6feb', lw=1.2)
    xs = [p[0] for p in R]; ys = [p[1] for p in R]; ax.set_xlim(min(xs) - 1, max(xs) + 1); ax.set_ylim(min(ys) - 1, max(ys) + 1); ax.set_aspect('equal'); ax.axis('off')
    sched = ', '.join(f"{u['n']}x{u['type']} {u['sqft']}" for u in design['units'])
    ax.set_title(f"{design['id']}: {len(seg['units'])} units from {seg['how']} (schedule {sum(u['n'] for u in design['units'])}: {sched})\n"
                 f"{len(seg['cores'])} cores ({'; '.join(c['source'] for c in seg['cores'])[:80]})", fontsize=8, loc='left')
    fig.tight_layout(); fig.savefig(out, dpi=120); plt.close(fig)


if __name__ == '__main__':
    lib = open(os.path.join(DATA, 'library.js'), encoding='utf-8').read(); L = json.loads(lib[lib.index('=') + 1:].strip().rstrip(';'))
    d = next(x for x in L['designs'] if x['id'] == sys.argv[1])
    seg = segment(d)
    S = schedule(d)
    print(d['id'], seg['how'], '| units', len(seg['units']), 'of', len(S), '| carpet sqft', sorted(round(u['carpet'] * SQFT) for u in seg['units']), '| schedule', [s for s, _ in S],
          '| cores', [(round(c['box'][2] - c['box'][0], 2), round(c['box'][3] - c['box'][1], 2), c['lifts'], c['flights']) for c in seg['cores']])
    if len(sys.argv) > 2:
        draw(d, seg, sys.argv[2])
