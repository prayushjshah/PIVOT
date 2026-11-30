# Design principles from the PIVOT drawings

Everything here was measured on the drawings or taken from the PIVOT rule graph (`data/rules/pivot_rules.json`, curated from the drawing digests in `data/knowledge/`). The sources are:
- SilverSky (Chennai, TNCDBR 2019);
- Lokhandwala, Merwanbaug, Bandra feasibility, Bandra gridsel and Bandra concept;
- Khar sale tower, Khar hospital, and Khar hotel + rehab (Mumbai, DCPR 2034 / SRA);
- NH-5 and Pawna villas, and the Good Will hill site.

Numbers marked *median* / *p10* / *p90* come from `data/room_sizes.json` (apartment context unless noted).

## 1. Areas: what "carpet" means here

- **Carpet = RERA carpet** = the floor inside the unit's external walls, internal walls included, balconies excluded. How a drawing states it is recorded per unit as `carpet_basis` (also in `unit_plan(id)['meta']`):
  - **`outline`** (Lokhandwala, SilverSky slabs, Khar ward / office / hotel Essential rooms): the drawn carpet outline equals the stated sqft within 1%. The room polygons sum to 3-9% less, which is the internal walls.
  - **`rooms`** (SilverSky tower blocks, Khar 1BHK / studio blocks, rehab, slim towers): the stated sqft equals the room polygons within about 2%. The unit outline is the block footprint, 8-15% larger.

  `stretch_to_area` and `check.py` use the unit's own basis. For a new plan, give the brief's carpet as RERA carpet and draw the outline on the inside face of the external walls.
- **Rule-graph chain:**

  | Quantity | Formula |
  |---|---|
  | Carpet | room sum × (1 + 0.13 internal walls) |
  | FSI area | carpet × 1.13 |
  | Built-up | (carpet + balcony) × 1.10 |

- **Measured FSI / carpet on the Lokhandwala plates:** 1.145 ± 0.02 (5,695 → 6,605; 6,373 → 7,261; 7,110 → 8,021 sqft per floor).
- **Plate efficiency** (unit carpet / plate outline), by typology:

  | Typology | Efficiency |
  |---|---|
  | Double-loaded slab | 0.57-0.62 |
  | Cruciform point tower | 0.67-0.74 |
  | Compact point block | 0.61 |
  | Twin-wing slab | 0.74 |
  | Slim tower | 0.69-0.82 |
  | Small-unit blocks | 0.61-0.62 |
  | Hotel | 0.60 |
  | Rehab block | 0.45 |
  | Hospital ward | 0.39 |
  | Office floor | 0.81 |

## 2. Room sizes the drawings use (apartments)

| Room | p10 m² | median m² | p90 m² | typical size (short × long, m) | code minimum (NBC 2016) |
|---|---|---|---|---|---|
| Bedroom | 9.5 | 11.7 | 17.0 | 3.0-3.4 × 3.5-4.3 | 7.5 m², 2.1 m (9.5 m², 2.4 m if it is the main room) |
| Master bedroom | 9.9 | 10.9 | 15.2 | 3.15-3.6 × 3.75-4.2 | 9.5 m², 2.4 m |
| Living | 10.5 | 18.3 | 21.0 | 3.7 × 5.1 (rule graph seed 3.6 × 5.4) | 9.5 m², 2.4 m |
| Living + dining | 20.2 | 28.5 | 30.0 | 3.6-3.8 × 7.5 | 9.5 m², 2.4 m |
| Dining (separate) | 5.2 | 11.8 | 15.9 | 2.5 × 4.8 | – |
| Kitchen | 5.9 | 6.7 | 9.1 | 2.0 × 3.15 (1.95-2.4 wide) | 5.0 m², 1.8 m; 7.5 m², 2.1 m if it is also the dining |
| Toilet (bath + WC) | 1.7 | 2.4 | 3.7 | 1.15-1.5 × 2.0-2.45 | 2.8 m², 1.2 m combined; WC alone 1.1 m², 0.9 m |
| Utility / wash | 2.7 | 3.0 | 3.7 | 1.35-1.5 × 2.0-2.85 | – |
| Balcony | 3.5 | 4.2 | 6.8 | 1.2-1.7 deep × 3.1-4.6 | – |
| Foyer | 5.0 | 7.2 | 9.3 | 2.0 × 3.6 | – |
| Lift lobby (common) | 6.5 | 8.0 | 10.6 | 2.0 × 4.0 | – |
| Lift shaft | 2.4 | 5.0 | 7.8 | 1.6-2.6 × 1.4-2.9 (car 1.67 × 1.37 to stretcher 2.10 × 2.90) | – |
| Refuge (per floor, Mumbai) | 8.7 | 9.0 | 13.2 | 3.0 × 3.0-3.7 | – |

