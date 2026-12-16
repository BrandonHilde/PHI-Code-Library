#!/usr/bin/env python3
"""Make libs/media/medialib/mpeg2tables.phi: MPEG-1 and MPEG-2 video's variable length codes (ITU-T
H.262 | ISO/IEC 13818-2, Annex B) as tables a decoder looks up, with its scans and quantizer tables.

    python3 tools/media/mpeg2_tables.py LIBMPEG2

LIBMPEG2 is https://android.googlesource.com/platform/external/libmpeg2 (Ittiam's, in Android's source;
Apache 2.0), which has the codes in layouts of its own. This does what its lookups do for every
possible run of bits (nothing of it is compiled or run), so recovers each code, and checks that each
set of codes is a prefix code that's as full as the standard's.
"""
import os, re, sys

if len(sys.argv) != 2:
    sys.exit(__doc__)
vld = open(os.path.join(sys.argv[1], 'decoder', 'impeg2d_vld_tables.c')).read()
vld = vld.replace('END_OF_BLOCK', '1').replace('ESCAPE_CODE', '6')
glob = open(os.path.join(sys.argv[1], 'common', 'impeg2_globals.c'), encoding='latin-1').read()


def table(text, name):
    i = re.search(name + r'\s*\[[^=]*=\s*\{', text).end()
    j = text.index('};', i)
    body = re.sub(r'/\*.*?\*/|//[^\n]*', '', text[i:j], flags=re.S)
    return [int(x, 0) for x in re.findall(r'-?0x[0-9a-fA-F]+|-?\d+', body)]


def codes(look, bits):
    """{code text: value} from look(v) -> (value, length) or None, for every v of so many bits"""
    out = {}
    for v in range(1 << bits):
        got = look(v)
        if got is None:
            continue
        value, n = got
        key = format(v, '0%db' % bits)[:n]
        assert out.get(key, value) == value, (key, value, out[key])
        out[key] = value
    keys = sorted(out)
    for a, b in zip(keys, keys[1:]):
        assert not b.startswith(a), (a, b)
    return out


def lookup(c, bits, pack):
    t = [0] * (1 << bits)
    for k, v in c.items():
        n = len(k)
        assert n <= bits, k
        for i in range(1 << (bits - n)):
            t[(int(k, 2) << (bits - n)) | i] = pack(v, n)
    return t


def walk(tree, bits):
    """codes of a binary tree: pairs of the next node or (0 or less) a value"""
    def look(v):
        node = 0
        for i in range(bits):
            node = tree[node * 2 + ((v >> (bits - 1 - i)) & 1)]
            if node <= 0:
                return node, i + 1
        return None
    return look


# ---- the coefficients' (B.14 and B.15): a run, a level, and a length without the sign's bit
zero, zero_at = table(vld, 'gau2_impeg2d_dct_coeff_zero'), table(vld, 'gau2_impeg2d_offset_zero')
one, one_at = table(vld, 'gau2_impeg2d_dct_coeff_one'), table(vld, 'gau2_impeg2d_offset_one')


def look_zero(v):
    b = v
    if v >= 0x800:
        o = v >> 11
    elif v >= 0x40:
        o = 31 + (v >> 6)
    elif v >= 0x20:
        o = 64
    elif v >= 0x10:
        o, b = 63, v - 0x10
    else:
        return None
    o = zero_at[o]
    e = zero[(o >> 4) + (b >> (o & 15))]
    return e


def look_one(v):
    if v >= 0x8000:
        o = ((v >> 8) & 15) if v >> 12 == 15 else v >> 11
        o += one_at[0]
    elif v >= 0x400:
        o = one_at[v >> 10]
        o = (o >> 4) + (v >> (o & 15))
    elif v >= 0x20:
        o = one_at[(v >> 5) + 31]
        o = (o >> 4) + (v >> (o & 15))
    elif v >= 0x10:
        o = one_at[63] + (v & 15)
    else:
        return None
    return one[o]


def coefficients(look, end):
    """{code: (run, level)}: run 63 the escape, 62 the end of the block"""
    def one_(v):
        e = look(v)
        if not e:
            return None
        if e == 1:
            return (62, 0), end
        if e == 6:
            return (63, 0), 6
        return (e >> 11, (e >> 5) & 63), e & 31
    return codes(one_, 16)


def rows(values, per=16):
    return '\n'.join('\t\t' + ' '.join(str(v) for v in values[i:i + per]) for i in range(0, len(values), per))


