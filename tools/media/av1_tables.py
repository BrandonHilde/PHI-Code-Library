#!/usr/bin/env python3
"""Writes libs/media/medialib/av1tables.phi: the AV1 specification's constants and tables, for MdAv1.

    python3 tools/media/av1_tables.py SPEC_DIR [DAV1D_DIR]

SPEC_DIR is a copy of the specification's source (https://github.com/AOMediaCodec/av1-spec, its
*.md files). Every constant in its tables of symbols and every table written as C in it
(`Name[ dims ] = { ... }`) is taken: each table is checked to hold exactly as many values as its
dimensions say, and written as one flat PHI array (its dimensions as constants beside it, NAME_D1,
NAME_D2..., so code indexes it as the specification does, row by row).

Quantizer_Matrix is the exception, being 101,160 values: only its fundamental matrices are kept (for
each level and plane, the 32x32 and the 32x16; a 16x32 is the 32x16 turned over, and that's checked),
and MdAv1Tables.QmFor makes the rest from them as the specification's section 9.5.2 does. The script
checks that this gives every value of the specification's table.

With DAV1D_DIR (a copy of dav1d's source), the default CDFs are also checked against dav1d's
src/cdf.c, which stores each as 32768 less the specification's numbers."""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'libs', 'media', 'medialib', 'av1tables.phi')
MOST_ELEMENTS = 16384


def constants(spec):
    found = {}
    later = {}
    for fn in sorted(os.listdir(spec)):
        if not fn.endswith('.md'):
            continue
        for m in re.finditer(r'^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|([^|\n]*)\|', open(os.path.join(spec, fn)).read(), re.M):
            name, text = m.group(1), m.group(2).replace('\\', '').strip()
            if re.fullmatch(r'-?\d+', text):
                value = int(text)
                if name in found and found[name] != value:
                    sys.exit('constant %s is %d and %d' % (name, found[name], value))
                found[name] = value
            else:
                later[name] = text          # an expression of other constants, worked out below
        # enumerations in the semantics' tables: the name last, its value in the column before it
        for line in open(os.path.join(spec, fn)).read().split('\n'):
            if not line.startswith('|'):
                continue
            cells = [c.strip().strip('`') for c in line.strip().strip('|').split('|')]
            cells = [c for c in cells if c]
            pair = None
            if len(cells) == 2 and re.fullmatch(r'[A-Z][A-Z0-9_]+', cells[0]) and re.fullmatch(r'-?\d+', cells[1]):
                pair = (cells[0], int(cells[1]))         # (a constant's own table: its name, then its value)
            else:
                # a value, then a name (which may end in a full stop, or have a note after it)
                for k in range(1, len(cells)):
                    m = re.match(r'([A-Z][A-Z0-9_]*[A-Z0-9])(?:\.?$|\s+\(|\s*$)', cells[k])
                    names = [c for c in cells if re.fullmatch(r'[A-Z][A-Z0-9_]*[A-Z0-9]\.?', c)]
                    if m and re.fullmatch(r'-?\d+', cells[k - 1]) and len(m.group(1)) > 2 and len(names) <= 1:
                        pair = (m.group(1), int(cells[k - 1]))
                        break
            if pair:
                name, value = pair
                if name in found and found[name] != value:
                    sys.exit('constant %s is %d and %d (%s)' % (name, found[name], value, fn))
                found[name] = value
    while later:
        done = [n for n, t in later.items() if all(w in found for w in re.findall(r'[A-Z][A-Z0-9_]+', t))]
        if not done:
            sys.exit('constants that can\'t be worked out: %s' % later)
        for n in done:
            found[n] = int(eval(later.pop(n), {}, dict(found)))
    return found