Many drawn toilets (1.5 × 1.1, 1.8 × 1.1) are a WC or a bath on its own, paired as two rooms. A single combined toilet below 2.8 m² is a code failure.

**Villas** (NH-5, Pawna, Good Will) are larger:

| Room | median m² | p10-p90 m² | width / depth |
|---|---|---|---|
| Bedroom | 17.7 | 15.5-24.8 | 4.0 m wide |
| Master bedroom | 24.1 | – | 4.3 × 5.6 m |
| Living | 26.1 | 19-50 | – |
| Kitchen | 14.9 | – | 3.5 × 4.3 m |
| Dress / walk-in | 9.9 | – | – |
| Study | 13.4 | – | – |
| Staff room | 9.3 | – | – |
| Toilet | 4.5 | – | 1.8 × 2.7 m |

## 3. Unit composition (from the drawn units)

| Type | Drawn sizes (sqft carpet) | Frontage × depth (m) | Rooms (m², short × long) |
|---|---|---|---|
| Studio | 272 (Khar) | 3.7 × 8.1 | studio room 17.9 (3.30 × 5.47), foyer 3.0, toilet 3.3 (1.58 × 2.12) |
| Student room | 230 (Khar) | 5.0 × 4.35 | room 13.8 (3.42 × 4.35), toilet 3.5 (1.52 × 2.36) |
| 1BHK rehab | 309 (Khar rehab) | 7.75 × 4.1 | living 10.7 (2.67 × 4.10), bed 8.7 (2.90 × 3.10), kitchen 5.2 (1.95 × 2.90), bath 1.9 + WC 2.0 |
| 1BHK compact | 340 (Khar) | 5.8 × 6.65 | living/dining 17.4 (3.70 × 5.50), bedroom 9.7 (3.09 × 3.24), toilet 3.1 |
| 1BHK | 470 (Khar) | 6.95 × 8.9 | living/dining 23.5 (5.23 × 7.68, kitchen counter inside), bedroom 10.8 (3.20 × 3.44), toilets 2.3 + 3.3 |
| 2BHK | 775 (Lokhandwala) | 10.6 × 8.6 | living/dining 33.3 (5.45 × 6.45), bedrooms 12.7 (3.05 × 4.15) + 11.6 (3.15 × 3.73), kitchen 6.3 (2.10 × 3.03), utility 2.2, toilet 3.4 |
| 2BHK | 1,010 (Merwanbaug unit drawings A / B) | – | see `images/unit_drawings/mb-2bhk-a.png` |
| 2.5BHK | 900 (Lokhandwala), 983 (SilverSky side wing) | 15.1 × 8.1; 10.4 × 11.0 | 2 bedrooms + a 6.9 m² study (2.32 × 3.05), living 24.2, kitchen 5.1, utility 2.0, balcony 4.3 |
| 3BHK | 1,107-1,471 (SilverSky), 1,127-1,300 (Lokhandwala), 1,204 (SilverSky slab) | 8.9-15.3 × 7.8-15.1 | living 30-44 (often with dining), bedrooms 10.3-20.6 (master 16-28), kitchen 5.7-13.7, utility 2.2-2.9, 2-3 toilets of 3.1-3.8, powder 1.5-2.2, balcony 4.3-4.7 |
| 3BHK full floor | 1,456-1,637 (Bandra slim towers) | 22.6 × 8.7-9.1 plate | living 15.5 (4.63 × 5.15), dining 13-24, 3 bedrooms 13.3-25.3, kitchen 4.6-6.6, utility 3.7-4.7, 3 toilets 3.7-4.5, 2 balconies 4.5 + 7.4, 4 ft passage 7-8 |
| Hotel key | 261 Essential / 343 Signature / 517 Grand (Khar hotel) | 4.0 × 6.9 (13 ft wide Signature) | bedroom + bath pod; suites at the corners |
| Ward room | 235 single / 293-334 twin (Khar hospital) | 3.6 × 6.05 module | room + WC; 2.55 m ward corridor |

The rule graph's 3BHK seed program (`rm.*`, m):

