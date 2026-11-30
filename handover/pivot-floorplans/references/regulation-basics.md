# Regulation basics the rule graph uses

PIVOT is design-led: these are the basics needed to keep a plan plausible, as encoded in `data/rules/pivot_rules.json`.
- **Mumbai DCPR 2034:** verified against the sanctioned MCGM text on 2026-10-26.
- **TN:** taken from the SilverSky drawings.
- **Room minimums:** NBC 2016 Part 3.

Confirm the current local rule before an approval set.

## Rooms (NBC 2016 Part 3; DCPR 2034 Reg. 37 is close)

| Room | Minimum |
|---|---|
| Habitable room (the main one) | 9.5 m², 2.4 m wide |
| Other habitable rooms | 7.5 m², 2.1 m wide |
| Kitchen with a separate dining area | 5.0 m², 1.8 m wide (4.5 m² with a separate store) |
| Kitchen also used for dining | 7.5 m², 2.1 m wide |
| Bathroom | 1.8 m² (1.5 × 1.2 m) |
| WC | 1.1 m², 0.9 m wide |
| Bath + WC combined | 2.8 m², 1.2 m wide |
| Openings | at least 1/10 of the floor area to the open air for habitable rooms and kitchens; no point of a habitable room much over 7.5 m from its window |

## Floor plate / building

| Rule | TNCDBR 2019 | DCPR 2034 |
|---|---|---|
| High-rise threshold | 18.3 m | 32 m (fire: 70 m step) |
| Staircases | 2 above the high-rise line | 2 above 24 m |
| Refuge floors | 1 + floor((H − 24) / 15) above 24 m | at the 6th and every 7th floor above, `floor((N − 6) / 7) + 1`, above 30 m |
| Fire lift | above 15 m | above 15 m |
| Lifts | drawn practice: units per floor + 2 (≤ 40 units per lift) | + 1 above 70 m |
| Setback (each side, by height) | 3 m up to 18.3 m; then `7 + ceil((H − 30) / 6)`, 7-20 m (SilverSky: 66 m → 13 m, 70 m → 14 m) | Table A by height; front open space `max(3, min(9 / 12, H / 3 − road width))` |
| Building-to-building gap | = the setback | 2 × the setback (6 m for 33(x) redevelopment up to 32 m) |
| Max ground coverage | 50% | 60% |

## Plot / FSI

| Rule | TNCDBR 2019 | DCPR 2034 |
|---|---|---|
| Base FSI | 3.0 on the gross plot (FMB area) | 1.0 base on the net plot, + 0.5 premium, + TDR, × 1.35 fungible |
| SRA | – | base 4.0 (1.25 on CRZ), sale : rehab 0.85 |
| Open space | 10% when the net plot > 3,000 m² | stepped: 0 up to 1,000 m², 15% to 2,500, 20% to 10,000, 25% above |
| Amenity open space | – | 5% of 4,000-10,000 m² plots, 500 m² + 10% of the excess above 10,000 |
| EIA | 20,000 m² built-up brings EIA and a 15% greenbelt | 20,000 m² built-up brings EIA and a 15% greenbelt |

## Parking

| Rule | TNCDBR 2019 | DCPR 2034 |
|---|---|---|
| Cars per flat (by carpet) | stepped from 0.5 (under 45 m²) up | 0.25 under 45 m², 0.5 for 45-60, 1 for 60-90, 2 above 90 (half for 33(x) redevelopment) |
| Visitors | + 10% | + 25% |
| Stall | 2.5 × 5.0 m | 2.5 × 5.5 m |

**Both codes:**
- aisle 6 m;
- ramp ≤ 1 : 10;
- fire tender drive 6 m.

## Heights

- Floor to floor (drawn practice):

  | Use | Floor to floor |
  |---|---|
  | Residential | 3.0-3.3 m |
  | Office | 3.6 m |
  | Operating theatre / ICU floors | 4.2 m |
  | Ground / stilt | 4.5 m |

- Stair risers 150 mm, 250 mm treads.
- Hill sites: villas capped at 7.0 m (G + 1), 7.5 m boundary setback, no building on slopes steeper than 1 : 3.
