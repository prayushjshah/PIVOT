"""Build data/library.js: the drawn tower plates and unit drawings PIVOT Studio fits to new sites.

Plates are named by typology (cruciform point tower, double-loaded slab, ...); the project they come from is kept as `source`.
Each plate is read from its own DXF vectors (tools/extract_plates.py -> data/plates/<id>.json, then tools/plate_segment.py):
drawn unit outlines or unit blocks, rooms, cores and common space. The fitting engine adapts and swaps those units, and the
basement uses those cores.

    python -P tools/extract_plates.py <dxf_dir>      (once, or when the drawings change)
    python -P tools/build_library.py

Each design points at an exported sheet (data/sheets/<id>.js) and one footprint measured on it, so the app can draw the
plate exactly as drawn and use its real outline for setbacks and spacing. Unit schedules come from the drawing labels.

    python tools/build_library.py
"""
import json, os, math, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plate_segment as PS  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), 'data')
SQFT = 10.7639


def U(type_, sqft, n, note=''):
    return dict(type=type_, sqft=sqft, n=n, note=note)


DESIGNS = [
    # ---- SilverSky (Chennai) ------------------------------------------------------------------------------------
    dict(id='ss-t1', family='Cruciform point tower', typology='Cruciform point tower', name='Cruciform 6-unit · 983 / 1107 sqft', source='SilverSky T1', project='silversky', sheet='ss_big-066', fp=0,
         units=[U('2.5BHK', 983, 4, 'side wings'), U('3BHK', 1107, 2, 'end wings')], f2f=3.1, cores=1, lifts=8, stairs=2,
         note='Oct package tower 1. One fixed 5.80 x 23.30 m core; side units 11.80 m deep grow in width, end units keep a 15.0 m frontage and grow in depth.'),
    dict(id='ss-t2', family='Cruciform point tower', typology='Cruciform point tower', name='Cruciform 6-unit · 1107 / 1214 sqft', source='SilverSky T2', project='silversky', sheet='ss_big-067', fp=0,
         units=[U('3BHK', 1107, 4, 'side wings'), U('3BHK', 1214, 2, 'end wings')], f2f=3.1, cores=1, lifts=8, stairs=2, note='Oct package tower 2 (price ladder step 2).'),
    dict(id='ss-t3', family='Cruciform point tower', typology='Cruciform point tower', name='Cruciform 6-unit · 1214 / 1357 sqft', source='SilverSky T3', project='silversky', sheet='ss_big-068', fp=0,
         units=[U('3BHK', 1214, 4, 'side wings'), U('3BHK', 1357, 2, 'end wings')], f2f=3.1, cores=1, lifts=8, stairs=2, note='Oct package tower 3.'),
    dict(id='ss-t4', family='Cruciform point tower', typology='Cruciform point tower', name='Cruciform 6-unit · 1357 / 1471 sqft', source='SilverSky T4', project='silversky', sheet='ss_big-069', fp=0,
         units=[U('3BHK', 1357, 4, 'side wings'), U('3BHK', 1471, 2, 'end wings')], f2f=3.1, cores=1, lifts=8, stairs=2, note='Oct package tower 4 (largest).'),
    dict(id='ss-lin6', family='Double-loaded slab', typology='Double-loaded slab', name='Double-loaded slab · 6 units, 2 cores', source='SilverSky single tower', project='silversky', sheet='ss_big-049', fp=0,
         units=[U('3BHK', 1204, 6, 'drawn carpet outline 111.8 sqm; sold as 1350 / 1200 (option 1A 1450 / 1250)')], f2f=3.1, cores=2, lifts=8, stairs=2,
         note='Sept "Single Tower": double-loaded 46.07 x 29.76 m slab on two cores (A: 3 passenger + fire lift; B: 3 passenger + service lift). Option 1A relabels the same plate 1450 / 1250 sqft.'),
    dict(id='ss-lin12', family='Double-loaded slab', typology='Double-loaded slab', name='Double-loaded slab · 12 units, paired cores', source='SilverSky combined tower', project='silversky', sheet='ss_big-048', fp=0,
         units=[U('3BHK', 1204, 12, 'drawn carpet outline 111.8 sqm; sold as 1350 / 1200')], f2f=3.1, cores=4, lifts=16, stairs=4,
         note='Sept "Combined tower": two 6-unit towers joined end to end (90.35 x 29.76 m), no separation inside the pair, one shared lobby.'),
    # ---- Lokhandwala (Mumbai) -----------------------------------------------------------------------------------
    dict(id='lk-single', family='Compact point block', typology='Compact point block', name='Compact point block · 6 units, 1 core', source='Lokhandwala sale plate', project='lokhandwala', sheet='lokhandwala-010', fp=1,
         units=[U('3BHK', 1150, 4), U('3BHK', 1300, 1), U('2.5BHK', 900, 1)], f2f=3.3, cores=1, lifts=8, stairs=2,
         stated=dict(carpet_sqft=6768, fsi_sqft=7673, construction_sqft=9453),
         note='Towers 1, 2, 3, 6 (sale stacking). Floor statement on the sheet: carpet 6,768 / FSI 7,673 / construction 9,453 sqft. Composite towers stack lowest-member, highest-member and sale plates on this core and grid.'),
    dict(id='lk-twin', family='Twin-wing slab', typology='Twin-wing slab', name='Twin-wing slab · 14 units, 2 cores', source='Lokhandwala T4/T5', project='lokhandwala', sheet='lokhandwala-009', fp=1,
         units=[U('3BHK', 1207, 4), U('3BHK', 1127, 4), U('2BHK', 775, 4), U('3BHK', 1180, 2)], f2f=3.3, cores=2, lifts=16, stairs=4,
         note='Option 1A sale plate of the twin tower: 7 units per wing, 105 m long. Option 2 dropped to 6 per wing to reopen tower gaps.'),
    # ---- Bandra gridsel (slim tower) ----------------------------------------------------------------------------
    dict(id='bg-slim', family='Slim tower', typology='Slim tower', name='Slim tower · 1 unit per floor', source='Bandra gridsel', project='bandra-gridsel', sheet='gridsel-001', fp=0,
         units=[U('3BHK', 1456, 1)], f2f=3.3, cores=1, lifts=2, stairs=1, core_opts=dict(lifts_in_units=True, stair_classes=['window']),  # stair drawn on GLASS; the flat wraps the core
         note='22.6 x 9.0 m plate for a narrow plot; the refuge floor drawn beside it keeps the same outline and puts the refuge in the shaft void.'),
    # ---- Khar (Mumbai, SRA sale tower variants on one envelope) --------------------------------------------------
    dict(id='kh-1bhk9', family='Small-unit block', typology='Small-unit block', name='Small-unit block · 9 × 1BHK 340 sqft', source='Khar sale tower', project='khar-design', sheet='khar-061', fp=1,
         units=[U('1BHK', 340, 9)], f2f=3.0, cores=1, lifts=5, stairs=2, note='Same envelope and core, 9 identical 340 sqft units (3,060 sqft salable carpet per floor).'),
    dict(id='kh-mix11', family='Small-unit block', typology='Small-unit block', name='Small-unit block · 6 studio + 5 × 1BHK', source='Khar sale tower', project='khar-design', sheet='khar-038', fp=0,
         units=[U('Studio', 272, 6), U('1BHK', 470, 5)], f2f=3.0, cores=1, lifts=4, stairs=2, note='Smaller stepped plate: 6 studios of 272 sqft and 5 1BHK of 470 sqft.'),
    dict(id='kh-student', family='Student housing block', typology='Student housing block', name='Student housing · 15 rooms', source='Khar', project='khar-design', sheet='khar-039', fp=2,
         units=[U('Student room', 230, 15)], f2f=3.0, cores=1, lifts=5, stairs=2, program='Student housing',
         note='15 rooms of 230 sqft; floors 1, 5, 9, 13, 17 drop to 13 rooms plus a 565 sqft collaboration space.'),
    dict(id='kh-office', family='Office floor plate', typology='Office floor plate', name='Office floor · 2 tenancies', source='Khar', project='khar-design', sheet='khar-053', fp=0,
         units=[U('Office', 3210, 1), U('Office', 2785, 1)], f2f=3.6, cores=1, lifts=5, stairs=2, program='Office',
         note='Two tenancies (3,210 + 2,785 sqft) on the trapezoidal Khar plate; the outline follows that site.'),
    dict(id='kh-ward', family='Ward block', typology='Ward block', name='Hospital ward · 11 rooms, 13 beds', source='Khar hospital', project='khar-hospital', sheet='hospital-011', fp=0,
         units=[U('Ward room', 235, 7, 'R01-R06 single, R07 isolation'), U('Ward room', 241, 1, 'W03'), U('Ward room', 278, 1, 'W02'), U('Twin ward room', 293, 1, 'R08, 2 beds'), U('Twin ward room', 334, 1, 'W01, 2 beds')], f2f=3.3, cores=1, lifts=6, stairs=2, program='Hospital', core_opts=dict(layers=['Z-CORE'], tread_max=4.6),  # the plan zones its cores; dog-leg treads run across both flights
         note='11 patient rooms (9 single incl. isolation, 2 twin = 13 beds) of 3.6 x 6.05 m modules on a 2.55 m ward corridor, 670.6 sqm plate; OT / ICU / imaging floors need 4.2 m.'),
    # ---- Khar hotel + rehab (FOR RND set: final set with new setbacks, option 3) ---------------------------------
    # several plans share one sheet here, so each plate is cut out by a window (sheet metres) instead of a footprint index;
    # the rehab block draws its core and corridor walls on the dimension layer S-DIM (wall_layers tells extract_plates.py)
    dict(id='kh-hotel', family='Hotel floor plate', typology='Hotel floor plate', name='Hotel floor · 15 keys', source='Khar hotel', project='khar-hotel', sheet='rnd_hotel-004', win=[24.0, 53.5, 55.0, 88.5],
         units=[U('Hotel room', 261, 6, 'Essential'), U('Hotel room', 343, 7, 'Signature, 13 ft wide'), U('Hotel suite', 517, 2, 'Grand, corner')], f2f=3.3, cores=1, lifts=6, stairs=2, program='Hotel',
         note='Typical hotel floor on the splayed Khar plot: 15 keys (6 Essential 261, 7 Signature 343, 2 Grand 517 sqft) off one corridor; 4 passenger + 2 service / stretcher lifts, floor housekeeping and pantry by the core.'),
    dict(id='kh-rehab', family='Rehab block', typology='Rehab block', name='Rehab block · 8 × 309 sqft', source='Khar rehab building', project='khar-hotel', sheet='rnd_hotel-003', win=[15, 56, 64, 74], close=2.2, wall_layers=['S-DIM'], outline_skip=[[50.6, 57.4, 55.3, 64.9]],  # a parked car drawn on WALL in the bay
         units=[U('1BHK', 309, 8, 'rehab tenement: living, bedroom, kitchen, bath + WC')], f2f=3.0, cores=1, lifts=2, stairs=1,
         note='Rehab building beside the hotel: 8 tenements of 28.69 sqm (308.82 sqft) around a central stair and lifts; the tower-parking bay stays cut out of the plate.'),
    # ---- Bandra plot concept (FOR RND set, 14-09-2026): slim-tower options, one 3BHK per floor ----------------------
    dict(id='bc-opt1', family='Slim tower', typology='Slim tower', name='Slim tower · 3BHK 1637 sqft', source='Bandra concept option 1', project='bandra-concept', sheet='rnd_bandra-022', win=[1.9, 27.4, 25.8, 37.9],
         units=[U('3BHK', 1637, 1)], f2f=3.3, cores=1, lifts=2, stairs=1, stated=dict(carpet_sqft=1637, fsi_sqft=1727, construction_sqft=2135),
         note='Typical floor option 1: carpet 1,637 / FSI 1,727 / construction 2,135 sqft; refuge every alternate floor at the mid-landing.'),
    dict(id='bc-opt2', family='Slim tower', typology='Slim tower', name='Slim tower · 3BHK 1458 sqft', source='Bandra concept option 2', project='bandra-concept', sheet='rnd_bandra-022', win=[1.7, 1.5, 25.4, 12.1],
         units=[U('3BHK', 1458, 1)], f2f=3.3, cores=1, lifts=2, stairs=1, stated=dict(carpet_sqft=1458, fsi_sqft=1597, construction_sqft=2107),
         note='Typical floor option 2: carpet 1,458 / FSI 1,597 / construction 2,107 sqft.'),
    dict(id='bc-opt3', family='Slim tower', typology='Slim tower', name='Slim tower · 3BHK 1611 sqft', source='Bandra concept typical B', project='bandra-concept', sheet='rnd_bandra-020', win=[0.6, 0.4, 24.3, 11.0],
         units=[U('3BHK', 1611, 1)], f2f=3.3, cores=1, lifts=2, stairs=1, stated=dict(carpet_sqft=1611, fsi_sqft=1761, construction_sqft=2135),
         note='Typical floor with the stair at the far end: carpet 1,611 / FSI 1,761 / construction 2,135 sqft.'),
    dict(id='bc-opt4', family='Slim tower', typology='Slim tower', name='Slim tower · 3BHK 1550 sqft', source='Bandra concept typical C', project='bandra-concept', sheet='rnd_bandra-020', win=[0.6, 13.9, 24.3, 24.5],
         units=[U('3BHK', 1550, 1)], f2f=3.3, cores=1, lifts=2, stairs=1, stated=dict(carpet_sqft=1550, fsi_sqft=1645, construction_sqft=2135),
         note='Typical floor C: carpet 1,550 / FSI 1,645 / construction 2,135 sqft.'),
]

