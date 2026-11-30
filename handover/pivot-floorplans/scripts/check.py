"""Check a PIVOT plan against basic habitability rules and against what the drawn precedents actually do.

    python check.py plan.json [--type 2BHK] [--target-sqft 775] [--json]

Levels: FAIL (breaks a basic code minimum or the plan geometry), WARN (outside what the precedent drawings do, or a weak
layout), OK, INFO. The code minimums are NBC 2016 Part 3 basics (DCPR 2034 Reg. 37 and TNCDBR are close); confirm the
local rule for an approval set. The precedent bands come from data/room_sizes.json and data/unit_profiles.json.
"""
import json, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pivotlib as PL

PLURAL = {'utility': 'utilities', 'balcony': 'balconies', 'study': 'studies', 'pantry': 'pantries', 'living': 'living rooms', 'living_dining': 'living / dining rooms',
          'dining': 'dining areas', 'dress': 'dressing rooms', 'store': 'stores', 'lift_lobby': 'lift lobbies', 'master_bedroom': 'master bedrooms'}
plural = lambda t: PLURAL.get(t, t.replace('_', ' ') + 's')

try:
    from shapely.geometry import Polygon as _SP
except Exception:  # shapely is optional
    _SP = None

# (min area sqm, min width m, why) -- NBC 2016 Part 3 cl. 8
CODE = {
    'habitable_main': (9.5, 2.4, 'NBC 8.2.1: the main habitable room is at least 9.5 m² and 2.4 m wide'),
    'habitable': (7.5, 2.1, 'NBC 8.2.1: every other habitable room is at least 7.5 m² and 2.1 m wide'),
    'kitchen': (5.0, 1.8, 'NBC 8.3.1: a kitchen with a separate dining area is at least 5.0 m² and 1.8 m wide'),
    'kitchen_dining': (7.5, 2.1, 'NBC 8.3.1: a kitchen used for dining too is at least 7.5 m² and 2.1 m wide'),
    'wc': (1.1, 0.9, 'NBC 8.4.1: a WC is at least 1.1 m² and 0.9 m wide'),
    'bath_wc': (2.8, 1.2, 'NBC 8.4.1: a combined bath + WC is at least 2.8 m² and 1.2 m wide'),
}
MAIN = ('living', 'living_dining', 'master_bedroom', 'bedroom', 'studio', 'student_room', 'hotel_room', 'ward_room')
CIRCULATION = {'foyer', 'passage', 'living', 'living_dining', 'dining', 'lift_lobby'}
WALL = 0.35  # rooms across one wall still share it: tolerance for shared edges (m)


def width(P):
    """Clear width of a room: exact with shapely (largest inward offset x 2), else the short side of its bounding box."""
    if _SP is not None:
        g = _SP(P).buffer(0)
        lo, hi = 0.0, PL.dims(P)[0] / 2 + 0.01
        for _ in range(18):
            m = (lo + hi) / 2
            if g.buffer(-m, join_style=2).is_empty:
                hi = m
            else:
                lo = m
        return round(2 * lo, 2)
    return PL.dims(P)[0]


def overlap(A, B):
    if _SP is not None:
        return _SP(A).buffer(0).intersection(_SP(B).buffer(0)).area
    a, b = PL.bbox(A), PL.bbox(B); x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    n = 0; st = 0.1; k = 0
    y = y0 + st / 2
    while y < y1:
        x = x0 + st / 2
        while x < x1:
            k += 1; n += PL.inside((x, y), A) and PL.inside((x, y), B); x += st
        y += st
    return n * st * st


LABEL = re.compile(r'(\d{1,2}(?:\.\d{1,3})?)\s*[xX×]\s*(\d{1,2}(?:\.\d{1,3})?)')


def labelled(name):
    """(area, short side) written in a room's own name ('KITCHEN 3.05 X 2.48'), or None."""
    m = LABEL.search(str(name or ''))
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if 0.6 <= a <= 15 and 0.6 <= b <= 15:
            return a * b, min(a, b)
    return None


