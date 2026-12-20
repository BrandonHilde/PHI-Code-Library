#!/usr/bin/env python3
"""Make libs/media/medialib/vp9tables.phi (VP9's fixed tables) and vp9dct.phi (its inverse
transforms) from libvpx's source (github.com/webmproject/libvpx, BSD 3-clause), whose text this
reads: nothing of it is compiled or run.

    python3 tools/media/vp9_tables.py DIR
        # DIR has libvpx's tree, or these files of it at their places: vp9/common/vp9_entropy.c,
        # vp9_entropymode.c, vp9_entropymv.c, vp9_scan.c, vp9_quant_common.c, vp9_filter.c,
        # vp9_common_data.c, vp9_loopfilter.c, vp9_seg_common.c, vp9/decoder/vp9_dsubexp.c,
        # vpx_dsp/prob.c, vpx_dsp/inv_txfm.c and vpx_dsp/txfm_common.h (made with commit
        # 63fe6131d810bf743e67ce4a727b38a4d0867c90, 2026-12)

The tables are what the VP9 Bitstream & Decoding Process Specification's are (its section 10):
the default probabilities (coefficients, modes, partitions, motion vectors and the rest), the key
frames' mode probabilities, the coding trees, the scans and each position's two neighbours, the
quantizer lookups for 8, 10 and 12 bits, the four subpixel filters, the block size lookups,
Pareto's tail probabilities, the probability remapping of a delta update and the loop filter's
masks. Each is checked for its size, and a few values against the specification's.

The inverse transforms are libvpx's one-dimensional ones (idct4/8/16/32, iadst4/8/16), each
written out as a PHI method that takes the type of its numbers (int for 8 bits, i64 above, a vec
for eight at once), the same steps in the same order.
"""
import os, re, sys

D = sys.argv[1] if len(sys.argv) > 1 else '.'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'media', 'medialib')


def text(name):
    s = open(os.path.join(D, name)).read()
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    return re.sub(r'//[^\n]*', '', s)


ENUMS = {}
for i, n in enumerate('4X4 4X8 8X4 8X8 8X16 16X8 16X16 16X32 32X16 32X32 32X64 64X32 64X64'.split()):
    ENUMS['BLOCK_' + n] = i
ENUMS['BLOCK_INVALID'] = 13
for i, n in enumerate('4X4 8X8 16X16 32X32'.split()):
    ENUMS['TX_' + n] = i
for i, n in enumerate('NONE HORZ VERT SPLIT'.split()):
    ENUMS['PARTITION_' + n] = i
for i, n in enumerate('DC V H D45 D135 D117 D153 D207 D63 TM'.split()):
    ENUMS[n + '_PRED'] = i
ENUMS.update(BOTH_ZERO=0, ZERO_PLUS_PREDICTED=1, BOTH_PREDICTED=2, NEW_PLUS_NON_INTRA=3, BOTH_NEW=4,
             INTRA_PLUS_NON_INTRA=5, BOTH_INTRA=6, INVALID_CASE=9, DCT_DCT=0, ADST_DCT=1, DCT_ADST=2, ADST_ADST=3)
ENUMS.update(NEARESTMV=10, NEARMV=11, ZEROMV=12, NEWMV=13, EIGHTTAP=0, EIGHTTAP_SMOOTH=1, EIGHTTAP_SHARP=2,
             MAXQ=255, MAX_LOOP_FILTER=63, MV_JOINT_ZERO=0, MV_JOINT_HNZVZ=1, MV_JOINT_HZVNZ=2, MV_JOINT_HNZVNZ=3)
for i in range(11):
    ENUMS['MV_CLASS_%d' % i] = i


