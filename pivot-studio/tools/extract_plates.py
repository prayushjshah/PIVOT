"""Read every library plate straight from its source DXF.

Keeps, inside each plate's box:
- the exact linework (lines exact, curves flattened at 5 mm);
- the block structure: which unit, door or core block every line belongs to, down to nested blocks;
- door arcs with their centre and radius;
- drawn area polygons;
- texts.

    python -P tools/extract_plates.py [dxf_dir] [design_id ...]

dxf_dir defaults to Pivot/cad-dxf, where the DXFs converted from the DWG sets are kept.

Writes data/plates/<id>.json in plate-local metres (origin = the plate centroid used by the library). plate_segment.py
reads the units, rooms and cores from these files.
"""
import json, math, os, re, sys
from ezdxf import recover, bbox, path as ezpath
from ezdxf.math import Vec3

HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(os.path.dirname(HERE), 'data')
DXF_DIR = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'cad-dxf')  # Pivot/cad-dxf
CLASSES = [  # same layer classes as the sheet export (data/catalog.js)
    ('boundary', r'bound|^plot|plot spa|fmb|stringent|demarc|^pl$|c-plot|site block|mr boundary|^bound'),
    ('setback', r'setback|margin|building line|bldgline|podium line|envelope|^bl$|r\.l'),
    ('road', r'road|drive|ramp|c-ramp|c-adj|gate|entry|exit|^ca$'),
    ('parking', r'park|car|small car|basement column|basement'),
    ('stair', r'stair|step'), ('lift', r'lift'), ('core', r'core|duct|shaft|z-mep|elv'),
    ('wall', r'wall|cwall|hat wall|section-wall|build|a-wall|^wall'), ('door', r'door'),
    ('window', r'window|glaz|glass|wind|fins|railing|elevation'), ('grid', r'grid|colum|colm|s-cols|s-arch|stru|pile|nta col'),
    ('area', r'area|carpet|construction|bua|calc|barea|a-room|room|z-'),
    ('landscape', r'lawn|tree|green|landscape|hardscape|courtyard|pool|water|osr|lake|garden|aos|rg'),
    ('terrain', r'contour|elev|esmajor|esminor|cvd|esgrid|escont|rock|spot|level|drain|lvl|sump|tbm'),
    ('furniture', r'furn|sani|fur|tub|^ac$|id_|tv|wardrob|kitchen|toilet'), ('hatch', r'hatch|hacth|insul|\.$|^\.$'),
    ('text', r'text|anno|tag|title|label|tex4|dim|attribute'), ('other', r''),
]
CRE = [(c, re.compile(r, re.I)) for c, r in CLASSES]
KEEP = {'wall', 'door', 'window', 'stair', 'lift', 'core', 'grid', 'area', 'furniture', 'other', 'boundary'}


def cls_of(layer):
    return next(c for c, rx in CRE if rx.search(layer))


def load_json_js(path):
    s = open(path, encoding='utf-8').read(); return json.loads(s[s.index('=') + 1:].strip().rstrip(';'))


