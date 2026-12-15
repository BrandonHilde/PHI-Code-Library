#!/usr/bin/env python3
"""av1_hbd.py: writes libs/media/medialib/av1filter16.phi and av1inter16.phi, AV1's in-loop filters
(deblocking, CDEF, superres, loop restoration) and inter prediction for pictures of more than 8 bits,
from av1filter.phi and av1inter.phi.

The filters are written for any BitDepth (thresholds, clipping and rounding all follow it); only their
samples' type is 8 bits. So MdAv1Filter16 is MdAv1Filter with u16 samples: every ptr<u8> to samples a
ptr<u16>, every sample stored as u16, every step through memory twice as many bytes (PHI's pointer sums
count bytes), and buffers' sizes counted in bytes as before. MdAv1Filter's entry points pass a frame of
more than 8 bits on to it (the lines after "# (more than 8 bits: ..." are left out here).

Inter prediction is the same, but only its methods that touch a picture's samples are copied
(MdAv1Inter16: INTER_METHODS); the rest, and the masks (u8 whatever the bit depth), stay MdAv1Inter's.

Each change below must match the 8-bit file: when one doesn't, av1filter.phi has changed there, and
this says so rather than write a filter that's wrong. Run it again after any change to av1filter.phi:

    python3 tools/media/av1_hbd.py
"""
import os
import re
import sys

MARK = '# (more than 8 bits: av1'

# (old, new): exact changes, each made wherever it's found (and it must be found)
FILTER_CHANGES = [
    # pointer sums: bytes, two a sample
    ('ptr<u8> q: d.cur.plane:plane + yP * stride + xP;',
     'ptr<u16> q: (d.cur.plane:plane + (yP * stride + xP) * 2) as ptr<u16>;'),
    ('ptr<u8> s: q + i * along;', 'ptr<u16> s: q + i * along * 2;'),
    ('ptr<u8> src: d.flt_pre:0 + (r << MdAv1Tables.MI_SIZE_LOG2) * stride + (c << MdAv1Tables.MI_SIZE_LOG2);',
     'ptr<u16> src: (d.flt_pre:0 + ((r << MdAv1Tables.MI_SIZE_LOG2) * stride + (c << MdAv1Tables.MI_SIZE_LOG2)) * 2) as ptr<u16>;'),
    ('ptr<u8> line: src + i * stride;', 'ptr<u16> line: src + i * stride * 2;'),
    ('ptr<u8> src: d.flt_pre:plane;', 'ptr<u16> src: d.flt_pre:plane as ptr<u16>;'),
    ('ptr<u8> dst: d.cur.plane:plane;', 'ptr<u16> dst: d.cur.plane:plane as ptr<u16>;'),
    ('call cdef_inside: src + y0 * stride + x0 dst + y0 * stride + x0 stride',
     'call cdef_inside: src + (y0 * stride + x0) * 2 dst + (y0 * stride + x0) * 2 stride'),
    ('ptr<u8> s: src + i * stride;', 'ptr<u16> s: src + i * stride * 2;'),
    ('ptr<u8> o: dst + i * stride;', 'ptr<u16> o: dst + i * stride * 2;'),
    ('ptr<u8> at_: s + j;', 'ptr<u16> at_: s + j * 2;'),
    ('call upscale_row: d d.cur.plane:plane + y * stride maxX',
     'call upscale_row: d (d.cur.plane:plane + y * stride * 2) as ptr<u16> maxX'),
    ('call upscale_row: d d.flt_pre:plane + y * stride maxX',
     'call upscale_row: d (d.flt_pre:plane + y * stride * 2) as ptr<u16> maxX'),
    ('ptr<u8> line: d.flt_line;', 'ptr<u16> line: d.flt_line as ptr<u16>;'),
    ('call Mem.Copy: line row (maxX + 1) as u32;',
     'call Mem.Copy: line as ptr<u8> row as ptr<u8> ((maxX + 1) * 2) as u32;'),
    ('if d.flt_line_size < maxX + 1', 'if d.flt_line_size < (maxX + 1) * 2'),
    ('d.flt_line is new u8[maxX + 1];', 'd.flt_line is new u8[(maxX + 1) * 2];'),
    ('d.flt_line_size is maxX + 1;', 'd.flt_line_size is (maxX + 1) * 2;'),
    ('ptr<u8> cdefF: d.flt_src:plane;', 'ptr<u16> cdefF: d.flt_src:plane as ptr<u16>;'),
    ('currF is d.flt_pre:plane;', 'currF is d.flt_pre:plane as ptr<u16>;'),
    ('d.cur.plane:plane stride;', 'd.cur.plane:plane as ptr<u16> stride;'),
    ('line is line + yy * stride;', 'line is line + yy * stride * 2;'),
    ('ptr<u8> res: dst + (y + r) * stride + x;', 'ptr<u16> res: dst + ((y + r) * stride + x) * 2;'),
    ('ptr<u8> res: dst + (y + i) * stride + x;', 'ptr<u16> res: dst + ((y + i) * stride + x) * 2;'),
    # a plane's bytes
    ('i64 n: (stride as i64) * rows;', 'i64 n: (stride as i64) * rows * 2;'),
]


INTER_METHODS = ['predict_inter', 'Unscaled', 'block_inter', 'block_warp',
                 'overlapped_motion_compensation', 'predict_overlap', 'mask_blend']

