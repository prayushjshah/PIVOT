"""PIVOT rule store: move rules between the editor HTML and the canonical JSON.

    python pivot_rules.py extract <edited.html> [--into rules/pivot_rules.json]
        Pull the embedded rules out of an HTML saved from the editor, show what changed
        against the current rules file, archive the old file in rules/history/, and save.
    python pivot_rules.py inject [--rules rules/pivot_rules.json] [--html PIVOT_rule_graph.html]
        Write the rules JSON into the editor HTML (in place) and refresh PIVOT Studio's copy (../pivot-studio/data/rules.js).
    python pivot_rules.py diff <a.json|a.html> <b.json|b.html>
        Print node / relation differences between two rule sets.
    python pivot_rules.py summary [<rules.json|.html>]
        Counts by scale, kind, relation type, source and status.
"""
import argparse
import datetime as dt
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RULES = os.path.join(HERE, 'rules', 'pivot_rules.json')
HTML = os.path.join(HERE, 'PIVOT_rule_graph.html')
OPEN = '<script id="pivot-data" type="application/json">'
CLOSE = '</' + 'script>'


def read_any(path):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    if path.lower().endswith(('.html', '.htm')):
        i = text.find(OPEN)
        if i < 0:
            sys.exit(f'{path}: no embedded pivot-data block found')
        j = text.find(CLOSE, i)
        text = text[i + len(OPEN):j]
    return json.loads(text)


def write_json(data, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')


def inject(data, html_path):
    with open(html_path, encoding='utf-8') as f:
        text = f.read()
    i = text.find(OPEN)
    j = text.find(CLOSE, i)
    if i < 0 or j < 0:
        sys.exit(f'{html_path}: no embedded pivot-data block found')
    blob = json.dumps(data, ensure_ascii=False, indent=1).replace('<', '\\u003c')
    text = text[:i + len(OPEN)] + '\n' + blob + '\n' + text[j:]
    with open(html_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


FIELDS_N = ('label', 'scale', 'group', 'kind', 'unit', 'value', 'formula', 'options', 'min', 'max', 'desc', 'status')
FIELDS_E = ('from', 'to', 'type', 'sign', 'rule', 'threshold', 'confidence', 'source', 'status', 'notes')


def diff(a, b):
    out = []
    for kind, key, fields in (('node', 'nodes', FIELDS_N), ('relation', 'edges', FIELDS_E)):
        A = {x['id']: x for x in a.get(key, [])}
        B = {x['id']: x for x in b.get(key, [])}
        for i in sorted(B.keys() - A.keys()):
            x = B[i]
            desc = x.get('label') or f"{x.get('from')} -> {x.get('to')}: {x.get('rule', '')}"
            out.append(f'+ {kind} {i}: {desc}')
        for i in sorted(A.keys() - B.keys()):
            x = A[i]
            desc = x.get('label') or f"{x.get('from')} -> {x.get('to')}"
            out.append(f'- {kind} {i}: {desc}')
        for i in sorted(A.keys() & B.keys()):
            ch = [f'{f}: {A[i].get(f)!r} -> {B[i].get(f)!r}' for f in fields if A[i].get(f) != B[i].get(f)]
            if ch:
                out.append(f'~ {kind} {i}: ' + '; '.join(ch))
    return out


def summary(d):
    from collections import Counter
    print(f"{d.get('meta', {}).get('name')} v{d.get('meta', {}).get('version')} updated {d.get('meta', {}).get('updated')}")
    print('nodes', len(d['nodes']), dict(Counter(n['scale'] for n in d['nodes'])))
    print('  kinds', dict(Counter(n.get('kind') for n in d['nodes'])))
    print('relations', len(d['edges']), dict(Counter(e['type'] for e in d['edges'])))
    print('  sources', dict(Counter(e.get('source') for e in d['edges'])))
    print('  status', dict(Counter(e.get('status') for e in d['edges'])))
    print('projects', len(d.get('projects', [])), '| scenarios', len(d.get('scenarios', [])), '| logged edits', len(d.get('changelog', [])))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('extract'); p.add_argument('html'); p.add_argument('--into', default=RULES)
    p = sub.add_parser('inject'); p.add_argument('--rules', default=RULES); p.add_argument('--html', default=HTML)
    p = sub.add_parser('diff'); p.add_argument('a'); p.add_argument('b')
    p = sub.add_parser('summary'); p.add_argument('path', nargs='?', default=RULES)
    a = ap.parse_args()

    if a.cmd == 'extract':
        new = read_any(a.html)
        if os.path.exists(a.into):
            old = read_any(a.into)
            changes = diff(old, new)
            print(f'{len(changes)} change(s) vs {a.into}:')
            print('\n'.join(changes) or '  (none)')
            hist = os.path.join(os.path.dirname(a.into), 'history')
            os.makedirs(hist, exist_ok=True)
            stamp = dt.datetime.now().strftime('%Y%m%d-%H%M%S')
            shutil.copy2(a.into, os.path.join(hist, f'pivot_rules-{stamp}.json'))
        log = new.get('changelog', [])
        if log:
            print(f'\nEditor log ({len(log)} entries), latest 15:')
            for c in log[-15:]:
                print(f"  {c.get('t', '')[:19]} {c.get('op')} {c.get('label') or c.get('id')}"
                      + (f" [{c.get('field')}: {c.get('from')!r} -> {c.get('to')!r}]" if c.get('field') else ''))
        write_json(new, a.into)
        print(f'\nsaved -> {a.into}')
    elif a.cmd == 'inject':
        data = read_any(a.rules)
        inject(data, a.html)
        print(f'injected {a.rules} -> {a.html}')
        studio = os.path.join(HERE, '..', 'pivot-studio', 'data', 'rules.js')
        if os.path.isdir(os.path.dirname(studio)):
            with open(studio, 'w', encoding='utf-8') as f:
                f.write('window.PIVOT_RULES = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
            print(f'refreshed PIVOT Studio rules -> {os.path.normpath(studio)}')
    elif a.cmd == 'diff':
        print('\n'.join(diff(read_any(a.a), read_any(a.b))) or '(no differences)')
    elif a.cmd == 'summary':
        summary(read_any(a.path))


if __name__ == '__main__':
    main()
