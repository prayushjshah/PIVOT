"""Render fit_cli.js results to PNG: masterplans of the top options (towers drawn with their real linework) and the
basement of the first option.

    python -P tools/render_result.py <result.json> <out_prefix> [--n 3]
"""
import json, math, os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.patches import Polygon as MPoly

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEETS = os.path.join(APP, 'data', 'sheets')
SKIP = {'furniture', 'hatch', 'text', 'terrain', 'grid', 'other', 'area'}
_cache = {}
_lib = open(os.path.join(APP, 'data', 'library.js'), encoding='utf-8').read(); LIB = {d['id']: d for d in json.loads(_lib[_lib.index('=') + 1:].strip().rstrip(';'))['designs']}
UCOL = {'STUDIO': '#4cc9f0', '1BHK': '#43aa8b', '2BHK': '#90be6d', '2.5BHK': '#f9c74f', '3BHK': '#f8961e', '3.5BHK': '#f3722c', '4BHK': '#e63946'}


def point_in(p, P):
    c = False; j = len(P) - 1
    for i in range(len(P)):
        if (P[i][1] > p[1]) != (P[j][1] > p[1]) and p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]:
            c = not c
        j = i
    return c


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; L = dx * dx + dy * dy; t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L if L else 0; t = max(0, min(1, t))
    return math.dist(p, (a[0] + t * dx, a[1] + t * dy))


def warper(d, sc):
    """Same as PivotFit's warper: unit slots stretch along their façade normal; points in / near a slot, or just beyond its outer
    face within its width, move with it (plate-local coordinates)."""
    sl = d.get('slots') or []
    if not sc or not any(abs(sc[i] - 1) > 1e-3 for i in range(len(sl))):
        return None
    ext = []
    for x in sl:
        g = x['g']; n = (-g[1], g[0]); dd = [q[0] * g[0] + q[1] * g[1] for q in x['poly']]; ll = [q[0] * n[0] + q[1] * n[1] for q in x['poly']]
        ext.append((n, max(dd), min(ll), max(ll)))

    def W(p, only=None):  # only = a slot index: move the point with that slot alone (its own outline)
        disp = {}
        own = next((i for i, x in enumerate(sl) if point_in(p, x['poly'])), -1)  # inside one unit: moves with that unit only
        side = 0.75 if own < 0 else 0.45
        for i, x in enumerate(sl):
            if abs(sc[i] - 1) <= 1e-3 or (own >= 0 and own != i) or (only is not None and i != only):
                continue
            g = x['g']; n, a1, b0, b1 = ext[i]; dp = p[0] * g[0] + p[1] * g[1]; lp = p[0] * n[0] + p[1] * n[1]
            beyond = a1 - 0.6 <= dp <= a1 + 4.5 and b0 - side <= lp <= b1 + side
            beside = own < 0 and x['a'] <= dp <= a1 + 0.6 and (b0 - side <= lp < b0 or b1 < lp <= b1 + side)
            P = x['poly']
            if not beyond and not beside and own != i and min(seg_dist(p, P[k], P[(k + 1) % len(P)]) for k in range(len(P))) > 0.35:
                continue
            m = (sc[i] - 1) * max(0.0, dp - x['a']); key = (g[0], g[1])
            if key not in disp or abs(m) > abs(disp[key]):
                disp[key] = m
        X, Y = p
        for (gx, gy), m in disp.items():
            X += gx * m; Y += gy * m
        return (X, Y)
    return W


def sheet_lines(sid):
    if sid in _cache:
        return _cache[sid]
    s = open(os.path.join(SHEETS, sid + '.js'), encoding='utf-8').read(); s = json.loads(s[len('PIVOT_SHEET('):-3])
    D = s['data']; i = 0; out = []
    while i < len(D):
        ci, li, fl, n = D[i:i + 4]; x, y = D[i + 4], D[i + 5]; i += 6; pts = [(x / 100, y / 100)]
        for _ in range(n - 1):
            x += D[i]; y += D[i + 1]; i += 2; pts.append((x / 100, y / 100))
        c = s['classes'][ci]
        if c in SKIP:
            continue
        if fl & 1:
            pts.append(pts[0])
        out.append((c, pts))
    _cache[sid] = out
    return out


