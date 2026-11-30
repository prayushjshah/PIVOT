# PIVOT rule graph

**P**artially **I**nferred **V**ariational **O**ptimization of **T**ypologies. PIVOT doesn't generate floorplans. It edits existing ones parametrically, so it first needs to know how every design decision ripples through the others. This folder holds that knowledge as an editable graph, learned from the 14 CAD sets in `../cad-dataset-gulrez/`.

```
Room  ->  Unit  ->  Floorplate  ->  Masterplan  ->  Regulation
(living 3.6x5.4)  (carpet, frontage)  (plate, core, height)  (setback, spacing, FSI)  (code thresholds)
         ^                                                                      |
         +---------------- checks fail -> "reconsider" decisions flow back ------+
```

## Files

| File | What it is |
|---|---|
| `PIVOT_rule_graph.html` | The editor. Open it in any browser (offline, no install). The rules are embedded inside it. |
| `rules/pivot_rules.json` | The canonical rule set (same data as the embedded block). |
| `rules/history/` | Previous versions, archived automatically when new rules are extracted. |
| `knowledge/` | What was read from each drawing set: sheets, option-to-option differences, parameters, relationships with evidence. |
| `pivot_rules.py` | Move rules between the HTML and the JSON, diff two versions. |

## Using the editor

- **Views:** *Network* (scales as layers, like a neural net), *Bubbles* (force clusters per scale) and *Rings* (nested scales).
- **Nodes:** ● input you set · ○ derived by formula · ▢ check (red when failing) · ◆ decision (a choice).
- **Relations:** solid = formula, dashed red = constraint, dotted orange = threshold trigger, blue = influence/preference, green = adjacency.
- **Edit mode:** the node *Unit → "When a room changes…"* decides whether a room edit grows the unit (cascading outward) or is absorbed by neighbouring rooms, as in Merwanbaug's same-area 2BHK variants.
- **What if…:** pick a scenario, or select any input and press ±10%. You can also just type a new value. The cascade animates outward. The *Cascade* tab lists every value that moved (before → after), every check that flipped, and the decisions you should reconsider.
- **Edit:** click a node or relation and change it in *Inspect*. Use **+ Node** (or double-click the canvas) and **+ Relation** (or Shift+drag from one node to another) to add. Del deletes, Ctrl+Z undoes.
- **Teach:** the *Review* tab lists proposed and low-confidence rules. Confirm or reject each one; both decisions are kept.
- **Formulas** are small expressions. `[fp.height]` refers to a node. The helpers are `ceil floor round min max clamp step pick sqft sqm`. Decisions compare as text, e.g. `[fp.core_type]=='Twin cores' ? 2 : 1`. Any node you reference in a formula is linked automatically.

## Giving your edits back

1. Press **Save HTML** in the editor. It downloads `PIVOT_rule_graph.html` with every node, relation, position and logged edit embedded.
2. Give that file to Claude. To store it yourself, run:

```bash
python pivot_rules.py extract "C:/Users/Prayush/Downloads/PIVOT_rule_graph.html"
```

This prints what changed, archives the old rules in `rules/history/`, and updates `rules/pivot_rules.json`. Then `python pivot_rules.py inject` refreshes the editor in this folder.

Edits are also autosaved in the browser you use. If you close without saving, the editor offers to restore them the next time you open it.

## Status of the knowledge

**268 nodes and 435 relations across 5 scales.** 102 relations come from the drawings with evidence, 316 from code and domain knowledge (266 of those are formula wiring), and 17 were inferred by Claude and are waiting in *Review*. There are 25 live checks, 27 scenarios and 10 source projects. See `knowledge/README.md` for what was read and which rules reproduce the drawings exactly.

- **Live values are seeded from SilverSky.** A 17,504 sqm plot at FSI 3.0, 4 cruciform towers × 6 units, 17 floors at 3.1 m = 66 m, 13 m setback. The model lands close to the measured drawings: an 8,397 sqm envelope against 8,423 measured, and a 930 sqm plate against 875–977 for T1–T3. The base state passes every check.
- **Self-contained sub-graphs carry their own drawing values:** the villa / terrain set (Good Will zones, Pawna, NH-5), the Khar SRA chain and the Khar hospital stack. They share the regulation nodes.
- **Every relation carries a source and a confidence.** Sources are *drawings* (seen in the CAD sets, with evidence), *domain/code* (building-code or design knowledge) or *inferred*; confidence is high, med or low.
- **Regulation numbers are the least certain part:** Mumbai setbacks and spacing, parking bands, greenbelt %, AOS %, and whether TN counts the core in FSI. They are tagged as placeholders, so verify them against the current TNCDBR 2019 and DCPR 2034 text.
- **Masterplan geometry uses proxies:** a tower bounding box from plate area, configuration and rotation; a tower pitch for spacing; and view and wind scores. They are good enough to make cascades and checks behave sensibly, not to replace real geometry. The next step for PIVOT is to bind these nodes to actual polylines from the drawings.
