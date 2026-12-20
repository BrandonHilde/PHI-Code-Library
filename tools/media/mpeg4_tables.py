#!/usr/bin/env python3
"""Make libs/media/medialib/mpeg4tables.phi: MPEG-4 Part 2 video's variable length codes (ISO/IEC
14496-2, Annex B: MCBPC, CBPY, the motion vectors' and the coefficients' codes, with the largest
levels and runs escapes add to), its scans and its default quantiser matrices, as tables a decoder
looks up.

    python3 -I tools/media/mpeg4_tables.py M4V_DEC_SRC

M4V_DEC_SRC is the PacketVideo MPEG-4 decoder's source folder in Android's source
(android.googlesource.com/platform/frameworks/av, media/module/codecs/m4v_h263/dec/src; Apache 2.0):
its vlc_tab.cpp, vlc_decode.cpp's lookups, zigzag_tab.cpp and vop.cpp's default matrices. This does
what those lookups do for every possible run of bits (nothing of it is compiled or run), so
recovers each code, checks that each set of codes is a prefix code as full as the standard's, and
that the escapes' tables of largest levels and runs are what the codes themselves give.
"""
import os, re, sys

if len(sys.argv) != 2:
    sys.exit(__doc__)
src = sys.argv[1]
vlc = open(os.path.join(src, 'vlc_tab.cpp'), encoding='latin-1').read()
zig = open(os.path.join(src, 'zigzag_tab.cpp'), encoding='latin-1').read()
vop = open(os.path.join(src, 'vop.cpp'), encoding='latin-1').read()


def numbers(text, name):
    text = re.sub(r'/\*.*?\*/|//[^\n]*', '', text, flags=re.S)
    i = re.search(r'\b' + name + r'\s*\[[^=]*=\s*\{', text).end()
    depth, j = 1, i
    while depth:
        depth += {'{': 1, '}': -1}.get(text[j], 0)
        j += 1
    body = text[i:j - 1].replace('VLC_ERROR', '-9999')
    return [int(x, 0) for x in re.findall(r'-?0x[0-9a-fA-F]+|-?\d+', body)]


def tuples(name, n):
    v = numbers(vlc, name)
    assert len(v) % n == 0, name
    return [tuple(v[i:i + n]) for i in range(0, len(v), n)]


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


def full(c, missing):
    """the codes leave out only what the standard leaves out (as a share of all bit patterns)"""
    s = sum(2.0 ** -len(k) for k in c)
    assert abs(1 - s - missing) < 1e-12, (1 - s, missing)


# ---- the coefficients (B-16 intra, B-17 inter): (run, level, last), or 'esc'
def tcoef(tabs):
    t0, t1, t2 = (tuples(n, 4) for n in tabs)

    def look(v):  # v: 13 bits, the code and its sign
        if v >= 1024:
            e = t0[(v >> 6) - 16]
        elif v >= 256:
            e = t1[(v >> 3) - 32]
        elif v >= 16:
            e = t2[(v >> 1) - 8]
        else:
            return None
        run, level, last, n = e
        if (tabs[0] == 'PV_DCT3Dtab3' and level == 0xFF) or (tabs[0] == 'PV_DCT3Dtab0' and run == 0xBF):
            return 'esc', n
        return (run, level, last), n
    return codes(lambda v: look(v << 1), 12)


intra = tcoef(('PV_DCT3Dtab3', 'PV_DCT3Dtab4', 'PV_DCT3Dtab5'))
inter = tcoef(('PV_DCT3Dtab0', 'PV_DCT3Dtab1', 'PV_DCT3Dtab2'))
for c in (intra, inter):
    # every code but those that start with 9 zeros
    assert len(c) == 103, len(c)
    full(c, 2.0 ** -9)
    assert sum(1 for v in c.values() if v == 'esc') == 1 and c['0000011'] == 'esc'


def most(c):
    """the largest level for each (last, run), and the largest run for each (last, level)"""
    lv = [[0] * 64 for _ in range(2)]
    rn = [[-1] * 64 for _ in range(2)]
    for v in c.values():
        if v == 'esc':
            continue
        run, level, last = v
        lv[last][run] = max(lv[last][run], level)
        rn[last][level] = max(rn[last][level], run)
    return lv, rn


for c, name in ((intra, 'intra'), (inter, 'inter')):
    lv, rn = most(c)
    pv = numbers(vlc, name + '_max_level')
    assert lv[0] == pv[:64] and lv[1] == pv[64:], name
    for last in (0, 1):
        r = numbers(vlc, '%s_max_run%d' % (name, last))
        assert rn[last][1:len(r)] == r[1:], (name, last)


def pack_coef(v, n):
    if v == 'esc':
        return (63 << 10) | n
    run, level, last = v
    assert run < 63 and level < 32 and n < 16
    return (run << 10) | (level << 5) | (last << 4) | n


def lookup(c, bits, pack):
    t = [0] * (1 << bits)
    for k, v in c.items():
        n = len(k)
        assert n <= bits, k
        for i in range(1 << (bits - n)):
            t[(int(k, 2) << (bits - n)) | i] = pack(v, n)
    return t


# ---- motion vectors' differences (B-12): -32 to 32, the sign in the code
m0, m1, m2 = tuples('PV_TMNMVtab0', 2), tuples('PV_TMNMVtab1', 2), tuples('PV_TMNMVtab2', 2)


def look_mv(v):
    if v >> 12:
        return 0, 1
    if v >= 512:
        val, n = m0[(v >> 8) - 2]
    elif v >= 128:
        val, n = m1[(v >> 2) - 32]
    elif v >= 4:
        val, n = m2[v - 4]
    else:
        return None
    return val, n + 1


