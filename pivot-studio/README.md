# PIVOT Studio

PIVOT Studio fits the towers and units you have already drawn to a new site. It never invents a plan.

Every tower is a real plate from your CAD sets, read from its DXF vectors. Its core, lobby and corridors stay exactly as drawn, and its units are edited to the unit mix you ask for in two ways:
- **Stretch:** a unit stretches along its façade, away from the core, by −15% to +20%, the way the drawn SilverSky size ladder grows.
- **Swap:** a unit of a type you did not ask for is replaced by a drawn unit of a type you did ask for, taken from another plate with its own walls and rooms.

Position, rotation, count and floor count are fitted to the site, and every decision is checked against the PIVOT rule graph.

Open `index.html` in Chrome or Edge, either by double-clicking it or by serving the parent folder. It works offline.

```bash
python -m http.server 8766 --directory "C:/Users/Prayush/Downloads/Pivot"
```

Then browse to `http://localhost:8766/pivot-studio/`.

## Three modes

### Fit to site

The left panel is a six-step workflow:

1. **Site.** Pick a real plot from the drawings (SilverSky 17,504 sqm, Khar 2,210 sqm, Bandra 975 sqm, Bandra concept 457 sqm), draw one, type coordinates, or import a DXF.
   - **Checked on the way in:** however it arrives, a site must have 3 or more distinct corners, an area and an outline that does not cross itself, or it is refused and the current site stays. Repeated corners (a double-click, a DXF closing vertex) are dropped.
   - **Coordinates:** one `x, y` per row, `12,5 30,25` with decimal commas, or one flat list. A row it cannot read changes nothing and is named. Editing the same corners keeps each edge's type, margin and Auto.
   - **DXF import:** takes the largest *closed* polyline, following arcs (bulges) and flipped polylines. Units come from `$INSUNITS` when that gives a plausible plot, otherwise from metres, millimetres or feet, and the message says which. The export then puts the masterplan back in the survey's own coordinates and units, so it overlays the survey.
   - **Samples:** a sample plot loads what its drawings say (rulebook, FSI, open space, margins, ground / stilt height), and the message lists it. ↺ Reload sample restores it. Any other new site starts with 3 m margins and Auto on every edge, never the previous site's margins.
2. **Margins per edge.** Click any edge on the plan, or a table row, and type its margin. The Khar and Bandra concept plots load with the margins their drawings dimension (3 m and 2.5 m), with Auto off. Set the type to road, side, rear or none. **Auto** raises each margin to the setback the rule graph asks for at the tower's height. For example, TN gives 13 m at 66 m and 14 m at 70 m.
3. **Open space.** Set it as a % or in sqm. It is placed automatically at one end or side of the long axis, or you can draw it inside the plot line (an outline that leaves the plot or crosses itself is refused). A drawn open space counts for its own area; changing the size hands it back to the automatic placement. AOS is optional, and is placed away from a drawn open space, so no land is counted twice. You can also set how far towers keep from open space, and keep basements off natural ground.
4. **FSI and height.** Set the rulebook, the total FSI (on gross or net plot) and the height cap. A blank cap uses the rule graph's `reg.height_cap` (120 m), a placeholder for the site's airport, road or zone limit. Add the ground/stilt and deck height, floor-to-floor, max towers and min/max floors. Tower spacing comes from the rule graph by height, or a value you set.
5. **Units and typology.** Choose the programme (residential, student housing, office, hospital, hotel), then your unit mix (type, size, %). Switching programme starts from that programme's own mix and drops preferred plates of other programmes.
   - **Sizes:** each plate's units of a type stretch to that size, which changes the plate outline, its FSI per floor, the floors needed and the spacing.
   - **Types:** a unit whose type the mix does not want is swapped for a drawn unit of a wanted type from another plate, for example the Lokhandwala 2BHK into a SilverSky side wing, or two Khar 1BHKs side by side in a 15 m end wing.
     - The donor is turned so its corridor side meets the slot's corridor side and its façade the slot's façade.
     - It is fitted within ±15% on frontage and −15% / +20% on depth.
     - When 2–4 donors share one slot, each must reach the lobby or corridor along at least 1 m of its corridor side.
     - Swapped units show their source ("from Twin-wing slab U1") in the tower and unit plans.
   - **Mix %:** this can pair two plates across the towers when together they meet the mix better than either alone, for example cruciform towers plus a twin-wing slab. The mix also weighs heavily in the ranking.
   - **Typologies:** plates are grouped by typology (cruciform point tower, double-loaded slab, compact point block, twin-wing slab, slim tower, small-unit block, …), and the source project is shown only as "from …". Tick a whole typology or single plates; with none ticked, all are tried.
