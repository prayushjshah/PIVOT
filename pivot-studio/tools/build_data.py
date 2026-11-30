"""Bundle PIVOT Studio data files.

    python tools/build_data.py            # catalog.js (sheet index) + rules.js (rule graph for the app engine)

The sheet files themselves (data/sheets/*.js, data/catalog/<key>.json) come from the sheet pipeline in tools/sheets/:

    python -P tools/sheets/flatten.py ../cad-dxf/<file>.dxf ../cad-build/flat/<key>.pkl --mm|--m
    python -P tools/sheets/sheets_detect.py ../cad-build/flat/<key>.pkl --json ../cad-build/sheets/<key>.detect.json
    python -P tools/sheets/export_sheets.py <key> data
"""
import json, os, glob

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
DATA = os.path.join(APP, 'data')
RULES = os.path.join(APP, '..', 'pivot-rules', 'rules', 'pivot_rules.json')
PROJECT_NAMES = {
    'silversky': 'SilverSky — Padi, Chennai', 'lokhandwala': 'Lokhandwala — Mumbai', 'merwanbaug': 'Merwanbaug — Mumbai',
    'bandra': 'Bandra feasibility', 'bandra-gridsel': 'Bandra gridsel', 'khar-design': 'Khar design (SRA)', 'khar-hospital': 'Khar hospital',
    'nh5': 'NH-5 Terrum villas', 'pawna': 'Pawna villas', 'goodwill': 'Good Will — Kotagiri',
    'khar-hotel': 'Khar hotel + rehab (new setbacks, option 3)', 'bandra-concept': 'Bandra plot concept (14-09-2026)',
}


def main():
    sheets, classes = [], None
    for f in sorted(glob.glob(os.path.join(DATA, 'catalog', '*.json'))):
        c = json.load(open(f, encoding='utf-8'))
        classes = classes or c['classes']
        sheets += c['sheets']
    order = list(PROJECT_NAMES)
    sheets.sort(key=lambda s: (order.index(s['project']) if s['project'] in order else 99, s['id']))
    cat = dict(projects=[dict(id=k, name=v) for k, v in PROJECT_NAMES.items()], classes=classes, sheets=sheets)
    with open(os.path.join(DATA, 'catalog.js'), 'w', encoding='utf-8') as f:
        f.write('window.PIVOT_CATALOG = ' + json.dumps(cat, separators=(',', ':'), ensure_ascii=False) + ';\n')
    rules = json.load(open(RULES, encoding='utf-8'))
    with open(os.path.join(DATA, 'rules.js'), 'w', encoding='utf-8') as f:
        f.write('window.PIVOT_RULES = ' + json.dumps(rules, separators=(',', ':'), ensure_ascii=False) + ';\n')
    print(f'catalog: {len(sheets)} sheets; rules: {len(rules["nodes"])} nodes / {len(rules["edges"])} relations')


if __name__ == '__main__':
    main()
