"""Zip the PIVOT floor-plan skill for upload: the full package and a lite one (no engine/, no data/linework/).

    python handover/make_zips.py        (writes handover/pivot-floorplans.zip and pivot-floorplans-lite.zip)

Both zips hold a single top folder, pivot-floorplans/, with SKILL.md directly inside it.
"""
import os, zipfile

HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, 'pivot-floorplans')
SKIP = ('__pycache__', '.pyc')


def build(out, lite):
    n = 0
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for d, _, files in os.walk(SRC):
            rel = os.path.relpath(d, SRC).replace('\\', '/')
            if any(s in rel for s in SKIP):
                continue
            if lite and (rel.startswith('engine') or rel.startswith('data/linework')):
                continue
            for f in sorted(files):
                if f.endswith(SKIP) or (lite and f.startswith('fit_')):
                    continue
                z.write(os.path.join(d, f), 'pivot-floorplans/' + ('' if rel == '.' else rel + '/') + f); n += 1
    print(f'{os.path.basename(out)}: {n} files, {os.path.getsize(out) / 1e6:.1f} MB')


build(os.path.join(HERE, 'pivot-floorplans.zip'), False)
build(os.path.join(HERE, 'pivot-floorplans-lite.zip'), True)
