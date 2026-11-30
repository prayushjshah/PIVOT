---
name: pivot-floorplans
description: Create, tweak, resize, check and draw architecturally sound floor plans - apartment units (studio, 1RK-4BHK), tower floor plates (cruciform point towers, double-loaded slabs, twin-wing slabs, slim towers, small-unit blocks), hotel, student-housing, hospital-ward, rehab and office floors - grounded in 20 real typical floors and 138 drawn units read from the CAD of Indian projects (Mumbai DCPR 2034, Chennai TNCDBR 2019). Use it whenever the user asks for a floor plan, unit plan, typical floor or tower layout, wants an existing plan changed (bigger living room, another bedroom, a different carpet area, mirrored, a 2BHK turned 2.5BHK...), wants a plan checked for room sizes, light and access, or wants towers fitted to a plot. Produces plan JSON, PNG/SVG drawings and DXF.
---

# PIVOT floor plans

This skill carries what the PIVOT project learnt from real architectural drawings:
- **Precedents:** 20 typical floor plates and 138 units with 994 rooms, read from the DXF vectors of 16 CAD sets. They include room names, polygons, cores, façades and the exact linework.
- **Room sizes:** 6,018 sized room labels from 445 drawing sheets.
- **Rule graph:** 273 nodes and 447 relations, from room → unit → floor plate → masterplan → regulation.
- **Fitting engine:** the engine that fits the drawn plates to a new site.

**Work from precedent, then adapt.** Do not invent a plan from a blank page when a drawn one is close: take the nearest drawn unit or plate, change it the way an architect would (stretch across a cut line, mirror, swap or re-purpose a room), and check it. Compose from scratch only when nothing in the library is close, and then size every room from the measured bands in `references/room-sizes.md`.

## Quick start (when you can run code)

```bash
python scripts/pivot.py find --type 2BHK --sqft 850        # closest drawn units
python scripts/pivot.py show lk-twin:U1                    # its rooms, areas and sizes
python scripts/pivot.py extract lk-twin:U1 plan.json       # a plan you can edit (rooms, outline, façade, walls/doors/furniture)
python scripts/pivot.py stretch plan.json plan.json --axis y --to-sqft 850   # architect's stretch to a carpet
python scripts/pivot.py check plan.json --type 2BHK --target-sqft 850        # code minimums + precedent bands + light + access
python scripts/pivot.py render plan.json plan.png          # drawing (SVG if matplotlib is missing)
python scripts/pivot.py dxf plan.json plan.dxf             # CAD (R12, metres, layered)
python scripts/pivot.py plates                             # the 20 drawn floor plates
python scripts/pivot.py sizes bedroom                      # what the drawings give a bedroom
```

In Python: `sys.path.insert(0, 'scripts'); import pivotlib as PL`.
- **Edit API:** `stretch`, `stretch_to_area`, `mirror`, `rotate`, `split_room`, `rename`, `rect`, `new_plan`, `draft`, `add_door`, `area`, `dims`, `shared_length`, described in `references/plan-format.md`.
- **Drawings from scratch:** `PL.draft(plan, doors=[...])` adds walls, the external wall, façade windows and door swings to a new plan, so it reads as a drawing.
- **Worked examples:** `examples/adapt_2bhk.py` (adapt a precedent) and `examples/new_1bhk.py` (compose from the bands).

Paths are relative to this skill's folder.

## Workflow

1. **Pin the brief.** Get these, asking only for what changes the plan:
   - unit type and **carpet in sqft**;
   - programme;
   - city / code;
   - façade orientation or frontage limit;
   - fixed elements (core, column grid, wet stacks);
   - what must not change.

   Carpet here means RERA carpet, the area inside the external walls. Each drawn unit records how its drawing states carpet (`carpet_basis`):
   - **`outline`**, e.g. `lk-twin:U5`: 1,127 sqft scheduled, outline 1,127 sqft.
   - **`rooms`**, the room sum, e.g. the SilverSky blocks.

   `stretch` and `check` follow the unit's own basis.
2. **Find precedents.** Use `pivot.py find`, or read `references/catalogue-units.md` and `references/catalogue-plates.md`, and **look at the images** (`images/units/*.png`, `images/plates/*.png`) before choosing. Prefer the same typology and a carpet within ±20%.
3. **Adapt.** Make the smallest set of moves that meets the brief:
   - **Size:** `stretch` / `stretch_to_area` across a cut line that runs through rooms that can grow (living, bedrooms), not through wet areas or the core.
     - Units in the engine stretch 0.85-1.2× along the façade normal; keep to that range for plausible plans.
     - More than that: swap in a different precedent.
   - **Orientation:** `mirror` / `rotate`.
   - **Program:** `split_room` / `rename`, e.g. a study out of a large bedroom (2BHK → 2.5BHK), or a living/dining split.
   - Keep toilets and kitchens on their ducts; kitchen with its utility on the façade; bedrooms off a passage or the living room, not through another bedroom.
4. **Check.** Run `pivot.py check`:
   - Fix every FAIL: a code minimum, an overlap, a habitable room with no window.
   - Treat WARNs as design questions: below what 90% of the drawings do, weak adjacency, carpet off target.
   - Explain what you kept.
5. **Deliver.** Render the PNG and give the DXF if they want CAD. Give a room table (name, m², sqft, short × long side), the carpet, and a line on what changed from which precedent (`meta.source`).

For a **whole floor plate**:
- Choose the plate typology in `references/design-principles.md` §5. Point tower, slab, twin-wing or slim tower each follow from plot shape, unit count per floor and height.
- Keep the drawn core: lifts = units per floor + 2 in the drawn towers.
- Place units around it, then check each unit.

