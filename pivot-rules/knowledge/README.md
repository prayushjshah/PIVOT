# What was read from the drawings

Each JSON file is a structured digest of one family of CAD sets, read from the DWG/DXF geometry: texts, blocks, polylines and dimensions measured with ezdxf and shapely, plus about 100 rendered crops. Every file has the same keys:

- `sheets`: what each sheet or option shows, with its key numbers.
- `option_diffs`: what changed between options and what changed *because of it*. These are the real dependencies.
- `parameters`: names, scales, units and observed values.
- `relationships`: from → to, kind, rule, threshold, evidence and confidence.
- `notes`: data-quality warnings, such as labels that don't match the geometry or overridden dimensions.

| File | Drawings |
|---|---|
| `silversky.json` | SilverSky (Chennai): master file + option 1 / 2 packages |
| `mumbai.json` | Lokhandwala, Merwanbaug, Bandra feasibility, Bandra gridsel |
| `khar.json` | Khar design (SRA, use variants) + Khar hospital (same plot) |
| `villas_land.json` | NH-5 Terrum (3 files), Pawna masterplan, Good Will hill site |

The rule graph (`../rules/pivot_rules.json`) is curated from these digests. Its nodes and relations carry `evidence` entries that point back to the project ids used here.

## Rules that reproduce the drawings exactly

- **TN setback by height**, `7 + ceil((H-30)/6)`: SilverSky 66 m → 13 m, 70 m → 14 m.
- **Good Will zone FSI** = buildable share × coverage × floors: Saddle 0.734 × 0.20 × 2 = 0.29. The footprint comes out at 211,789 vs 211,808 sqft.
- **Khar SRA PROFORMA-A**: 8,295 → 2,225.75 → 3,040 → 11,626.5 → 8,650.46 + 2,157.47 → × 0.85 = 9,186.74 → 17,837.20 (FSI 5.87).
- **Khar hospital**: 15 × 3.3 + 3 × 4.2 = 62.1 m; refuge floors at L7 and L14; 144 beds; 82 sqm per bed.
- **Lifts** = units per floor + 2: SilverSky and Lokhandwala (6 → 8, 7 → 9).
- **Mumbai refuge floors**: at the 6th and every 7th floor above, `floor((N-6)/7)+1` (Bandra 6/13/20/27).
- **Stair risers**: 150 mm each, 22 / 24 / 28 for 3.3 / 3.6 / 4.2 m.

## Known gaps

- `250924-nh5-sample unit- typology 1to3` was only partly readable, because ezdxf crashes on its nested blocks.
- None of the files have sections or level schedules, so storey counts were inferred from height ÷ floor-to-floor.
- Regulation values not written on the drawings are tagged `domain` with medium or low confidence: Mumbai setbacks and building spacing, parking bands, greenbelt %, AOS bands, and TN core-in-FSI.
