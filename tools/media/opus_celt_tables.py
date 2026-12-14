#!/usr/bin/env python3
"""Make libs/media/medialib/opusceltables.phi: the fixed tables of Opus's CELT layer (RFC 6716), read
from libopus's source (BSD 3-clause; github.com/xiph/opus).

    python3 -I tools/media/opus_celt_tables.py PATH/TO/opus

It reads the 48 kHz mode's tables out of the C source as they are (celt/modes.c, celt/static_modes_fixed.h,
celt/quant_bands.c, celt/cwrs.c, celt/rate.c) and checks what it can of them: band edges rising, the
pulse cache's rows inside its bits, the PVQ U(N,K) table against its recurrence, the window against its
formula. The FFT's and MDCT's twiddles and a finer window are worked out at Start (opuscelt.phi) from
Float's fdlibm functions instead.
"""
import os, re, sys, math

src = sys.argv[1] if len(sys.argv) > 1 else '.'
here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', '..', 'libs', 'media', 'medialib', 'opusceltables.phi')


def read(name, qext=False):
    """a source file without its ENABLE_QEXT (unless qext) and CWRS_EXTRA_ROWS parts"""
    lines = open(os.path.join(src, 'celt', name)).read().split('\n')
    keep = []
    stack = []      # for each #if open: None (not about QEXT), or whether its part is being kept
    for line in lines:
        d = line.strip()
        if d.startswith('#if'):
            known = {'ENABLE_QEXT': qext, 'CWRS_EXTRA_ROWS': False}
            names = [k for k in known if k in d]
            if len(names) == 1 and '&&' not in d and '||' not in d:
                on = known[names[0]]
                want = on if (d.startswith('#ifdef') or 'defined' in d and '!' not in d) else not on
                stack.append(want)
                continue
            stack.append(None)
        elif d.startswith('#else') and stack and stack[-1] is not None:
            stack[-1] = not stack[-1]
            continue
        elif d.startswith('#endif') and stack:
            if stack.pop() is not None:
                continue
        if all(s is not False for s in stack):
            keep.append(line)
    return '\n'.join(keep)


