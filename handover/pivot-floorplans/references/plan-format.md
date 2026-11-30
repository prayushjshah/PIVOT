# Plan format, Python API and workflows

## 1. The plan JSON

All coordinates are metres, x to the right and y up; polygons are open rings `[[x, y], ...]`, counter-clockwise preferred.

```json
{
  "pivot_plan": 1,
  "name": "2BHK 850 sqft from lk-twin:U1",
  "kind": "unit",
  "outline": [[0, 0], [10.6, 0], [10.6, 8.6], [0, 8.6]],
  "facade": [[[0, 0], [10.6, 0]], [[10.6, 0], [10.6, 8.6]]],
  "entry": [5.0, 8.6],
  "rooms": [
    {"name": "Living / dining", "type": "living_dining", "poly": [[0, 0], [5.45, 0], [5.45, 6.45], [0, 6.45]]},
    {"name": "Bedroom 1", "type": "bedroom", "poly": [[5.6, 0], [8.65, 0], [8.65, 4.15], [5.6, 4.15]]}
  ],
  "units": [{"id": "U1", "type": "2BHK", "sqft": 775, "poly": [[0, 0], [10.6, 0], [10.6, 8.6], [0, 8.6]]}],
  "cores": [{"box": [-3, -4, 3, 4], "lifts": 4, "stairs": 2}],
  "lines": [{"c": "wall", "p": [[0, 0], [10.6, 0]], "cl": false}],
  "texts": [["BEDROOM 3.05 X 4.15", 7.1, 2.0]],
  "meta": {"unit_type": "2BHK", "target_sqft": 850, "carpet_basis": "outline", "source": "lk-twin:U1 (Lokhandwala T4/T5)"}
}
```

| Field | Meaning |
|---|---|
| `kind` | `unit` or `plate` |
| `outline` | unit: inside face of the external walls (its area is the RERA carpet when `carpet_basis` is `outline`); plate: outer face of the floor plate |
| `facade` | the outline segments on the open air (windows possible); `check.py` uses them for light; defaults to every outline edge for `new_plan` |
| `rooms[].type` | one of `pivotlib.ROOM_TYPES`; `pivotlib.room_type(name)` derives it from a name (`'BED RM.'` → `bedroom`) |
| `units`, `cores`, `common` | plates only |
| `lines[].c` | `wall`, `window`, `door`, `stair`, `lift`, `core`, `furniture`, `area`, `grid`, `other`; `cl` = closed |
| `meta.carpet_basis` | `outline` or `rooms`: how the brief's / drawing's carpet is measured (design-principles §1) |
| `meta.target_sqft`, `meta.unit_type` | read by `check.py` when no flag is given |