6. **Parking.** Enter the cars required, or leave it blank to use the rule-graph norm. Set the basement offset, the max basements (0 = none), ramp or car lifts, the entry edge, and whether podiums are allowed. Car lifts take a bank of shafts with waiting bays (3.8 × 6.45 m × 1.6 each) along the entry edge on every level, and are checked at about 50 cars per lift.

Every number has a range (for example Max towers 1–20, floor-to-floor 2.4–6 m, shares 0–100%, margins 0 m or more); a value outside it is set to the nearest limit and the message says so. A blank field keeps its value, except where blank means none, as drawn or by rule.

**Fit** runs a deterministic search:

- every chosen plate, and the SilverSky T1→T4 price ladder;
- every feasible tower count;
- two orientations;
- five placement strategies: row from either end, spread, staggered, pushed to the edges.

Each layout is checked exactly for margins and spacing. For the best iterations it also lays out basement, stilt and podium parking (2.5 × 5 m stalls, 6 m aisles, 7.5 m column bays, a perimeter drive, ramp, cores, and tanks in B1).

Pick an iteration to see:

- **Masterplan:** towers drawn with their adapted linework, margin lines, envelope, open space, gaps (red when short) and basement outline.
- **Tower plan:** the whole typical floor. Units are coloured by type and labelled with their size and stretch (for example "3BHK · 1,250 sqft (+13%)"), alongside the drawn core (lifts and stairs), the lobby and corridors, and the plate dimensions. Click a unit to open it.
- **Unit plans:** one unit at a time, enlarged and clipped from the plate. It shows rooms, frontage and depth, and the drawn façade line with the stretch to the asked size. The library's separate unit drawings follow in the list.
- **Basement & podium:** each level's stall layout and count. Each tower's cores are its drawn lift banks and stairs, at the same place and with the same linework as on the tower plan, and stalls pack around them.
- **Rule checks:** each check links to its node in the rule graph.

Everything is interlinked, and one calculation makes every option. A full fit, a live edit, floors set with **±** and a parking configuration you pick all run the same steps on the same layout:

1. Rules, open space and the FSI target, from the inputs as they are now.
2. Floors, with the setback step-down; the floors you set replace this step.
3. Units, FSI and cars.
4. Parking.
5. Every check, at the built height. A podium raises the tower, and the setbacks, spacing, lifts and height cap are read at that height.

So the card, the KPIs and the checks always describe one option. A live edit starts from the option the fit found, so the same inputs always give the same plan. Each iteration keeps the floors and parking you set on it, and a saved project or a reload comes back to the same iteration.

**Export masterplan DXF** writes the plot, margins, envelope, open spaces, every tower with its drawn linework, the basement and the ramp as layered polylines.

### Drawings

All 445 plans from the 16 CAD files (the 14 original sets plus the FOR RND hotel + rehab and Bandra concept) are here as real polylines. They are grouped by project, searchable, and loaded on demand. Layers are classed as walls, stairs, lifts, parking, boundary, setbacks and so on; click a chip to hide a class or Shift+click to highlight it.

Measured on each sheet: the plot polygon area, building footprints with L × W, gaps between buildings, car counts, and area labels. **Graph view** lights up the rule-graph nodes that sheet evidences. Selecting a node in the graph highlights its layers back on the floorplan and lists every sheet where it appears.

### Rule graph

This is the rule editor (`../pivot-rules/PIVOT_rule_graph.html`), embedded. Its right panel shows where the selected rule shows up in the drawings.

## Files