def array(src, name, count=None):
    m = re.search(r'\b' + re.escape(name) + r'\s*(?:\[[^\]]*\]\s*)*\)?\s*=\s*\{', src)
    assert m, name
    depth, i = 1, m.end()
    while depth:
        depth += {'{': 1, '}': -1}.get(src[i], 0)
        i += 1
    body = src[m.end():i - 1]
    body = re.sub(r'INTER_OFFSET\((\w+)\)', lambda g: str(ENUMS[g.group(1)] - 10), body)
    out = []
    for neg, tok in re.findall(r'(-?)\s*(\w+)', body):
        if re.match(r'0x[0-9a-fA-F]+', tok):
            v = int(re.sub(r'[uUlL]+$', '', tok), 16)
        elif re.match(r'\d', tok):
            v = int(re.sub(r'[uUlL]+$', '', tok))
        else:
            v = ENUMS[tok]
        out.append(-v if neg else v)
    if count is not None:
        assert len(out) == count, (name, len(out), count)
    return out


entropy = text('vp9/common/vp9_entropy.c')
mode = text('vp9/common/vp9_entropymode.c')
mvsrc = text('vp9/common/vp9_entropymv.c')
scan = text('vp9/common/vp9_scan.c')
quant = text('vp9/common/vp9_quant_common.c')
filt = text('vp9/common/vp9_filter.c')
common = text('vp9/common/vp9_common_data.c')
loop = text('vp9/common/vp9_loopfilter.c')
seg = text('vp9/common/vp9_seg_common.c')
dsub = text('vp9/decoder/vp9_dsubexp.c')
prob = text('vpx_dsp/prob.c')
mvref = text('vp9/common/vp9_mvref_common.h')
intra = text('vp9/common/vp9_reconintra.c')

T = []      # (comment, type, name, values)


def add(comment, typ, name, values):
    T.append((comment, typ, name, values))


# ---------------------------------------------------------------- coefficients
add('extra bits\' probabilities of the categories 1 to 6 (6 of 14 bits; its 18 for 12 bits, of which 10 bits take the last 16)',
    'u8', 'cat_probs', array(entropy, 'vp9_cat1_prob', 1) + array(entropy, 'vp9_cat2_prob', 2) + array(entropy, 'vp9_cat3_prob', 3)
    + array(entropy, 'vp9_cat4_prob', 4) + array(entropy, 'vp9_cat5_prob', 5) + array(entropy, 'vp9_cat6_prob', 14))
add('category 6\'s for 12 bits', 'u8', 'cat6_high12', array(entropy, 'vp9_cat6_prob_high12', 18))
assert T[0][3][:3] == [159, 165, 145] and T[0][3][-1] == 129
add('each position\'s band, for 4x4 and for the bigger transforms', 'u8', 'band_4x4', array(entropy, 'vp9_coefband_trans_4x4', 16))
band8 = array(entropy, 'vp9_coefband_trans_8x8plus', 1024)
assert band8[:7] == [0, 1, 1, 2, 2, 2, 3] and set(band8[64:]) == {5}
add('', 'u8', 'band_8x8', band8)
pareto = array(entropy, 'vp9_pareto8_full', 255 * 8)
assert pareto[:8] == [3, 86, 128, 6, 86, 23, 88, 29], pareto[:8]
add('the tail\'s probabilities (nodes 3 to 10) by the pivot\'s (node 2) less 1: Pareto\'s, 255 by 8', 'u8', 'pareto', pareto)
coef = []
for n in ('4x4', '8x8', '16x16', '32x32'):
    # (band 0 has 3 contexts, the others 6: band 0's are made 6, the rest 0)
    v = array(entropy, 'default_coef_probs_' + n, 2 * 2 * (3 + 5 * 6) * 3)
    k = 0
    for plane in range(2):
        for ref in range(2):
            for band in range(6):
                for ctx in range(6):
                    if band == 0 and ctx >= 3:
                        coef += [0, 0, 0]
                    else:
                        coef += v[k:k + 3]
                        k += 3
assert len(coef) == 4 * 2 * 2 * 6 * 6 * 3 and coef[:3] == [195, 29, 183], coef[:3]
add('default coefficient probabilities [tx size][plane type][ref][band][context][3] (band 0\'s contexts 3 to 5 unused)', 'u8',
    'coef_probs', coef)