def array(text, decl):
    """the numbers of the initializer that follows decl (text up to its '= {')"""
    at = text.index(decl)
    start = text.index('{', at)
    depth = 0
    i = start
    while True:
        c = text[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                break
        i += 1
    body = re.sub(r'/\*.*?\*/', '', text[start + 1:i], flags=re.S)
    return [int(t.rstrip('UuLl')) for t in re.findall(r'-?\d+[UuLl]*', body)]


modes = read('modes.c')
static = read('static_modes_fixed.h')
static_q = read('static_modes_fixed.h', True)
qb = read('quant_bands.c')
cwrs = read('cwrs.c')
rate = read('rate.c')

eband = array(modes, 'eband5ms[]')
alloc = array(modes, 'band_allocation[]')
logn = array(static, 'logN400[21]')
cindex = array(static, 'cache_index50[105]')
cbits = array(static, 'cache_bits50[392]')
ccaps = array(static, 'cache_caps50[168]')
window = array(static, 'window120[120]')
window31 = array(static_q, 'window120[120]')
bitrev = {n: array(static, 'fft_bitrev%d[%d]' % (n, n)) for n in (480, 240, 120, 60)}
eprob = array(qb, 'e_prob_model[4][2][42]')
emeans = array(qb, 'const signed char eMeans[25]')
pvq = array(cwrs, 'CELT_PVQ_U_DATA[1272]')
log2frac = array(rate, 'LOG2_FRAC_TABLE[24]')

# checks
assert len(eband) == 22 and all(a < b for a, b in zip(eband, eband[1:]))
assert len(alloc) == 11 * 21 and len(logn) == 21 and len(eprob) == 4 * 2 * 42 and len(emeans) == 25
assert len(cindex) == 105 and len(cbits) == 392 and len(ccaps) == 168 and len(log2frac) == 24
for ix in cindex:
    assert ix == -1 or (0 <= ix < 392 and ix + cbits[ix] < 392)
for i, w in enumerate(window):
    x = math.sin(.5 * math.pi * (i + .5) / 120)
    v = math.sin(.5 * math.pi * x * x)
    assert abs(w - min(32767, math.floor(.5 + 32768 * v))) <= 1, (i, w)
    assert abs(window31[i] - min(2147483647, math.floor(.5 + 2147483648 * v))) <= 2, (i, window31[i])
for n, br in bitrev.items():
    assert sorted(br) == list(range(n))
# U(N,K): rows of the table by min(N,K), from the row pointers libopus uses (CELT_PVQ_U_ROW)
rows = [0, 176, 351, 525, 698, 870, 1041, 1131, 1178, 1207, 1226, 1240, 1248, 1254, 1257]
assert len(pvq) == 1272


ucache = {}


def Uc(n, k):
    key = (n, k)
    if key not in ucache:
        if n == 0 or k == 0:
            r = 1 if n == k else 0
        else:
            r = Uc(n - 1, k) + Uc(n, k - 1) + Uc(n - 1, k - 1)
        ucache[key] = r
    return ucache[key]


sys.setrecursionlimit(100000)
for r, off in enumerate(rows):
    # (a row's pointer is where its data starts less r: its first value is U(r, r))
    end = rows[r + 1] + r + 1 if r + 1 < len(rows) else 1272
    for j in range(r, end - off):
        assert pvq[off + j] == Uc(r, j), (r, j)


def put(f, typ, name, vals, per=24):
    f.write('\t%s %s:\n' % (typ, name))
    for i in range(0, len(vals), per):
        f.write('\t\t' + ' '.join(str(v) for v in vals[i:i + per]) + '\n')
    f.write('\t\t;\n')


with open(out, 'w', newline='\n') as f:
    f.write('# Opus CELT\'s fixed tables (RFC 6716; the 48 kHz mode), made by tools/media/opus_celt_tables.py\n')
    f.write('# from libopus\'s source (celt/modes.c, static_modes_fixed.h, quant_bands.c, cwrs.c, rate.c; BSD\n')
    f.write('# 3-clause, Xiph.Org and others). Don\'t change them by hand.\n\n')
    f.write('phi.MdOpusCeltTables:Library\n{\n')
    f.write('\t# the bands\' edges, in 5 ms frames\' bins (multiply by M for longer frames)\n')
    put(f, 'i16', 'ebands', eband)
    f.write('\t# the allocation vectors: 11 rows of 21 bands, in 1/32 bit per sample\n')
    put(f, 'u8', 'alloc', alloc, 21)
    f.write('\t# log2 of each band\'s width, in eighths of a bit\n')
    put(f, 'i16', 'logn', logn, 21)
    f.write('\t# the pulse cache: where each (LM + 1, band)\'s row starts in cache_bits, the rows (their length\n')
    f.write('\t# first, then the bits K pulses take, in eighths, less one), and each (LM, channels, band)\'s cap\n')
    put(f, 'i16', 'cache_index', cindex, 21)
    put(f, 'u8', 'cache_bits', cbits)
    put(f, 'u8', 'cache_caps', ccaps, 21)
    f.write('\t# the window\'s rising half, Q15\n')
    put(f, 'i16', 'window', window, 20)
    f.write('\t# and Q31 (libopus\'s for its 32-bit build, ENABLE_QEXT), for the inverse MDCT\n')
    put(f, 'int', 'window31', window31, 10)
    for n in (480, 240, 120, 60):
        f.write('\t# the FFT of %d points\' order of its inputs\n' % n)
        put(f, 'i16', 'bitrev%d' % n, bitrev[n], 30)
    f.write('\t# coarse energy\'s Laplace models: [LM][intra][band * 2]: the chance of 0 and the decay, Q8\n')
    put(f, 'u8', 'e_prob', eprob, 42)
    f.write('\t# each band\'s mean energy, Q4\n')
    put(f, 'i8', 'emeans', emeans, 25)
    f.write('\t# PVQ\'s U(N, K), in rows by the smaller of N and K (pvq_row:min gives where its row starts)\n')
    put(f, 'u32', 'pvq_u', pvq, 12)
    put(f, 'i16', 'pvq_row', rows, 15)
    f.write('\t# log2 of 1 to 24 (in eighths, rounded): the intensity parameter\'s reservation\n')
    put(f, 'u8', 'log2_frac', log2frac, 24)
    f.write('}\n')
print('wrote', os.path.normpath(out))