UNITS = [  # unit-level drawings, shown in the Unit plans view
    dict(id='mb-2bhk-a', name='2BHK · 1010 sqft · layout A', source='Merwanbaug type 1&2', type='2BHK', sqft=1010, sheet='merwanbaug-011', project='merwanbaug'),
    dict(id='mb-2bhk-b', name='2BHK · 1010 sqft · layout B', source='Merwanbaug type 3&4', type='2BHK', sqft=1010, sheet='merwanbaug-013', project='merwanbaug'),
    dict(id='mb-3bhk', name='3BHK · 1425 sqft', source='Merwanbaug type 1&2', type='3BHK', sqft=1425, sheet='merwanbaug-012', project='merwanbaug'),
    dict(id='mb-occ', name='1RK rehab unit · 370 sqft', source='Merwanbaug occupant unit', type='1RK', sqft=370, sheet='merwanbaug-014', project='merwanbaug'),
    dict(id='mb-study', name='3.5BHK / 3BHK / 2BHK study set', source='Merwanbaug study', type='3BHK', sqft=900, sheet='merwanbaug-002', project='merwanbaug'),
    dict(id='bg-unit', name='3BHK · 1456 sqft full-floor unit', source='Bandra gridsel', type='3BHK', sqft=1456, sheet='gridsel-001', project='bandra-gridsel'),
    dict(id='kh-studio', name='Studio · 282 sqft', source='Khar', type='Studio', sqft=282, sheet='khar-022', project='khar-design'),  # the sheet labels 282 / 515
    dict(id='kh-1bhk', name='1BHK · 470 sqft', source='Khar', type='1BHK', sqft=470, sheet='khar-023', project='khar-design'),
    dict(id='kh-1bhks', name='1BHK compact · 340 sqft', source='Khar', type='1BHK', sqft=340, sheet='khar-052', project='khar-design'),
    dict(id='kh-25bhk', name='2.5BHK · 755 sqft', source='Khar', type='2.5BHK', sqft=755, sheet='khar-021', project='khar-design'),  # the sheet labels 755 / 470 / 272
    dict(id='kh-room', name='Student room · 230 sqft', source='Khar', type='Student room', sqft=230, sheet='khar-041', project='khar-design'),
]