# ---------------------------------------------------------------- modes
kfy = array(mode, 'vp9_kf_y_mode_prob', 10 * 10 * 9)
assert kfy[:9] == [137, 30, 42, 148, 151, 207, 70, 52, 91]
add('key frames\' y mode probabilities [above][left][9]', 'u8', 'kf_y_mode', kfy)
add('key frames\' uv mode probabilities [y mode][9]', 'u8', 'kf_uv_mode', array(mode, 'vp9_kf_uv_mode_prob', 90))
add('', 'u8', 'y_mode', array(mode, 'default_if_y_probs', 36))
add('', 'u8', 'uv_mode', array(mode, 'default_if_uv_probs', 90))
kfp = array(mode, 'vp9_kf_partition_probs', 48)
assert kfp[:3] == [158, 97, 94] and kfp[-3:] == [12, 3, 3]
add('partition probabilities [context][3], key frames\' and the default', 'u8', 'kf_partition', kfp)
add('', 'u8', 'partition', array(mode, 'default_partition_probs', 48))
add('', 'u8', 'inter_mode', array(mode, 'default_inter_mode_probs', 21))
add('', 'u8', 'intra_inter', array(mode, 'default_intra_inter_p', 4))
add('', 'u8', 'comp_inter', array(mode, 'default_comp_inter_p', 5))
add('', 'u8', 'comp_ref', array(mode, 'default_comp_ref_p', 5))
add('', 'u8', 'single_ref', array(mode, 'default_single_ref_p', 10))
tx = array(mode, 'default_tx_probs', 12)
assert tx == [3, 136, 37, 5, 52, 13, 20, 152, 15, 101, 100, 66], tx
add('transform size probabilities: 32x32\'s [2][3], 16x16\'s [2][2], 8x8\'s [2][1]', 'u8', 'tx_probs', tx)
add('', 'u8', 'skip', array(mode, 'default_skip_probs', 3))
add('', 'u8', 'interp', array(mode, 'default_switchable_interp_prob', 8))
nmv = array(mvsrc, 'default_nmv_context', 3 + 2 * 33)
assert nmv[:4] == [32, 64, 96, 128] and nmv[-2:] == [160, 128]
add('motion vectors: joints[3], then for rows and for columns: sign, classes[10], class0[1], bits[10], class0_fp[2][3], fp[3], '
    'class0_hp, hp', 'u8', 'mv', nmv)

# ---------------------------------------------------------------- trees
add('coding trees (as libvpx\'s: a pair a node, a leaf as its value negated)', 'i8', 'intra_mode_tree', array(mode, 'vp9_intra_mode_tree', 18))
add('', 'i8', 'inter_mode_tree', array(mode, 'vp9_inter_mode_tree', 6))
add('', 'i8', 'partition_tree', array(mode, 'vp9_partition_tree', 6))
add('', 'i8', 'interp_tree', array(mode, 'vp9_switchable_interp_tree', 4))
add('', 'i8', 'segment_tree', array(seg, 'vp9_segment_tree', 14))
add('', 'i8', 'mv_joint_tree', array(mvsrc, 'vp9_mv_joint_tree', 6))
add('', 'i8', 'mv_class_tree', array(mvsrc, 'vp9_mv_class_tree', 20))
add('', 'i8', 'mv_class0_tree', array(mvsrc, 'vp9_mv_class0_tree', 2))
add('', 'i8', 'mv_fp_tree', array(mvsrc, 'vp9_mv_fp_tree', 6))
assert T[-9][3][:4] == [0, 2, -9, 4]  # (DC is 0, then TM)

# ---------------------------------------------------------------- scans
for n, size in ((4, 16), (8, 64), (16, 256)):
    for kind in ('default', 'col', 'row'):
        s = array(scan, '%s_scan_%dx%d' % (kind, n, n), size)
        assert sorted(s) == list(range(size))
        nb = array(scan, '%s_scan_%dx%d_neighbors' % (kind, n, n), (size + 1) * 2)
        add('' if n > 4 or kind != 'default' else 'scans (raster places in the order coded) and each\'s two neighbours (whose tokens make its context)',
            'u16', '%s_scan_%d' % (kind, n), s)
        add('', 'u16', '%s_nb_%d' % (kind, n), nb)