def bhk(t):
    m = re.match(r'(\d+(?:\.5)?)\s*BHK', str(t or '').upper().replace(' ', ''))
    return float(m.group(1)) if m else None


def check(plan, utype=None, target_sqft=None):
    """[(level, what, message)]. A plate (kind 'plate') is checked unit by unit (rooms carry their `unit`), plus its efficiency."""
    if plan.get('kind') == 'plate' and plan.get('units'):
        out = []
        for u in plan['units']:
            sub = dict(kind='unit', rooms=[r for r in plan['rooms'] if r.get('unit') == u['id']], outline=u['poly'], facade=plan.get('facade'),
                       meta=dict(unit_type=u.get('type'), target_sqft=u.get('sqft'), carpet_basis=plan.get('meta', {}).get('carpet_basis')))
            out += [(l, f"{u['id']} {w}", m) for l, w, m in check(sub) if not (l == 'OK' and w == 'plan')]
        A = PL.area(plan['outline']) if plan.get('outline') else 0; C = sum(u.get('sqft', 0) for u in plan['units']) / PL.SQFT
        out.append(('INFO', 'plate', f"{len(plan['units'])} units, {C:.0f} m² carpet on a {A:.0f} m² plate: efficiency {C / max(A, 1e-6):.2f} (drawn plates 0.57-0.82)"))
        if not any(l == 'FAIL' for l, _, _ in out):
            out.append(('OK', 'plate', 'no code minimum broken in any unit'))
        elif plan.get('meta', {}).get('source'):
            out.append(('INFO', 'precedent', 'this is a drawn plate as read from the CAD: a FAIL in a unit you have not changed is usually a reading artefact (merged or split polygon); compare with its image'))
        return out
    R = plan.get('rooms', []); out = []
    add = lambda lvl, what, msg: out.append((lvl, what, msg))
    utype = utype or plan.get('meta', {}).get('unit_type') or _guess_type(plan)
    target_sqft = target_sqft or plan.get('meta', {}).get('target_sqft') or plan.get('meta', {}).get('scheduled_sqft')
    fac = plan.get('facade') or ([list(e) for e in PL.edges(plan['outline'])] if plan.get('outline') else [])
    try:
        sizes = PL.room_sizes()['apartment']
    except Exception:
        sizes = {}
    # geometry
    for i, a in enumerate(R):
        if len(a['poly']) < 3 or PL.area(a['poly']) < 0.3:
            add('FAIL', a['name'], 'degenerate room polygon')
        for b in R[i + 1:]:
            ov = overlap(a['poly'], b['poly'])
            if ov > 0.05:
                add('FAIL', f"{a['name']} / {b['name']}", f'rooms overlap by {ov:.2f} m²')
        if plan.get('outline') and not PL.inside(PL.centroid(a['poly']), plan['outline']):
            add('WARN', a['name'], 'room sits outside the outline')
    # sizes against the code minimums and the precedent bands
    hab = sorted([r for r in R if r.get('type') in PL.HABITABLE and r.get('type') not in ('kitchen', 'office')], key=lambda r: -PL.area(r['poly']))
    for r in R:
        t = r.get('type') or PL.room_type(r['name']); a = PL.area(r['poly']); w = width(r['poly'])
        lab = labelled(r['name'])
        if lab and (a < 0.85 * lab[0] or w < lab[1] - 0.3):  # the polygon reads smaller than the drawing's own size: trust the drawing
            add('INFO', r['name'], f'checked at its drawn size {lab[0]:.2f} m² (the polygon reads {a:.2f} m², {w:.2f} m wide)')
            a, w = lab
        rule, lvl = None, 'FAIL'
        if t in MAIN or t in ('dining', 'study', 'servant'):
            rule = CODE['habitable_main'] if hab and r is hab[0] else CODE['habitable']
            if t in ('dining',):
                rule = None  # a dining area open to the living room is judged with it
            if t in ('study', 'servant'):
                lvl = 'WARN'  # local codes treat a study / staff room variably; the drawn ones run 6.9-13 m²
        elif t == 'kitchen':
            rule = CODE['kitchen_dining'] if not any(x.get('type') in ('dining', 'living_dining', 'living') for x in R) else CODE['kitchen']
        elif t == 'toilet':
            if a < CODE['bath_wc'][0] - 0.05 and not re.search(r'\bw\.?c\b|powder', r['name'], re.I) and a >= CODE['wc'][0]:
                add('INFO', r['name'], f'{a:.2f} m²: fine as a separate bath (1.8 m², 1.2 m) or WC (1.1 m², 0.9 m), short of a combined bath + WC (2.8 m², 1.2 m)')
            rule = CODE['wc']
        if rule:
            amin, wmin, why = rule
            if a < amin - 0.05 or w < wmin - 0.03:
                add(lvl, r['name'], f'{a:.2f} m², {w:.2f} m wide: {why}')
        band = sizes.get(t)
        if band and band.get('n', 0) >= 8:
            if a < band['area_p10'] - 0.05:
                add('WARN', r['name'], f"{a:.2f} m² is below what 90% of the drawn {plural(t)} give ({band['area_p10']:.1f} m²; median {band['area_med']:.1f})")
            elif band.get('area_p90') and a > band['area_p90'] * 1.25:
                add('INFO', r['name'], f"{a:.2f} m² is well above the drawn {plural(t)} (p90 {band['area_p90']:.1f} m²)")
            if band.get('short_p10') and PL.dims(r['poly'])[0] < band['short_p10'] - 0.05:
                add('WARN', r['name'], f"short side {PL.dims(r['poly'])[0]:.2f} m is below the drawn {plural(t)}' (p10 {band['short_p10']:.2f} m)")
    # light and air: habitable rooms on the façade, or opening onto a balcony / utility that is
    if fac:
        on = {id(r): PL.shared_length(r['poly'], fac, tol=WALL) for r in R}
        for r in R:
            t = r.get('type')
            if t in PL.HABITABLE:
                if on[id(r)] >= 0.9:
                    continue
                via = [x for x in R if x.get('type') in ('balcony', 'utility') and on[id(x)] >= 0.9 and PL.shared_length(r['poly'], x['poly'], tol=WALL) >= 0.9]
                if via:
                    add('INFO', r['name'], f"lit and ventilated through the {via[0]['name']}")
                else:
                    add('FAIL' if t != 'kitchen' else 'WARN', r['name'], f"no façade ({on[id(r)]:.2f} m): a habitable room needs a window to the open air (NBC: openings ≥ 1/10 of the floor area)")
            elif t == 'toilet' and on[id(r)] < 0.3:
                add('INFO', r['name'], 'internal toilet: vent it to a duct (normal in the Mumbai / Chennai drawings)')
    # adjacency
    for r in R:
        t = r.get('type')
        if t == 'kitchen' and not any(x is not r and x.get('type') in ('dining', 'living_dining', 'living', 'foyer', 'passage', 'utility') and PL.shared_length(r['poly'], x['poly'], tol=WALL) >= 0.6 for x in R):
            add('WARN', r['name'], 'the kitchen touches no dining / living / passage / utility')
        if t in ('bedroom', 'master_bedroom') and not any(x is not r and x.get('type') in CIRCULATION and PL.shared_length(r['poly'], x['poly'], tol=WALL) >= 0.8 for x in R):
            add('WARN', r['name'], 'the bedroom touches no living room, passage or foyer: it would be reached through another room')
    # composition and size against the unit type
    n_bed = sum(1 for r in R if r.get('type') in ('bedroom', 'master_bedroom')); n_wc = sum(1 for r in R if r.get('type') == 'toilet')
    k = bhk(utype)
    tot_a = sum(PL.area(r['poly']) for r in R) or 1
    named = sum(PL.area(r['poly']) for r in R if r.get('type') not in ('room', 'shaft', 'passage') and not str(r.get('name', '')).startswith('(')) / tot_a
    if k is not None and named < 0.6:
        add('INFO', utype, f'only {named:.0%} of the room area is named: room composition not checked (name the rooms to check it)')
        k = None
    if k is not None:
        if n_bed < math.floor(k):
            add('FAIL', utype, f'{n_bed} bedroom(s) for a {utype}')
        prof = PL.unit_profiles().get(utype.upper().replace(' ', ''), {}) if os.path.exists(os.path.join(PL.DATA, 'unit_profiles.json')) else {}
        if prof:
            if n_wc < prof.get('toilets_med', 0) - 0.5:
                add('WARN', utype, f"{n_wc} toilet(s); the drawn {utype}s have {prof['toilets_min']}-{prof['toilets_max']} (median {prof['toilets_med']})")
            if not any(r.get('type') in ('living', 'living_dining', 'dining') for r in R):
                add('FAIL', utype, 'no living room')
            if not any(r.get('type') == 'kitchen' for r in R):
                add('WARN', utype, 'no kitchen room: an open kitchen must then sit in the living / dining (the drawn compact 1BHKs do this)')
    rooms = PL.carpet(plan, [t for t in PL.ROOM_TYPES if t != 'balcony'])
    msg = f'rooms {rooms:.1f} m² = {rooms * PL.SQFT:.0f} sqft (inside faces, less balconies)'
    basis = plan.get('meta', {}).get('carpet_basis') or ('outline' if plan.get('outline') else 'rooms')
    if basis == 'outline' and not plan.get('outline'):
        basis = 'rooms'
    carp = PL.area(plan['outline']) if basis == 'outline' else rooms  # carpet the way this plan's drawing states it
    if plan.get('outline'):
        msg += f"; inside the external walls {PL.area(plan['outline']):.1f} m² = {PL.area(plan['outline']) * PL.SQFT:.0f} sqft"
    msg += f"; carpet measured on the {'outline (RERA carpet)' if basis == 'outline' else 'rooms (net)'}"
    if target_sqft:
        d = carp * PL.SQFT / target_sqft - 1
        msg += f'; target {target_sqft:.0f} sqft ({d:+.0%})'
        if abs(d) > 0.05:
            add('WARN', 'carpet', f'carpet is {d:+.0%} off the target {target_sqft:.0f} sqft')
    add('INFO', 'carpet', msg)
    if plan.get('meta', {}).get('unit_id') and any(l == 'FAIL' for l, _, _ in out):
        add('INFO', 'precedent', 'this is a drawn unit as read from the CAD: a FAIL on a room you have not changed is usually a reading artefact (merged or split polygon); compare with its image')
    if not any(l == 'FAIL' for l, _, _ in out):
        add('OK', 'plan', f'{len(R)} rooms, {n_bed} bedrooms, {n_wc} toilets: no code minimum broken')
    return out


def _guess_type(plan):
    n = sum(1 for r in plan.get('rooms', []) if r.get('type') in ('bedroom', 'master_bedroom'))
    return f'{n}BHK' if n else None


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    plan = PL.load(a[0])
    ut = a[a.index('--type') + 1] if '--type' in a else None
    tg = float(a[a.index('--target-sqft') + 1]) if '--target-sqft' in a else None
    res = check(plan, ut, tg)
    if '--json' in a:
        print(json.dumps([dict(level=l, what=w, msg=m) for l, w, m in res], indent=1, ensure_ascii=False))
    else:
        order = {'FAIL': 0, 'WARN': 1, 'OK': 2, 'INFO': 3}
        for l, w, m in sorted(res, key=lambda r: order[r[0]]):
            print(f'{l:4s}  {w[:26]:26s} {m}')