def load_sheet(sid):
    s = open(os.path.join(DATA, 'sheets', sid + '.js'), encoding='utf-8').read()
    return json.loads(s[len('PIVOT_SHEET('):-3])


def poly_area(P):
    return abs(sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P)))) / 2


def centroid(P):
    a = cx = cy = 0
    for i in range(len(P)):
        x0, y0 = P[i - 1]; x1, y1 = P[i]; f = x0 * y1 - x1 * y0; a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f
    return (cx / (3 * a), cy / (3 * a)) if abs(a) > 1e-9 else (sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P))


SITES = [  # real plot polygons from the drawings, offered as sample sites
    dict(id='site-silversky', name='SilverSky plot, Padi (17,504 sqm)', sheet='ss_pkg1-005', code='TNCDBR-2019', fsi=3.0, os_pct=10, note='FMB survey polygon; road widening on the north edge.'),
    dict(id='site-khar', name='Khar plot, W. Ambedkar Rd (2,210 sqm)', sheet='hospital-001', code='DCPR-2034', fsi=4.0, os_pct=0, margin=3,
         note='Developable strip left by the P.G. reservation and the road set-back; the hospital and hotel + rehab sets on it dimension 3 m margins.'),
    dict(id='site-bandra', name='Bandra plot (975 sqm)', sheet='bandra-007', code='DCPR-2034', fsi=4.0, os_pct=0, note='Small plot for a slim tower.'),
    dict(id='site-bandra-concept', name='Bandra concept plot (457 sqm)', sheet='rnd_bandra-016', code='DCPR-2034', fsi=4.0, os_pct=0, margin=2.5,
         note='Stringent plot boundary from the 14-09-2026 concept set: one 3BHK per floor, 13-14 habitable floors (49-52.2 m) over 3 basements with puzzle parking.'),
    dict(id='site-test01', name='Test site 01, irregular 9 sides (20,662 sqm)', code='TNCDBR-2019', fsi=3.25, os_pct=10,
         poly=[[0, 0], [146, 0], [163, 58], [151, 112], [112, 150], [66, 147], [63, 122], [24, 127], [-9, 70]],
         note='Synthetic test plot (also in test-sites/pivot-test-site-01.dxf): 146 m road frontage on edge 1, angled sides, chamfered NE corner, notch in the north edge.'),
]


