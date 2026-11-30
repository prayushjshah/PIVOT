"""Workflow D: fit the drawn tower plates to a plot with the PIVOT engine (needs Node.js 18+).

    python examples/fit_site.py [brief.json]     (default engine/example-brief.json; writes examples/out/fit_*)

The brief is the 9-sided 20,662 m² Test site 01 (TNCDBR, FSI 3.25 on gross, 60 m cap, 10% open space, mix 50% 3BHK 1250 /
30% 2.5BHK 1000 / 20% 2BHK 800). Expect 5 cruciform towers x 17 floors, ~510 units, a 98% mix match with swapped-in 2BHKs.
"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); out = os.path.join(HERE, 'out'); os.makedirs(out, exist_ok=True)
brief = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'engine', 'example-brief.json')
cli = [sys.executable, os.path.join(ROOT, 'scripts', 'pivot.py')]
r = subprocess.call(cli + ['fit', brief, os.path.join(out, 'fit_result.json'), '--top', '3', '--dxf', os.path.join(out, 'fit_option1.dxf')])
if r == 0:
    subprocess.call(cli + ['site-render', os.path.join(out, 'fit_result.json'), os.path.join(out, 'fit_option1.png')])
sys.exit(r)