def tables(spec, consts):
    found = {}
    for fn in sorted(os.listdir(spec)):
        if not fn.endswith('.md'):
            continue
        s = open(os.path.join(spec, fn)).read()
        for m in re.finditer(r'^\s*([A-Z][A-Za-z0-9_]*)((?:\s*\[[^\]]*\])+)\s*=\s*\{', s, re.M):
            name = m.group(1)
            dims = []
            for d in re.findall(r'\[([^\]]*)\]', m.group(2)):
                d = d.strip()
                dims.append(eval(d, {}, dict(consts)) if d else None)
            start = m.end() - 1
            depth = 0
            i = start
            while True:
                c = s[i]
                if c == '{':
                    depth += 1
                elif c == '}':
                    depth -= 1
                    if depth == 0:
                        break
                i += 1
            body = re.sub(r'//[^\n]*', '', re.sub(r'/\*.*?\*/', '', s[start:i + 1], flags=re.S))
            items = [v.strip() for v in re.sub(r'[{}]', ',', body).split(',')]
            values = []
            for v in items:
                if not v:
                    continue
                words = v.split()
                if len(words) > 1 and all(re.fullmatch(r'[A-Za-z0-9_]+', w) for w in words):
                    # (the specification misses a comma between two values in some tables)
                    print('note: %s: no comma between %s' % (name, ' and '.join(words)))
                    values += [int(eval(w, {}, dict(consts))) for w in words]
                else:
                    values.append(int(eval(v, {}, dict(consts))))
            known = [d for d in dims if d is not None]
            if len(known) == len(dims):
                want = 1
                for d in dims:
                    want *= d
                if want != len(values):
                    sys.exit('%s has %d values, but its dimensions %s make %d' % (name, len(values), dims, want))
            elif len(known) == len(dims) - 1 and dims[0] is None:
                rest = 1
                for d in known:
                    rest *= d
                if len(values) % rest:
                    sys.exit('%s: %d values are not whole rows of %d' % (name, len(values), rest))
                dims[0] = len(values) // rest
            else:
                sys.exit('%s: dimensions %s can\'t be worked out' % (name, dims))
            if name in found:
                if found[name] != (dims, values):
                    sys.exit('%s is defined twice, differently' % name)
                continue
            found[name] = (dims, values)
    return found


def fundamental(dims, values):
    """The fundamental matrices of each level and plane, and a check that they make the whole table."""
    levels, planes, total = dims
    offsets = {}
    # sizes in the table's order (Qm_Offset's): 4x4, 8x8, 16x16, 32x32, 4x8, 8x4, 8x16, 16x8, 16x32,
    # 32x16, 4x16, 16x4, 8x32, 32x8 (each square size once; 64-wide sizes use the 32 ones)
    order = [(4, 4), (8, 8), (16, 16), (32, 32), (4, 8), (8, 4), (8, 16), (16, 8), (16, 32), (32, 16),
             (4, 16), (16, 4), (8, 32), (32, 8)]
    at = 0
    for w, h in order:
        offsets[(w, h)] = at
        at += w * h
    if at != total:
        sys.exit('Quantizer_Matrix: sizes add to %d, not %d' % (at, total))
    keep = []
    for level in range(levels):
        for plane in range(planes):
            base = (level * planes + plane) * total
            table = values[base:base + total]
            sq = table[offsets[(32, 32)]:offsets[(32, 32)] + 1024]
            wide = table[offsets[(32, 16)]:offsets[(32, 16)] + 512]       # 32 wide, 16 high
            tall = table[offsets[(16, 32)]:offsets[(16, 32)] + 512]       # 16 wide, 32 high
            for i in range(32):
                for j in range(16):
                    if tall[i * 16 + j] != wide[j * 32 + i]:
                        sys.exit('Quantizer_Matrix %d %d: 16x32 is not 32x16 turned over' % (level, plane))
            for (w, h), off in offsets.items():
                if w == h:
                    f, fw, fh = sq, 32, 32
                elif w > h:
                    f, fw, fh = wide, 32, 16
                else:
                    f, fw, fh = tall, 16, 32
                rw, rh = fw // w, fh // h
                pw, ph = (rw + 1) // 2 - 1, (rh + 1) // 2 - 1
                for i in range(h):
                    for j in range(w):
                        if table[off + i * w + j] != f[(rh * i + ph) * fw + rw * j + pw]:
                            sys.exit('Quantizer_Matrix %d %d %dx%d: subsampling gives another value' % (level, plane, w, h))
            keep += sq + wide
    return keep, offsets