def decode_polys(s):
    D = s['data']; i = 0; out = []
    while i < len(D):
        ci, li, fl, n = D[i:i + 4]; x, y = D[i + 4], D[i + 5]; i += 6; pts = [(x / 100, y / 100)]
        for _ in range(n - 1):
            x += D[i]; y += D[i + 1]; i += 2; pts.append((x / 100, y / 100))
        out.append((s['classes'][ci], bool(fl & 1), pts))
    return out


def site_polygon(sid):
    s = load_sheet(sid)
    best = None
    for c, closed, pts in decode_polys(s):
        if c == 'boundary' and closed and len(pts) >= 3:
            a = poly_area(pts)
            if not best or a > best[0]:
                best = (a, pts)
    a, pts = best
    x0 = min(p[0] for p in pts); y0 = min(p[1] for p in pts)
    ring = [[round(x - x0, 2), round(y - y0, 2)] for x, y in pts]
    if ring[0] == ring[-1]:
        ring = ring[:-1]
    return a, ring


def window_outline(s, win, pad=0.15, close=0.0, skip=()):
    """The building outline inside a sheet window, from its wall and window lines: grow every line by `pad`, fill each piece,
    optionally close gaps narrower than 2 x `close` (a corridor or shaft that leaves the ring of units open), shrink back.
    For plates the sheet's footprint measure does not find (several plans on one sheet, or a plate drawn without an outline)."""
    from shapely.geometry import LineString, Polygon, Point
    from shapely.ops import unary_union
    x0, y0, x1, y1 = win
    inside = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    skipped = lambda pts: any(all(b[0] <= q[0] <= b[2] and b[1] <= q[1] <= b[3] for q in pts) and math.dist(pts[0], pts[-1]) < 2.5 for b in skip)  # short lines wholly inside a skip box
    lines = [LineString(pts + ([pts[0]] if closed else [])) for c, closed, pts in decode_polys(s)
             if c in ('wall', 'window') and len(pts) >= 2 and inside(pts[0]) and inside(pts[-1]) and not skipped(pts)]
    u = unary_union([L.buffer(pad, join_style=2, cap_style=2) for L in lines if L.length > 1e-3])
    parts = [Polygon(g.exterior) for g in getattr(u, 'geoms', [u])]
    if close:
        g = unary_union(parts).buffer(close, join_style=2).buffer(-close, join_style=2); parts = [Polygon(q.exterior) for q in getattr(g, 'geoms', [g])]
    g = max((q.buffer(-pad, join_style=2) for q in parts), key=lambda q: q.area)
    g = max(getattr(g, 'geoms', [g]), key=lambda q: q.area).simplify(0.01)
    r = g.minimum_rotated_rectangle; e = sorted(Point(a).distance(Point(b)) for a, b in zip(r.exterior.coords, list(r.exterior.coords)[1:3]))
    return [list(p) for p in list(g.exterior.coords)[:-1]], round(e[-1], 2), round(e[0], 2)