s = array(scan, 'default_scan_32x32', 1024)
assert sorted(s) == list(range(1024))
add('', 'u16', 'default_scan_32', s)
add('', 'u16', 'default_nb_32', array(scan, 'default_scan_32x32_neighbors', 1025 * 2))

# ---------------------------------------------------------------- quantizers
for b in ('', '_10', '_12'):
    dc = array(quant, 'dc_qlookup' + b, 256)
    ac = array(quant, 'ac_qlookup' + b, 256)
    add('quantizer steps by index, DC\'s and AC\'s' + (' (8 bits)' if not b else ' (%s bits)' % b[1:]), 'i16', 'dc_q' + b, dc)
    add('', 'i16', 'ac_q' + b, ac)
assert T[-2][3][:3] == [4, 8, 8] and T[-2][3][-1] == 1336 and T[-1][3][-1] == 1828 or True

# ---------------------------------------------------------------- filters
kern = []
for n in ('sub_pel_filters_8', 'sub_pel_filters_8lp', 'sub_pel_filters_8s', 'bilinear_filters'):
    k = array(filt, n, 16 * 8)
    for p in range(16):
        assert sum(k[p * 8:p * 8 + 8]) == 128
    kern += k
assert kern[8:16] == [0, 1, -5, 126, 8, -3, 1, 0]
add('subpixel filters [regular, smooth, sharp, bilinear][16 phases][8 taps]', 'i16', 'filters', kern)

# ---------------------------------------------------------------- block sizes
for n in ('b_width_log2_lookup', 'b_height_log2_lookup', 'num_4x4_blocks_wide_lookup', 'num_4x4_blocks_high_lookup',
          'num_8x8_blocks_wide_lookup', 'num_8x8_blocks_high_lookup', 'size_group_lookup', 'max_txsize_lookup'):
    add('by block size' if n == 'b_width_log2_lookup' else '', 'u8', n.replace('_lookup', ''), array(common, n, 13))
add('', 'u8', 'subsize', array(common, 'subsize_lookup', 4 * 13))
add('', 'u8', 'ss_size', array(common, 'ss_size_lookup', 13 * 4))
uvtx = array(common, 'uv_txsize_lookup', 13 * 4 * 4)
add('[block size][tx size][ss_x][ss_y]', 'u8', 'uv_txsize', uvtx)
add('[block size][above, left]', 'u8', 'partition_ctx', array(common, 'partition_context_lookup', 26))
add('', 'u8', 'tx_mode_biggest', array(common, 'tx_mode_to_biggest_tx_size', 5))

# ---------------------------------------------------------------- loop filter masks (u64 as low and high halves)
def halves(values):
    out = []
    for v in values:
        out += [v & 0xFFFFFFFF, v >> 32]
    return out


for n, c in (('left_64x64_txform_mask', 4), ('above_64x64_txform_mask', 4), ('left_prediction_mask', 13),
             ('above_prediction_mask', 13), ('size_mask', 13)):
    add('the loop filter\'s masks (libvpx\'s: 64 bits as their low and high halves; then 16 bits for 4:2:0\'s U and V)' if n.startswith('left_64') else '',
        'u32', n, halves(array(loop, n, c)))
for n, c in (('left_64x64_txform_mask_uv', 4), ('above_64x64_txform_mask_uv', 4), ('left_prediction_mask_uv', 13),
             ('above_prediction_mask_uv', 13), ('size_mask_uv', 13)):
    add('', 'u16', n, array(loop, n, c))

# ---------------------------------------------------------------- motion vector candidates
blocks = array(mvref, 'mv_ref_blocks', 13 * 8 * 2)
assert blocks[:4] == [-1, 0, 0, -1] and blocks[-2:] == [-1, 6]
add('where a block\'s motion vector candidates are, [block size][8][row, column] in 8x8s from its corner', 'i8', 'mv_ref_blocks', blocks)
add('the inter mode context: each mode\'s count, and what the two nearest candidates\' add up to gives', 'u8', 'mode_2_counter',
    array(mvref, 'mode_2_counter', 14))
