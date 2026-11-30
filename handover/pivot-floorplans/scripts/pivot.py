"""PIVOT floor-plan command line. Run from anywhere: python scripts/pivot.py <command> ...

  plates                                     list the drawn floor plates
  find [--type 2BHK] [--sqft 800] [--typology slab] [--program Hotel] [-n 8]
                                             closest drawn units (id, sqft, frontage x depth, rooms)
  show <unit-id | plate-id>                  room table of a drawn unit ('lk-twin:U5') or plate ('lk-twin')
  extract <unit-id | plate-id> out.json [--no-lines]
                                             a plan JSON to edit (see references/plan-format.md)
  render plan.json out.png|out.svg [--no-lines]
  check plan.json [--type 2BHK] [--target-sqft 775]
  dxf plan.json out.dxf
  stretch plan.json out.json --axis x|y (--at M --by M | --to-sqft S)
  mirror plan.json out.json --axis x|y [--at M]
  sizes [room-type] [--villa]                room sizes the drawings use (p10 / median / p90)
  fit brief.json result.json [--top 4] [--dxf out.dxf]
                                             fit the drawn plates to a site with the PIVOT engine (needs node)
  site-render result.json out.png [--option 1]
"""
import json, os, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pivotlib as PL


def opt(a, k, d=None, cast=str):
    return cast(a[a.index(k) + 1]) if k in a else d


def is_plate(x):
    return ':' not in x


def main(a):
    if not a or a[0] in ('-h', '--help', 'help'):
        print(__doc__); return
    cmd, a = a[0], a[1:]
    if cmd == 'plates':
        for p in PL.plates():
            print(f"{p['id']:11s} {p['typology']:24s} {p['length_m']:5.1f} x {p['width_m']:4.1f} m {p['area_sqm']:6.0f} m2  {p['units_per_floor']:2d} units  eff {p['efficiency']:.2f}  "
                  f"{p['lifts']}L/{p['stairs']}S  " + ' + '.join(f"{u['n']}x{u['type']} {u['sqft']}" for u in p['schedule']))
    elif cmd == 'find':
        U = PL.find_units(type=opt(a, '--type'), sqft=opt(a, '--sqft', None, float), typology=opt(a, '--typology'), program=opt(a, '--program'), n=10 ** 6)
        seen = set(); n = opt(a, '-n', 8, int)
        for u in U:
            k = (u['plate'], u['type'], u['sqft'])
            if k in seen or len(seen) >= n:
                continue
            seen.add(k)
            rooms = ', '.join(f"{r['name'][:16]} {r['area']:.1f}" for r in u['rooms'] if not r['name'].startswith('('))
            print(f"{u['id']:14s} {u['type']:12s} {u['sqft']:5d} sqft  carpet {u['carpet_sqm']:6.1f} m2  {u['frontage_m']:4.1f} x {u['depth_m']:4.1f} m  {u['typology']:22s} {rooms[:110]}")
    elif cmd == 'show':
        PL.print_summary(PL.plate_plan(a[0], False) if is_plate(a[0]) else PL.unit_plan(a[0], False))
    elif cmd == 'extract':
        plan = PL.plate_plan(a[0], '--no-lines' not in a) if is_plate(a[0]) else PL.unit_plan(a[0], '--no-lines' not in a)
        print('wrote', PL.save(plan, a[1]))
    elif cmd == 'render':
        import render as RD
        print('wrote', RD.render(PL.load(a[0]), a[1], lines='--no-lines' not in a))
    elif cmd == 'check':
        import check as CK
        order = {'FAIL': 0, 'WARN': 1, 'OK': 2, 'INFO': 3}
        for l, w, m in sorted(CK.check(PL.load(a[0]), opt(a, '--type'), opt(a, '--target-sqft', None, float)), key=lambda r: order[r[0]]):
            print(f'{l:4s}  {w[:26]:26s} {m}')
    elif cmd == 'dxf':
        import dxf as DX
        print('wrote', DX.write(PL.load(a[0]), a[1]))
    elif cmd == 'stretch':
        plan = PL.load(a[0]); ax = opt(a, '--axis', 'x')
        if '--to-sqft' in a:
            q = PL.stretch_to_area(plan, opt(a, '--to-sqft', cast=float) / PL.SQFT, ax, opt(a, '--at', None, float))
        else:
            q = PL.stretch(plan, ax, opt(a, '--at', cast=float), opt(a, '--by', cast=float))
        PL.save(q, a[1]); PL.print_summary(q)
    elif cmd == 'mirror':
        q = PL.mirror(PL.load(a[0]), opt(a, '--axis', 'x'), opt(a, '--at', 0.0, float)); print('wrote', PL.save(q, a[1]))
    elif cmd == 'sizes':
        S = PL.room_sizes()['villa' if '--villa' in a else 'apartment']; t = a[0] if a and not a[0].startswith('--') else None
        for k, v in sorted(S.items(), key=lambda kv: -kv[1]['n']):
            if t is None or k == t:
                print(f"{k:15s} n={v['n']:3d}  area p10 {v['area_p10']:5.1f}  med {v['area_med']:5.1f}  p90 {v['area_p90']:5.1f} m2   short side p10 {v['short_p10']:4.2f} med {v['short_med']:4.2f}  long med {v['long_med']:4.2f} m"
                      + (f"\n                e.g. {'; '.join(v['examples'])}" if t else ''))
    elif cmd == 'fit':
        if not os.path.exists(os.path.join(PL.ROOT, 'engine', 'tools', 'fit_cli.js')):
            sys.exit('this is the lite package: engine/ is not included. Use pivot-floorplans.zip (full) to fit towers to a site.')
        node = shutil.which('node')
        if not node:
            sys.exit('the fitting engine needs node (Node.js 18+): install it, or fit by hand with the plates catalogue')
        args = [node, os.path.join(PL.ROOT, 'engine', 'tools', 'fit_cli.js'), os.path.abspath(a[0]), os.path.abspath(a[1]), '--top', str(opt(a, '--top', 4, int))]
        if '--dxf' in a:
            args += ['--dxf', os.path.abspath(opt(a, '--dxf'))]
        sys.exit(subprocess.call(args))
    elif cmd == 'site-render':
        site_render(json.load(open(a[0], encoding='utf-8')), a[1], opt(a, '--option', 1, int))
    else:
        sys.exit(f'unknown command {cmd!r}\n' + __doc__)


