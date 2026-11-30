"""Workflow B: compose a 1BHK of 465 sqft (RERA carpet) from the measured room bands, check it, draw it.

    python examples/new_1bhk.py        (writes examples/out/new_1bhk.{json,png,dxf})

End unit, façade on the bottom (y = 0) and the right (x = 6.3); corridor on the top. Sizes follow references/room-sizes.md:
living 15.7 m² (drawn 1BHKs 17.4-23.5 with dining), bedroom 10.5 m² (3.0 m wide; drawn median 11.7, p10 3.0 m),
kitchen 5.7 m² (1.9 m; drawn 5.2-6.7), toilet 3.75 m² (1.25 m; combined bath + WC needs 2.8 m², 1.2 m).
0.1 m gaps between rooms are the internal walls; the outline is the inside face of the external walls.
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'scripts'))
import pivotlib as PL, check as CK, render as RD, dxf as DX

R = PL.rect
W, D = 6.3, 6.85                                   # 43.2 m² = 465 sqft inside the external walls
outline = [[0, 0], [W, 0], [W, D], [0, D]]
plan = PL.new_plan('1BHK 465 sqft (composed from the PIVOT room bands)', outline, [
    ('Living / dining', R(0, 0, 3.2, 4.9)),        # façade band
    ('Bedroom', R(3.3, 0, 3.0, 3.5)),
    ('Toilet', R(3.3, 3.6, 3.0, 1.25)),            # on the duct, entered from the bedroom
    ('Kitchen', R(3.3, 4.95, 3.0, 1.9)),           # window on the side façade
    ('Foyer', R(0, 5.0, 3.2, 1.85)),               # entry from the corridor at the top
], facade=[[[0, 0], [W, 0]], [[W, 0], [W, D]]], unit_type='1BHK', target_sqft=465, carpet_basis='outline')
plan['entry'] = [1.6, D]
# make it a drawing: walls on every room face, the external wall, windows on the façade, door swings
PL.draft(plan, doors=[('Foyer', None), ('Living / dining', 'Foyer'), ('Kitchen', 'Foyer'), ('Bedroom', 'Living / dining'), ('Toilet', 'Bedroom')])

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
out = os.path.join(HERE, 'out'); os.makedirs(out, exist_ok=True)
PL.print_summary(plan)
order = {'FAIL': 0, 'WARN': 1, 'OK': 2, 'INFO': 3}
for lvl, what, msg in sorted(CK.check(plan), key=lambda r: order[r[0]]):
    print(f'{lvl:4s}  {what[:24]:24s} {msg}')
PL.save(plan, os.path.join(out, 'new_1bhk.json')); RD.render(plan, os.path.join(out, 'new_1bhk.png')); DX.write(plan, os.path.join(out, 'new_1bhk.dxf'))