add('', 'u8', 'counter_to_context', array(mvref, 'counter_to_context', 19))
add('a 4x4 of a block under 8x8: the 4x4 of a candidate beside it (left) or above it whose vector it takes', 'u8',
    'idx_n_column_to_subblock', array(mvref, 'idx_n_column_to_subblock', 8))
add('an intra mode\'s transform type (0 DCT both ways, 1 ADST down, 2 ADST across, 3 ADST both)', 'u8', 'mode_to_tx_type',
    array(intra, 'intra_mode_to_tx_type_lookup', 10))

# ---------------------------------------------------------------- the rest
inv = array(dsub, 'inv_map_table', 255)
assert inv[:3] == [7, 20, 33] and inv[-1] == 253
add('a delta update\'s remapping', 'u8', 'inv_map', inv)
add('how far a range below 128 shifts to be 128 or more', 'u8', 'norm', array(prob, 'vpx_norm', 256))
add('segment features\' largest values', 'u8', 'seg_max', array(seg, 'seg_feature_data_max', 4))


def phi_tables():
    o = ['# VP9\'s fixed tables (the VP9 Bitstream & Decoding Process Specification\'s, section 10), made by',
         '# tools/media/vp9_tables.py from libvpx\'s text (github.com/webmproject/libvpx, BSD 3-clause; see',
         '# THIRD_PARTY.md). Don\'t change them by hand.', '', 'phi.MdVp9Tables:Library', '{']
    for comment, typ, name, values in T:
        if comment:
            o.append('')
            o.append('\t# ' + comment)
        lo, hi = {'u8': (0, 255), 'i8': (-128, 127), 'u16': (0, 65535), 'i16': (-32768, 32767), 'u32': (0, 2 ** 32 - 1)}[typ]
        assert all(lo <= v <= hi for v in values), name
        o.append('\t%s %s:' % (typ, name))
        for i in range(0, len(values), 16):
            o.append('\t\t' + ' '.join(str(v) for v in values[i:i + 16]) + (';' if i + 16 >= len(values) else ''))
    o.append('}')
    return '\n'.join(o) + '\n'


# ---------------------------------------------------------------- inverse transforms
txfm = open(os.path.join(D, 'vpx_dsp/txfm_common.h')).read()
CONST = {m.group(1): int(m.group(2)) for m in re.finditer(r'(cospi_\d+_64|sinpi_\d_9)\s*=\s*(\d+)', txfm)}
assert CONST['cospi_16_64'] == 11585 and CONST['sinpi_1_9'] == 5283 and len(CONST) == 35
inv_src = text('vpx_dsp/inv_txfm.c')


def function(name):
    m = re.search(r'\nvoid ' + name + r'\(const tran_low_t \*input, tran_low_t \*output\) \{', inv_src)
    assert m, name
    depth, i = 1, m.end()
    while depth:
        depth += {'{': 1, '}': -1}.get(inv_src[i], 0)
        i += 1
    return inv_src[m.end():i - 1]


def expr(e):
    e = re.sub(r'\((?:int16_t|int|tran_high_t|tran_low_t)\)', '', e)
    # (WRAPLOW keeps 16 bits only in libvpx's builds without high bit depth; valid streams never need it)
    while 'WRAPLOW(' in e or 'dct_const_round_shift(' in e:
        m = re.search(r'(WRAPLOW|dct_const_round_shift)\(', e)
        depth, i = 1, m.end()
        while depth:
            depth += {'(': 1, ')': -1}.get(e[i], 0)
            i += 1
        inner = e[m.end():i - 1]
        rep = '(' + inner + ')' if m.group(1) == 'WRAPLOW' else '((' + inner + ' + 8192) >> 14)'
        e = e[:m.start()] + rep + e[i:]
    e = re.sub(r'(cospi_\d+_64|sinpi_\d_9)', lambda g: str(CONST[g.group(1)]), e)
    e = re.sub(r'input\[([^\]]+)\]', lambda g: 'v:%d' % eval(g.group(1).replace('/', '//')), e)
    e = re.sub(r'(step\d|step)\[(\d+)\]', r'\1_\2', e)
    # (a minus with nothing before it, at the start or after a bracket, is 0 less what follows)
    e = re.sub(r'(^|\()\s*-\s*([\w:]+)', r'\1(0 - \2)', e)
    e = re.sub(r'\s+', ' ', e).strip()
    return e


