#!/usr/bin/env python3
"""Write libs/media/medialib/ac3tables.phi from the standard's own text:

    pdftotext -layout a_52b.pdf a52.txt
    python3 -I tools/media/ac3_tables.py a52.txt

a_52b.pdf is ATSC A/52B (Digital Audio Compression: AC-3 and, in its Annex E, E-AC-3), which the ATSC
publishes. Each table is checked: how many numbers it has, and what's known of it (a band's size is
the distance to the next; the log-addition and hearing tables' ends; a vector table's indexes).
"""
import os, re, sys

text = open(sys.argv[1], encoding='utf-8').read()
here = os.path.dirname(os.path.abspath(__file__))


def after(title, stop, last=True):
    """the text from a table's title (the last of them: the first is in the contents) to what follows it"""
    at = [m.start() for m in re.finditer(re.escape(title), text)]
    s = text[at[-1] if last else at[0]:]
    e = s.index(stop, len(title))
    return s[len(title):e]


def pairs(body, number=r'(\d+)\s+(0x[0-9a-fA-F]+|\d+)(?=\s|$)'):
    out = {}
    for a, b in re.findall(number, body):
        out[int(a)] = int(b, 0)
    return [out[i] for i in range(len(out))]


T = {}
small = after('Table 7.6 Slow Decay Table, slowdec[]', 'Table 7.12')
parts = re.split(r'Table 7\.\d+', small)
names = ['slow_decay', 'fast_decay', 'slow_gain', 'db_per_bit', 'floors', 'fast_gain']
for name, body, n in zip(names, parts, [4, 4, 4, 4, 8, 8]):
    v = [int(x, 16) for x in re.findall(r'^\s+\d\s+(0x[0-9a-fA-F]+)\s*$', body, re.M)]
    assert len(v) == n, (name, v)
    T[name] = v
T['floors'][7] -= 0x10000
bands = after('Table 7.12 Banding Structure Tables, bndtab[], bndsz[]', 'Table 7.13')
start, size = {}, {}
for line in bands.split('\n'):
    w = [int(x) for x in line.split() if x.isdigit()]
    for k in range(0, len(w) - 2, 3) if len(w) in (3, 6) else ():
        start[w[k]], size[w[k]] = w[k + 1], w[k + 2]
assert len(start) == 50 and all(start[i] + size[i] == start[i + 1] for i in range(49)) and start[49] + size[49] == 253
T['band_start'] = [start[i] for i in range(50)] + [253]
la = re.findall(r'0x[0-9a-fA-F]{4}', after('Table 7.14 Log-Addition Table, latab[val], val = (10 * A) + B', 'Table 7.15'))
T['log_add'] = [int(x, 16) for x in la]
assert len(la) == 256 and T['log_add'][0] == 0x40 and T['log_add'] == sorted(T['log_add'], reverse=True)
h = {}
for line in after('Table 7.15 Hearing Threshold Table, hth[fscod][band]', 'Table 7.16').split('\n'):
    w = line.split()
    if len(w) == 8 and w[1].startswith('0x'):
        h[int(w[0])] = [int(x, 16) for x in w[1:4]]
        h[int(w[4])] = [int(x, 16) for x in w[5:8]]
assert len(h) == 50
T['hearing'] = [h[b][f] for f in range(3) for b in range(50)]


def two(body, n):
    """Address value Address value lines"""
    d = {}
    for line in body.split('\n'):
        w = line.split()
        if len(w) == 4 and all(x.isdigit() for x in w):
            d[int(w[0])], d[int(w[2])] = int(w[1]), int(w[3])
    assert sorted(d) == list(range(n)), len(d)
    return [d[i] for i in range(n)]


T['bap'] = two(after('Table 7.16 Bit Allocation Pointer Table, baptab[]', 'Table 7.17'), 64)
T['hebap'] = two(after('Table E3.1 High Efficiency Bit Allocation Pointers, hebaptab[]', 'Table E3.2'), 64)
assert T['bap'] == sorted(T['bap']) and T['hebap'] == sorted(T['hebap']) and T['hebap'][-1] == 19
words = re.findall(r"\(\d+\)\s+(\d+) kbps\s+(\d+)\s+(\d+)\s+(\d+)", after('Table 5.18 Frame Size Code Table (1 word = 16 bits)', 'auxdatal'))
assert len(words) == 38
T['kbps'] = [int(w[0]) for w in words[::2]]
for k, w in enumerate(words):                          # (the sizes are the bit rate's: worked out, not kept)
    r = int(w[0])
    assert int(w[1]) == r * 3 and int(w[3]) == r * 2 and int(w[2]) == r * 96000 // 44100 + k % 2, w
ex = re.findall(r'^\s+(\d+)\s+(D15|D25|D45|R)\s+(D15|D25|D45|R)\s+(D15|D25|D45|R)\s+(D15|D25|D45|R)\s+(D15|D25|D45|R)\s+(D15|D25|D45|R)\s*$',
                after('Table E2.14 Frame Exponent Strategy Combinations', 'cplahtinu'), re.M)
