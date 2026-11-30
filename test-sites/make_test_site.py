"""Write pivot-test-site-01.dxf: an irregular 9-sided test plot (20,662 sqm) for PIVOT Studio.

    python -P make_test_site.py
"""
import os
import ezdxf

SITE = [(0, 0), (146, 0), (163, 58), (151, 112), (112, 150), (66, 147), (63, 122), (24, 127), (-9, 70)]
HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    doc = ezdxf.new('R2010', setup=True)
    doc.units = ezdxf.units.M
    msp = doc.modelspace()
    for name, color in (('SITE-BOUNDARY', 1), ('ROAD', 8), ('NOTE', 7)):
        doc.layers.add(name, color=color)
    msp.add_lwpolyline(SITE, close=True, dxfattribs={'layer': 'SITE-BOUNDARY'})
    msp.add_line((-20, -6), (170, -6), dxfattribs={'layer': 'ROAD'})
    msp.add_text('24 M WIDE ROAD', height=3, dxfattribs={'layer': 'ROAD'}).set_placement((50, -12))
    msp.add_text('EXISTING STRUCTURE (EXCLUDED)', height=2, dxfattribs={'layer': 'NOTE'}).set_placement((26, 133))
    out = os.path.join(HERE, 'pivot-test-site-01.dxf')
    doc.saveas(out)
    print('wrote', out)


if __name__ == '__main__':
    main()
