#!/usr/bin/env python3
"""Make libs/media/medialib/sbrtables.phi: the tables of HE-AAC's spectral band replication and
parametric stereo (ISO/IEC 14496-3, 4.6.18 and 8.6.4) that no formula gives: the Huffman codebooks,
the QMF bank's prototype filter, and the noise.

    python3 tools/media/sbr_tables.py AACDEC LIBXAAC

AACDEC is the PacketVideo AAC decoder's folder in Android's source (media/libstagefright/codecs/aacdec,
tag android-4.0.4_r2.1; Apache 2.0): the envelopes' and noise floors' codebooks and the noise.
LIBXAAC is the decoder folder of https://github.com/ittiam-systems/libxaac (Apache 2.0): the
prototype filter, to 32 bits, and parametric stereo's codebooks.

A codebook is a tree: pairs of numbers, one pair a node, the next for a 0 bit and for a 1: a node's
index, or (negative) a value less 64. Run with --check, it makes nothing but says how well the filter
bank gives back what it's given.
"""
import os, re, sys
import numpy as np


def body(text, start):
    """the numbers' text in the first {...} after start"""
    i = text.index('{', start)
    depth, j = 0, i
    while True:
        depth += {'{': 1, '}': -1}.get(text[j], 0)
        if depth == 0:
            return re.sub(r'/\*.*?\*/|//[^\n]*', '', text[i:j], flags=re.S)
        j += 1


def numbers(text):
    return [int(x, 0) for x in re.findall(r'-?(?:0x[0-9a-fA-F]+|\d+)', text.replace('WORD32', '').replace('WORD16', ''))]