def extract(doc, k, design, sheet):
    """k = drawing units per metre. Returns the plate record."""
    msp = doc.modelspace(); ox, oy = sheet['origin']; px, py = design['origin']
    cx0, cy0, cx1, cy1 = design['clip']
    box = [(cx0 + ox) * k, (cy0 + oy) * k, (cx1 + ox) * k, (cy1 + oy) * k]
    loc = lambda v: (round(v.x / k - ox - px, 4), round(v.y / k - oy - py, 4))
    inb = lambda q: cx0 - px - 0.5 <= q[0] <= cx1 - px + 0.5 and cy0 - py - 0.5 <= q[1] <= cy1 - py + 0.5
    TOL = 0.005 * k
    prims, insts, texts = [], [], []
    walls_on = {L.lower() for L in design.get('wall_layers', [])}  # layers this drawing uses for walls although named otherwise
    cls = lambda layer: 'wall' if layer.lower() in walls_on else cls_of(layer)

    def tf(m, pts):
        return [loc(v) for v in (m.transform_vertices([Vec3(p) for p in pts]) if m is not None else [Vec3(p) for p in pts])]

    def walk(ents, m, parent_layer, chain, depth):
        for e in ents:
            t = e.dxftype()
            try:
                layer = e.dxf.get('layer', '0'); layer = parent_layer if (layer == '0' and parent_layer) else layer
                if t == 'INSERT':
                    blk = doc.blocks.get(e.dxf.name)
                    if blk is None or depth > 6:
                        continue
                    em = e.matrix44(); cm = em if m is None else em * m
                    iid = len(insts); ip = tf(m, [e.dxf.insert])[0]
                    det = cm.transform_direction(Vec3(1, 0, 0)).x * cm.transform_direction(Vec3(0, 1, 0)).y - cm.transform_direction(Vec3(1, 0, 0)).y * cm.transform_direction(Vec3(0, 1, 0)).x
                    insts.append(dict(name=e.dxf.name, layer=layer, depth=depth, parent=chain[-1] if chain else -1, ins=ip,
                                      rot=round((math.degrees(math.atan2(cm.transform_direction(Vec3(1, 0, 0)).y, cm.transform_direction(Vec3(1, 0, 0)).x)) + 360) % 360, 3), mirror=det < 0))
                    for a in e.attribs:
                        s = ' '.join(str(a.dxf.get('text', '')).split())
                        if s:
                            q = tf(m, [a.dxf.insert])[0]; texts.append([s, q[0], q[1], layer, iid])
                    walk(blk, cm, layer, chain + [iid], depth + 1)
                elif t == 'HATCH' and cls_of(layer) in ('area', 'core'):  # zone / room fills: keep their outlines as drawn areas
                    for bp in ezpath.from_hatch(e):
                        vs = list(bp.flattening(TOL))
                        if len(vs) >= 4:
                            pts = tf(m, vs)
                            if all(inb(q) for q in pts):
                                prims.append(dict(c=cls_of(layer), l=layer, cl=True, p=pts, ch=chain[:] if chain else [], h=1))
                elif t in ('TEXT', 'MTEXT'):
                    s = e.plain_text() if t == 'MTEXT' else e.dxf.get('text', '')
                    s = ' '.join(str(s).split())
                    if s:
                        q = tf(m, [e.dxf.insert])[0]
                        if inb(q):
                            texts.append([s, q[0], q[1], layer, chain[-1] if chain else -1])
                elif t in ('LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE'):
                    if t == 'POLYLINE' and (e.is_poly_face_mesh or e.is_polygon_mesh):
                        continue
                    c = cls(layer)
                    if c not in KEEP:
                        continue
                    if t == 'LINE':
                        pts = tf(m, [e.dxf.start, e.dxf.end]); closed = False
                    else:
                        p = ezpath.make_path(e); vs = list(p.flattening(TOL))
                        if len(vs) < 2:
                            continue
                        pts = tf(m, vs); closed = bool(p.is_closed or vs[0].isclose(vs[-1], abs_tol=TOL * 0.1))
                    if not all(inb(q) for q in pts):
                        continue
                    rec = dict(c=c, l=layer, cl=closed, p=pts, ch=chain[:] if chain else [])
                    if t == 'ARC':  # door swings: keep the centre (hinge) and radius (leaf length)
                        cc = tf(m, [e.dxf.center])[0]; r = math.dist(cc, pts[0]); rec['arc'] = [cc[0], cc[1], round(r, 4)]
                    prims.append(rec)
            except Exception:
                continue

    cache = bbox.Cache()
    for e in msp:  # only the top-level entities whose extents touch the plate box
        try:
            b = bbox.extents([e], cache=cache, fast=True)  # control-point boxes: never smaller than the curve, and the precise curve box crashes on some files
        except Exception:
            continue
        if not b.has_data or b.extmax.x < box[0] or b.extmin.x > box[2] or b.extmax.y < box[1] or b.extmin.y > box[3]:
            continue
        walk([e], None, None, [], 0)
    used = sorted({i for p in prims for i in p['ch']} | {t[4] for t in texts if t[4] >= 0})
    keep = set()
    for i in used:  # keep the whole parent chain of every instance that holds something
        while i >= 0 and i not in keep:
            keep.add(i); i = insts[i]['parent']
    remap = {i: j for j, i in enumerate(sorted(keep))}
    I = [dict(insts[i], parent=remap.get(insts[i]['parent'], -1)) for i in sorted(keep)]
    for p in prims:
        p['ch'] = [remap[i] for i in p['ch'] if i in remap]
    for t in texts:
        t[4] = remap.get(t[4], -1)
    return dict(id=design['id'], sheet=design['sheet'], file=sheet['file'], units_per_m=k, origin=design['origin'], insts=I, prims=prims, texts=texts)


def main():
    args = sys.argv[1:]
    dxf_dir = args.pop(0) if args and os.path.isdir(args[0]) else DXF_DIR
    only = set(args)
    if not os.path.isdir(dxf_dir):
        sys.exit(f'no DXF folder at {dxf_dir}: pass one as the first argument')
    L = load_json_js(os.path.join(DATA, 'library.js')); C = load_json_js(os.path.join(DATA, 'catalog.js'))
    sheets = {s['id']: s for s in C['sheets']}
    os.makedirs(os.path.join(DATA, 'plates'), exist_ok=True)
    files = {}
    for d in L['designs']:
        if only and d['id'] not in only:
            continue
        files.setdefault(sheets[d['sheet']]['file'], []).append(d)
    for f, ds in files.items():
        doc, _ = recover.readfile(os.path.join(dxf_dir, f))
        for d in ds:
            best = None
            for k in (1.0, 1000.0):  # the $INSUNITS header is not reliable in these files: take the scale that finds the plate
                r = extract(doc, k, d, sheets[d['sheet']])
                if not best or len(r['prims']) > len(best['prims']):
                    best = r
            json.dump(best, open(os.path.join(DATA, 'plates', d['id'] + '.json'), 'w', encoding='utf-8'), separators=(',', ':'))
            from collections import Counter
            tops = Counter(i['name'] for i in best['insts'] if i['depth'] == min((j['depth'] for j in best['insts']), default=0))
            print(f"{d['id']:11s} k={best['units_per_m']:g} prims={len(best['prims'])} insts={len(best['insts'])} texts={len(best['texts'])} arcs={sum(1 for p in best['prims'] if 'arc' in p)} top blocks: {dict(tops.most_common(6))}")


if __name__ == '__main__':
    main()