INTER_CHANGES = [
    ('ptr<u8> dst: pic.plane:plane + y * stride + x;',
     'ptr<u16> dst: (pic.plane:plane + (y * stride + x) * 2) as ptr<u16>;'),
    ('ptr<u8> o: dst + i * stride;', 'ptr<u16> o: dst + i * stride * 2;'),
    ('ptr<u8> row: src + sr * stride;', 'ptr<u16> row: src + sr * stride * 2;'),
    ('ptr<u8> from: row + px0;', 'ptr<u16> from: row + px0 * 2;'),
    ('ptr<u8> src: refp.plane:plane;', 'ptr<u16> src: refp.plane:plane as ptr<u16>;'),
    ('ptr<u8> q: row + px;', 'ptr<u16> q: row + px * 2;'),
    ('ptr<u8> dst: pic.plane:plane + predY * stride + predX;',
     'ptr<u16> dst: (pic.plane:plane + (predY * stride + predX) * 2) as ptr<u16>;'),
    ('ptr<u8> dst: pic.plane:plane + dstY * stride + dstX;',
     'ptr<u16> dst: (pic.plane:plane + (dstY * stride + dstX) * 2) as ptr<u16>;'),
    ('ptr<u8> o: dst + y * stride;', 'ptr<u16> o: dst + y * stride * 2;'),
    ('[Unscaled: ptr<u8> src: 0;', '[Unscaled: ptr<u16> src: 0;'),
]


def without_marked(s):
    """s without its passing on to the 16-bit forms: each MARK line, then "if ...", its body and ";;"."""
    lines = s.split('\n')
    out = []
    i = 0
    while i < len(lines):
        if lines[i].strip().startswith(MARK):
            indent = len(lines[i + 1]) - len(lines[i + 1].lstrip('\t'))
            i += 2
            while not (lines[i].strip() == ';;' and len(lines[i]) - len(lines[i].lstrip('\t')) == indent):
                i += 1
            i += 1
            continue
        out.append(lines[i])
        i += 1
    return '\n'.join(out)


def change(s, changes, name):
    for old, new in changes:
        if old not in s:
            sys.exit('av1_hbd: %s has changed: not found: %s' % (name, old))
        s = s.replace(old, new)
    return s


def methods(s):
    """name: text of each method of the file's class (from its "[name:" line to its "[end")."""
    out = {}
    for m in re.finditer(r'^\t\[(\w+)(?::[^\n]*)?\]\n.*?^\t\[end[^\n]*\]\n', s, re.M | re.S):
        out[m.group(1)] = m.group(0)
    return out


def inter(lib):
    src = without_marked(open(os.path.join(lib, 'av1inter.phi')).read())
    have = methods(src)
    consts = re.findall(r'^\tconst \w+ (\w+):', src, re.M)
    body = []
    for name in INTER_METHODS:
        if name not in have:
            sys.exit('av1_hbd: av1inter.phi has no method ' + name)
        t = have[name]
        # what isn't copied is MdAv1Inter's
        for other in have:
            if other not in INTER_METHODS:
                t = re.sub(r'(call |\()%s:' % other, r'\1MdAv1Inter.%s:' % other, t)
        for c in consts:
            t = re.sub(r'(?<![\w.])%s\b' % c, 'MdAv1Inter.' + c, t)
        body.append(t)
    s = '\n'.join(body)
    s = change(s, INTER_CHANGES, 'av1inter.phi')
    s = s.replace(' as u8;', ' as u16;')
    # (the masks stay u8: the one pointer to them in these methods)
    s = s.replace('ptr<u8> mask: d.Mask;', 'ptr<u8> MASK_KEEP: d.Mask;')
    left = [l.strip() for l in s.split('\n') if 'ptr<u8>' in l and 'as ptr<u8>' not in l and 'MASK_KEEP' not in l]
    if left:
        sys.exit('av1_hbd: a pointer to 8-bit samples left in av1inter16: ' + left[0])
    s = s.replace('ptr<u8> MASK_KEEP: d.Mask;', 'ptr<u8> mask: d.Mask;')
    head = ('# medialib: AV1\'s inter prediction for pictures of more than 8 bits (u16 samples): av1inter.phi\'s\n'
            '# methods that touch samples, written by tools/media/av1_hbd.py from it (don\'t edit by hand: change\n'
            '# av1inter.phi and run that). The rest, and the masks, are MdAv1Inter\'s.\n\n'
            'use memory.mem;\nuse medialib.av1tables;\nuse medialib.av1state;\nuse medialib.av1bits;\n\n'
            'phi.MdAv1Inter16:Library\n{\n')
    path = os.path.join(lib, 'av1inter16.phi')
    with open(path, 'w') as f:
        f.write(head + s + '}\n')
    print('wrote', path)


def main():
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    lib = os.path.join(root, 'libs', 'media', 'medialib')
    s = without_marked(open(os.path.join(lib, 'av1filter.phi')).read())
    s = change(s, FILTER_CHANGES, 'av1filter.phi')

    # every other sample: u16
    s = re.sub(r'(?<!as )ptr<u8>', 'ptr<u16>', s)
    s = s.replace(' as u8;', ' as u16;')
    left = [l for l in s.split('\n') if 'as u8' in l]
    if left:
        sys.exit('av1_hbd: a sample stored as u8 left: ' + left[0].strip())

    s = s.replace('phi.MdAv1Filter:Library', 'phi.MdAv1Filter16:Library', 1)
    head = ('# medialib: AV1\'s in-loop filters for pictures of more than 8 bits (u16 samples): av1filter.phi\'s,\n'
            '# written by tools/media/av1_hbd.py from it (don\'t edit by hand: change av1filter.phi and run that).\n\n')
    k = s.index('use ')
    s = head + s[k:]
    path = os.path.join(lib, 'av1filter16.phi')
    with open(path, 'w') as f:
        f.write(s)
    print('wrote', path)
    inter(lib)


if __name__ == '__main__':
    main()