assert [int(e[0]) for e in ex] == list(range(32))
T['frame_exps'] = [{'R': 0, 'D15': 1, 'D25': 2, 'D45': 3}[x] for e in ex for x in e[1:]]
att = re.findall(r'^\s+(\d+)\s+(0\.\d{9})\s+(0\.\d{9})\s+(0\.\d{9})\s*$', after('Table E3.14 Spectral Extension Attenuation Table: spxattentab[][]', 'E3.5.4.2.4'), re.M)
assert [int(a[0]) for a in att] == list(range(32))
assert all(abs(float(a[1 + j]) - 2 ** (-(int(a[0]) + 1) * (j + 1) / 15)) < 1e-8 for a in att for j in range(3))
remap = re.findall(r'x(≥|<)0((?:\s+(?:0x[0-9a-f]{4}|N/A)){6})', after('Table E3.6 Large Mantissa Inverse Quantization (Remapping) Constants', 'E3.3.5'))
assert len(remap) == 24
s16 = lambda x: x - 65536 if x > 32767 else x
rows = [[0 if x == 'N/A' else s16(int(x, 16)) for x in r[1].split()] for r in remap]
for k in range(0, 24, 2):
    assert rows[k][0] == rows[k + 1][0] and rows[k][2] == rows[k + 1][2] and rows[k][1] == rows[k + 1][1] == 0
# for each hebap from 8: a for a gain of 1; a, b for x >= 0, b for x < 0, for a gain of 2 and of 4
T['remap'] = [v for k in range(0, 24, 2) for v in (rows[k][0], rows[k][2], rows[k][3], rows[k + 1][3], rows[k][4], rows[k][5], rows[k + 1][5])]
vq, starts = [], []
for hebap, n in zip(range(1, 8), (4, 8, 16, 32, 128, 256, 512)):
    # (the contents have each title first, and each page of a long table has it again)
    i = [m.start() for m in re.finditer('Table E4.%d VQ Table for Hebap %d;' % (hebap, hebap), text)][1]
    j = text.find('Table E4.%d' % (hebap + 1), i) if hebap < 7 else len(text)
    got = {}
    for line in text[i:j].split('\n'):
        w = line.split()
        if len(w) == 7 and w[0].isdigit() and all(x.startswith('0x') for x in w[1:]):
            got.setdefault(int(w[0]), [s16(int(x, 16)) for x in w[1:]])
    assert sorted(got) == list(range(n)), (hebap, len(got), n)
    starts.append(len(vq) // 6)
    for k in range(n):
        vq += got[k]
T['vq_start'] = starts
T['vq'] = vq


def put(name, typ, v):
    rows, row = [], '\t\t'
    for x in v:
        if len(row) + len(str(x)) > 116:
            rows.append(row.rstrip())
            row = '\t\t'
        row += str(x) + ' '
    rows.append(row.rstrip())
    return '\t%s %s:\n%s;\n' % (typ, name, '\n'.join(rows))


out = ['''# AC-3's and E-AC-3's tables, as ATSC A/52B has them: written by tools/media/ac3_tables.py from the
# standard's text, not by hand.

phi.MdAc3Tables:Library
{
''']
for name, typ in (('slow_decay', 'int'), ('fast_decay', 'int'), ('slow_gain', 'int'), ('db_per_bit', 'int'), ('floors', 'int'),
                  ('fast_gain', 'int')):
    out.append(put(name, typ, T[name]))
out.append('\t# the 50 bands the bit allocation works in: where each starts, and the end\n' + put('band_start', 'u8', T['band_start']))
out.append(put('log_add', 'u8', T['log_add']))
out.append('\t# [48, 44.1, 32 kHz][band]\n' + put('hearing', 'u16', T['hearing']))
out.append(put('bap', 'u8', T['bap']))
out.append(put('hebap', 'u8', T['hebap']))
out.append(put('kbps', 'u16', T['kbps']))
out.append('\t# E-AC-3: the exponent strategies of a frame\'s six blocks, by its 5-bit code (0: the last block\'s again)\n' + put('frame_exps', 'u8', T['frame_exps']))
out.append('\t# E-AC-3\'s gain-adaptive quantizers, from hebap 8: a for a gain of 1; then for 2, and for 4, a, b where\n\t# x >= 0 and b where x < 0 (Q15)\n' + put('remap', 'i16', T['remap']))
out.append('\t# E-AC-3\'s vectors of six for hebap 1 to 7: where each table starts, and all of them (Q15)\n' + put('vq_start', 'u16', T['vq_start']) + put('vq', 'i16', T['vq']))
out.append('}\n')
path = os.path.join(here, '..', '..', 'libs', 'media', 'medialib', 'ac3tables.phi')
open(path, 'w', newline='\n').write(''.join(out))
print('wrote', os.path.normpath(path), len(T['vq']), 'vector numbers')
