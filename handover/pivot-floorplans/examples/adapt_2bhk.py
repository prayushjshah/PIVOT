"""Workflow A: the client wants a 2BHK of about 850 sqft. Take the closest drawn one and stretch it.

    python examples/adapt_2bhk.py      (writes examples/out/adapt_2bhk_{before,after}.{json,png} and after.dxf)

lk-twin:U1 (Lokhandwala twin-wing slab) is a 775 sqft 2BHK, 10.6 m frontage x 8.6 m deep, carpet stated on its drawn
outline. Widening it along the façade, through the living/dining and both bedrooms, keeps the kitchen, utility and
toilet on their duct and lengthens the façade: on its plate that lengthens the wing, which the report should say.
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'scripts'))
import pivotlib as PL, check as CK, render as RD, dxf as DX

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
out = os.path.join(HERE, 'out'); os.makedirs(out, exist_ok=True)
best = PL.find_units(type='2BHK', sqft=850)[0]
print('closest drawn 2BHK:', best['id'], best['sqft'], 'sqft', best['frontage_m'], 'x', best['depth_m'], 'm')
plan = PL.unit_plan(best['id'])
PL.save(plan, os.path.join(out, 'adapt_2bhk_before.json')); RD.render(plan, os.path.join(out, 'adapt_2bhk_before.png'))

# where to cut: a line perpendicular to the façade through the living/dining and the bedrooms, clear of the wet rooms
liv = next(r for r in plan['rooms'] if r['type'] in ('living_dining', 'living'))
b = PL.bbox(liv['poly']); axis = 'x' if (b[2] - b[0]) >= (b[3] - b[1]) else 'y'
at = (b[0] + b[2]) / 2 if axis == 'x' else (b[1] + b[3]) / 2
after = PL.stretch_to_area(plan, 850 / PL.SQFT, axis, at)
after['name'] = f"2BHK 850 sqft (stretched from {best['id']}, {best['sqft']} sqft)"; after['meta'].update(unit_type='2BHK', target_sqft=850)
PL.print_summary(after)
order = {'FAIL': 0, 'WARN': 1, 'OK': 2, 'INFO': 3}
for lvl, what, msg in sorted(CK.check(after), key=lambda r: order[r[0]]):
    print(f'{lvl:4s}  {what[:24]:24s} {msg}')
PL.save(after, os.path.join(out, 'adapt_2bhk_after.json')); RD.render(after, os.path.join(out, 'adapt_2bhk_after.png')); DX.write(after, os.path.join(out, 'adapt_2bhk_after.dxf'))