def rows(values, per=12):
    return '\n'.join('\t\t' + ' '.join(str(v) for v in values[i:i + per]) for i in range(0, len(values), per))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        sys.exit(__doc__)
    aac, xaac = args
    books = open(os.path.join(aac, 'sbr_code_book_envlevel.cpp'), encoding='latin-1').read()
    tbl = open(os.path.join(aac, 'sbr_envelope_calc_tbl.cpp'), encoding='latin-1').read()
    rom = open(os.path.join(xaac, 'ixheaacd_sbr_rom.c'), encoding='latin-1').read()

    trees = []
    # (the order MdSbr's and MdPs's BOOK_ numbers have)
    for name in ('EnvLevel10T', 'EnvLevel10F', 'EnvBalance10T', 'EnvBalance10F', 'EnvLevel11T', 'EnvLevel11F', 'EnvBalance11T',
                 'EnvBalance11F', 'NoiseLevel11T', 'NoiseBalance11T'):
        v = numbers(body(books, books.index('=', books.index('const Char bookSbr%s[' % name))))
        trees.append((name, v))
    for name, n in (('iid_dt', 28), ('iid_df', 28), ('icc_dt', 14), ('icc_df', 14), ('iid_dt_fine', 60), ('iid_df_fine', 60)):
        v = numbers(body(rom, rom.index('// const WORD16 huff_%s[%d]' % (name, n))))
        assert len(v) == n, (name, len(v))
        pairs = []
        for x in v:
            x &= 0xFFFF
            pairs += [b - 256 if b > 127 else b for b in (x >> 8, x & 255)]
        trees.append((name, pairs))
    for name, v in trees:
        # every code must end, and the lengths must fill the tree exactly
        seen, todo, kraft = set(), [(0, 0)], 0.0
        while todo:
            node, depth = todo.pop()
            assert node not in seen and 0 <= node < len(v) // 2, name
            seen.add(node)
            for c in v[node * 2:node * 2 + 2]:
                if c < 0:
                    kraft += 2.0 ** -(depth + 1)
                else:
                    todo.append((c, depth + 1))
        assert kraft == 1.0 and len(seen) == len(v) // 2, name

    qmf = numbers(body(rom, rom.index('// WORD32 esbr_qmf_c[1280]')))[:640]
    real = [float(x) for x in re.findall(r'Qfmt15\((-?[\d.]+)f\)', body(tbl, tbl.index('const Int16 rP_LCx[512]')))]
    both = numbers(body(tbl, tbl.index('const Int32 rPxx[512]')))
    assert len(qmf) == 640 and len(real) == 512 and len(both) == 512
    half = lambda x: x - 65536 if x > 32767 else x
    # (the real parts are in both, which says which half is which)
    hi = [half((x >> 16) & 0xFFFF) for x in both]
    lo = [half(x & 0xFFFF) for x in both]
    want = [x * 32768 for x in real]
    off = [max(abs(a - b) for a, b in zip(part, want)) for part in (hi, lo)]
    print('noise: the real parts are off by at most', off)
    re_part, im_part = (hi, lo) if off[0] < off[1] else (lo, hi)
    noise = [x for pair in zip(re_part, im_part) for x in pair]

    if '--check' in sys.argv:
        check(np.array(qmf) / 2.0 ** 31)
        return
    out = ['# Spectral band replication\'s and parametric stereo\'s tables (ISO/IEC 14496-3), made by',
           '# tools/media/sbr_tables.py from the PacketVideo AAC decoder\'s (Apache 2.0, in Android\'s source) and',
           '# libxaac\'s (Apache 2.0). Don\'t change them by hand.', '',
           'phi.MdSbrTables:Library', '{',
           '\t# the codebooks, as trees: pairs of the next node, or (negative) a value less 64. Where each',
           '\t# starts: ' + ', '.join(n for n, _ in trees[:5]) + ',', '\t# ' + ', '.join(n for n, _ in trees[5:10]) + ',',
           '\t# ' + ', '.join(n for n, _ in trees[10:])]
    starts, flat = [], []
    for _, v in trees:
        starts.append(len(flat))
        flat += v
    out.append('\tint book_at: ' + ' '.join(map(str, starts)) + ';')
    out += ['\ti8 tree:', rows(flat, 20) + ';', '', '\t# the QMF bank\'s prototype filter, Q31', '\tint window:', rows(qmf, 10) + ';', '',
            '\t# the noise: 512 pairs, real and imaginary, Q15', '\ti16 noise:', rows(noise, 16) + ';', '}', '']
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, '..', '..', 'libs', 'media', 'medialib', 'sbrtables.phi')
    open(path, 'w', newline='\n').write('\n'.join(out))
    print('made', os.path.normpath(path))


def check(c):
    n = np.arange(64)
    k = np.arange(32)[:, None]
    ana = 2 * np.exp(1j * np.pi / 64 * (k + 0.5) * (2 * n - 0.5))
    k = np.arange(64)
    syn = np.exp(1j * np.pi / 128 * (k + 0.5) * (2 * np.arange(128)[:, None] - 255)) / 64
    rng = np.random.default_rng(1)
    t = np.arange(32 * 100)
    sig = 0.3 * np.sin(2 * np.pi * 0.013 * t) + 0.2 * np.sin(2 * np.pi * 0.21 * t)
    x, v, got = np.zeros(320), np.zeros(1280), []
    for s in range(100):
        x = np.concatenate([sig[s * 32:s * 32 + 32][::-1], x[:-32]])
        z = x * c[::2]
        w = ana @ z.reshape(5, 64).sum(0)
        full = np.zeros(64, complex)
        full[:32] = w
        v = np.concatenate([(syn @ full).real, v[:-128]])
        g = np.concatenate([np.concatenate([v[256 * i:256 * i + 64], v[256 * i + 192:256 * i + 256]]) for i in range(5)])
        got.append((g * c).reshape(10, 64).sum(0))
    got = np.concatenate(got)[::2]
    best = max((-np.sum((got[d:d + 2000] - sig[:2000] * 1.0) ** 2), d) for d in range(800))
    print('given back %.1f dB, %d samples later' % (10 * np.log10(np.sum(sig[:2000] ** 2) / -best[0]), best[1]))


main()
