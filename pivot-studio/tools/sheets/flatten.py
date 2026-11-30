# flatten.py in.dxf out.pkl --mm|--m
# Flattens modelspace (blocks expanded recursively with their matrices) into world-coordinate primitives in METRES:
#   polys:   list of (layer, closed:bool, [(x,y),...], kind)  kind: 'l' line/curve, 'h' hatch boundary
#   texts:   list of (layer, text, x, y, height, rotation_deg)
#   inserts: list of (block_name, layer, x, y, rot_deg, sx, sy, depth, top_block)
import sys, math, pickle, time
from ezdxf import recover, path as ezpath
from ezdxf.math import Matrix44, Vec3

src, out = sys.argv[1], sys.argv[2]
UNIT = 1000.0 if '--mm' in sys.argv else 1.0  # drawing units per metre
TOL = 0.03 * UNIT  # curve flattening tolerance (3 cm)
MAXDEPTH = 5
t0 = time.time()
doc, _ = recover.readfile(src)
msp = doc.modelspace()
polys, texts, inserts = [], [], []
S = 1.0 / UNIT


def tf_pts(m, pts):
    if m is None:
        return [(p[0] * S, p[1] * S) for p in pts]
    return [(v.x * S, v.y * S) for v in m.transform_vertices([Vec3(p[0], p[1], 0) for p in pts])]


def eff_layer(e, parent_layer):
    lay = e.dxf.get('layer', '0')
    return parent_layer if (lay == '0' and parent_layer) else lay


def add_path(p, m, layer, kind='l'):
    try:
        pts = list(p.flattening(TOL))
    except Exception:
        return
    if len(pts) < 2:
        return
    closed = p.is_closed or (pts[0].isclose(pts[-1], abs_tol=TOL * 0.1))
    polys.append((layer, bool(closed), tf_pts(m, pts), kind))


def text_of(e):
    t = e.dxftype()
    if t == 'TEXT' or t == 'ATTRIB':
        return e.dxf.get('text', ''), e.dxf.get('insert', Vec3()), e.dxf.get('height', 0), e.dxf.get('rotation', 0)
    if t == 'MTEXT':
        try:
            s = e.plain_text()
        except Exception:
            s = e.text
        return s, e.dxf.get('insert', Vec3()), e.dxf.get('char_height', 0), e.dxf.get('rotation', 0)
    return None


def walk(entities, m, parent_layer, depth, top):
    for e in entities:
        t = e.dxftype()
        try:
            layer = eff_layer(e, parent_layer)
            if t in ('LINE',):
                polys.append((layer, False, tf_pts(m, [e.dxf.start, e.dxf.end]), 'l'))
            elif t in ('LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE', 'SOLID', 'TRACE'):
                if t == 'POLYLINE' and (e.is_poly_face_mesh or e.is_polygon_mesh):
                    continue
                add_path(ezpath.make_path(e), m, layer)
            elif t == 'HATCH':
                for bp in ezpath.from_hatch(e):
                    add_path(bp, m, layer, 'h')
            elif t in ('TEXT', 'MTEXT'):
                s, ins, h, rot = text_of(e)
                s = ' '.join(str(s).split())
                if s:
                    (x, y), = tf_pts(m, [ins])
                    sc = 1.0
                    if m is not None:
                        sc = abs(m.transform_direction(Vec3(0, 1, 0)).magnitude)
                    texts.append((layer, s, x, y, h * sc * S, rot))
            elif t == 'INSERT':
                name = e.dxf.name
                blk = doc.blocks.get(name)
                if blk is None:
                    continue
                em = e.matrix44()
                cm = em if m is None else em * m
                (x, y), = tf_pts(m, [e.dxf.insert])
                rot = e.dxf.get('rotation', 0)
                inserts.append((name, layer, x, y, rot, e.dxf.get('xscale', 1), e.dxf.get('yscale', 1), depth, top or name))
                for a in e.attribs:
                    s, ins, h, r = text_of(a)
                    s = ' '.join(str(s).split())
                    if s:
                        (ax, ay), = tf_pts(m, [ins])
                        texts.append((eff_layer(a, layer), s, ax, ay, h * S, r))
                if depth < MAXDEPTH:
                    walk(blk, cm, layer, depth + 1, top or name)
            elif t == 'DIMENSION':
                blk = e.get_geometry_block()
                if blk is not None and depth < MAXDEPTH:
                    walk(blk, m, layer, depth + 1, top)
        except Exception:
            continue


walk(msp, None, None, 0, None)
pickle.dump(dict(src=src, unit=UNIT, polys=polys, texts=texts, inserts=inserts), open(out, 'wb'), protocol=4)
npts = sum(len(p[2]) for p in polys)
print(f'{src.split("/")[-1]}: polys={len(polys)} pts={npts} texts={len(texts)} inserts={len(inserts)} in {time.time()-t0:.1f}s')
