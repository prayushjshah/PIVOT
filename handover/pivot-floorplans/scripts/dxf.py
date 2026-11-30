"""Write a PIVOT plan as a DXF (R12 ASCII: opens in AutoCAD, Rhino, BricsCAD, LibreCAD, QCAD).

    python dxf.py plan.json out.dxf

Layers: A-OUTLINE, A-FACADE, A-ROOM (one closed polyline per room), A-ROOM-TEXT (name / area / size), A-UNIT, A-CORE, and the
drawn linework on A-WALL, A-WINDOW, A-DOOR, A-STAIR, A-LIFT, A-CORE, A-FURN, A-AREA, A-GRID, A-OTHER. Units: metres.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pivotlib as PL

LAYER = {'wall': ('A-WALL', 7), 'window': ('A-WINDOW', 4), 'door': ('A-DOOR', 3), 'stair': ('A-STAIR', 1), 'lift': ('A-LIFT', 6), 'core': ('A-CORE', 6),
         'furniture': ('A-FURN', 8), 'area': ('A-AREA', 30), 'grid': ('A-GRID', 9), 'other': ('A-OTHER', 8), 'boundary': ('A-BOUNDARY', 5)}
FIXED = [('A-OUTLINE', 7), ('A-FACADE', 5), ('A-ROOM', 2), ('A-ROOM-TEXT', 7), ('A-UNIT', 3), ('A-CORE', 6)]


def write(plan, out):
    L = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
         '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', str(len(FIXED) + len(LAYER))]
    for name, col in FIXED + list(LAYER.values()):
        L += ['0', 'LAYER', '2', name, '70', '0', '62', str(col), '6', 'CONTINUOUS']
    L += ['0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES']

    def pline(P, layer, closed):
        L.extend(['0', 'POLYLINE', '8', layer, '66', '1', '70', '1' if closed else '0', '10', '0', '20', '0', '30', '0'])
        for x, y in P:
            L.extend(['0', 'VERTEX', '8', layer, '10', f'{x:.4f}', '20', f'{y:.4f}', '30', '0'])
        L.extend(['0', 'SEQEND', '8', layer])

    def text(s, x, y, h, layer):
        L.extend(['0', 'TEXT', '8', layer, '10', f'{x:.4f}', '20', f'{y:.4f}', '30', '0', '40', f'{h:.3f}', '1', str(s).replace('\n', ' '), '72', '1', '11', f'{x:.4f}', '21', f'{y:.4f}', '31', '0'])

    if plan.get('outline'):
        pline(plan['outline'], 'A-OUTLINE', True)
    for seg in plan.get('facade', []):
        pline(seg, 'A-FACADE', False)
    for u in plan.get('units', []):
        pline(u['poly'], 'A-UNIT', True); c = PL.centroid(u['poly']); text(f"{u.get('id', '')} {u.get('type', '')} {u.get('sqft', '')} sqft", c[0], c[1] + 1.0, 0.35, 'A-UNIT')
    for r in plan.get('rooms', []):
        pline(r['poly'], 'A-ROOM', True); c = PL.centroid(r['poly']); a = PL.area(r['poly']); w, d = PL.dims(r['poly'])
        text(r['name'], c[0], c[1] + 0.2, 0.22, 'A-ROOM-TEXT'); text(f'{a:.2f} m2 / {a * PL.SQFT:.0f} sqft  {w:.2f} x {d:.2f}', c[0], c[1] - 0.2, 0.15, 'A-ROOM-TEXT')
    for c in plan.get('cores', []):
        x0, y0, x1, y1 = c['box']; pline([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 'A-CORE', True)
    for l in plan.get('lines', []):
        if len(l['p']) >= 2:
            pline(l['p'], LAYER.get(l.get('c', 'other'), LAYER['other'])[0], bool(l.get('cl')))
    for s, x, y, *_ in plan.get('texts', []):
        text(s, x, y, 0.15, 'A-OTHER')
    L += ['0', 'ENDSEC', '0', 'EOF']
    open(out, 'w', encoding='ascii', errors='replace').write('\n'.join(L) + '\n')
    return out


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    print('wrote', write(PL.load(sys.argv[1]), sys.argv[2]))
