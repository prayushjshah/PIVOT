# PIVOT

**P**artially **I**nferred **V**ariational **O**ptimization of **T**ypologies: a floor-plan *editor*, not a generator. PIVOT takes the tower plates and units you have already drawn in CAD and fits them to a new site, editing them parametrically through a cross-scale dependency graph: room → unit → floor plate → masterplan → regulation.

<!-- demo-gif:start -->
<p align="center">
  <img src="docs/demo.gif" alt="PIVOT Studio: fitting drawn towers to a plot, raising FSI to refit them, adding a floor, switching sites, then browsing source drawing sheets as live vectors" width="100%">
</p>
<!-- demo-gif:end -->

| Part | What it is |
|---|---|
| [`pivot-studio/`](pivot-studio/README.md) | **PIVOT Studio**, the web app. Fit drawn towers to a site (margins, open space, FSI, height, unit mix, parking), browse the 445 drawing sheets as live vectors, and edit the rule graph. |
| [`pivot-rules/`](pivot-rules/README.md) | **The rule graph**: one self-contained HTML editor plus the canonical `rules/pivot_rules.json`, with the round trip for edits you hand back (`pivot_rules.py`). |
| [`handover/pivot-floorplans/`](handover/pivot-floorplans/README.md) | **The handover skill**: PIVOT's floor-plan knowledge packaged as a Claude Skill, so any Claude session can adapt or create floor plans from the drawn data. |
| [`qa/`](qa/pivot-studio-qa-2026-10-27.html) | The 20-architect QA run of the app (162 confirmed findings, with root causes) and its data. |
| [`test-sites/`](test-sites/) | The synthetic test site, its briefs and the command-line results. |

## Run it

The apps are static files: no build step and no server code.

```
npm start            # or double-click START.bat, or: node tools/serve.js 8766
```

Then open http://localhost:8766/, the landing page, and choose **PIVOT Studio**. Any static server on the repository root works too, for example `python -m http.server 8766`. Serve the root, not `pivot-studio/` alone: the Studio loads the rule graph from `../pivot-rules/`.

**Deploy:** pushing to `main` runs the tests and publishes the site to GitHub Pages (`.github/workflows/pages.yml`). Turn it on once under *Settings → Pages → Source: GitHub Actions*. The Studio is then at `https://<user>.github.io/<repo>/pivot-studio/`. When you change a JS file, bump the `?v=` stamps in `pivot-studio/index.html`, or browsers keep running the cached code.

**Test:** `npm test`, which runs `node pivot-studio/tests/engine.test.js`. It needs Node 16 or later and has no dependencies; CI runs it on every push. Its 30 checks cover:
- fits on sample sites and a 600 × 400 m plot: results stay within Max towers, the page keeps responding, and a superseded fit stops;
- one calculation for a full fit and a live edit: a no-op edit gives exactly the fitted option, an undone edit gives it back, and floors or parking set by hand recompute every check;
- the user's limits and input ranges;
- unit mix and swaps: swapped units stay clear of the other units, the cores and the plate outline.

## Branches

- `main` is the working product, and the branch GitHub Pages publishes. Tag `v1.0.0` marks this archive.
- `develop` is where the next changes go before they are merged into `main`.

## Rebuilding the data

The app ships its built data (`pivot-studio/data/`), so it runs as cloned. To rebuild from the drawings:

- **Sources:** the CAD drawings are *not* in this repository; they are client drawings and too large (one DXF is 75 MB). Put the converted DXFs in `cad-dxf/` at the repository root; `.gitignore` keeps them out of git. The archive this repository came in has them under `source-cad/`.
- **Plates and library** (Python 3 with `shapely`; `ezdxf` for extraction):
  ```
  cd pivot-studio
  python -P tools/extract_plates.py          # DXF vectors -> data/plates/<id>.json
  python -P tools/build_library.py           # plates -> data/library.js (units, rooms, cores)
  ```
- **Sheets:** the pipeline in `pivot-studio/tools/sheets/`; the commands are in [`pivot-studio/README.md`](pivot-studio/README.md).
- **Rules:** after editing `pivot-rules/rules/pivot_rules.json` (or handing back an edited editor HTML: `python pivot_rules.py extract <file.html>`), run `python pivot_rules.py inject` in `pivot-rules/`. It refreshes the editor and `pivot-studio/data/rules.js`.
- **Handover skill:** `python -P tools/build_handover.py` in `pivot-studio/`, then `python handover/make_zips.py` builds `pivot-floorplans.zip` and the lite zip (release assets, not committed).

## Status

The QA report in `qa/` lists 162 confirmed findings in 14 themes. Fixed and tested:
- **1–3:** freezes and lost work; live editing; checks that disagreed.
- **4:** the user's limits.
- **7:** unit mix, stretch and swaps.
- **9–10:** site input and DXF import; open space.
- **8 (most of it):** library plates read wrongly from the CAD.

Still open:
- **5:** regulation details.
- **6:** search and ranking.
- **8 (two plates):** the rehab block's outline still closes over its tower-parking bay, and the Bandra concept option 2 flat is drawn over its core.
- **11:** parking ramp.
- **12:** DXF export details.
- **13:** Drawings mode.
- **14:** small UI items.

The handover skill in `handover/` was built on 27 Oct 2026, before the swap and library work; rebuild it as above to bring it up to date.