def cdf_layout(spec, found):
    """The live CDF arrays and the default each starts from, as the semantics of init_non_coeff_cdfs and
    init_coeff_cdfs say ('YModeCdf is set to a copy of Default_Y_Mode_Cdf'), and the tile's own
    TileIntraFrameYModeCdf: [(live name, default name, by q context, dims without that)]."""
    text = open(os.path.join(spec, '07.bitstream.semantics.md')).read()
    out = []
    consts = constants(spec)
    for m in re.finditer(r'\*\s+(\w+Cdf)((?:\[ *\w+ *\])*)\s+is\s+set\s+to\s+a\s+copy\s+of\s+(Default_\w+Cdf)(\[ *idx *\])?'
                         r'(?:\s+for i = 0\.\.(\w+)-1(?: and comp = 0\.\.1)?)?', text):
        live, copies, default, by_q, count = m.group(1), m.group(2), m.group(3), bool(m.group(4)), m.group(5)
        if default not in found:
            sys.exit('%s copies %s, which isn\'t a table' % (live, default))
        dims = found[default][0]
        dims = dims[1:] if by_q else list(dims)
        # MvJointCdf[ i ] (and MvSignCdf[ i ][ comp ]): a copy for each MV context (and component)
        extra = []
        if copies:
            n_index = len(re.findall(r'\[', copies))
            extra = [consts[count]] + ([2] if n_index == 2 else [])
        out.append((live, default, by_q, extra + list(dims), len(extra)))
    out.append(('IntraFrameYModeCdf', 'Default_Intra_Frame_Y_Mode_Cdf', False, list(found['Default_Intra_Frame_Y_Mode_Cdf'][0]), 0))
    names = [o[0] for o in out]
    if len(set(names)) != len(names):
        sys.exit('a live CDF array is named twice')
    missing = [n for n in found if n.endswith('_Cdf') and n not in [o[1] for o in out]]
    if missing:
        sys.exit('default CDFs nothing copies: %s' % missing)
    return out


def phi_type(values):
    lo, hi = min(values), max(values)
    for t, a, b in (('u8', 0, 255), ('i8', -128, 127), ('u16', 0, 65535), ('i16', -32768, 32767)):
        if lo >= a and hi <= b:
            return t
    return 'int'