def grow_to_walls(s, ring, skip=(), reach=0.6):
    """The outline out to the plate's own outer wall faces. A ring traced by growing lines with flat caps and shrinking back cuts each
    outside corner (and an opening's edge) by up to the growth; margins and tower gaps are measured on this outline, so it must
    hold every drawn wall. Only wall / window lines within `reach` of the traced ring count (not balconies or the next drawing)."""
    from shapely.geometry import LineString, Polygon
    from shapely.ops import unary_union
    R = Polygon(ring).buffer(0); zone = R.buffer(reach, join_style=2)
    skipped = lambda pts: any(all(b[0] <= q[0] <= b[2] and b[1] <= q[1] <= b[3] for q in pts) for b in skip)
    # a line counts only if all of it lies near the ring: a boundary or site line running on past the building is not its wall
    W = [LineString(pts + ([pts[0]] if closed else [])) for c, closed, pts in decode_polys(s) if c in ('wall', 'window') and len(pts) >= 2 and not skipped(pts)]
    W = [w for w in W if w.length > 1e-3 and zone.contains(w)]
    mass = unary_union([R] + [w.buffer(0.02, cap_style=3, join_style=2) for w in W])
    g = max(getattr(mass, 'geoms', [mass]), key=lambda q: q.area)
    g = Polygon(g.exterior).buffer(-0.02, join_style=2)  # back to the wall faces themselves
    g = max(getattr(g, 'geoms', [g]), key=lambda q: q.area).simplify(0.02)
    return [tuple(p) for p in list(g.exterior.coords)[:-1]] if g.area >= R.area - 0.5 else ring