def site_render(R, out, rank=1):
    """Masterplan of one fitted option: plot, envelope, towers with their units coloured by type, cores, open space."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.patches import Polygon as MP
    import render as RD
    o = next(x for x in R['options'] if x['rank'] == rank)
    fig, ax = plt.subplots(figsize=(10, 10))
    ax.add_patch(MP(R['site'], closed=True, facecolor='#f6f4ef', edgecolor='#1f77b4', lw=1.5))
    for e in o['envelope']:
        ax.add_patch(MP(e, closed=True, facecolor='none', edgecolor='#8fb3e0', lw=1, ls='--'))
    for s in o.get('spaces', []):
        ax.add_patch(MP(s['poly'], closed=True, facecolor='#cfe8c9', edgecolor='#5a9a4f', lw=0.8, alpha=0.7))
    for i, t in enumerate(o['placed']):
        ax.add_patch(MP(t['ring'], closed=True, facecolor='white', edgecolor='#222', lw=1.4))
        for u in t['unitsDrawn']:
            c = RD.UNIT.get(str(u['type']).upper().replace(' ', ''), '#bbbbbb'); ax.add_patch(MP(u['ring'], closed=True, facecolor=c, alpha=0.55, edgecolor='#555', lw=0.4))
        for c in t['cores']:
            ax.add_patch(MP(c, closed=True, facecolor='#d9c2dc', edgecolor='#a05195', lw=0.8))
        ax.text(t['at'][0], t['at'][1], f"T{i + 1}", ha='center', va='center', fontsize=10, weight='bold')
    b = PL.bbox(R['site']); ax.set_xlim(b[0] - 5, b[2] + 5); ax.set_ylim(b[1] - 5, b[3] + 5); ax.set_aspect('equal'); ax.axis('off')
    mix = ' / '.join(f"{u['type']} {round(u['share'] * 100)}% @ {u['sqft']}" for u in o['unitMix'])
    ax.set_title(f"#{o['rank']} {o['label']}\n{o['towers']} x {o['floors']} floors = {o['height']} m · {o['units']} units · FSI {round(o['util'] * 100)}% · {mix}", fontsize=10, loc='left')
    fig.tight_layout(); fig.savefig(out, dpi=130); plt.close(fig); print('wrote', out)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    main(sys.argv[1:])
