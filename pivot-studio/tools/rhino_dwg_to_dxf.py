#! python3
"""Convert DWG drawings to DXF in Rhino 8 (headless documents: the model open in Rhino is left untouched).

Run from a shell while Rhino is open (find the pipe id with `RhinoCode.exe list`):

    "C:\\Program Files\\Rhino 8\\System\\RhinoCode.exe" -r <pipe id> script tools\\rhino_dwg_to_dxf.py

JOBS lists (source folder, suffix for the DXF name); every *.dwg in a source folder becomes Pivot/cad-dxf/<name><suffix>.dxf,
skipping any that already exist. The suffix keeps a newer issue of a drawing apart from the one the library was built from.
"""
import os
import Rhino

PIVOT = r"C:\Users\Prayush\Downloads\Pivot"
DST = os.path.join(PIVOT, "cad-dxf")
JOBS = [
    (os.path.join(PIVOT, "cad-dataset-gulrez", "cad-dataset-gulrez"), ""),
    (os.path.join(PIVOT, "cad-dataset-rnd", "FOR RND"), " (RND)"),
]
log = open(os.path.join(DST, "_convert_log.txt"), "a")
for src, suffix in JOBS:
    if not os.path.isdir(src):
        continue
    for f in sorted(os.listdir(src)):
        if not f.lower().endswith(".dwg"):
            continue
        out = os.path.join(DST, f[:-4] + suffix + ".dxf")
        if os.path.exists(out):
            log.write("skip %s\n" % out); continue
        try:
            doc = Rhino.RhinoDoc.CreateHeadless(None)
            ok = doc.Import(os.path.join(src, f)); n = doc.Objects.Count
            ok2 = doc.Export(out)
            log.write("%s import=%s objects=%d export=%s units=%s\n" % (f, ok, n, ok2, doc.ModelUnitSystem))
            doc.Dispose()
        except Exception as e:
            log.write("ERR %s %s\n" % (f, e))
        log.flush()
log.write("DONE\n"); log.close()