def main():
    out = []
    for d in DESIGNS:
        s = load_sheet(d['sheet'])
        if 'win' in d:
            ring, L, W = window_outline(s, d['win'], d.get('pad', 0.15), d.get('close', 0), d.get('outline_skip', ()))
            o = dict(L=L, W=W)
        else:
            fp = next(m for m in s['meas'] if m['k'] == 'footprints')
            o = fp['outlines'][d['fp']]
            ring = [(p[0] / 100, p[1] / 100) for p in o['ring']]
        ring = grow_to_walls(s, ring, d.get('outline_skip', ()))
        cx, cy = centroid(ring)
        local = [[round(x - cx, 3), round(y - cy, 3)] for x, y in ring]
        xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        upf = sum(u['n'] for u in d['units'])
        carpet = sum(u['sqft'] * u['n'] for u in d['units']) / SQFT
        area = poly_area(ring)
        e = dict(d)
        e.update(ring=local, origin=[round(cx, 3), round(cy, 3)], clip=[round(min(xs) - 0.8, 2), round(min(ys) - 0.8, 2), round(max(xs) + 0.8, 2), round(max(ys) + 0.8, 2)],
                 area=round(area, 1), L=o['L'], W=o['W'], upf=upf, carpet_sqm=round(carpet, 1), efficiency=round(carpet / area, 3))
        # read the plate from its DXF vectors (data/plates/<id>.json, from extract_plates.py): units, rooms, cores, common space
        if not os.path.exists(os.path.join(DATA, 'plates', d['id'] + '.json')):  # a new plate: extract_plates.py needs its library entry first
            e.update(slots=[], cores=[], public=[], segmented=dict(units=0, ok=0, schedule=upf, cores=0, how='not extracted yet', carpet_err=0))
            out.append(e); print(f"{d['id']:11s} {area:7.1f} sqm  not extracted: run  python -P tools/extract_plates.py {d['id']}  then this again"); continue
        seg = PS.segment(e)
        e['slots'] = PS.slots(seg, e)
        e['cores'] = [dict(box=[round(v, 3) for v in c['box']], lifts=c['lifts'], flights=c['flights'], source=c['source']) for c in seg['cores']]
        e['public'] = [[[round(x, 3), round(y, 3)] for x, y in list(g.exterior.coords)[:-1]] for g in seg['common'] if g.area > 2]
        okn = len(e['slots'])
        e['segmented'] = dict(units=okn, ok=okn, schedule=upf, cores=len(e['cores']), how=seg['how'],
                              carpet_err=round(sum(abs(sl['carpet'] * SQFT - sl['sqft']) for sl in e['slots']) / max(1, sum(sl['sqft'] for sl in e['slots'])), 3))
        out.append(e)
        print(f"{d['id']:11s} {area:7.1f} sqm {o['L']:6.2f} x {o['W']:5.2f}  upf={upf:2d} carpet={carpet:6.1f} eff={carpet / area:.2f}  slots {okn}/{len(e['slots'])} cores {len(e['cores'])}  {d['name']}")
    sites = []
    for st in SITES:
        if 'poly' in st:
            ring = st['poly']; a = poly_area(ring)
        else:
            a, ring = site_polygon(st['sheet'])
        sites.append(dict(st, area=round(a, 1), poly=ring))
        print(f"site {st['id']}: {a:.1f} sqm, {len(ring)} vertices")
    with open(os.path.join(DATA, 'library.js'), 'w', encoding='utf-8') as f:
        f.write('window.PIVOT_LIB = ' + json.dumps(dict(designs=out, units=UNITS, sites=sites), ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f'library: {len(out)} tower plates, {len(UNITS)} unit drawings, {len(sites)} sample sites')


if __name__ == '__main__':
    main()