def place(t, q):  # plate-local -> site
    cx, cy = t['at']; a = t['ang']; ca, sa = math.cos(a), math.sin(a)
    return (cx + q[0] * ca - q[1] * sa, cy + q[0] * sa + q[1] * ca)


def frame(g, poly):
    n = (-g[1], g[0]); u = [q[0] * g[0] + q[1] * g[1] for q in poly]; v = [q[0] * n[0] + q[1] * n[1] for q in poly]
    return n, min(u), max(u), min(v), max(v)


def strip_of(g, poly):  # the façade strip beyond a unit's outer face (windows, railings, balcony edge)
    n, a0, a1, b0, b1 = frame(g, poly)
    return [(a * g[0] + b * n[0], a * g[1] + b * n[1]) for a, b in ((a1 - 0.05, b0 - 0.3), (a1 + 1.0, b0 - 0.3), (a1 + 1.0, b1 + 0.3), (a1 - 0.05, b1 + 0.3))]


def swap_skip(d, swaps):
    """Same as PivotFit.swapSkip: a plate-local point belongs to a swapped unit if it is inside it (with its walls), on its facade
    beyond it within its width, or within 1.2 m of it, nearer to it than to any other unit and not in the lobby."""
    if not swaps or not d:
        return None
    S = d['slots']; sw = {w['slot'] for w in swaps}; pub = d.get('public') or []
    F = [frame(x['g'], x['poly']) for x in S]
    def dist(p, P):
        return 0.0 if point_in(p, P) else min(seg_dist(p, P[k], P[(k + 1) % len(P)]) for k in range(len(P)))
    def f(p):
        own, bd = -1, 1e9
        for i, x in enumerate(S):
            g = x['g']; n, a0, a1, b0, b1 = F[i]; dp = p[0] * g[0] + p[1] * g[1]; lp = p[0] * n[0] + p[1] * n[1]
            if dp < a0 - 1.3 or dp > a1 + 4.6 or lp < b0 - 1.3 or lp > b1 + 1.3:
                continue
            dd = dist(p, x['poly'])
            if dd > 0 and x.get('clip') and point_in(p, x['clip']):
                dd = min(dd, 0.01)
            if dd > 0 and dp >= a1 - 0.6 and b0 - 0.75 <= lp <= b1 + 0.75:
                dd = min(dd, 0.02)
            if dd < bd:
                bd, own = dd, i
        if own < 0 or bd > 1.2 or own not in sw:
            return False
        return bd < 0.05 or not any(point_in(p, r) for r in pub)
    return f


def tower_segments(t):
    """The plate's own linework (units adapted), less whatever lies under a swapped slot, plus every swapped-in donor unit's
    own linework placed into its slot: the same as the app's drawPlate."""
    ox, oy = t['origin']; x0, y0, x1, y1 = t['clip']; d = LIB.get(t['design']); W = warper(d, t.get('sc')) if d else None
    skip = swap_skip(d, t.get('swaps') or [])
    segs = []
    for c, pts in sheet_lines(t['sheet']):
        if any(p[0] < x0 or p[0] > x1 or p[1] < y0 or p[1] > y1 for p in pts):
            continue
        raw = [(p[0] - ox, p[1] - oy) for p in pts]; loc = [W(q) if W else q for q in raw]
        if not skip:
            segs.append([place(t, q) for q in loc]); continue
        run = []
        for k in range(len(raw) - 1):  # drop the segments under a swapped-in unit
            if skip(((raw[k][0] + raw[k + 1][0]) / 2, (raw[k][1] + raw[k + 1][1]) / 2)):
                if len(run) > 1:
                    segs.append(run)
                run = []; continue
            if not run:
                run.append(place(t, loc[k]))
            run.append(place(t, loc[k + 1]))
        if len(run) > 1:
            segs.append(run)
    for w in t.get('swaps') or []:
        x = LIB[w['donor']]['slots'][w['donorSlot']]; clip = x.get('clip') or x['poly']; st = strip_of(x['g'], x['poly']); dox, doy = w['origin']
        for c, pts in sheet_lines(w['sheet']):
            q0 = (pts[0][0] - dox, pts[0][1] - doy)
            if not (point_in(q0, clip) or point_in(q0, st)):
                continue
            for part in w['parts']:
                M, tt = part['M'], part['t']
                segs.append([place(t, (M[0] * (p[0] - dox) + M[2] * (p[1] - doy) + tt[0], M[1] * (p[0] - dox) + M[3] * (p[1] - doy) + tt[1])) for p in pts])
    return segs