def check_dav1d(dav1d, found):
    src = open(os.path.join(dav1d, 'src', 'cdf.c')).read()
    # dav1d writes each CDF as CDFn(a, b, ...), the specification's numbers less its last two: only
    # checked loosely, that each of the specification's CDF rows appears there that way
    rows = set()
    for m in re.finditer(r'CDF\d+\(([^)]*)\)', src):
        rows.add(tuple(int(v) for v in re.findall(r'\d+', m.group(1))))
    missing = 0
    total = 0
    for name, (dims, values) in found.items():
        if not name.endswith('Cdf'):
            continue
        n = dims[-1]
        for r in range(0, len(values), n):
            row = values[r:r + n]
            # the specification's rows end 32768, 0 (the count); dav1d's macro takes the rest
            probs = tuple(row[:-2])
            # (rows that are an even spread, for sizes a symbol is never read at, dav1d keeps otherwise)
            if probs and all(probs[k] == round((k + 1) * 32768 / (len(probs) + 1)) for k in range(len(probs))):
                continue
            total += 1
            if probs and probs not in rows:
                missing += 1
    print('dav1d: %d of %d CDF rows (other than even spreads) differ from dav1d\'s' % (missing, total))
    if missing:
        sys.exit('the default CDFs don\'t agree with dav1d\'s')


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    spec = sys.argv[1]
    consts = constants(spec)
    found = tables(spec, consts)
    # Block_Width and Block_Height are used, not tabulated: a block's 4x4s across and down, times 4
    for name, of in (('Block_Width', 'Num_4x4_Blocks_Wide'), ('Block_Height', 'Num_4x4_Blocks_High')):
        dims, values = found[of]
        found[name] = (dims, [4 * v for v in values])
    qm_dims, qm_values = found.pop('Quantizer_Matrix')
    qm_keep, _ = fundamental(qm_dims, qm_values)
    if len(sys.argv) > 2:
        check_dav1d(sys.argv[2], found)

    lines = ['# The AV1 specification\'s constants and tables, for MdAv1: written by tools/media/av1_tables.py from',
             '# the specification\'s source, which checks each. Change that script and run it again, rather than this file.',
             '# Each table is one flat array, row by row, its dimensions beside it as NAME_D1, NAME_D2...',
             '',
             'use memory.mem;',
             '',
             'phi.MdAv1Tables:Library',
             '{']
    for name in sorted(consts):
        lines.append('\tconst int %s: %d;' % (name, consts[name]))
    lines.append('')
    for name in sorted(found):
        dims, values = found[name]
        if len(values) > MOST_ELEMENTS:
            sys.exit('%s has %d values, more than an array may' % (name, len(values)))
        for k, d in enumerate(dims):
            lines.append('\tconst int %s_D%d: %d;' % (name, k + 1, d))
        t = phi_type(values)
        if '_Scan_' in name:
            t = 'u16'           # every scan the same type: get_scan gives any of them
        lines.append('\t%s %s:' % (t, name))
        for i in range(0, len(values), 20):
            lines.append('\t\t' + ' '.join(str(v) for v in values[i:i + 20]))
        lines[-1] += ';'
    # the fundamental quantizer matrices, a plane to an array (each level's 32x32 then 32x16)
    per_plane = [[], []]
    for k in range(0, len(qm_keep), 1536):
        per_plane[(k // 1536) % 2] += qm_keep[k:k + 1536]
    for p, values in enumerate(per_plane):
        lines.append('\t# Quantizer_Matrix\'s fundamental matrices for %s: for each level, its 32x32, then its 32x16' % ('luma', 'chroma')[p])
        lines.append('\tu8 Qm_Fundamental_%d:' % p)
        for i in range(0, len(values), 20):
            lines.append('\t\t' + ' '.join(str(v) for v in values[i:i + 20]))
        lines[-1] += ';'
    # one CDF context: every live CDF array, one after another, as 16-bit numbers
    layout = cdf_layout(spec, found)
    at = 0
    lines.append('')
    lines.append('\t# One context of CDFs is CDF_SIZE u16s: each live CDF array (the specification\'s YModeCdf and the')
    lines.append('\t# rest, a tile\'s TileYModeCdf being the same place in the tile\'s context) at CDF_ its name, its')
    lines.append('\t# dimensions CDF_ its name _D1...; the last of each row is the symbol count.')
    for live, default, by_q, dims, rep in layout:
        n = 1
        for x in dims:
            n *= x
        lines.append('\tconst int CDF_%s: %d;' % (live, at))
        for k, x in enumerate(dims):
            lines.append('\tconst int CDF_%s_D%d: %d;' % (live, k + 1, x))
        at += n
    lines.append('\tconst int CDF_SIZE: %d;' % at)
    lines.append('')
    lines.append('\t# init_non_coeff_cdfs, and the tile\'s IntraFrameYModeCdf: a context\'s arrays set to their defaults')
    lines.append('\t[InitNonCoeffCdfs: ptr<u16> ctx: 0;]')
    for live, default, by_q, dims, rep in layout:
        if not by_q:
            one = 1
            for x in dims[rep:]:
                one *= x
            copies = 1
            for x in dims[:rep]:
                copies *= x
            for c in range(copies):
                lines.append('\t\tcall CopyCdf: ctx + (CDF_%s + %d) * 2 addr %s %d;' % (live, c * one, default, one))
    lines.append('\t[end]')
    lines.append('')
    lines.append('\t# init_coeff_cdfs: those coeffs( ) reads, from the defaults for quantizer context idx (0 to 3)')
    lines.append('\t[InitCoeffCdfs: ptr<u16> ctx: 0; int idx: 0;]')
    for live, default, by_q, dims, rep in layout:
        if by_q:
            n = 1
            for x in dims:
                n *= x
            lines.append('\t\tcall CopyCdf: ctx + CDF_%s * 2 (addr %s) + idx * %d %d;' % (live, default, n * 2, n))
    lines.append('\t[end]')
    lines.append('')
    lines.append('\t# load_cdfs\'s last step: each CDF\'s count (the last of each row) set to 0')
    lines.append('\t[ClearCdfCounts: ptr<u16> ctx: 0;]')
    lines.append('\t\tunsafe')
    for live, default, by_q, dims, rep in layout:
        rows = 1
        for x in dims[:-1]:
            rows *= x
        lines.append('\t\t\twhile int i: 0; i < %d; i++;' % rows)
        lines.append('\t\t\t\tctx:(CDF_%s + i * %d + %d) is 0;' % (live, dims[-1], dims[-1] - 1))
        lines.append('\t\t\t;;')
    lines.append('\t\t;;')
    lines.append('\t[end]')
    lines.append('')
    lines.append('\t[CopyCdf: ptr<u8> to: 0; ptr<u8> from: 0; int n: 0;]')
    lines.append('\t\tcall Mem.Copy: to from (n * 2) as u32;')
    lines.append('\t[end]')
    for live, default, by_q, dims, rep in layout:
        if phi_type(found[default][1]) != 'u16':
            sys.exit('%s isn\'t u16' % default)
    lines += ['',
              '\t# Each level\'s matrices made from its fundamental ones (made the first time a stream uses them):',
              '\t# QmFor gives the specification\'s Quantizer_Matrix[ level ][ plane ] as one array of QM_TOTAL_SIZE.',
              '\tptr<u8> qm_made[30];',
              '',
              '\t[QmFor: int level: 0; int plane: 0; : ptr<u8>]',
              '\t\tint k: level * 2 + plane;',
              '\t\tif qm_made:k is not 0 return qm_made:k;',
              '\t\tptr<u8> m: new u8[QM_TOTAL_SIZE];',
              '\t\tif m is 0 return 0;',
              '\t\tptr<u8> f: (addr Qm_Fundamental_0) as ptr<u8>;',
              '\t\tif plane is 1',
              '\t\t\tf is (addr Qm_Fundamental_1) as ptr<u8>;',
              '\t\t;;',
              '\t\tptr<u8> sq: f + level * 1536;',
              '\t\tptr<u8> wide: sq + 1024;',
              '\t\tint pos: 0;',
              '\t\t# the sizes in the table\'s order: 4x4 8x8 16x16 32x32 4x8 8x4 8x16 16x8 16x32 32x16 4x16 16x4 8x32 32x8',
              '\t\tint ws: 4 8 16 32 4 8 8 16 16 32 4 16 8 32;',
              '\t\tint hs: 4 8 16 32 8 4 16 8 32 16 16 4 32 8;',
              '\t\twhile int s: 0; s < 14; s++;',
              '\t\t\tint w: ws:s;',
              '\t\t\tint h: hs:s;',
              '\t\t\tint fw: 32;',
              '\t\t\tint fh: 32;',
              '\t\t\tif w > h',
              '\t\t\t\tfh is 16;',
              '\t\t\t;;',
              '\t\t\telif w < h',
              '\t\t\t\tfw is 16;',
              '\t\t\t;;',
              '\t\t\tint rw: fw / w;',
              '\t\t\tint rh: fh / h;',
              '\t\t\tint pw: (rw + 1) / 2 - 1;',
              '\t\t\tint ph: (rh + 1) / 2 - 1;',
              '\t\t\twhile int i: 0; i < h; i++;',
              '\t\t\t\twhile int j: 0; j < w; j++;',
              '\t\t\t\t\tint r: rh * i + ph;',
              '\t\t\t\t\tint c: rw * j + pw;',
              '\t\t\t\t\tif w is h',
              '\t\t\t\t\t\tm:pos is sq:(r * 32 + c);',
              '\t\t\t\t\t;;',
              '\t\t\t\t\telif w > h',
              '\t\t\t\t\t\tm:pos is wide:(r * 32 + c);',
              '\t\t\t\t\t;;',
              '\t\t\t\t\telse',
              '\t\t\t\t\t\tm:pos is wide:(c * 32 + r);         # (16x32: the 32x16 turned over)',
              '\t\t\t\t\t;;',
              '\t\t\t\t\tpos++;',
              '\t\t\t\t;;',
              '\t\t\t;;',
              '\t\t;;',
              '\t\tqm_made:k is m;',
              '\t[end: m]',
              '}',
              '']
    with open(OUT, 'w', newline='\n') as f:
        f.write('\n'.join(lines))
    print('wrote %s: %d constants, %d tables, %d values (%d of Quantizer_Matrix\'s %d kept)' % (
        os.path.relpath(OUT), len(consts), len(found), sum(len(v) for d, v in found.values()) + len(qm_keep),
        len(qm_keep), len(qm_values)))


if __name__ == '__main__':
    main()
