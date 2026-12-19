#!/usr/bin/env python3
"""av1_dct.py: writes libs/media/medialib/av1dct.phi, the AV1 inverse DCT (7.13.2.3) for each length
as straight-line code.

The specification gives the inverse DCT as a program: a permutation of T, then butterfly rotations
B( a, b, angle, flip ) and Hadamard rotations H( a, b, flip, r ) in a fixed order, depending only on
n. This runs that program here, writing out each step with its cosines worked out, so the decoder
does exactly the specification's arithmetic, in the same order, without the program's loops,
index sums, calls or cosine lookups. MdAv1Recon.inverse_dct is the program as the specification
writes it (and what this follows step for step).

    python3 tools/media/av1_dct.py
"""
import os

# COS128_LOOKUP (the specification's Cos128_Lookup, 65 entries)
COS128 = [
    4096, 4095, 4091, 4085, 4076, 4065, 4052, 4036, 4017, 3996, 3973, 3948, 3920, 3889, 3857, 3822,
    3784, 3745, 3703, 3659, 3612, 3564, 3513, 3461, 3406, 3349, 3290, 3229, 3166, 3102, 3035, 2967,
    2896, 2824, 2751, 2675, 2598, 2520, 2440, 2359, 2276, 2191, 2106, 2019, 1931, 1842, 1751, 1660,
    1567, 1474, 1380, 1285, 1189, 1092, 995, 897, 799, 700, 601, 501, 401, 301, 201, 101, 0]


def cos128(angle):
    a = angle & 255
    if a <= 64:
        return COS128[a]
    if a <= 128:
        return -COS128[128 - a]
    if a <= 192:
        return -COS128[a - 128]
    return COS128[256 - a]


def brev(bits, x):
    return sum(((x >> i) & 1) << (bits - 1 - i) for i in range(bits))


class Program:
    def __init__(self):
        self.lines = []

    def B(self, a, b, angle, flip):
        c, s = cos128(angle), cos128(angle - 64)
        # x = Ta * cos - Tb * sin, y = Ta * sin + Tb * cos (the specification's Round2( ..., 12 ))
        self.lines.append('x is (%s + 2048) >> 12;' % terms([(c, a), (-s, b)]))
        self.lines.append('y is (%s + 2048) >> 12;' % terms([(s, a), (c, b)]))
        if flip:
            self.lines += ['t%d is y;' % a, 't%d is x;' % b]
        else:
            self.lines += ['t%d is x;' % a, 't%d is y;' % b]

    def H(self, a, b, flip):
        if flip:
            a, b = b, a
        self.lines.append('x is t%d + t%d;' % (a, b))
        self.lines.append('y is t%d - t%d;' % (a, b))
        for v in 'xy':
            self.lines += ['if %s > hi' % v, '\t%s is hi;' % v, ';;', 'if %s < lo' % v, '\t%s is lo;' % v, ';;']
        self.lines += ['t%d is x;' % a, 't%d is y;' % b]


def terms(pairs):
    out = ''
    for k, i in pairs:
        if k == 0:
            continue
        if not out:
            out = ('t%d * %d' % (i, k)) if k > 0 else ('0 - t%d * %d' % (i, -k))
        else:
            out += (' + t%d * %d' % (i, k)) if k > 0 else (' - t%d * %d' % (i, -k))
    return out or '0'