To **fit towers to a plot**, run `pivot.py fit brief.json result.json` (needs Node.js) and `pivot.py site-render result.json site.png`. See `references/plan-format.md` §6.

## Without code execution

Everything is also in the markdown files:
- `references/catalogue-units.md` lists every drawn unit's rooms with areas.
- `references/room-sizes.md` gives the measured size bands.
- `references/design-principles.md` holds the rules.
- `images/` holds the drawn precedents.

Describe or tabulate plans with room dimensions, or write the plan JSON by hand (format in `references/plan-format.md`). The same checks apply; do them by hand.

## Rules you must keep (details and sources in references/design-principles.md)

**Code minimums** (NBC 2016 Part 3; DCPR 2034 and TNCDBR are close):
- main habitable room 9.5 m², 2.4 m wide;
- other habitable rooms 7.5 m², 2.1 m wide;
- kitchen 5.0 m², 1.8 m wide;
- bath + WC 2.8 m², 1.2 m wide;
- WC 1.1 m², 0.9 m wide;
- every habitable room gets a window to the open air, or opens onto a balcony or utility that has one;
- habitable room depth at most about 7.5 m from the window.

**What the drawn apartments actually give** (median, m²):
- bedroom 11.7 (3.0 × 3.8 m; p10 9.5);
- master bedroom 10.9-15;
- living 18.3 (3.7 × 5.1);
- living + dining 28.5;
- kitchen 6.7 (2.0 × 3.15);
- toilet 2.4 (1.15-1.5 × 2.0-2.4);
- utility 3.0 (1.35-1.5 × 2.0);
- balcony 4.2 (1.2-1.7 deep);
- foyer 7.2;
- lift lobby 8.0.

**Unit footprints** (frontage × depth, m):

| Unit | Frontage × depth | Notes |
|---|---|---|
| Studio, 272 sqft | 3.7-4.9 × 6.7-8.1 | |
| 1BHK, 309-470 sqft | 5.8-7.8 × 4.1-8.9 | |
| 2BHK, 775 sqft | 10.6 × 8.6 | |
| 2.5BHK, 900-983 sqft | 10.4-15.1 × 8.1-11.0 | |
| 3BHK, 1,107-1,471 sqft | 8.9-15.3 × 7.8-15.1 | SilverSky end wings keep a 15.0 m frontage and deepen 7.75 → 10.0 m from 1,107 to 1,471 sqft |
| Slim-tower 3BHK, 1,456-1,637 sqft | 22.6 × 8.7-9.1 | the whole plate, one flat per floor |

**Floor plates:**
- carpet / plate 0.57-0.74 for residential towers, up to 0.82 for slim towers;
- floor to floor 3.0-3.3 m residential, 3.6 m office, 4.2 m operating theatre floors;
- stair risers 150 mm.

**Edit discipline:**
- Never move the core or a wet stack to fit a unit: move the unit.
- Grow a unit with the rooms the cut line crosses.
- A wider living room lengthens the façade, the corridor and the plate.
- A deeper unit deepens the plate and the gaps it needs.

## Files

| Path | What |
|---|---|
| `scripts/pivot.py` | command line (find, show, extract, render, check, dxf, stretch, mirror, sizes, fit, site-render) |
| `scripts/pivotlib.py`, `render.py`, `check.py`, `dxf.py` | the library behind it; pure Python, matplotlib optional (PNG), shapely optional (exact room widths) |
| `data/plates.json`, `data/units.json` | the drawn plates and units with rooms (fields in `data/README.md`) |
| `data/linework/<plate>.json` | exact drawn linework per plate (walls, doors, windows, furniture, stairs, lifts) |
| `data/room_sizes.json`, `data/room_labels.json`, `data/unit_profiles.json` | room-size statistics, the labels they come from, unit type profiles |
| `data/rules/pivot_rules.json` | the PIVOT rule graph (room → unit → plate → masterplan → regulation) |
| `data/knowledge/*.json` | what was read from each drawing set: options, what changed and why |
| `data/approval/` | a single-tower approval rule set and its reference drawing (G+13, one flat per floor) |
| `references/design-principles.md` | **read first for design work**: areas, room sizes, unit composition, layout and plate rules |
| `references/plan-format.md` | plan JSON, the Python API, worked workflows, the site-fitting engine |
| `references/regulation-basics.md` | the basic DCPR 2034 / TNCDBR / NBC numbers the rule graph uses |
| `references/catalogue-plates.md`, `catalogue-units.md`, `room-sizes.md` | generated catalogues with images |
| `references/rule-graph.md`, `drawing-digests.md` | the rule graph and the drawing digests in prose |
| `images/plates/`, `images/units/`, `images/unit_drawings/` | the precedents drawn |
| `examples/` | worked examples: adapting a 2BHK, a 1BHK composed from scratch, a site fit |
| `engine/` | the PIVOT Studio fitting engine (Node.js) with its library and drawings |

## Limits of the data

- **Room names:**
  - Rooms are named from the drawings' own labels. About a third of the rooms carry a name; SilverSky's unit blocks have no room text.
  - Some polygons merge a passage or dining area into the neighbouring room (e.g. `bg-slim` "FOYER" 61 m²).
  - **Always look at the unit image** before reasoning from one room's area.
- **Room-size bands:** each distinct size counts once per project. Bands with few samples (n under about 8) are indicative only.
- **Regulation:** the numbers are basics for design. Confirm the current local rule before an approval set.
