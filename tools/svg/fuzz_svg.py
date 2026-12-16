#!/usr/bin/env python3
"""Damage real SVG files, and make a few that mean harm, and see that svglib draws or refuses every one, soon.

    python3 tools/svg/fuzz_svg.py DIR ... [--files 300] [--each 10]
"""
import argparse
import glob
import os
import random
import tempfile

from check_svg import build, ours

HEAD = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">'


def bombs():
    uses = ''.join('<g id="a%d">%s</g>' % (i, '<use xlink:href="#a%d"/>' % (i + 1) * 10) for i in range(12))
    yield 'uses', HEAD + '<defs>' + uses + '<rect id="a12" width="90" height="90"/></defs><use xlink:href="#a0"/></svg>'
    yield 'self', HEAD + '<g id="a"><use xlink:href="#a"/><rect width="9" height="9"/></g><g id="b"><use xlink:href="#c"/></g><g id="c"><use xlink:href="#b"/></g></svg>'
    yield 'deep', HEAD + '<g>' * 400 + '<rect width="50" height="50"/>' + '</g>' * 400 + '</svg>'
    yield 'deeper', HEAD + '<g>' * 100000 + '</svg>'
    yield 'layers', HEAD + '<g opacity=".9">' * 300 + '<rect width="50" height="50"/></svg>'
    yield 'entities', '<!DOCTYPE svg [' + ''.join('<!ENTITY e%d "%s">' % (i, 'x' * 5000) for i in range(60)) + ']>' + HEAD + '<text>' + '&e1;' * 60000 + '</text></svg>'
    yield 'patterns', HEAD + ''.join('<pattern id="p%d" width=".01" height=".01"><rect width="50" height="50" fill="url(#p%d)"/></pattern>' % (i, (i + 1) % 8) for i in range(8)) + '<rect width="100" height="100" fill="url(#p0)"/></svg>'
    yield 'masks', HEAD + '<mask id="m" mask="url(#n)"><rect width="50" height="50" mask="url(#m)"/></mask><mask id="n" mask="url(#m)"><rect width="9" height="9"/></mask><clipPath id="c" clip-path="url(#c)"><rect width="50" height="50" clip-path="url(#c)"/></clipPath><rect width="50" height="50" mask="url(#m)" clip-path="url(#c)"/></svg>'
    yield 'markers', HEAD + '<marker id="m" orient="auto" markerWidth="50" markerHeight="50"><path d="M0 0 L5 5 L9 0" stroke="red" marker-mid="url(#m)" marker-end="url(#n)"/></marker><marker id="n"><path d="M0 0h9v9" marker-end="url(#m)"/></marker><path stroke="red" marker-mid="url(#m)" d="M0 0' + 'l3 2 2 1' * 3000 + '"/></svg>'
    yield 'blur', HEAD + '<filter id="f" x="-1e9" y="-1e9" width="1e12" height="1e12">' + '<feGaussianBlur stdDeviation="1e9"/>' * 30 + '</filter><rect width="50" height="50" filter="url(#f)"/></svg>'
    yield 'dashes', HEAD + '<path d="M-1e9 5 H1e9" stroke="red" stroke-width="3" stroke-dasharray=".001 .001"/></svg>'
    yield 'huge', HEAD + '<path d="M-1e300 5 L1e300 1e300 Q9e99 1e308 3 3 A1e300 1e-300 5 1 0 9 9" stroke="red" stroke-width="1e200"/><rect width="1e308" height="1e308" rx="1e307"/><circle r="1e300" transform="scale(1e200) rotate(1e300)"/></svg>'
    yield 'gradients', HEAD + '<linearGradient id="a" xlink:href="#b"/><linearGradient id="b" xlink:href="#a"/><radialGradient id="c" r="0"><stop/></radialGradient><rect fill="url(#a)" stroke="url(#c)" width="50" height="50"/></svg>'
    yield 'css', HEAD + '<style>' + '* * * * * * * * * * g rect{fill:red}' * 200 + '@media{{{</style>' + '<g>' * 60 + '<rect width="50" height="50"/>' * 50 + '</svg>'
    yield 'size', '<svg width="1e9" height="1e-9"><rect width="5" height="5"/></svg>'
    yield 'shapes', HEAD + '<rect width="100" height="100" opacity=".5"/>' * 200000 + '</svg>'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--files', type=int, default=300)
    ap.add_argument('--each', type=int, default=10)
    ap.add_argument('--font', default='')
    a = ap.parse_args()
    exe, bad = build(), 0
    with tempfile.TemporaryDirectory() as d:
        for name, text in bombs():
            p = '%s/%s.svg' % (d, name)
            open(p, 'w').write(text)
            w, h, ms, px = ours(exe, [p], 256, a.font)[0]
            print('%-10s %s in %d ms' % (name, 'STOPPED' if isinstance(px, str) else 'refused' if px is None else 'drawn', ms))
            bad += isinstance(px, str) or ms > 20000
        r, files = random.Random(7), []
        for p in a.paths:
            files += sorted(glob.glob(p + '/**/*.svg', recursive=True))
        every = []
        for f in r.sample(files, min(a.files, len(files))):
            b = open(f, 'rb').read()
            for i in range(a.each if len(b) > 20 else 0):
                c = bytearray(b)
                how = r.randrange(5)
                if how == 0:
                    c = c[:r.randrange(len(c))]
                elif how == 1:
                    for _ in range(r.randrange(1, 20)):
                        c[r.randrange(len(c))] = r.randrange(256)
                elif how == 2:
                    for _ in range(r.randrange(1, 12)):
                        c[r.randrange(len(c))] = ord(r.choice('<>"\'/=&;#()-.0129eE% ,{}:'))
                elif how == 3:
                    x, y = sorted(r.randrange(len(c)) for _ in range(2))
                    c[x:y] = b''
                else:
                    x = r.randrange(len(c))
                    y = min(len(c), x + r.randrange(1, 400))
                    c[y:y] = c[x:y] * r.randrange(1, 30)
                p = '%s/%d.svg' % (d, len(every))
                open(p, 'wb').write(c)
                every.append(p)
        res = ours(exe, every, 96, a.font)
        drawn = sum(x[3] is not None and not isinstance(x[3], str) for x in res)
        stopped = [p for p, x in zip(every, res) if isinstance(x[3], str)]
        print('%d damaged files: %d drawn, %d refused, %d stopped it; the slowest %d ms' % (len(every), drawn, len(every) - drawn - len(stopped), len(stopped), max(x[2] for x in res)))
        for p in stopped[:5]:
            keep = os.path.join(os.path.dirname(exe), 'stopped_' + os.path.basename(p))
            open(keep, 'wb').write(open(p, 'rb').read())
            print('kept', keep)
        bad += len(stopped)
    return 1 if bad else 0


if __name__ == '__main__':
    raise SystemExit(main())
