"""Draw a PIVOT plan (unit or plate) as PNG (matplotlib) or SVG (no dependencies).

    python render.py plan.json out.png [--no-lines] [--no-labels] [--title "..."]
    python render.py plan.json out.svg

Rooms are filled by type and labelled with name, area (sqm / sqft) and size; the façade is drawn blue; the drawn linework
(walls, doors, windows, furniture) is drawn over the fills when the plan has it.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pivotlib as PL

FILL = {'bedroom': '#cfe3f7', 'master_bedroom': '#b9d5f3', 'living': '#fbe3bf', 'living_dining': '#fbe3bf', 'dining': '#fde9c9', 'kitchen': '#f7cfcf',
        'toilet': '#d4ece6', 'utility': '#e3ecd4', 'balcony': '#e6f2d9', 'foyer': '#f1e7f7', 'passage': '#efefef', 'study': '#dcd7f5', 'pooja': '#f9f0c8',
        'store': '#e8e2da', 'dress': '#e2e9f2', 'servant': '#ead8cc', 'pantry': '#f3d9d9', 'studio': '#cfe3f7', 'student_room': '#cfe3f7',
        'ward_room': '#e2d4f3', 'hotel_room': '#cdeae6', 'office': '#d6dde8', 'shop': '#f3e0c9', 'lift_lobby': '#e9e9e9', 'lift': '#d8d8d8',
        'staircase': '#dedede', 'refuge': '#e4f0e4', 'shaft': '#dddddd', 'room': '#f2f2f2'}
UNIT = {'STUDIO': '#4cc9f0', '1RK': '#4cc9f0', '1BHK': '#43aa8b', '2BHK': '#90be6d', '2.5BHK': '#f9c74f', '3BHK': '#f8961e', '3.5BHK': '#f3722c',
        '4BHK': '#e63946', 'OFFICE': '#577590', 'STUDENTROOM': '#4895ef', 'WARDROOM': '#9d4edd', 'TWINWARDROOM': '#c77dff', 'HOTELROOM': '#2a9d8f', 'HOTELSUITE': '#e76f51'}
LINE = {'wall': ('#1d1d1d', 1.1), 'window': ('#2a8fbd', 0.7), 'door': ('#3a7d44', 0.5), 'stair': ('#8a3b3b', 0.5), 'lift': ('#6d4f9c', 0.6),
        'core': ('#a05195', 0.6), 'furniture': ('#b9b9b9', 0.35), 'area': ('#e0a060', 0.4), 'grid': ('#dddddd', 0.3), 'other': ('#9a9a9a', 0.35), 'boundary': ('#1f77b4', 0.8)}


def _label(r):
    a = PL.area(r['poly']); w, d = PL.dims(r['poly'])
    return f"{r['name']}\n{a:.1f} m² · {a * PL.SQFT:.0f} sf\n{w:.2f} × {d:.2f}"


def render_png(plan, out, lines=True, labels=True, title=None, dpi=140):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    from matplotlib.patches import Polygon as MP, Rectangle
    pts = (plan.get('outline') or []) + [p for r in plan.get('rooms', []) for p in r['poly']]
    b = PL.bbox(pts); W, H = b[2] - b[0], b[3] - b[1]; pad = 0.06 * max(W, H) + 0.5
    s = min(14, max(6, 0.45 * max(W, H)))
    fig, ax = plt.subplots(figsize=(s, s * (H + 2 * pad) / (W + 2 * pad) + 0.6))
    for u in plan.get('units', []):
        c = UNIT.get(str(u.get('type', '')).upper().replace(' ', ''), '#bbbbbb')
        ax.add_patch(MP(u['poly'], closed=True, facecolor=c, alpha=0.18, edgecolor=c, lw=1.6))
    for r in plan.get('rooms', []):
        ax.add_patch(MP(r['poly'], closed=True, facecolor=FILL.get(r.get('type'), '#f2f2f2'), edgecolor='#7a7a7a', lw=0.5, alpha=0.95))
    for c in plan.get('cores', []):
        x0, y0, x1, y1 = c['box']; ax.add_patch(Rectangle((x0, y0), x1 - x0, y1 - y0, facecolor='none', edgecolor='#a05195', lw=1.2, hatch='///', alpha=0.6))
    if lines and plan.get('lines'):
        by = {}
        for l in plan['lines']:
            p = l['p'] + ([l['p'][0]] if l.get('cl') else [])
            by.setdefault(l.get('c', 'other'), []).append(p)
        for c in ('furniture', 'grid', 'other', 'area', 'door', 'stair', 'lift', 'core', 'window', 'wall', 'boundary'):
            if c in by:
                col, w = LINE.get(c, ('#999', 0.4)); ax.add_collection(LineCollection(by[c], colors=col, linewidths=w))
    if plan.get('outline'):
        o = plan['outline'] + [plan['outline'][0]]; ax.plot([p[0] for p in o], [p[1] for p in o], color='#222', lw=1.6)
    for seg in plan.get('facade', []):
        ax.plot([seg[0][0], seg[1][0]], [seg[0][1], seg[1][1]], color='#1f6fd1', lw=2.6, alpha=0.55, solid_capstyle='butt')
    if labels:
        fs = max(4.5, min(8.5, 0.9 * s))
        for r in plan.get('rooms', []):
            if PL.area(r['poly']) < 1.2:
                continue
            c = PL.centroid(r['poly']); ax.text(c[0], c[1], _label(r), ha='center', va='center', fontsize=fs * (0.8 if PL.area(r['poly']) < 4 else 1), color='#222', linespacing=1.05)
        for u in plan.get('units', []):
            c = PL.centroid(u['poly']); ax.text(c[0], c[1] + 0.9, f"{u.get('id', '')} {u.get('type', '')} {u.get('sqft', '')} sf", ha='center', fontsize=fs + 1, weight='bold', color='#333')
    x = b[0]; y = b[1] - pad * 0.55; L = 5 if max(W, H) > 12 else 2  # scale bar
    ax.plot([x, x + L], [y, y], color='#222', lw=2); ax.text(x + L / 2, y - pad * 0.2, f'{L} m', ha='center', va='top', fontsize=8)
    ax.set_xlim(b[0] - pad, b[2] + pad); ax.set_ylim(b[1] - pad, b[3] + pad); ax.set_aspect('equal'); ax.axis('off')
    tt = title or plan.get('name', '')
    rooms = PL.carpet(plan, [t for t in PL.ROOM_TYPES if t != 'balcony'])
    ax.set_title(f"{tt}\nrooms {rooms:.1f} m² ({rooms * PL.SQFT:.0f} sf, less balconies)" + (f" · outline {PL.area(plan['outline']):.1f} m²" if plan.get('outline') else ''), fontsize=10, loc='left')
    fig.tight_layout(); fig.savefig(out, dpi=dpi); plt.close(fig)
    return out


def render_svg(plan, out, lines=True, labels=True, title=None, px_per_m=40):
    pts = (plan.get('outline') or []) + [p for r in plan.get('rooms', []) for p in r['poly']]
    b = PL.bbox(pts); pad = 1.5; W = (b[2] - b[0] + 2 * pad) * px_per_m; H = (b[3] - b[1] + 2 * pad) * px_per_m + 40
    X = lambda x: (x - b[0] + pad) * px_per_m; Y = lambda y: (b[3] - y + pad) * px_per_m + 40
    path = lambda P, cl=True: ' '.join(f'{X(p[0]):.1f},{Y(p[1]):.1f}' for p in P + ([P[0]] if cl else []))
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W:.0f}" height="{H:.0f}" viewBox="0 0 {W:.0f} {H:.0f}" font-family="Arial, sans-serif">',
         f'<rect width="100%" height="100%" fill="white"/><text x="10" y="24" font-size="15">{_esc(title or plan.get("name", ""))}</text>']
    for u in plan.get('units', []):
        c = UNIT.get(str(u.get('type', '')).upper().replace(' ', ''), '#bbbbbb'); o.append(f'<polygon points="{path(u["poly"], False)}" fill="{c}" fill-opacity="0.18" stroke="{c}" stroke-width="2"/>')
    for r in plan.get('rooms', []):
        o.append(f'<polygon points="{path(r["poly"], False)}" fill="{FILL.get(r.get("type"), "#f2f2f2")}" stroke="#7a7a7a" stroke-width="0.6"/>')
    if lines:
        for l in plan.get('lines', []):
            col, w = LINE.get(l.get('c', 'other'), ('#999', 0.4)); o.append(f'<polyline points="{path(l["p"], l.get("cl", False))}" fill="none" stroke="{col}" stroke-width="{w * 1.3:.2f}"/>')
    if plan.get('outline'):
        o.append(f'<polygon points="{path(plan["outline"], False)}" fill="none" stroke="#222" stroke-width="2"/>')
    for seg in plan.get('facade', []):
        o.append(f'<polyline points="{path(seg, False)}" fill="none" stroke="#1f6fd1" stroke-opacity="0.55" stroke-width="4"/>')
    if labels:
        for r in plan.get('rooms', []):
            if PL.area(r['poly']) < 1.2:
                continue
            c = PL.centroid(r['poly'])
            for i, line in enumerate(_label(r).split('\n')):
                o.append(f'<text x="{X(c[0]):.1f}" y="{Y(c[1]) + (i - 1) * 12:.1f}" font-size="10" text-anchor="middle">{_esc(line)}</text>')
    o.append('</svg>')
    open(out, 'w', encoding='utf-8').write('\n'.join(o))
    return out


def _esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def render(plan, out, **kw):
    if out.lower().endswith('.svg'):
        return render_svg(plan, out, **kw)
    try:
        return render_png(plan, out, **kw)
    except ImportError:
        out = os.path.splitext(out)[0] + '.svg'; print('matplotlib not installed: writing', out)
        return render_svg(plan, out, **kw)


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) < 2:
        sys.exit(__doc__)
    kw = dict(lines='--no-lines' not in a, labels='--no-labels' not in a)
    if '--title' in a:
        kw['title'] = a[a.index('--title') + 1]
    print('wrote', render(PL.load(a[0]), a[1], **kw))