mv = codes(look_mv, 13)
assert sorted(mv.values()) == list(range(-32, 33)), sorted(mv.values())
full(mv, 2.0 ** -11)
# v of 13 bits: 1 bit if v >= 4096, else [v >> 5] if v >= 256 (codes of up to 8 bits), else [256 + v]
mv_t = [0] * 512
for k, val in mv.items():
    n = len(k)
    if n == 1:
        continue
    v0 = int(k, 2) << (13 - n)
    span = 1 << (13 - n)
    for v in range(v0, v0 + span):
        if v >= 256:
            assert n <= 8, k
            mv_t[v >> 5] = ((val + 32) << 4) | n
        else:
            mv_t[256 + v] = ((val + 32) << 4) | n

# ---- MCBPC (B-6 for I-VOPs, B-7 for P-VOPs): cbpc << 4 | the macroblock's type; stuffing is 255
mi, mp, cb = tuples('PV_MCBPCtabintra', 2), tuples('PV_MCBPCtab', 2), tuples('PV_CBPYtab', 2)


def look_mi(v):
    if v == 1:
        return 255, 9                 # (stuffing, which the PacketVideo decoder reads elsewhere)
    if v < 8:
        return None
    v >>= 3
    if v >= 32:
        return 3, 1
    return mi[v]


def look_mp(v):
    if v == 0:
        return None
    if v >= 256:
        return 0, 1
    return mp[v]


def look_cb(v):
    if v < 2:
        return None
    if v >= 48:
        return 15, 2
    return cb[v]


mcbpc_i = codes(look_mi, 9)
mcbpc_p = codes(look_mp, 9)
cbpy = codes(look_cb, 6)
assert len(mcbpc_i) == 9 and len(mcbpc_p) == 21 and len(cbpy) == 16, (len(mcbpc_i), len(mcbpc_p), len(cbpy))
full(mcbpc_i, 2.0 ** -9 * 7)
full(mcbpc_p, 2.0 ** -9)
full(cbpy, 2.0 ** -5)
assert sorted(cbpy.values()) == list(range(16))

# ---- scans and matrices
z = numbers(zig, 'zigzag_inv')
assert len(z) == 192 and all(sorted(z[i:i + 64]) == list(range(64)) for i in (0, 64, 128))
qi, qn = numbers(vop, 'mpeg_iqmat_def'), numbers(vop, 'mpeg_nqmat_def')
assert len(qi) == 64 and len(qn) == 64 and qi[0] == 8 and qn[0] == 16


def rows(values, per=16):
    return '\n'.join('\t\t' + ' '.join(str(x) for x in values[i:i + per]) for i in range(0, len(values), per)) + ';'


def most_rows(lv):
    return lv[0] + lv[1]


lv_i, rn_i = most(intra)
lv_n, rn_n = most(inter)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'media', 'medialib', 'mpeg4tables.phi')
with open(out, 'w', newline='\n') as f:
    f.write('''# MPEG-4 Part 2 video's codes (ISO/IEC 14496-2, Annex B), scans and default quantiser matrices,
# made by tools/media/mpeg4_tables.py from the PacketVideo MPEG-4 decoder's (in Android's source;
# Apache 2.0). Don't change them by hand.

phi.MdMpeg4Tables:Library
{
	# a coefficient (B-16, B-17), from the 12 bits after it starts (its sign comes after the code):
	# the run << 10 | the level << 5 | last << 4 | the code's length. A run of 63 is the escape; 0: no code.
	u16 intra:
%s
	u16 inter:
%s
	# the largest level of a code, by last * 64 + run; the largest run, by last * 64 + level (-1: none)
	u8 intra_level:
%s
	u8 inter_level:
%s
	i8 intra_run:
%s
	i8 inter_run:
%s
	# a motion vector's difference (B-12), from the 13 bits after it starts: [v >> 5] if v is 256 or
	# more (and under 4096: "1" is 0), else [256 + v]: (the difference + 32) << 4 | the code's length
	u16 mv:
%s
	# MCBPC for I-VOPs and for P-VOPs (B-6, B-7), from its next 9 bits: (cbpc << 4 | the macroblock's
	# type) << 4 | the code's length; the value 255 is stuffing
	u16 mcbpc_i:
%s
	u16 mcbpc_p:
%s
	# CBPY (B-8), from its next 6 bits: the intra pattern << 4 | the code's length
	u8 cbpy:
%s
	# the scans: zigzag, alternate vertical, alternate horizontal (the place in the block of each)
	u8 zigzag:
%s
	u8 vertical:
%s
	u8 horizontal:
%s
	# the default matrices, by place in the block
	u8 matrix_intra:
%s
	u8 matrix_inter:
%s
}
''' % (rows(lookup(intra, 12, pack_coef)), rows(lookup(inter, 12, pack_coef)),
       rows(most_rows(lv_i)), rows(most_rows(lv_n)), rows(most_rows(rn_i)), rows(most_rows(rn_n)),
       rows(mv_t),
       rows(lookup(mcbpc_i, 9, lambda v, n: (v << 4) | n)), rows(lookup(mcbpc_p, 9, lambda v, n: (v << 4) | n)),
       rows(lookup(cbpy, 6, lambda v, n: (v << 4) | n)),
       rows(z[:64]), rows(z[64:128]), rows(z[128:]), rows(qi), rows(qn)))
print('wrote', os.path.relpath(out))