def inverse_dct(n):
    """The specification's inverse DCT process (7.13.2.3) for 2^n, after the permutation."""
    p = Program()
    B, H = p.B, p.H
    if n == 6:
        for i in range(16):
            B(32 + i, 63 - i, 63 - 4 * brev(4, i), 0)
    if n >= 5:
        for i in range(8):
            B(16 + i, 31 - i, 6 + (brev(3, 7 - i) << 3), 0)
    if n == 6:
        for i in range(16):
            H(32 + i * 2, 33 + i * 2, i & 1)
    if n >= 4:
        for i in range(4):
            B(8 + i, 15 - i, 12 + (brev(2, 3 - i) << 4), 0)
    if n >= 5:
        for i in range(8):
            H(16 + 2 * i, 17 + 2 * i, i & 1)
    if n == 6:
        for i in range(4):
            for j in range(2):
                B(62 - i * 4 - j, 33 + i * 4 + j, 60 - 16 * brev(2, i) + 64 * j, 1)
    if n >= 3:
        for i in range(2):
            B(4 + i, 7 - i, 56 - 32 * i, 0)
    if n >= 4:
        for i in range(4):
            H(8 + 2 * i, 9 + 2 * i, i & 1)
    if n >= 5:
        for i in range(2):
            for j in range(2):
                B(30 - 4 * i - j, 17 + 4 * i + j, 24 + (j << 6) + ((1 - i) << 5), 1)
    if n == 6:
        for i in range(8):
            for j in range(2):
                H(32 + i * 4 + j, 35 + i * 4 - j, i & 1)
    for i in range(2):
        B(2 * i, 2 * i + 1, 32 + 16 * i, 1 - i)
    if n >= 3:
        for i in range(2):
            H(4 + 2 * i, 5 + 2 * i, i)
    if n >= 4:
        for i in range(2):
            B(14 - i, 9 + i, 48 + 64 * i, 1)
    if n >= 5:
        for i in range(4):
            for j in range(2):
                H(16 + 4 * i + j, 19 + 4 * i - j, i & 1)
    if n == 6:
        for i in range(2):
            for j in range(4):
                B(61 - i * 8 - j, 34 + i * 8 + j, 56 - i * 32 + (j >> 1) * 64, 1)
    for i in range(2):
        H(i, 3 - i, 0)
    if n >= 3:
        B(6, 5, 32, 1)
    if n >= 4:
        for i in range(2):
            for j in range(2):
                H(8 + 4 * i + j, 11 + 4 * i - j, i)
    if n >= 5:
        for i in range(4):
            B(29 - i, 18 + i, 48 + (i >> 1) * 64, 1)
    if n == 6:
        for i in range(4):
            for j in range(4):
                H(32 + 8 * i + j, 39 + 8 * i - j, i & 1)
    if n >= 3:
        for i in range(4):
            H(i, 7 - i, 0)
    if n >= 4:
        for i in range(2):
            B(13 - i, 10 + i, 32, 1)
    if n >= 5:
        for i in range(2):
            for j in range(4):
                H(16 + i * 8 + j, 23 + i * 8 - j, i)
    if n == 6:
        for i in range(8):
            B(59 - i, 36 + i, 48 if i < 4 else 112, 1)
    if n >= 4:
        for i in range(8):
            H(i, 15 - i, 0)
    if n >= 5:
        for i in range(4):
            B(27 - i, 20 + i, 32, 1)
    if n == 6:
        for i in range(8):
            H(32 + i, 47 - i, 0)
            H(48 + i, 63 - i, 1)
    if n >= 5:
        for i in range(16):
            H(i, 31 - i, 0)
    if n == 6:
        for i in range(8):
            B(55 - i, 40 + i, 32, 1)
    if n == 6:
        for i in range(32):
            H(i, 63 - i, 0)
    return p.lines


def method(n):
    size = 1 << n
    out = ['\t# 2^%d: T:0 .. T:%d' % (n, size - 1),
           '\t[Dct%d: ptr<int> T: 0; int r: 0;]' % size,
           '\t\ti64 hi: (1 << (r - 1)) - 1;',
           '\t\ti64 lo: 0 - (1 << (r - 1));',
           '\t\ti64 x: 0;',
           '\t\ti64 y: 0;',
           '\t\tunsafe']
    # the permutation (7.13.2.2): T[ i ] is the old T[ brev( n, i ) ]
    for i in range(size):
        out.append('\t\t\ti64 t%d: T:%d;' % (i, brev(n, i)))
    for line in inverse_dct(n):
        tabs = '\t\t\t'
        if line.startswith('\t'):
            tabs += '\t'
            line = line[1:]
        out.append(tabs + line)
    for i in range(size):
        out.append('\t\t\tT:%d is t%d as int;' % (i, i))
    out += ['\t\t;;', '\t[end]', '']
    return out


def main():
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    path = os.path.join(root, 'libs', 'media', 'medialib', 'av1dct.phi')
    lines = [
        '# medialib: AV1\'s inverse DCT (7.13.2.3), 4 to 64 long, as straight-line code. Written by',
        '# tools/media/av1_dct.py from the specification\'s program for it: don\'t edit by hand.',
        '',
        'phi.MdAv1Dct:Library',
        '{',
        '\t# T:0 .. T:(2^n - 1) transformed in place, the Hadamard rotations clamped to r bits',
        '\t[Dct: ptr<int> T: 0; int n: 0; int r: 0;]',
    ]
    for n in range(2, 7):
        lines += ['\t\tif n is %d' % n, '\t\t\tcall Dct%d: T r;' % (1 << n), '\t\t\treturn;', '\t\t;;']
    lines += ['\t[end]', '']
    for n in range(2, 7):
        lines += method(n)
    lines.append('}')
    with open(path, 'w', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    print('wrote', path, len(lines), 'lines')


if __name__ == '__main__':
    main()