def tower_units(t):  # (type, polygon on site) for each unit slot, adapted
    d = LIB.get(t['design'])
    if not d:
        return []
    W = warper(d, t.get('sc'))
    return [(x['type'], [place(t, W(q, j) if W else q) for q in x['poly']]) for j, x in enumerate(d.get('slots') or []) if x['ok']]


def closest(A, B):
    best = (1e18, None, None)
    def proj(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]; L = dx * dx + dy * dy; t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L if L else 0; t = max(0, min(1, t)); return (a[0] + t * dx, a[1] + t * dy)
    for P, Q in ((A, B), (B, A)):
        for p in P:
            for j in range(len(Q)):
                q = proj(p, Q[j], Q[(j + 1) % len(Q)]); d = math.dist(p, q)
                if d < best[0]:
                    best = (d, p, q)
    return best


def edge_offset(P, i, m):  # P is CCW: left normal points inside
    a, b = P[i], P[(i + 1) % len(P)]; L = math.dist(a, b) or 1; nx, ny = -(b[1] - a[1]) / L, (b[0] - a[0]) / L
    return [(a[0] + nx * m, a[1] + ny * m), (b[0] + nx * m, b[1] + ny * m)], (nx, ny)


def setup(ax, site, title):
    xs = [p[0] for p in site]; ys = [p[1] for p in site]; m = 0.08 * max(max(xs) - min(xs), max(ys) - min(ys))
    ax.set_xlim(min(xs) - m, max(xs) + m); ax.set_ylim(min(ys) - m, max(ys) + m); ax.set_aspect('equal'); ax.axis('off')
    ax.set_title(title, fontsize=10, loc='left')