| Room | Size |
|---|---|
| Living | 3.6 × 5.4 |
| Dining | 9.0 m² |
| Foyer + passage | 7.0 m² |
| Master bedroom | 3.6 × 4.2 |
| Bedroom 2 | 3.3 × 3.6 |
| Bedroom 3 | 10.8 m² |
| Kitchen | 2.7 × 3.0 |
| Utility | 3.0 m² |
| Toilets | 3 × (1.5 × 2.4) |
| Balcony | 1.5 × 4.5 |

That sums to about 95 m² net, 107.5 m² (1,157 sqft) RERA carpet.

Typology changes the program:
- a 2BHK drops bedroom 3;
- a 2.5BHK adds a small third room (a study of 6-9 m²);
- a 3.5BHK adds a study or staff room.

## 4. Layout rules (what the drawn plans do)

**Zoning.** Entry → foyer → living/dining → balcony on the façade is the public band. Bedrooms are the private band, each on the façade and reached from a passage or the living room. Kitchen + utility form the service band, the kitchen on the façade or opening onto a utility / dry balcony that is.

**Light and air:**
- Every habitable room needs a window to the open air, or opens onto a balcony or utility that has one.
- Keep a habitable room within about 7.5 m of its window (`reg.max_room_depth`). This caps unit depth: about 8.5-12 m façade to corridor, up to 15 m for L-shaped corner units.

**Wet areas:**
- Toilets are often internal, vented to ducts (all the Mumbai towers). Keep toilets, kitchens and utilities on stacked ducts.
- The engine never moves wet stacks: a unit stretches around them.

**Doors and circulation:**
- Bedrooms open off a passage (0.9-1.3 m; "4 ft / 5 ft wide passage" on the drawings), the foyer or the living room, never through another bedroom.
- Attached toilets open from their bedroom.
- A powder or common toilet opens from the passage or foyer, not straight into the living room.

**Balconies:**
- Balconies are 1.2-1.7 m deep (Mumbai "deck" 5-6 ft).
- The utility is 1.35-1.5 m wide beside the kitchen.

**Vastu** is marked *Required* in the rule graph's seed (`un.vastu`). Typical asks: entrance N/E, kitchen SE, master bedroom SW. Treat it as a preference to ask about, not a rule.

**Growth:**
- **Widening** a unit (living or bedroom widths) lengthens the façade it takes, which lengthens the corridor, the plate and the tower footprint, and eats the gap between towers.
- **Deepening** keeps the façade and pushes the plate outward, toward the daylight-depth limit.
- **SilverSky's own ladder** (983 → 1,471 sqft): side units keep an 11.8 m depth and grow in width; end units keep a 15.0 m frontage and grow in depth.

**Mirroring.** Units in pairs about a party wall share their wet walls (Lokhandwala twin wings, Khar studio pairs).

## 5. Floor plates

| Typology | Drawn example | Plate (m) | Units / floor | Core | When to use |
|---|---|---|---|---|---|
| Cruciform point tower | SilverSky T1-T4 | 40.6-45.1 × 29.6-34.4 | 6 (4 side wings + 2 end wings) | one 5.8 × 23.3 core, 8 lifts, 2 stairs | big plots, tall towers, every unit on 2-3 façades |
| Double-loaded slab | SilverSky single / combined | 46.1 × 29.8 (6 units), 90.4 × 29.8 (12) | 6-12 | 2 cores of about 10.4 × 8.3-11.6 (3 passenger + fire / service lift each) | long narrow envelopes; lowest efficiency (0.57-0.62) |
| Compact point block | Lokhandwala sale plate | 50.5 × 29.0 | 6 | 1 core (8 lifts) | mid-size plots |
| Twin-wing slab | Lokhandwala T4/T5 | 105.1 × 29.0 | 14 (7 per wing) | 2 cores, 16 lifts | long plots; drop to 6 per wing to reopen tower gaps |
| Slim tower | Bandra gridsel / concept | 22.6 × 8.7-9.1 | 1 | 2 lifts + 1 stair (+ refuge every alternate floor at the mid-landing) | plots under about 1,000 m² |
| Small-unit block | Khar | 31.9-33.7 × 19.6-23.9 | 9-11 (1BHK / studio) | 1 core, 4-5 lifts, 2 stairs | sale towers on small plots |
| Student housing | Khar | 33.7 × 19.6 | 15 rooms | 5 lifts, 2 stairs | – |
| Hotel floor | Khar hotel | 33.7 × 29.3 (splayed to the road) | 15 keys | 4 passenger + 2 service / stretcher lifts, 2 stairs, housekeeping by the core | – |
| Rehab block | Khar rehab | 32.1 × 16.5 | 8 tenements of 309 sqft | central stair + lifts | SRA rehab |
| Hospital ward | Khar hospital | 33.3 × 26.1 | 11 rooms / 13 beds | 6 lifts, 2 stairs | ward floors 3.3 m; OT / ICU / imaging 4.2 m |
| Office floor | Khar | 33.7 × 27.4 | 2 tenancies | 5 lifts, 2 stairs | f2f 3.6 m |