| Path | What |
|---|---|
| `index.html`, `js/*.js` | the app (no dependencies, no build step) |
| `js/geom.js` | polygon geometry, raster envelopes, half-plane slicing |
| `js/rules-engine.js` | evaluates `data/rules.js` (the PIVOT rule graph) with any node pinned |
| `js/fit.js` | the fitting engine (envelope → floors → placement → checks → parking) |
| `js/fitui.js`, `js/drawings.js`, `js/app.js` | the three modes and the shell |
| `data/library.js` | 20 drawn tower plates, 11 unit drawings, 5 sample sites |
| `data/catalog.js`, `data/sheets/*.js` | the 445 exported sheets (≈72 MB, lazy-loaded) |
| `data/rules.js` | copy of `../pivot-rules/rules/pivot_rules.json` |
| `tools/build_library.py`, `tools/build_data.py` | rebuild the library and the catalog/rules bundles |
| `tools/extract_plates.py`, `data/plates/*.json` | each plate read from its source DXF: exact lines, block structure, door arcs, drawn areas, texts |
| `../cad-dxf/*.dxf` | the 16 CAD sets converted from DWG (the extractor's default input) |
| `tools/rhino_dwg_to_dxf.py` | converts new DWG sets to `../cad-dxf/` in Rhino 8 (headless documents; Rhino stays open) |
| `tools/sheets/` | the sheet pipeline: `flatten.py` → `sheets_detect.py` → `export_sheets.py` (working files in `../cad-build/`) |
| `tools/plate_segment.py` | units, rooms, cores and common space from those vectors (`python -P tools/plate_segment.py ss-t1 out.png` draws one) |

## Command line and test sites

The fitting engine also runs headless, with the same code as the app:

```bash
node tools/fit_cli.js ../test-sites/test-site-01.brief.json ../test-sites/test-site-01.result.json --top 6 --dxf ../test-sites/test-site-01_option1.dxf
python -P tools/render_result.py ../test-sites/test-site-01.result.json ../test-sites/test-site-01 --n 3
```

A brief is a JSON file holding the site polygon plus the same inputs as the left panel. Edges are given either as a list, or as `{default:{margin,auto,type}, road:{y|index, margin, auto}}`. `../test-sites/` holds Test site 01 in several forms:

- the brief;
- the site as a DXF, which you can use to test **Import DXF**;
- the results;
- renders of the top three masterplans and the #1 basement;
- an exported DXF of option #1.

Test site 01 is an irregular 9-sided plot of 20,662 sqm. It is also listed in **Start from**.

## Keeping rules in sync

When you edit rules in the rule editor, press **Save HTML** there and hand the file to Claude. To store it yourself, run:

```bash
cd ../pivot-rules
python pivot_rules.py extract "C:/Users/Prayush/Downloads/PIVOT_rule_graph.html"
python pivot_rules.py inject
```

`inject` also refreshes `data/rules.js`, so the fitting engine uses your new rules.

## Library and its limits

**Tower plates by typology** (the source drawing in brackets):

- Cruciform point tower: four plates on one core (SilverSky T1–T4).
- Double-loaded slab: 6 units on 2 cores, and 12 units on paired cores (SilverSky).
- Compact point block (Lokhandwala sale plate).
- Twin-wing slab (Lokhandwala T4/T5).
- Slim tower, 1 unit per floor (Bandra).
- Small-unit block: 9 × 1BHK, and studio + 1BHK (Khar).
- Student housing, office floor, hospital ward (Khar).
- Hotel floor plate: 15 keys, 6 Essential 261 / 7 Signature 343 / 2 Grand 517 sqft (Khar hotel, FOR RND set).
- Rehab block: 8 tenements of 309 sqft around a central core (Khar rehab building, FOR RND set).
- Four more slim towers, one 3BHK per floor at 1,637 / 1,458 / 1,611 / 1,550 sqft (Bandra concept, FOR RND set).

**Adding a drawing set:**

```bash
"C:\Program Files\Rhino 8\System\RhinoCode.exe" -r <pipe id> script tools
hino_dwg_to_dxf.py      # DWG -> ../cad-dxf
python -P tools/sheets/flatten.py "../cad-dxf/<file>.dxf" ../cad-build/flat/<key>.pkl --mm
python -P tools/sheets/sheets_detect.py ../cad-build/flat/<key>.pkl --json ../cad-build/sheets/<key>.detect.json
python -P tools/sheets/export_sheets.py <key> data      # data/sheets/<key>-NNN.js + data/catalog/<key>.json
python tools/build_data.py                               # catalog.js
```

Then add the plates to `DESIGNS` in `build_library.py`. A plate is either a footprint the sheet measured (`fp=` index) or, where several plans share one sheet, a window in sheet metres (`win=[x0, y0, x1, y1]`). The outline is then traced from the wall and window lines inside it; `close=` bridges a shaft or corridor that leaves the ring of units open. `wall_layers=[...]` names layers a drawing uses for walls although they are named otherwise (the Khar rehab block draws its core on the dimension layer). Run `build_library.py`, `extract_plates.py <new ids>`, then `build_library.py` again.

**How each plate is read (vector, from the DXF):**

```bash
python -P tools/extract_plates.py            # all plates, from ../cad-dxf
python -P tools/extract_plates.py ss-t1 lk-twin   # just these plates
python -P tools/build_library.py
```

- `extract_plates.py` reads each plate's box straight from its source DXF and writes `data/plates/<id>.json`. It keeps:
  - exact lines, with curves at 5 mm;
  - the block structure: which unit, door or core block each line belongs to;
  - door arcs (hinge and radius);
  - drawn area polygons, including hatch outlines of zones;
  - texts.

  The DXFs (converted from your DWG sets in Rhino) are kept in `Pivot/cad-dxf/`, 16 files; pass another folder as the first argument to read from elsewhere. ezdxf occasionally crashes on the large files: run one plate at a time and simply rerun if it does. The JSON files are kept here too, so the library rebuilds without the DXFs.
- Furniture drawn on wall or equipment layers is set aside first: lines on equipment layers, and small blocks (under 3.2 m) made of many short strokes. The Khar hotel draws its beds and sofas on the wall layer: 19,000 of its 22,000 lines.
- `plate_segment.py` takes the units from what the drawing itself states, in this order:
  1. **Drawn unit outlines.** The carpet outlines on the Lokhandwala and SilverSky slab sheets, the ward's Z-IPD patient-room zones, and the Khar office and studio wall outlines. The 12-unit slab's last two units have no outline drawn; they are repeats of its drawn outlines.
  2. **Unit blocks.** SilverSky draws each unit as a block named with its size ("T1-1107"); Khar has "1BHK STUDIO", and studio+1BHK pair and room-set blocks, each pair split along its own rooms.
  3. **Rooms from walls.** For the rest, the wall and window lines are closed at every door (hinge to the shut end of its swing arc), at jambed openings and at plain gaps under 1.3 m, then polygonised. Rooms joined only through a doorway drawn without door or jambs are split at the neck. A long face more than 2.5 times the largest unit is taken as lobby + corridor. When a few units are still missing, the leftover rooms are grouped to the missing schedule sizes. That is how the hotel's corner suite drawn without a block is read.
  4. **One flat per floor** (the slim towers): every room except those labelled lift, lobby, stair or refuge and those inside the core, when that reads closer to the schedule.
- **Cores:** core blocks where drawn (SilverSky "CORE REDESIGNED", 5.8 × 23.3 m); otherwise lift shafts and stair flights found in the vectors.
- **Room names:** room polygons take the room names written on the plan, one label per room.

**Result on the original 14 plates** (the six FOR RND plates: hotel 15/15 keys within 5.6%, rehab 8/8 within 0.8%, slim towers within 0.2–12.6% of the stated carpet):
- Every scheduled unit is read.
- Measured carpet is within 0–4.5% of the schedules: 0.0–0.2% where outlines are drawn, about 1–2% on the SilverSky blocks, up to 4.5% on Khar, where RERA carpet includes the internal walls.
- 823 rooms, of which 263 carry the plan's own name.
- Known gaps: a few bedrooms still include their en-suite toilet, and SilverSky's unit blocks have no room text, so their rooms are unnamed.

The ward's schedule counts its 11 patient rooms (9 single including isolation, plus 2 twin, for 13 beds), each at its tagged size. The 6- and 12-unit slabs are scheduled at their drawn carpet of 1,204 sqft per unit; the 1,350 / 1,200 on the sale package are saleable areas.

Unit schedules come from the drawing labels or the per-floor statements. Merwanbaug's tower sheets give no clean outline, so they are left out of the fitting library; they stay browsable in Drawings.

**Known limits:**

- **Placement** is deterministic on a ~0.4 m grid, with a safety band, so reported margins and gaps are always met exactly.
- **Height:** when the setbacks of the FSI-consuming height leave no room on the plot (for example Mumbai above 70 m, where side margins jump to 16–20 m), the run steps down to the tallest height that fits and flags "Height limited by setbacks".
- **Unit stretch** is one uniform transform per unit along its façade normal: every room in it deepens by the same factor. Room minimums, the structural grid and window positions are not checked.
- **Unit swaps** check frontage, depth and entrance contact only. They do not check that toilets and kitchens stack on the plate's shafts, or that walls land on the plate's column grid.
- **Mix limits:** swap donors are units on the library's plates; the separate unit drawings (Merwanbaug and others) are not used as donors yet. A mix the library cannot reach is matched as closely as it allows, and the option card shows wanted against delivered.

## What is real, what is approximate

| Part | Status |
|---|---|
| Drawings, plates, units, rooms, cores | **Real**: read from your DXF vectors (see above). Unit types and sizes per plate come from your drawing labels and statements, typed into `build_library.py`. |
| Unit stretch and swaps | **Real geometry, simple rules**: they move and place your drawn linework, but check only frontage, depth, clearance and entrance contact. |
| Placement, margins, spacing, height step-down | **Real computation**: margins and gaps are measured exactly. The search is a fixed set of strategies, not an optimiser. |
| FSI per floor | **Approximate**: plate carpet × the rule graph's FSI ratio plus a core share. It is not each plate's drawn FSI statement. |
| Setbacks and spacing | **Real rules**: TN from the SilverSky drawings (66 m → 13 m, 70 m → 14 m), Mumbai from the DCPR 2034 text. |
| Lifts, stairs, refuge | **Rule formulas**: lifts = units/floor + 2 (+1 above 70 m in Mumbai); stairs and refuge from height. These are checked against each plate's lift and stair count as read from its drawing, the same count the core tags show. The core boxes are detected from the linework and can miss a lift that has no X, label or lift layer. |
| Parking counts | **Real geometry, schematic layout**: 2.5 × 5 (TN) or 5.5 (Mumbai) m stalls, 6 m aisles and 7.5 m bays packed around the drawn cores. |
| Parking extras | **Placeholder**: the ramp is a rectangle of rule length, B1 services (about 83 sqm of tanks per tower + 51 sqm STP) are estimates, and the podium and basement "cost" used to pick a configuration is a placeholder weighting. |
| Ranking | **Heuristic weights**: FSI 0.44, mix 0.32, spacing 0.04, coverage 0.10, height 0.10, minus 0.18 per failed check. |
| TN parking bands, TN core-in-FSI | **Placeholder** values in the rule graph. They are marked low confidence; verify before relying on them. |
| Structure, MEP shafts, fire escape distances, cost / revenue | **Not modelled.** |
- **Parking** layout is a schematic stall packing for counts and options. It is not a detailed design.
- **Mumbai DCPR 2034 basics** come from the sanctioned DCPR text (rule graph v2). They cover the Table A side margins, the 43(1) front setback by road width, building gaps under 41(1)(a) (each building keeps its own open space), LOS 15/20/25%, AOS under 14(A) deducted for FSI, 35% fungible, and parking of 1/4–2 cars by carpet + 25% visitors on 2.5 × 5.5 m stalls. With DCPR selected, step 4 shows road width, scheme (fresh / redevelopment) and fungible; step 3 offers LOS and AOS "by rule". Fire-tender rules, TDR and premium FSI tables are not modelled.
- **Other regulation values** that are not on the drawings carry low or medium confidence in the rule graph (TN parking bands, whether TN counts the core in FSI). Verify them before relying on a result.