Plans extracted from the library are in **plate-local** coordinates (origin = the plate's centroid); a unit keeps its place on its plate. Use `translate` / `rotate` to move it.

## 2. Python API (`scripts/pivotlib.py`)

```python
import sys; sys.path.insert(0, 'scripts')          # from the skill folder
import pivotlib as PL, render as RD, check as CK, dxf as DX

PL.plates()                      # list of plate dicts (data/plates.json)
PL.units()                       # list of unit dicts with rooms (data/units.json)
PL.find_units(type='3BHK', sqft=1250, typology='slab', program=None, n=10)
plan = PL.unit_plan('lk-twin:U5')           # one drawn unit as a plan (with its drawn linework)
plate = PL.plate_plan('ss-t2')              # a whole floor plate (units, rooms, cores, linework)
PL.print_summary(plan); PL.summary(plan)    # room table: name, type, m², sqft, short x long

# geometry
PL.area(poly); PL.centroid(poly); PL.bbox(poly); PL.dims(poly)  # dims = (short, long) of the oriented box
PL.inside((x, y), poly); PL.shared_length(polyA, polyB, tol=0.3) # metres two rooms run side by side (a shared wall)

# edits (each returns a new plan; the input is untouched)
PL.stretch(plan, 'y', at=2.0, delta=0.6)    # everything with y > 2.0 moves up 0.6 m: rooms across y = 2.0 grow
PL.stretch_to_area(plan, 1350 / PL.SQFT, 'y')       # solve the stretch for a carpet (uses meta.carpet_basis)
PL.mirror(plan, 'x', at=0.0); PL.rotate(plan, 90, about=(0, 0)); PL.translate(plan, 5, 0)
PL.split_room(plan, 'BEDROOM-3', 'x', at=1.2, names=['Study', 'Bedroom 3'])   # in place
PL.rename(plan, 'DINING', 'Living / dining')                                   # in place, retypes
PL.rect(x, y, w, d)                          # rectangle polygon from its lower-left corner
PL.new_plan(name, outline, [('Living', PL.rect(0, 0, 3.6, 5.4)), ...], facade=None, unit_type='2BHK', target_sqft=850)
PL.draft(plan, doors=[('Foyer', None), ('Bedroom', 'Passage')])   # walls, external wall, windows, door swings (in place)
PL.add_door(plan, 'Toilet', 'Bedroom', width=0.75); PL.offset(poly, 0.23); PL.shared_segments(polyA, polyB)

PL.room_sizes()['apartment']['bedroom']     # {'n', 'area_p10', 'area_med', 'area_p90', 'short_p10', 'short_med', 'long_med', 'examples'}
PL.unit_profiles()['2BHK']                  # carpet range, frontage / depth medians, bedroom / toilet counts
PL.linework('kh-hotel')                     # exact linework of a plate

CK.check(plan, utype='2BHK', target_sqft=850)   # [(level, what, message)]
RD.render(plan, 'out.png')                       # or .svg; render_png(..., lines=False) for rooms only
DX.write(plan, 'out.dxf')
PL.save(plan, 'plan.json'); PL.load('plan.json')
```

**Where to cut for a stretch.** Look at the image first. Cut through the rooms you want bigger:
- a line across the living room and a bedroom, parallel to the façade, deepens both;
- a line perpendicular to the façade widens everything it crosses, and lengthens the façade.

Keep the line out of toilets, kitchens, ducts and the core, unless you mean to resize them. After any stretch, re-run `check`.

## 3. Workflow A: adapt a precedent (preferred)

```python
U = PL.find_units(type='2BHK', sqft=850)            # -> lk-twin:U1, 775 sqft, 10.6 x 8.6 m
plan = PL.unit_plan(U[0]['id'])
RD.render(plan, 'before.png')                        # look at it
plan = PL.stretch_to_area(plan, 850 / PL.SQFT, 'x')  # widen 775 -> 850 sqft through the living room and bedrooms
plan['name'] = '2BHK 850 sqft (from lk-twin:U1)'; plan['meta'].update(unit_type='2BHK', target_sqft=850)
for r in CK.check(plan): print(r)
RD.render(plan, 'after.png'); DX.write(plan, 'after.dxf'); PL.save(plan, 'after.json')
```

Common adaptations:
- **2BHK → 2.5BHK:** split a study of 6-9 m² off the larger bedroom, or off the living room where it is over 25 m². Keep the bedroom ≥ 9.5 m² and the study ≥ 2.1 m wide.
- **Bigger living:** stretch across the living room perpendicular to the façade. The façade, corridor and plate get longer, so say so.
- **Mirror for the other wing:** `PL.mirror(plan, 'x', at=...)` about the party wall.
- **Change the toilet count:** split a large toilet (≥ 4.5 m²) into bath + WC, or take a powder room (1.5-2.2 m²) out of the passage or foyer.

## 4. Workflow B: compose a new unit (when nothing is close)

Size every room from `PL.room_sizes()` (medians) and the unit composition table in `design-principles.md` §3. Then lay out the bands:
1. the façade band: living, bedrooms, kitchen + utility;
2. the inner band: toilets on a shared duct, the passage, the foyer at the entry.

```python
R = PL.rect
W, D = 6.3, 6.85                                              # 43.2 m² = 465 sqft inside the external walls
plan = PL.new_plan('1BHK 465 sqft', [[0, 0], [W, 0], [W, D], [0, D]], [
    ('Living / dining', R(0, 0, 3.2, 4.9)),                   # façade band (y = 0 is the façade)
    ('Bedroom', R(3.3, 0, 3.0, 3.5)),
    ('Toilet', R(3.3, 3.6, 3.0, 1.25)),                        # on the duct, from the bedroom
    ('Kitchen', R(3.3, 4.95, 3.0, 1.9)),                       # window on the side façade (end unit)
    ('Foyer', R(0, 5.0, 3.2, 1.85)),                           # entry from the corridor (y = D)
], facade=[[[0, 0], [W, 0]], [[W, 0], [W, D]]], unit_type='1BHK', target_sqft=465, carpet_basis='outline')
PL.draft(plan, doors=[('Foyer', None), ('Living / dining', 'Foyer'), ('Kitchen', 'Foyer'), ('Bedroom', 'Living / dining'), ('Toilet', 'Bedroom')])
for r in CK.check(plan): print(r)
RD.render(plan, 'new_1bhk.png'); DX.write(plan, 'new_1bhk.dxf')
```

That is `examples/new_1bhk.py`. It passes every code minimum. Its two warnings (kitchen just under the drawn p10, one toilet where most drawn 1BHKs have two) are design choices to state.

Leave 0.1-0.15 m between rooms for the internal walls when the outline is the inside face of the external walls.

`PL.draft(plan, doors=[(room, other_room or None, width?), ...])` turns a room diagram into a drawing:
- wall lines on every room face;
- the external wall 0.23 m outside the outline;
- windows where habitable rooms, toilets, balconies and utilities meet the façade;
- door swings: `None` is the entrance from the non-façade side of the outline, and the door swings into the first room.

Doors are drawn over the walls (no wall break), which is enough for a design drawing or a DXF underlay.

## 5. Workflow C: a floor plate

1. Pick the typology (design-principles §5) from the plot, units per floor and height. Take the drawn plate: `PL.plate_plan('ss-t2')`.
2. Keep its core:
   - lifts = units per floor + 2;
   - 2 stairs above 24 m (DCPR) or the TN high-rise line;
   - refuge per regulation-basics.
3. Fit units to its slots. Each `units.json` entry gives the slot's `frontage_m`, `depth_m` and `facade_normal`. Replace a unit only with one of similar frontage (±15%) and depth (0.85-1.2×) that reaches the corridor.
4. Report:
   - plate area;
   - carpet / plate efficiency (precedents 0.57-0.82);
   - units per floor;
   - lifts / stairs;
   - floor to floor.

## 6. The site-fitting engine (`engine/`, needs Node.js 18+)

```bash
python scripts/pivot.py fit engine/example-brief.json result.json --top 4 --dxf option1.dxf
python scripts/pivot.py site-render result.json site.png --option 1
```

The brief (see `engine/example-brief.json`, a 9-sided 20,662 m² test plot) holds:
- the site polygon;
- per-edge margins: a list `[{margin, auto, type}]`, or `{default: {...}, road: {y | index, margin, auto}}`;
- `code` (`TNCDBR-2019`, `DCPR-2034`, `HILL-AREA`), `fsi`, `fsiBasis`, `heightCap`;
- open space (`osMode` / `osPct`);
- `program` (`Residential`, `Student housing`, `Office`, `Hospital`, `Hotel`, `Any`);
- `mix` `[{type, sqft, pct}]`, `maxTowers`, `minFloors`;
- parking (`cars`, `maxBasements`, `parkMode`, `allowPodium`).

The engine:
1. takes the buildable envelope;
2. stretches and swaps the drawn plates' units toward the mix;
3. tries tower counts, two orientations and five placement strategies;
4. checks margins, spacing, FSI, height, stairs and lifts;
5. lays out basement / stilt / podium parking around the drawn cores.

`result.json` lists the options: towers, floors, height, FSI use, unit mix delivered, placed tower rings, units, cores, checks and parking. The DXF has the plot, margins, envelope and the towers' adapted linework.

Without Node, do the same by hand:

| Step | How |
|---|---|
| Envelope | plot less margins |
| Tower footprint | a plate from the catalogue |
| Floors | FSI area ÷ (plate carpet × 1.13 + core share) |
| Height | floors × f2f + 4.5 m base |
| Setback / spacing for that height | regulation-basics |
