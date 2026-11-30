# PIVOT floor plans: handover skill

This folder is a **Claude Skill**. It gives any Claude session the floor-plan knowledge PIVOT read from your drawings:
- **Precedents:** 20 drawn typical floors and 138 drawn units with their rooms, cores, façades and exact linework.
- **Room sizes:** 6,018 sized room labels from 445 sheets.
- **Rule graph:** room → unit → floor plate → masterplan → regulation.
- **Drawing digests:** what changed between options and why.
- **Approval rule set:** a single-tower approval rule set.
- **Fitting engine:** the PIVOT Studio engine.
- **Tools:** small tools to find, adapt, compose, check, draw (PNG/SVG) and export (DXF) plans.

Claude reads `SKILL.md` first; it points to everything else.

## Install

**Claude.ai** (web / desktop app):
1. Turn on Settings → Capabilities → *Code execution and file creation*.
2. Under *Skills*, choose *Upload skill* and pick **`pivot-floorplans.zip`**, the zip whose top folder is `pivot-floorplans/` with `SKILL.md` inside.
3. If the upload is refused for size, use **`pivot-floorplans-lite.zip`**. It has no `engine/` and no `data/linework/`: plans carry rooms but not the drawn walls and furniture, and site fitting is unavailable.
4. Ask normally, e.g. *"Make me a 2BHK of 850 sqft for a slab block in Mumbai"*. The skill loads when the request is about floor plans.

**Claude Code** (CLI / desktop / IDE): unzip so the folder sits at one of these paths.
- `~/.claude/skills/pivot-floorplans/` (all projects);
- `<your project>/.claude/skills/pivot-floorplans/` (one project).

Needs Python 3.8+. `matplotlib` gives PNG (SVG works without it); `shapely` gives exact room widths in checks (optional). Node.js 18+ is needed for site fitting.

**A Claude Project without code execution:**
1. Upload `SKILL.md`, `references/*.md` and the images you care about (`images/plates/`, `images/units/`) as project knowledge.
2. Add to the project instructions: *"Follow SKILL.md for floor-plan work"*.

Claude then designs from the catalogues and size bands by reasoning alone (no scripts).

## Try it

```bash
python scripts/pivot.py find --type 3BHK --sqft 1250
python examples/adapt_2bhk.py        # a drawn 775 sqft 2BHK stretched to 850 sqft, checked, drawn, DXF
python examples/new_1bhk.py          # a 465 sqft 1BHK composed from the measured room sizes, drafted with walls / doors / windows
python examples/fit_site.py          # the engine on the 20,662 m² test plot (needs node)
```

Outputs go to `examples/out/`.

## Rebuild after the PIVOT data changes

From `pivot-studio/` in the PIVOT project:

```bash
python -P tools/build_handover.py ../handover/pivot-floorplans
```

That regenerates:
- `data/`;
- `images/`;
- `engine/`;
- the generated references (`catalogue-*.md`, `room-sizes.md`, `rule-graph.md`, `drawing-digests.md`).

These stay hand-written:
- `SKILL.md`;
- `README.md`;
- `references/design-principles.md`, `plan-format.md` and `regulation-basics.md`;
- `scripts/`;
- `examples/`.