def main():
    out = ['# MPEG-1 and MPEG-2 video\'s codes (ITU-T H.262, Annex B), scans and quantizer tables, made by',
           '# tools/media/mpeg2_tables.py from libmpeg2\'s (Ittiam\'s, in Android\'s source; Apache 2.0). Don\'t',
           '# change them by hand.', '', 'phi.MdMpeg2Tables:Library', '{']

    def put(comment, kind, name, values, per=16):
        out.extend('\t# ' + line for line in comment.split('\n'))
        out.extend(['\t%s %s:' % (kind, name), rows(values, per) + ';', ''])

    # (a code's fullness: how much of all the runs of bits there are it uses up)
    def full(name, c, want, count):
        got = sum(2.0 ** -len(k) for k in c)
        assert len(c) == count and abs(got - want) < 1e-9, (name, len(c), got)

    z, o = coefficients(look_zero, 2), coefficients(look_one, 4)
    # (0000 0001 0000 isn't a code in B.15: libmpeg2's lookup reads the entry next to its table there)
    for k in ('0000000100000', '0000000100001'):
        assert o.pop(k) == (22, 1)
    # 111 runs and levels, the escape and the end in each; what's unused begins with 11 zeros and a
    # zero (B.14) or is that and four more short codes (B.15)
    assert sorted(z.values()) == sorted(o.values()) and len(z) == 113
    assert all(sum(1 for v in c.values() if v[0] == r) == n for c in (z, o) for r, n in ((0, 40), (1, 18), (2, 5), (31, 1)))
    print('B.14 fills %.6f, B.15 %.6f' % tuple(sum(2.0 ** -len(k) for k in c) for c in (z, o)))
    for name, c, what in (('coeff0', z, 'B.14'), ('coeff1', o, 'B.15')):
        t = lookup(c, 16, lambda v, n: v[0] << 12 | v[1] << 5 | n)
        assert not any(len(k) > 10 for k in c if int((k + '0' * 16)[:16], 2) >= 1024)
        put('a coefficient (%s), from its 16 bits v: [v >> 6] if v is 1024 or more, else [1024 + v]: the run\n'
            '<< 12 | the level << 5 | the length without the sign. 63 is the escape, 62 the end; 0: no code.' % what,
            'int', name, [t[i << 6] for i in range(1024)] + t[:1024])

    inc = table(vld, 'gai2_impeg2d_mb_addr_incr')
    c = {k: 34 + v or 34 for k, v in codes(walk(inc, 11), 11).items() if v != 0}
    assert sorted(c.values()) == list(range(1, 35)) and c['1'] == 1 and c['00000011000'] == 33 and c['00000001000'] == 34, c
    put('macroblock_address_increment (B.1), from 11 bits: value << 4 | length (34 the escape)', 'u16', 'increment',
        lookup(c, 11, lambda v, n: v << 4 | n))

    for kind, name in (('p', 'gau2_impeg2d_p_mb_type'), ('b', 'gau2_impeg2d_b_mb_type')):
        t = table(vld, name)
        # (its flags: quantizer 16, forward 8, backward 4, pattern 2, intra 1)
        c = {k: v for k, v in codes(lambda v: (t[v] & 31, t[v] >> 8) if v else None, 6).items()}
        assert len(c) == {'p': 7, 'b': 11}[kind]
        put('macroblock_type in %s pictures (B.%d), from 6 bits: flags << 4 | length (the flags: 16 a quantizer,\n'
            '8 forward motion, 4 backward, 2 a coded block pattern, 1 intra)' % (kind.upper(), 3 if kind == 'p' else 4),
            'u16', 'type_' + kind, lookup(c, 6, lambda v, n: v << 4 | n))

    t = table(vld, 'gau2_impeg2d_mv_code')
    c = codes(lambda v: (((t[v] >> 8) & 255) + 1, t[v] & 15) if v >= 12 and v < 512 else None, 10)
    assert sorted(c.values()) == list(range(1, 17)), c
    assert c['01'] == 1 and c['0000001100'] == 16
    put('motion_code but for 0 (which is a 1 bit) and the sign (B.10), from 10 bits: value << 4 | length', 'u16', 'motion',
        lookup(c, 10, lambda v, n: v << 4 | n))

    t = table(vld, 'gau2_impeg2d_cbp_code')
    c = codes(lambda v: (t[v] & 255, t[v] >> 8) if v > 1 else None, 9)
    c['000000001'] = 0                  # (4:2:2's and 4:4:4's, which libmpeg2 doesn't read)
    assert sorted(c.values()) == list(range(64))
    full('pattern', c, 1 - 2.0 ** -9, 64)
    put('coded_block_pattern_420 (B.9), from 9 bits: value << 4 | length', 'u16', 'pattern', lookup(c, 9, lambda v, n: v << 4 | n))

    t = table(vld, 'gai2_impeg2d_dct_dc_size')
    for i, (name, bits) in enumerate((('size_y', 9), ('size_c', 10))):
        c = {k: v + 12 for k, v in codes(walk(t[i * 22:i * 22 + 22], bits), bits).items()}
        assert sorted(c.values()) == list(range(12)), c
        full(name, c, 1.0, 12)
        put('dct_dc_size_%s (B.%d), from %d bits: value << 4 | length' % (('luminance', 'chrominance')[i], 12 + i, bits), 'u16', name,
            lookup(c, bits, lambda v, n: v << 4 | n))

    for name, what, comment in (('zigzag', 'gau1_impeg2_inv_scan_zig_zag', 'where each coefficient goes, in its scan\'s order'),
                                ('alternate', 'gau1_impeg2_inv_scan_vertical', 'the same for alternate_scan')):
        t = table(glob, what)
        assert sorted(t) == list(range(64))
        put(comment, 'u8', name, t)
    put('the intra matrix a sequence has if it gives none (the other\'s is all 16)', 'u8', 'intra', table(glob, 'gau1_impeg2_intra_quant_matrix_default'), 8)
    put('quantiser_scale for q_scale_type 1', 'u8', 'steps', table(glob, 'gau1_impeg2_non_linear_quant_scale'))
    while out[-1] == '':
        out.pop()
    out += ['}', '']
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'media', 'medialib', 'mpeg2tables.phi')
    open(path, 'w', newline='\n').write('\n'.join(out))
    print('made', os.path.normpath(path))


main()
