"""Room labels with their sizes, read from the texts of an exported sheet (data/sheets/<id>.js).

Three ways a drawing writes a room size, all read here:
- name and size in one text: "BEDROOM 3.75 X 3.50 12'4" X 11'6"", "LIVING/DINING ROOM 7.51 X 4.26";
- the name, with the size as its own text just below it: "LIVING" + "2.6x4.05" (Khar rehab);
- imperial only: "BEDROOM 11'0" X 14'0"".

Every label gets a canonical room type (bedroom, master_bedroom, living, kitchen, toilet, ...). Used by build_handover.py
for the room-size statistics.
"""
import math, re

FT = 0.3048
TYPES = [  # first match wins
    ('lift_lobby', r'LIFT\s*LOBBY|STAIR(CASE)?\s*LOBBY|COMMON\s*LOBBY'),
    ('lift', r'\bP\.?\s*LIFT\b|\bLIFT\b|STRETCHER|SERVICE\s*LIFT'),
    ('staircase', r'STAIR'),
    ('refuge', r'REFUGE'),
    ('master_bedroom', r'MASTER\s*BED|\bM\.?\s*BED|\bMBR\b'),
    ('living_dining', r'LIVING\s*[/&+-]\s*DINING|LIVING\s+AND\s+DINING|LIV\.?\s*/\s*DIN'),
    ('bedroom', r'BED\s*R(OO)?M|BEDROOM|\bBED\b|KIDS?\s*ROOM|CHILDREN|GUEST\s*BED'),
    ('living', r'LIVING|DRAWING\s*ROOM|\bLOUNGE\b|FAMILY'),
    ('dining', r'DINING'),
    ('kitchen', r'KITCHEN|\bKIT\b'),
    ('toilet', r'TOILET|\bBATH|\bW\.?\s*C\b|POWDER|\bT\.?\s*&\s*B\b'),
    ('utility', r'UTILITY|\bWASH\b|DRY\s*BALC|SERVICE\s*BALC'),
    ('balcony', r'BALCONY|\bDECK\b|SIT\s*-?\s*OUT|VERANDAH'),
    ('foyer', r'FOYER|ENTRANCE|\bENTRY\b'),
    ('passage', r'PASSAGE|CORRIDOR'),
    ('study', r'STUDY|HOME\s*OFFICE'),
    ('pooja', r'POOJA|PUJA|PRAYER|MANDIR'),
    ('store', r'STORE\b|STORAGE'),
    ('dress', r'DRESS|WALK\s*-?\s*IN|WARDROBE'),
    ('servant', r'SERVANT|\bMAID|STAFF\s*ROOM'),
    ('pantry', r'PANTRY'),
    ('studio', r'STUDIO'),
    ('student_room', r'STUDENT'),
    ('ward_room', r'WARD|PATIENT|ISOLATION'),
    ('office', r'OFFICE|WORK\s*STATION|CABIN|CONFERENCE|MEETING'),
    ('shop', r'\bSHOP|RETAIL'),
]
TRX = [(t, re.compile(r, re.I)) for t, r in TYPES]
NUM = r'(\d{1,2}(?:\.\d{1,3})?)'
METRIC = re.compile(NUM + r'\s*(?:M\b|MT\b|MTS\b)?\s*[xX×*]\s*' + NUM + r'(?!\s*\d)')
MM = re.compile(r'\b(\d{3,5})\s*[xX×*]\s*(\d{3,5})\b')
IMP = re.compile(r"(\d{1,2})\s*'\s*-?\s*(\d{1,2}(?:\.\d+)?)?\s*(?:\"|'')?\s*[xX×*]\s*(\d{1,2})\s*'\s*-?\s*(\d{1,2}(?:\.\d+)?)?")
DIMS_ONLY = re.compile(r'^\s*' + NUM + r'\s*[xX×*]\s*' + NUM + r'\s*$')


def room_type(s):
    return next((t for t, rx in TRX if rx.search(s)), None)


def size_of(s):
    """(short, long) side in metres and the unit system it was written in, or None."""
    m = METRIC.search(s)
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if 0.6 <= a <= 25 and 0.6 <= b <= 25:
            return tuple(sorted((a, b))), 'm'
    m = MM.search(s)
    if m:
        a, b = int(m.group(1)) / 1000, int(m.group(2)) / 1000
        if 0.6 <= a <= 25 and 0.6 <= b <= 25:
            return tuple(sorted((a, b))), 'mm'
    m = IMP.search(s)
    if m:
        a = (int(m.group(1)) + float(m.group(2) or 0) / 12) * FT; b = (int(m.group(3)) + float(m.group(4) or 0) / 12) * FT
        if 0.6 <= a <= 25 and 0.6 <= b <= 25:
            return tuple(sorted((round(a, 3), round(b, 3)))), 'ft'
    return None


def labels_of_sheet(s, pair_dist=1.2):
    """[{project, sheet, text, type, w, d, area, written, x, y}] for every sized room label on one sheet (metres)."""
    T = [(str(t[0]), t[1] / 100, t[2] / 100) for t in s['texts']]
    dims = [(i, x, y, DIMS_ONLY.match(txt)) for i, (txt, x, y) in enumerate(T)]
    dims = [(i, x, y, m) for i, x, y, m in dims if m]
    used, out = set(), []
    for i, (txt, x, y) in enumerate(T):
        t = room_type(txt)
        if not t:
            continue
        z = size_of(txt)
        if z is None:  # name alone: take the nearest size text just below or beside it
            near = sorted((math.hypot(dx - x, dy - y), j, m) for j, dx, dy, m in dims if j not in used and math.hypot(dx - x, dy - y) <= pair_dist and dy <= y + 0.3)
            if not near:
                continue
            _, j, m = near[0]; used.add(j)
            a, b = float(m.group(1)), float(m.group(2))
            if not (0.6 <= a <= 25 and 0.6 <= b <= 25):
                continue
            z = (tuple(sorted((a, b))), 'm'); txt = f'{txt} {T[j][0]}'
        (w, d), unit = z
        out.append(dict(project=s.get('project', ''), sheet=s['id'], text=' '.join(txt.split())[:90], type=t, w=round(w, 3), d=round(d, 3), area=round(w * d, 2), written=unit, x=round(x, 2), y=round(y, 2)))
    return out
