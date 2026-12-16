#!/usr/bin/env python3
"""svglib's everyday cases, one for each thing it draws: checked against librsvg, and written as libs/svg/svgcases.phi.

    python3 tools/svg/cases.py [--write] [--keep sheet.png]
"""
import argparse
import base64
import io
import os
import tempfile

import numpy as np
from PIL import Image

import check_svg

HEAD = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">'


def png():
    f = io.BytesIO()
    y, x = np.mgrid[0:8, 0:12]
    Image.fromarray(np.stack([x * 23, y * 36, 255 - x * 20], -1).astype(np.uint8)).save(f, 'PNG')
    return base64.b64encode(f.getvalue()).decode()


S = {
    'shapes': '<rect x="4" y="4" width="20" height="12" fill="#c33"/><rect x="30" y="4" width="28" height="16" rx="6" fill="teal"/><circle cx="16" cy="34" r="10" fill="rgb(20,90,200)"/><ellipse cx="44" cy="34" rx="16" ry="8" fill="hsl(40,80%,50%)"/><polygon points="6,60 20,48 32,60" fill="purple"/><line x1="36" y1="50" x2="60" y2="60" stroke="black" stroke-width="3"/>',
    'path': '<path d="M4 32 C4 4 32 4 32 32 S60 60 60 32 M8 50 q8 -16 16 0 t16 0 a6 4 20 1 0 12 4 z" fill="#8ac" stroke="#123" stroke-width="2"/>',
    'evenodd': '<path d="M32 4 L50 60 L4 24 H60 L14 60 Z" fill="#b40" fill-rule="evenodd"/>',
    'inherit': '<g fill="#d22" stroke="#222" stroke-width="3"><rect x="6" y="6" width="20" height="20"/><g fill="#2a2"><rect x="36" y="6" width="20" height="20"/><rect x="6" y="36" width="20" height="20" fill="none"/></g></g>',
    'current': '<g color="#06c" fill="currentColor"><rect x="4" y="4" width="24" height="24"/><g color="#c60"><rect x="34" y="4" width="24" height="24"/></g></g>',
    'joins': '<g fill="none" stroke="#333" stroke-width="7"><path d="M6 24 L16 8 L26 24"/><path d="M36 24 L46 8 L56 24" stroke-linejoin="round" stroke-linecap="round"/><path d="M6 56 L16 40 L26 56" stroke-linejoin="bevel" stroke-linecap="square"/></g>',
    'dashes': '<g fill="none" stroke="#205" stroke-width="3"><ellipse cx="32" cy="32" rx="26" ry="18" stroke-dasharray="6 3"/><path d="M4 8H60" stroke-dasharray="5" stroke-dashoffset="3"/><path d="M4 58H60" stroke-dasharray="0 6" stroke-linecap="round"/></g>',
    'move': '<path d="M40 50 l-12 0 l-4 -32 l20 0 z m0 0" fill="none" stroke="#333" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
    'linear': '<linearGradient id="a"><stop offset="0" stop-color="red"/><stop offset=".5" stop-color="#ff0" stop-opacity=".5"/><stop offset="100%" stop-color="blue"/></linearGradient><linearGradient id="b" href="#a" x1="0" y1="0" x2="10" y2="10" gradientUnits="userSpaceOnUse" spreadMethod="reflect"/><rect x="4" y="4" width="56" height="24" fill="url(#a)"/><rect x="4" y="34" width="56" height="24" fill="url(#b)"/>',
    'radial': '<radialGradient id="a" fx=".3" fy=".3"><stop stop-color="#fff"/><stop offset="1" stop-color="#039"/></radialGradient><radialGradient id="b" cx="32" cy="46" r="8" gradientUnits="userSpaceOnUse" gradientTransform="translate(32 46) scale(2 1) translate(-32 -46)" spreadMethod="repeat"><stop stop-color="#fa0"/><stop offset="1" stop-color="#039"/></radialGradient><circle cx="32" cy="16" r="14" fill="url(#a)"/><rect x="4" y="34" width="56" height="26" fill="url(#b)"/>',
    'pattern': '<pattern id="p" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(0)"><rect width="4" height="4" fill="#c22"/><rect x="4" y="4" width="4" height="4" fill="#22c"/></pattern><rect x="4" y="4" width="56" height="56" fill="url(#p)" stroke="#000"/>',
    'transforms': '<g transform="translate(32 32) rotate(30)"><rect x="-20" y="-10" width="40" height="20" fill="#393"/><rect x="-6" y="-6" width="12" height="12" transform="scale(1.5 .5) skewX(20)" fill="#fff"/></g><rect width="8" height="8" transform="matrix(1 .5 -.5 1 50 4)" fill="#639"/>',
    'use': '<defs><g id="g"><rect width="12" height="12"/><circle cx="18" cy="6" r="6" fill="#fa0"/></g></defs><use xlink:href="#g" x="4" y="4" fill="#06a"/><use href="#g" x="4" y="30" transform="scale(1.4)" fill="#a06"/>',
    'symbol': '<symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="7" fill="#274"/></symbol><use href="#s" x="4" y="4" width="24" height="24"/><use href="#s" x="30" y="30" width="30" height="16"/>',
    'nested': '<svg x="4" y="4" width="28" height="56" viewBox="0 0 10 10"><rect width="10" height="10" fill="#48c"/></svg><svg x="36" y="4" width="24" height="56" viewBox="0 0 10 10" preserveAspectRatio="xMidYMid slice"><circle cx="5" cy="5" r="5" fill="#c84"/></svg>',
    'opacity': '<g opacity=".5"><rect x="4" y="4" width="36" height="36" fill="red"/><rect x="24" y="24" width="36" height="36" fill="blue"/></g><rect x="4" y="46" width="16" height="14" fill="#000" fill-opacity=".3" stroke="#000" stroke-opacity=".6" stroke-width="4"/>',
    'clip': '<clipPath id="c"><circle cx="24" cy="24" r="16"/><rect x="36" y="36" width="20" height="20"/></clipPath><rect width="64" height="64" fill="#286" clip-path="url(#c)"/><clipPath id="d" clipPathUnits="objectBoundingBox"><path d="M0 0H1L0 1Z"/></clipPath><rect x="40" y="4" width="20" height="20" fill="#b22" clip-path="url(#d)"/>',
    'mask': '<linearGradient id="g"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="m"><rect width="64" height="64" fill="url(#g)"/></mask><rect x="4" y="4" width="56" height="26" fill="#b0c" mask="url(#m)"/><mask id="n" maskContentUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".4" fill="#fff"/></mask><g mask="url(#n)"><rect x="14" y="34" width="36" height="26" fill="#05a"/></g>',
    'css': '<style>rect{fill:#999} .a{fill:#c00} g .a{fill:#0a0} #b{fill:#00c;stroke:#000;stroke-width:2} g > rect.c{fill:#cc0} [rx]{fill:#0cc !important} /* no */ @media print{rect{fill:#000}}</style><rect x="4" y="4" width="16" height="16"/><rect class="a" x="24" y="4" width="16" height="16"/><g><rect class="x a" x="44" y="4" width="16" height="16"/><rect class="c" x="4" y="24" width="16" height="16"/></g><rect id="b" x="24" y="24" width="16" height="16"/><rect rx="5" style="fill:red" x="44" y="24" width="16" height="16"/><rect style="fill:#f0f" x="4" y="44" width="56" height="16" fill="#000"/>',
    'markers': '<marker id="m" orient="auto" markerWidth="4" markerHeight="4" refX="2" refY="2"><path d="M0 0L4 2L0 4Z" fill="#c30"/></marker><marker id="d" markerWidth="3" markerHeight="3" refX="1.5" refY="1.5"><circle cx="1.5" cy="1.5" r="1.5" fill="#03c"/></marker><path d="M8 52 L24 12 L40 44 L54 16" fill="none" stroke="#444" stroke-width="3" marker-start="url(#d)" marker-mid="url(#d)" marker-end="url(#m)"/>',
    'blur': '<filter id="f" x="-.5" y="-.5" width="2" height="2"><feGaussianBlur stdDeviation="3"/></filter><rect x="16" y="16" width="32" height="32" fill="#d40" filter="url(#f)"/>',
    'shadow': '<filter id="f" x="-.5" y="-.5" width="2" height="2"><feOffset dx="4" dy="4" in="SourceAlpha"/><feGaussianBlur stdDeviation="2"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 .4 0 0 0 .6 0"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter><circle cx="28" cy="28" r="16" fill="#fc3" filter="url(#f)"/>',
    'flood': '<filter id="f" color-interpolation-filters="sRGB"><feFlood flood-color="#08f" flood-opacity=".7" result="a"/><feComposite in="a" in2="SourceGraphic" operator="in" result="b"/><feBlend in="b" in2="SourceGraphic" mode="multiply"/></filter><circle cx="32" cy="32" r="24" fill="#fb6" filter="url(#f)"/>',
    'saturate': '<filter id="f" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".2"/></filter><filter id="h" color-interpolation-filters="sRGB"><feColorMatrix type="hueRotate" values="90"/></filter><rect x="4" y="4" width="26" height="56" fill="#e31" filter="url(#f)"/><rect x="34" y="4" width="26" height="56" fill="#e31" filter="url(#h)"/>',
    'transfer': '<filter id="f" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope=".5" intercept=".2"/><feFuncG type="gamma" exponent="2"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer></filter><rect x="4" y="4" width="56" height="56" fill="#a84" filter="url(#f)"/>',
    'blend': '<rect width="64" height="40" fill="#e90"/><circle cx="20" cy="36" r="18" fill="#39c" style="mix-blend-mode:multiply"/><circle cx="46" cy="36" r="14" fill="#39c" style="mix-blend-mode:screen"/>',
    'image': '<image x="4" y="4" width="56" height="56" preserveAspectRatio="xMinYMin" href="data:image/png;base64,%s"/>' % png(),
    'hidden': '<g display="none"><rect width="64" height="64"/></g><g visibility="hidden"><rect width="64" height="64"/><rect x="8" y="8" width="20" height="20" visibility="visible" fill="#555"/></g><switch><rect systemLanguage="xx" width="64" height="64"/><rect x="36" y="36" width="20" height="20" fill="#5a5"/></switch>',
    'units': '<g font-size="16"><rect x="1mm" y=".25cm" width="50%" height="1em" fill="#777"/><rect x="4pt" y="50%" width="2pc" height=".2in" fill="#a33"/></g>',
    'thin': '<g transform="scale(8)"><path d="M1 1H7V7" fill="none" stroke="#111" stroke-width="2" vector-effect="non-scaling-stroke"/><path d="M1 3V7H5" fill="none" stroke="#c11" stroke-width=".2"/></g>',
}
WHOLE = {
    'prefixed': '<?xml version="1.0"?><!-- c --><!DOCTYPE svg:svg [<!ENTITY col "#b5651d"><!ENTITY s "http://x">]><svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="32" height="20"><svg:rect width="32" height="20" fill="&col;"/><svg:circle cx="1&#48;" cy="10" r="6" fill="&#x23;fff"/></svg:svg>',
    'sized': '<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="96px" viewBox="0 0 100 100" preserveAspectRatio="none"><circle cx="50" cy="50" r="40" fill="#357"/></svg>',
    'no size': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 10 40 20"><rect x="12" y="12" width="36" height="16" fill="#2b7"/></svg>',
}
# what svglib does its best with, or refuses, and librsvg may not
ROUGH = {
    'unclosed': HEAD + '<g fill="#a00"><rect width="20" height="20"><rect x="30" width="20" height="20"/></svg>',
    'cut': HEAD + '<rect width="40" height="40" fill="#0a0"/><circle cx="50" cy="50" r="1',
    'wrong path': HEAD + '<path d="M4 4 H40 V40 L oops 9 9" fill="#00a"/></svg>',
    'itself': HEAD + '<g id="a"><use href="#a"/><rect width="30" height="30" fill="#777"/></g></svg>',
    'not one': '<html><svg/></html>',
    'empty': '<svg',
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--write', action='store_true')
    ap.add_argument('--keep')
    a = ap.parse_args()
    cases = [(n, HEAD + t + '</svg>') for n, t in S.items()] + list(WHOLE.items())
    exe, rs, bad, sheet = check_svg.build(), check_svg.Rsvg(), 0, []
    with tempfile.TemporaryDirectory() as d:
        files = []
        for i, (n, t) in enumerate(cases):
            files.append('%s/%d.svg' % (d, i))
            open(files[-1], 'w', encoding='utf8').write(t)
        for (n, t), (w, h, ms, px) in zip(cases, check_svg.ours(exe, files, 128, '')):
            want = rs.draw(t.encode(), w, h)
            if want is None or px is None or isinstance(px, str):
                print('%-12s NOT DRAWN by %s' % (n, 'librsvg' if want is None else 'svglib'))
                bad += 1
                continue
            far = np.abs(px - want.astype(np.int32)).max(-1)
            part = (far > 48).mean() * 100
            print('%-12s mean %5.2f  far apart %5.2f%%%s' % (n, far.mean(), part, '  <<<' if part > 1 or far.mean() > 3 else ''))
            bad += part > 1 or far.mean() > 3
            sheet.append((px, want))
    if a.keep:
        im = np.full(((len(sheet) + 5) // 6 * 134, 6 * 266, 3), 255, np.uint8)
        for i, pair in enumerate(sheet):
            for j, p in enumerate(pair):
                p = p.astype(np.int32)
                p = np.clip(p[..., [2, 1, 0]] + 235 * (255 - p[..., 3:]) // 255, 0, 255)
                y, x = i // 6 * 134, i % 6 * 266 + j * 130
                im[y:y + p.shape[0], x:x + p.shape[1]] = p
        Image.fromarray(im).save(a.keep)
    if a.write:
        every = cases + list(ROUGH.items())
        with open(os.path.join(check_svg.REPO, 'libs/svg/svgcases.phi'), 'w', encoding='utf8') as f:
            f.write("# test_svg's drawings, one for each thing svglib draws: made by tools/svg/cases.py, which checks them against\n# librsvg's.\n\nphi.SvgCases:Library\n{\n\tstr names:\n")
            f.write('\n'.join("\t\t'%s'" % n for n, _ in every) + ';\n\tstr files:\n')
            f.write('\n'.join("\t\t'%s'" % t.replace("'", '"') for _, t in every) + ';\n}\n')
        print(len(every), 'cases written')
    print('%d wrong' % bad)
    return 1 if bad else 0


if __name__ == '__main__':
    raise SystemExit(main())