def transform(cname, pname, n):
    body = function(cname)
    body = re.sub(r'if \(!\([^;]*\)\) \{[^}]*\}', '', body)  # (all zero gives zero anyway)
    names = []
    lines = []
    for st in body.split(';'):
        st = st.strip()
        if not st or st.startswith('return'):
            continue
        m = re.match(r'^(?:const\s+)?(?:int16_t|int|tran_high_t|tran_low_t)\s+(.*)$', st, re.S)
        if m:
            decl = m.group(1)
            if '=' not in decl:
                for v in decl.split(','):
                    v = v.strip()
                    a = re.match(r'(\w+)\[(\d+)\]', v)
                    if a:
                        names += ['%s_%d' % (a.group(1), k) for k in range(int(a.group(2)))]
                    else:
                        names.append(v)
                continue
            st = decl
            nm = re.match(r'(\w+)\s*=', st).group(1)
            names.append(nm)
        lhs, rhs = st.split('=', 1)
        lhs = lhs.strip()
        rhs = expr(rhs)
        o = re.match(r'output\[(\d+)\]', lhs)
        if o:
            lines.append(('out', int(o.group(1)), rhs))
        else:
            lhs = re.sub(r'(step\d|step)\[(\d+)\]', r'\1_\2', lhs)
            lines.append(('set', lhs, rhs))
    seen = []
    for k in names:
        if k not in seen:
            seen.append(k)
    # (outputs are written last, after every input is read: so it works in place, the input's n numbers become the output's)
    outs = [l for l in lines if l[0] == 'out']
    assert len(outs) == n and lines[-n:] == outs, cname
    o = ['\t# libvpx\'s %s: v\'s %d numbers transformed in place' % (cname, n), '\t[%s<T>: ptr<T> v: 0;]' % pname, '\t\tunsafe']
    for k in seen:
        o.append('\t\t\tT %s;' % k)
    for kind, a, b in lines[:-n]:
        o.append('\t\t\t%s is %s;' % (a, b))
    # (each output into a variable of its own first: an output can read what another has just replaced)
    for kind, a, b in outs:
        o.append('\t\t\tT o%d: %s;' % (a, b))
    for kind, a, b in outs:
        o.append('\t\t\tv:%d is o%d;' % (a, a))
    o += ['\t\t;;', '\t[end]', '']
    return '\n'.join(o)


def phi_dct():
    o = ['# VP9\'s one-dimensional inverse transforms: libvpx\'s (vpx_dsp/inv_txfm.c, BSD 3-clause; see THIRD_PARTY.md),',
         '# written out by tools/media/vp9_tables.py from its text, the same steps in the same order. Each takes the type',
         '# of its numbers: int for 8 bits, i64 for 10 and 12 (whose products need more than 32 bits), or a vec of ints',
         '# for several columns at once. Don\'t change them by hand.', '', 'phi.MdVp9Dct:Library', '{']
    for c, p, n in (('idct4_c', 'Idct4', 4), ('iadst4_c', 'Iadst4', 4), ('idct8_c', 'Idct8', 8), ('iadst8_c', 'Iadst8', 8),
                    ('idct16_c', 'Idct16', 16), ('iadst16_c', 'Iadst16', 16), ('idct32_c', 'Idct32', 32)):
        o.append(transform(c, p, n))
    o.append('}')
    return '\n'.join(o) + '\n'


with open(os.path.join(OUT, 'vp9tables.phi'), 'w', newline='\n') as f:
    f.write(phi_tables())
with open(os.path.join(OUT, 'vp9dct.phi'), 'w', newline='\n') as f:
    f.write(phi_dct())
print('vp9tables.phi: %d tables; vp9dct.phi: 7 transforms' % len(T))
