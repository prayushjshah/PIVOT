# Data files

All lengths are metres, areas m² unless a field says sqft (1 m² = 10.7639 sqft). Plate and unit geometry is **plate-local**: the origin is the plate's centroid, and units and linework of one plate share that frame.

## plates.json: the 20 drawn floor plates

| Field | Meaning |
|---|---|
| `id`, `name`, `typology`, `family`, `program` | e.g. `ss-t2`, "Cruciform 6-unit · 1107 / 1214 sqft", Cruciform point tower, Residential |
| `source`, `project`, `sheet` | the drawing it was read from (sheet id of the PIVOT export) |
| `schedule` | `[{type, sqft, n, note}]`: the units per floor as the drawing states them |
| `units_per_floor`, `f2f`, `lifts`, `stairs`, `n_cores` | as drawn / stated |
| `outline` | plate outline (outer face) |
| `area_sqm`, `length_m`, `width_m` | outline area, oriented length / width |
| `carpet_sqm`, `efficiency` | scheduled unit carpet per floor; carpet / plate |
| `cores` | `[{box: [x0, y0, x1, y1], lifts, stairs, source}]`, lift shafts and stair flights found in the vectors, or the drawn core block |
| `common` | lobby / corridor / services polygons (plate less units and cores) |
| `stated` | per-floor statement written on the sheet, where there is one (carpet / FSI / construction sqft) |
| `note`, `how_read` | the architect's intent as read from the sheet; how the units were found |
| `units` | ids of its units in units.json |

## units.json: the 138 drawn units

| Field | Meaning |
|---|---|
| `id` | `<plate>:<slot>`, e.g. `lk-twin:U5` |
| `plate`, `plate_name`, `typology`, `program`, `project`, `source` | where it comes from; `source` says how it was read (drawn outline, unit block, rooms through doors) |
| `type`, `sqft` | unit type and stated carpet (sqft) |
| `carpet_basis` | `outline` (stated carpet = the drawn outline area) or `rooms` (= the room polygons); see design-principles §1 |
| `carpet_sqm`, `area_sqm` | measured carpet (on the basis above), outline area |
| `frontage_m`, `depth_m` | extent along the façade and along its normal |
| `facade_normal` | unit vector pointing away from the façade (the direction the engine stretches) |
| `facade_on_open_air_m` | length of outline on the plate edge |
| `poly`, `clip`, `facade` | unit outline; the outline grown 0.3 m (what its linework is cut with); outline segments on the plate edge |
| `rooms` | `[{name, type, area, poly}]`. Names are the drawing's own labels, sometimes with the drawn size ("BEDROOM 3.75 X 3.50"); unnamed rooms are `(unnamed)`, `(passage)` or `(shaft)` |
| `named_share` | share of the room area that carries a drawn name |
| `image` | `images/units/...png` for one unit of each distinct (plate, type, sqft) |

## linework/<plate>.json

`{lines: [{c, p, cl}], texts: [[s, x, y]]}`: every drawn line of the plate, with curves flattened to 5 mm.

`c` is the layer class: `wall`, `window`, `door` (with swing arcs), `stair`, `lift`, `core`, `furniture`, `area`, `grid` or `other`. Furniture drawn on wall / equipment layers has been set aside as `furniture`.

## room_sizes.json, room_labels.json

**`room_labels.json`** holds every room label with a size found on the 445 exported sheets. Each label has:
- project, sheet and the text itself;
- `type`;
- short / long side `w`, `d` and `area`;
- `written` (m, mm or ft);
- position, and `context` (apartment or villa).

**`room_sizes.json`** has, per context and type, the distinct sizes (one per project) with:
- area p10 / median / p90;
- short side p10 / median, long side median;
- projects and examples.

## unit_profiles.json

Per normalised unit type (`2BHK`, `3BHK`, `STUDIO`, `HOTELROOM`...):
- stated sqft range;
- frontage and depth medians;
- carpet / outline;
- bedroom / toilet / balcony / kitchen counts, from the units whose rooms are mostly named.

## rules/, knowledge/, approval/

| Path | What |
|---|---|
| `rules/pivot_rules.json` | the PIVOT rule graph: `nodes` (id, label, scale, kind, unit, value, formula, desc, status, source) and `edges` (from, to, type, sign, rule, confidence, evidence), plus `projects` facts and `scenarios`; formulas use `[node.id]` references |
| `knowledge/*.json` | the digests of each drawing family: `sheets`, `option_diffs` (what changed and its consequences), `parameters`, `relationships`, `notes` |
| `approval/` | a 148-node rule set for taking one tower (G + 13, one flat per floor around a 3-lift / 2-stair core, car-parking tower) through approval, with the reference drawing's measurements and renders |

## unit_drawings_and_sites.json

- **The 11 separate unit drawings** (Merwanbaug 2BHK / 3BHK / 1RK, Khar studio / 1BHK / 2.5BHK / student room, Bandra 3BHK): name, type, sqft and sheet. Their pictures are in `images/unit_drawings/`; their sized room labels are in `room_labels.json`.
- **The 5 sample sites:** plot polygon, code, FSI and the margins their drawings dimension.