**Plate shape follows the unit mix** (rule graph):
- 4 large 3BHKs make a point block;
- 6 units make a linear slab or a cruciform;
- 8 mid-size units make a pinwheel;
- one flat per floor makes a slim tower.

**Cores:**
- **Lifts** = units per floor + 2 in the drawn towers (SilverSky and Lokhandwala: 6 → 8, 7 per wing → 9, twin 14 → 16). Add one in Mumbai above 70 m. At most about 40 units per lift.
- **Stairs:** 2 above 24 m (DCPR) or the high-rise line (TN 18.3 m).
- **Risers:** 150 mm, so 22 / 24 / 28 risers for 3.3 / 3.6 / 4.2 m floor to floor.
- **Core area** ≈ lifts × 7.5 + cores × 35 + stairs × ((risers / 2 × 0.25 + 3.0) × 2.8) m², stairs × 1.55 in Mumbai above 70 m.
- **The core is fixed:** units change around it, never the reverse.

**Floor to floor:**
- 3.0-3.1 m (Khar, SilverSky) to 3.3 m (Mumbai towers, hotel, ward);
- 3.6 m office;
- 4.2 m OT / ICU;
- ground / stilt 4.5 m.

The SilverSky architect trimmed 3.3 → 3.1 m to keep the same floors under the 66 m setback step. That saved 1 m of setback on every side.

**Refuge (Mumbai):**
- Refuge floors at the 6th and every 7th floor above: `floor((N-6)/7)+1`. Bandra: 6 / 13 / 20 / 27.
- The Khar hospital has refuge floors at L7 and L14.
- Slim towers put the refuge in the stair at alternate mid-landings, 3 × 3 m.

## 6. How PIVOT adapts a drawn plan (do the same)

1. **Stretch.** Each unit stretches along its façade normal:
   - 0.85-1.2× of its drawn depth;
   - rooms crossed by the cut line grow;
   - the core box is frozen;
   - walls beyond the cut line move rigidly.
2. **Swap.** A unit whose type is not wanted is replaced by a drawn unit of a wanted type from another plate, when:
   - its frontage is within ±15%;
   - its depth is 0.85-1.2×;
   - 1-4 donors share a slot;
   - each donor reaches the lobby / corridor along at least 1 m.

   The donor is turned so its corridor side meets the slot's corridor side.
3. **Re-pick.** When the asked size is outside the stretch range, pick another plate of the same family within ±25% area.
4. **Check.** Re-check every unit:
   - room minimums;
   - light;
   - access;
   - carpet within ±5% of the brief.

## 7. Cross-scale knock-on effects (say them when you change a plan)

- **Living room +15% depth:** the unit grows → the plate grows → the tower footprint grows → the gap between towers shrinks → spacing / setback may fail.
- **More carpet per unit:** more FSI per floor (carpet × 1.13) → fewer floors for the same FSI → or more height → a bigger setback step.
- **More units per floor:** more lifts (upf + 2) → a bigger core → lower efficiency.
- **Taller floor to floor:** taller building → setback +1 m per 6 m above 30 m (TN) → a smaller envelope.
- **Member / rehab entitlement up:** longer member plates → tower gaps collapse (Lokhandwala 10.3-11.3 → 4.2-4.4 m).

  If towers get too close, drop a unit per wing: Lokhandwala T4/T5 went from 7 to 6 per wing and its gaps reopened from 2.8 to 4.7-5.7 m.
- **Parking:** demand by unit carpet (DCPR 2034 cars per flat: 0.25 under 45 m², 0.5 for 45-60, 1 for 60-90, 2 above 90, plus 25% visitors).

  Basements are cut by the drawn cores and lobbies. Over-demand goes to car lifts, stack parking or a podium.