def masterplan(ax, R, o):
    site = R['site']
    ax.add_patch(MPoly(site, closed=True, fc='#fbfaf7', ec='#d23b3b', lw=1.8, zorder=1))
    for r in o['envelope']:
        ax.add_patch(MPoly(r, closed=True, fc='#1f6feb', alpha=0.07, ec='#1f6feb', lw=0.8, ls='--', zorder=2))
    for s in o['spaces']:
        ax.add_patch(MPoly(s['poly'], closed=True, fc='#4f9a59', alpha=0.28, ec='#4f9a59', lw=1, zorder=2))
        cx = sum(p[0] for p in s['poly']) / len(s['poly']); cy = sum(p[1] for p in s['poly']) / len(s['poly'])
        ax.text(cx, cy, f"{s['kind']}\n{s['area']:,.0f} sqm", ha='center', va='center', fontsize=7, color='#2f6b38', zorder=6)
    for r in o['parking']['basement']:
        ax.add_patch(MPoly(r, closed=True, fill=False, ec='#7b5ea7', lw=0.8, ls=':', zorder=2))
    if o['parking']['ramp']:
        ax.add_patch(MPoly(o['parking']['ramp'], closed=True, fc='#8d99ae', alpha=0.5, ec='none', zorder=3))
    for i, m in enumerate(o['margins']):
        e = R['edges'][i]
        a, b = site[i], site[(i + 1) % len(site)]
        ax.plot([a[0], b[0]], [a[1], b[1]], color='#e07b00' if e['type'] == 'road' else '#d23b3b', lw=3 if e['type'] == 'road' else 1.8, zorder=4, solid_capstyle='round')
        (p, q), (nx, ny) = edge_offset(site, i, m)
        mx, my = (a[0] + b[0]) / 2 + nx * m * 0.5, (a[1] + b[1]) / 2 + ny * m * 0.5
        ax.text(mx, my, f"{i + 1}: {m:g} m", fontsize=6.5, color='#b35f00', ha='center', va='center', zorder=6, bbox=dict(fc='white', ec='none', alpha=0.8, pad=0.6))
    for k, t in enumerate(o['placed']):
        ax.add_patch(MPoly(t['ring'], closed=True, fc='white', ec='none', zorder=4))
        for u in t.get('unitsDrawn') or [dict(type=ty, ring=U, kind='slot') for ty, U in tower_units(t)]:
            ax.add_patch(MPoly(u['ring'], closed=True, fc=UCOL.get(u['type'].upper().replace(' ', ''), '#adb5bd'), alpha=0.35, ec='#c1121f' if u['kind'] == 'swap' else 'none', lw=0.6, zorder=4.5))
        ax.add_collection(LineCollection(tower_segments(t), colors='#252a31', linewidths=0.25, zorder=5))
        ax.add_patch(MPoly(t['ring'], closed=True, fill=False, ec='#1f6feb', lw=0.9, zorder=6))
        ax.text(t['at'][0], t['at'][1], f"T{k + 1}", fontsize=7.5, weight='bold', ha='center', va='center', zorder=7, bbox=dict(fc='white', ec='#1f6feb', alpha=0.9, pad=0.8, lw=0.5))
    for i, j, d in o['gaps']:
        if d > o['spacing'] * 2.2:
            continue
        dd, p, q = closest(o['placed'][i]['ring'], o['placed'][j]['ring'])
        col = '#cf3434' if dd + 1e-6 < o['spacing'] else '#17864f'
        ax.plot([p[0], q[0]], [p[1], q[1]], color=col, lw=1, zorder=7)
        ax.text((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, f"{dd:.1f}", fontsize=6.5, color=col, ha='center', va='center', zorder=8, bbox=dict(fc='white', ec='none', alpha=0.85, pad=0.4))
    xs = [p[0] for p in site]; ys = [p[1] for p in site]
    x0, y0 = min(xs), min(ys) - 0.05 * (max(ys) - min(ys))
    ax.plot([x0, x0 + 20], [y0, y0], color='k', lw=2); ax.text(x0 + 22, y0, '20 m', fontsize=7, va='center')


def basement(ax, R, o):
    site = R['site']; pk = o['parking']
    ax.add_patch(MPoly(site, closed=True, fc='#fbfaf7', ec='#d23b3b', lw=1.5, zorder=1))
    for r in pk['basement']:
        ax.add_patch(MPoly(r, closed=True, fc='#7b5ea7', alpha=0.07, ec='#7b5ea7', lw=1.2, zorder=2))
    for a in pk['aislesB']:
        ax.add_patch(MPoly(a, closed=True, fc='#8d99ae', alpha=0.18, ec='none', zorder=2))
    ax.add_collection(LineCollection([s + [s[0]] for s in pk['stallsB']], colors='#6c7b91', linewidths=0.45, zorder=3))
    for c in pk['cores']:
        ax.add_patch(MPoly(c, closed=True, fc='#b0418f', alpha=0.25, ec='#b0418f', lw=1, zorder=4))
    for t in o['placed']:  # the drawn core linework (lifts, stairs, walls) inside each core box, exactly as on the tower plan
        d = LIB.get(t['design']); ox, oy = t['origin']
        for cr in (d or {}).get('cores', []):
            b = cr['box']; segs = []
            for c, pts in sheet_lines(t['sheet']):
                loc = [(p[0] - ox, p[1] - oy) for p in pts]
                if c in ('wall', 'lift', 'stair', 'core') and all(b[0] - 0.3 <= q[0] <= b[2] + 0.3 and b[1] - 0.3 <= q[1] <= b[3] + 0.3 for q in loc):
                    segs.append([place(t, q) for q in loc])
            ax.add_collection(LineCollection(segs, colors='#6a1b52', linewidths=0.4, zorder=5))
    if pk['ramp']:
        ax.add_patch(MPoly(pk['ramp'], closed=True, fc='#8d99ae', alpha=0.7, ec='#555', lw=0.6, zorder=4))


def compare(out, runs):
    """runs: list of (label, result.json). Draws option #1 of each run side by side."""
    Rs = [(lab, json.load(open(p, encoding='utf-8'))) for lab, p in runs]
    fig, axs = plt.subplots(1, len(Rs), figsize=(6.2 * len(Rs), 6.8))
    for ax, (lab, R) in zip(axs, Rs):
        o = R['options'][0]; pc = next(c for c in o['parking']['configs'] if c['label'] == o['parking']['chosen'])
        masterplan(ax, R, o)
        gap = f"spacing rule {o['spacing']:g} m (closest {o['minGap']})" if o['towers'] > 1 else 'single tower'
        fails = [c['label'] for c in o['checks'] if c['sev'] == 'bad']
        setup(ax, R['site'], f"{lab}\n#1 {o['label']}\n{o['towers']} x {o['floors']} fl = {o['height']} m | FSI {o['util'] * 100:.0f}% of {R['target']:,.0f} sqm | {o['units']} units\nmargins {min(o['margins']):g}-{max(o['margins']):g} m | {gap}\n{pc['label']}, {pc['basements']}B: {pc['provided']}/{o['carsRequired']} cars | {'fails: ' + ', '.join(fails) if fails else 'all checks pass'}")
    fig.tight_layout(rect=(0, 0, 1, 0.96)); fig.savefig(out, dpi=130); plt.close(fig)
    print('wrote', out)


def main():
    if sys.argv[1] == '--compare':
        out = sys.argv[2]; rest = sys.argv[3:]
        return compare(out, [(rest[i], rest[i + 1]) for i in range(0, len(rest), 2)])
    res, prefix = sys.argv[1], sys.argv[2]
    n = int(sys.argv[sys.argv.index('--n') + 1]) if '--n' in sys.argv else 3
    R = json.load(open(res, encoding='utf-8'))
    opts = R['options'][:n]
    fig, axs = plt.subplots(1, len(opts), figsize=(6.2 * len(opts), 6.6))
    axs = axs if len(opts) > 1 else [axs]
    for ax, o in zip(axs, opts):
        masterplan(ax, R, o)
        setup(ax, R['site'], f"#{o['rank']}  {o['label']}\n{o['towers']} towers x {o['floors']} floors = {o['height']} m  |  FSI {o['util'] * 100:.0f}%  |  {o['units']} units  |  mix {o['mix'] * 100:.0f}%\n" + ' / '.join(f"{u['type']} {u['share'] * 100:.0f}% @ {u['sqft']} sqft" for u in o.get('unitMix', [])))
    fig.tight_layout(); fig.savefig(prefix + '_masterplans.png', dpi=140); plt.close(fig)
    o = opts[0]; pk = o['parking']
    fig, ax = plt.subplots(figsize=(7.5, 7.0))
    basement(ax, R, o)
    lv = ', '.join(f"{l[0]} {l[2]}" for l in pk['levels'])
    setup(ax, R['site'], f"#1 parking: {pk['chosen']}  |  {lv} cars (need {o['carsRequired']})\nbasement {pk['basementArea']:,.0f} sqm per level  |  stalls {R.get('stall', {}).get('w', 2.5):g} x {R.get('stall', {}).get('d', 5.0):g} m, 6 m aisles, 7.5 m bays, ramp, drawn tower cores")
    fig.tight_layout(); fig.savefig(prefix + '_basement.png', dpi=140); plt.close(fig)
    print('wrote', prefix + '_masterplans.png', 'and', prefix + '_basement.png')


if __name__ == '__main__':
    main()
