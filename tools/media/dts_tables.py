#!/usr/bin/env python3
"""Make libs/media/medialib/dtstables.phi from the DTS standard's own text:

    python3 -I tools/media/dts_tables.py ts_102114v010201p.pdf ts_102114v010601p.pdf

The PDFs are ETSI TS 102 114 (DTS Coherent Acoustics), V1.2.1 of 2002 and V1.6.1 of 2019, which ETSI
publishes (www.etsi.org/deliver/etsi_ts/102100_102199/102114/). Their text is read here (each PDF's
own page streams: their fonts are plain ASCII; the 2002 one's are RC4-encrypted with no password, as
PDFs then often were), each table found by its title and checked. The Huffman books (D.5) come from
V1.2.1, whose tables are a column each (V1.6.1 sets them side by side and leaves out D65's last four
codes); each is a whole prefix code of exactly the levels it should have, and each is the same as
V1.6.1's wherever that one can be read whole. The 32-band filter bank's perfect reconstruction set
(D.8.1) is V1.2.1's, which other decoders use (V1.6.1 has another, close to it); its non-perfect set,
the scale factors (D.1), step sizes (D.2) and joint intensity's scales (D.3) are V1.6.1's, each
numbered there, the non-perfect set checked against V1.2.1's. The block codes (D.6) aren't tables
here: a code is its samples' indexes as digits (C.3.2's second method), which this checks against
V.3's text. The two vector codebooks (D.10: ADPCM's prediction coefficients and the high frequency
subbands) are in neither ("due to its extensive size, this table is not included here").
"""
import hashlib, os, re, sys, zlib

if len(sys.argv) != 3:
    sys.exit(__doc__)
PAD = bytes.fromhex('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A')


def rc4(k, data):
    S = list(range(256))
    j = 0
    for i in range(256):
        j = (j + S[i] + k[i % len(k)]) & 255
        S[i], S[j] = S[j], S[i]
    i = j = 0
    out = bytearray()
    for c in data:
        i = (i + 1) & 255
        j = (j + S[i]) & 255
        S[i], S[j] = S[j], S[i]
        out.append(c ^ S[(S[i] + S[j]) & 255])
    return bytes(out)


def literal(b, i):
    """a PDF literal string's bytes, from its '(' at b[i]"""
    out = bytearray()
    depth = 0
    while True:
        c = b[i]
        if c == 0x5C:
            n = b[i + 1]
            if 0x30 <= n <= 0x37:
                k, v = i + 1, 0
                while k < i + 4 and 0x30 <= b[k] <= 0x37:
                    v = v * 8 + b[k] - 0x30
                    k += 1
                out.append(v & 255)
                i = k
                continue
            out.append({0x6E: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12}.get(n, n))
            i += 2
            continue
        if c == 0x28:
            depth += 1
            if depth > 1:
                out.append(c)
        elif c == 0x29:
            depth -= 1
            if depth == 0:
                return bytes(out)
            out.append(c)
        else:
            out.append(c)
        i += 1


# ---- each PDF's text, as (page, y, x, text) items


def read(path):
    """a PDF's text: (page, y, x, text) items, in reading order"""
    d = open(path, 'rb').read()
    objs = {}
    for m in re.finditer(rb'(\d+) 0 obj(.*?)endobj', d, re.S):
        objs[int(m.group(1))] = m.group(2)
    key = None
    enc = re.search(rb'/Encrypt\s+(\d+) 0 R', d)
    if enc:
        # (the standard security handler's RC4 of 40 bits, with an empty user password: PDF 1.3's algorithm 3.2)
        eb = objs[int(enc.group(1))]
        assert re.search(rb'/R\s+2', eb), 'an encryption other than RC4 of 40 bits'
        o = literal(eb, eb.index(b'(', eb.index(b'/O')))
        P = int(re.search(rb'/P\s+(-?\d+)', eb).group(1))
        ident = bytes.fromhex(re.search(rb'/ID\s*\[\s*<([0-9a-fA-F]+)>', d).group(1).decode())
        key = hashlib.md5(PAD + o[:32] + (P & 0xFFFFFFFF).to_bytes(4, 'little') + ident).digest()[:5]

    def stream_of(body, num=None):
        s = body.find(b'stream')
        raw = body[s + 6:]
        raw = raw[2:] if raw[:2] == b'\r\n' else raw[1:] if raw[:1] in (b'\r', b'\n') else raw
        e = raw.rfind(b'endstream')
        ln = re.search(rb'/Length\s+(\d+)(?!\s+\d+\s+R)', body[:s])
        if ln and int(ln.group(1)) <= e:
            e = int(ln.group(1))
        raw = raw[:e]
        if key is not None and num is not None:
            raw = rc4(hashlib.md5(key + num.to_bytes(3, 'little') + b'\0\0').digest()[:10], raw)
        if b'FlateDecode' not in body[:s]:
            return raw
        try:
            return zlib.decompressobj().decompress(raw)
        except zlib.error:
            return b''

    for n, body in list(objs.items()):
        if re.search(rb'/Type\s*/ObjStm', body[:300]):
            t = stream_of(body, n)
            cnt = int(re.search(rb'/N (\d+)', body).group(1))
            first = int(re.search(rb'/First (\d+)', body).group(1))
            nums = [int(v) for v in t[:first].split()]
            for i in range(cnt):
                end = nums[2 * i + 3] if i + 1 < cnt else len(t) - first
                objs.setdefault(nums[2 * i], t[first + nums[2 * i + 1]:first + end])
    pages = []

    def walk(n):
        b = objs[n]
        if re.search(rb'/Type\s*/Pages', b):
            for k in re.findall(rb'(\d+) 0 R', re.search(rb'/Kids\s*\[(.*?)\]', b, re.S).group(1)):
                walk(int(k))
        else:
            c = re.search(rb'/Contents\s*(\[.*?\]|\d+ 0 R)', b, re.S).group(1)
            pages.append([int(x) for x in re.findall(rb'(\d+) 0 R', c)])
    walk(int(re.search(rb'/Pages (\d+) 0 R', objs[int(re.search(rb'/Root (\d+) 0 R', d).group(1))]).group(1)))
    tok = re.compile(rb'\((?:\\.|[^\\)])*\)|\[|\]|/[^\s/\[\]()<>]+|-?\d*\.?\d+|[A-Za-z\'"*]+|<[0-9a-fA-F]*>')

    def unesc(s):
        s = re.sub(rb'\\([0-7]{1,3})', lambda m: bytes([int(m.group(1), 8) & 255]), s[1:-1])
        return re.sub(rb'\\(.)', lambda m: m.group(1), s).decode('latin-1')

    items = []
    for page, refs in enumerate(pages):
        data = b''.join(stream_of(objs[n], n) for n in refs)
        lx = ly = lead = 0.0
        sz = 1.0
        stack, arr = [], None
        for t in tok.findall(data):
            if t == b'[':
                arr = []
                continue
            if t == b']':
                stack.append(arr)
                arr = None
                continue
            if arr is not None:
                if t.startswith(b'('):
                    arr.append(unesc(t))
                elif re.match(rb'-?\d*\.?\d+$', t) and float(t) < -180:
                    arr.append(' ')
                continue
            if t.startswith(b'(') or t.startswith(b'/') or re.match(rb'-?\d*\.?\d+$', t):
                stack.append(t)
                continue
            op = t.decode('latin-1')
            try:
                if op == 'Tm':
                    sz = abs(float(stack[-3])) or 1
                    lx, ly = float(stack[-2]), float(stack[-1])
                elif op in ('Td', 'TD'):
                    lx += float(stack[-2]) * sz
                    ly += float(stack[-1]) * sz
                    if op == 'TD':
                        lead = -float(stack[-1])
                elif op == 'T*':
                    ly -= lead * sz
                elif op == 'TL':
                    lead = float(stack[-1])
                elif op == 'Tj':
                    items.append((page, ly, lx, unesc(stack[-1])))
                elif op == 'TJ':
                    items.append((page, ly, lx, ''.join(stack[-1])))
            except (IndexError, ValueError, TypeError):
                pass
            stack = []
    items.sort(key=lambda t: (t[0], -round(t[1]), t[2]))
    return items


old, new = read(sys.argv[1]), read(sys.argv[2])
text_old = '\n'.join(s for _, _, _, s in old)
text = '\n'.join(s for _, _, _, s in new)
assert 'V1.2.1' in text_old and 'V1.6.1' in text, 'the two PDFs, V1.2.1 then V1.6.1'


def after(t, title, stop):
    """the text from the last of a title (the first is in the contents) to the next stop"""
    at = [m.end() for m in re.finditer(re.escape(title), t)][-1]
    return t[at:t.index(stop, at)]


def num(s):
    return float(s.replace(',', '.'))


# ---- the Huffman books (D.5): each a dict level -> (length, code)
LEVELS = {'3': range(-1, 2), '4': range(0, 4), '5': range(-2, 3), '7': range(-3, 4), '9': range(-4, 5), '12': range(1, 13),
          '13': range(-6, 7), '17': range(-8, 9), '25': range(-12, 13), '33': range(-16, 17), '65': range(-32, 33),
          '129': range(-64, 65)}
NAMES = (['A3'] + [c + '4' for c in 'ABCD'] + [c + '5' for c in 'ABC'] + [c + '7' for c in 'ABC'] + [c + '9' for c in 'ABC'] +
         [c + '12' for c in 'ABCDE'] + [c + '13' for c in 'ABC'] + [c + n for n in ('17', '25', '33', '65', '129') for c in 'ABCDEFG'] +
         ['S' + c + '129' for c in 'ABCDE'])


def triplets(toks, levels, xs=None):
    """(level, code length, code, x)s from a row's numbers (xs: where each number is)"""
    out, i = [], 0
    while i + 2 < len(toks):
        level, length, code = int(toks[i]), int(toks[i + 1]), int(toks[i + 2])
        x = xs[i] if xs else 0
        i += 3
        # (codes of more than three digits are printed with a space between their thousands)
        while i < len(toks) and re.match(r'^\d{3}$', toks[i]) and (int(toks[i]) not in levels or toks[i][0] == '0') \
                and 0 < length < 32 and code * 1000 + int(toks[i]) < (1 << length):
            code = code * 1000 + int(toks[i])
            i += 1
        out.append((level, length, code, x))
    assert i == len(toks), toks
    return out


def book(name, rows, whole=True):
    """a book's dict, checked: exactly its levels, a whole prefix code"""
    levels = list(LEVELS[re.sub(r'^S?[A-G]', '', name)])
    out = {}
    for level, length, code, x in rows:
        assert level in levels and level not in out and code < (1 << length), (name, level, length, code)
        out[level] = (length, code)
    if not whole and sorted(out) != levels:
        return None
    assert sorted(out) == levels, (name, sorted(set(levels) - set(out)))
    kraft = sum(2.0 ** -l for l, c in out.values())
    assert abs(kraft - 1) < 1e-12, (name, kraft)
    codes = sorted(format(c, '0%db' % l) for l, c in out.values())
    assert all(not b.startswith(a) for a, b in zip(codes, codes[1:])), name
    return out


def books_old():
    """V1.2.1's: a table a column, its title 'Table A.33'"""
    rows = {}
    name = None
    for page, y, x, s in old:
        m = re.match(r'^\s*Table (S?[A-G])\.(\d+)\s*$', s)
        if m:
            name = m.group(1) + m.group(2)
            rows.setdefault(name, [])
            continue
        if re.match(r'^\s*(D\.6|Table V)', s):
            name = None
        if name and y < 770 and re.match(r'^[\s\d+-]+$', s) and re.search(r'\d', s):
            rows[name].append(s)
    out = {}
    for name, lines in rows.items():
        if name in NAMES:
            toks = ' '.join(lines).replace('+', '').split()
            out[name] = book(name, triplets(toks, list(LEVELS[re.sub(r'^S?[A-G]', '', name)])))
    return out


def books_new():
    """V1.6.1's, where they can be read whole: tables side by side, numbers placed by where they are"""
    start = [i for i, it in enumerate(new) if it[3].startswith('D.5 ') and 'Huffman' in it[3]][-1]
    stop = [i for i, it in enumerate(new) if it[3].startswith('D.6 ') and 'Block' in it[3]][-1]
    rows = {}
    current = []                    # the tables over the columns now: (name, x, page, y)

    def flush(row):
        if not row or not current:
            return
        toks, xs = [], []
        for x, s in sorted(row):
            for t in s.split():
                toks.append(t)
                xs.append(x)
        got = triplets(toks, list(LEVELS[re.sub(r'^S?[A-G]', '', current[0][0])]), xs)
        if len(current) == 1:
            rows[current[0][0]] += got
        elif len(got) == len(current):
            for c, t in zip(current, got):
                rows[c[0]].append(t)
        else:
            for t in got:
                rows[min(current, key=lambda c: abs(c[1] - t[3]))[0]].append(t)

    row, row_y, row_page = [], None, None
    for page, y, x, s in new[start:stop]:
        if y > 770:
            continue
        titles = re.findall(r'Table (S?[A-G]\d+)', s)
        numbers = bool(re.match(r'^[\s\d-]+$', s) and re.search(r'\d', s))
        if titles or numbers:
            if row and (page != row_page or abs(y - row_y) > 2.5):
                flush(row)
                row = []
            if not row:
                row_y, row_page = y, page
        if titles:
            current = sorted([c for c in current if c[2] == page and abs(c[3] - y) < 12] + [(titles[0], x, page, y)], key=lambda c: c[1])
            rows.setdefault(titles[0], [])
            continue
        if numbers and current:
            row.append((x, s))
    flush(row)
    out = {}
    for name, r in rows.items():
        try:
            b = book(name, r, whole=False)
        except AssertionError:
            b = None
        if b is not None:
            out[name] = b
    return out


HUFF = books_old()
assert sorted(NAMES) == sorted(HUFF), sorted(set(NAMES) ^ set(HUFF))
same = books_new()
for name, b in same.items():
    assert HUFF[name] == b, ('V1.6.1 differs', name)
print('Huffman books: %d, %d of them the same in V1.6.1 (the rest it lays out past reading whole)' % (len(HUFF), len(same)))

# ---- the block codes (D.6): each element's levels' codes, which add up to the block's: a code is its
# samples' indexes (plus the offset) as digits of base levels, first sample lowest (C.3.2's second method).
# Checked on V.3's and V.5's text (the larger ones are laid out in columns; V.7's third element has a
# misprint, 47 for 147, which C.3.2's rule settles).
for n, stop in ((3, 'Table V.5'), (5, 'Table V.7')):
    body = after(text, 'Table V.%d' % n, stop)
    pairs = [(int(a), int(b)) for a, b in re.findall(r'^\s*(-?\d+)\s+(\d+)\s*$', body, re.M)]
    half = (n - 1) // 2
    assert pairs == [(l, (l + half) * n ** e) for e in range(4) for l in range(-half, half + 1)], ('V.%d' % n, pairs[:8])

# ---- scale factors (D.1), step sizes (D.2), joint intensity scales (D.3): V1.6.1's, numbered
s6 = after(text, 'D.1.1', 'D.1.2')
pairs = dict((int(a), int(b)) for a, b in re.findall(r'(?<![\d,])(\d+)\s+(\d+)\s+\d+,\d', s6))
scale6 = [pairs[i] for i in range(63)]
s7 = after(text, 'D.1.2', 'D.2 ')
pairs = dict((int(a), int(b)) for a, b in re.findall(r'(?<![\d,])(\d+)\s+(\d+)\s+\d+,\d', s7))
scale7 = [pairs[i] for i in range(125)]
assert scale6[0] == 1 and scale6[62] == 8317638 and scale7[124] == 8317638 and scale7[64] == scale6[32]
assert all(a <= b for a, b in zip(scale7, scale7[1:])) and all(a <= b for a, b in zip(scale6, scale6[1:]))
for i in range(63):
    assert scale6[i] == scale7[2 * i], i


def steps(body):
    p = dict((int(a), int(b)) for a, b in re.findall(r'^\s*(\d+)\s+(\d+)\s+\d', body, re.M))
    return [p[i] for i in range(27)]


lossy = steps(after(text, 'D.2.1', 'D.2.2'))
lossless = steps(after(text, 'D.2.2', 'D.3 '))
assert lossy[2] == 1 << 22 and lossless[1] == 1 << 22 and lossy[0] == 0 and lossless[26] == 1
assert all(a >= b for a, b in zip(lossy[1:], lossy[2:])) and all(a >= b for a, b in zip(lossless[1:], lossless[2:]))
js = after(text, 'D.3 ', 'D.4 ')
p = dict((int(a), num(b)) for a, b in re.findall(r'(?<![\d,])(\d+)\s+(\d+(?:,\d+)?)(?=\s)', js))
joint = [p[i] for i in range(129)]
assert joint[64] == 1 and abs(joint[104] - 10) < 1e-9 and all(a < b for a, b in zip(joint, joint[1:]))

# ---- the 32-band filter bank (D.8): non-perfect reconstruction V1.6.1's (numbered), perfect V1.2.1's
fir = after(text, 'D.8 ', 'D.9 ')
rows = re.findall(r'^\s*(\d+)\s+(-?\d,\d+e-?\d+)\s+(-?\d,\d+e-?\d+)\s+(-?\d,\d+e-?\d+)\s+(-?\d,\d+e-?\d+)\s*$', fir, re.M)
p = {}
for r in rows:
    p.setdefault(int(r[0]), r)
assert sorted(p) == list(range(512)), len(p)
lossy_fir = [num(p[i][2]) for i in range(512)]


def old_fir(title, stop):
    """V1.2.1's 512: three columns a page, each page's down its columns"""
    a = [i for i, it in enumerate(old) if it[3].startswith(title)][-1]
    b = [i for i, it in enumerate(old) if it[3].startswith(stop)][-1]
    out = []
    by_page = {}
    for page, y, x, s in old[a:b]:
        for k, v in enumerate(re.findall(r'[+-]\d\.\d+E[+-]\d+', s)):
            by_page.setdefault(page, []).append((round(x) + k * 1000, -y, float(v)))
    for page in sorted(by_page):
        cols = sorted(set(c for c, _, _ in by_page[page]))
        for c in cols:
            out += [v for cc, yy, v in sorted(t for t in by_page[page] if t[0] == c)]
    assert len(out) == 512, len(out)
    return out


perfect = old_fir('D.8.1', 'D.8.2')
lossy_old = old_fir('D.8.2', 'D.9 ')
assert lossy_old == lossy_fir, 'the non-perfect sets differ'
assert abs(perfect[0] - 1.135985195e-10) < 1e-19 and abs(perfect[1] - 7.018770981e-11) < 1e-19

# ---- as PHI: each Huffman book a lookup table (its first 8 bits, then more for longer codes)
def lookup(book):
    """entries for a book's codes: value << 8 | length, or for codes longer than the root's bits,
    -(the offset of a table of the bits after them << 8 | how many bits it takes)"""
    most = max(l for l, c in book.values())
    rb = min(most, 8)
    root = [None] * (1 << rb)
    longer = {}
    for v, (l, c) in book.items():
        if l <= rb:
            for k in range(1 << (rb - l)):
                root[(c << (rb - l)) | k] = (v, l)
        else:
            longer.setdefault(c >> (l - rb), []).append((v, l, c))
    out = [0] * (1 << rb)
    subs = []
    for prefix, codes in sorted(longer.items()):
        sb = max(l for v, l, c in codes) - rb
        t = [None] * (1 << sb)
        for v, l, c in codes:
            rest = c & ((1 << (l - rb)) - 1)
            for k in range(1 << (sb - (l - rb))):
                t[(rest << (sb - (l - rb))) | k] = (v, l)
        assert None not in t, 'a sub table not full'
        subs.append((prefix, sb, t))
    assert all(root[i] is not None or i in longer for i in range(1 << rb))
    return rb, root, subs


table = []
book_at, book_bits = [], []
for name in NAMES:
    rb, root, subs = lookup(HUFF[name])
    at = len(table)
    book_at.append(at)
    book_bits.append(rb)
    table += [0] * len(root)
    for i, e in enumerate(root):
        if e is not None:
            v, l = e
            table[at + i] = ((v + 128) << 5) | l
    for prefix, sb, t in subs:
        sat = len(table) - at
        assert sat < 2048 and sb < 16, (name, sat, sb)
        table[at + prefix] = 0x8000 | (sat << 4) | sb
        table += [((v + 128) << 5) | l for v, l in t]
assert max(table) < 65536 and len(table) < 65536


def rows_of(values, per=16):
    return '\n'.join('\t\t' + ' '.join(str(x) for x in values[i:i + per]) for i in range(0, len(values), per)) + ';'


def q(values, bits):
    return [int(round(v * (1 << bits))) for v in values]


out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'media', 'medialib', 'dtstables.phi')
with open(out, 'w', newline='\n') as f:
    f.write('''# DTS Coherent Acoustics' tables (ETSI TS 102 114, Annex D), made by tools/media/dts_tables.py from the
# standard's own text. Don't change them by hand.

phi.MdDtsTables:Library
{
	# the Huffman books (D.5), in this order: %s.
	# Book b's codes start at huff:(book_at:b): its next book_bits:b bits give (the value + 128) << 5 |
	# the code's length, or for a longer code 0x8000 | where a table of the bits after those starts
	# (from the book's start) << 4 | how many bits it takes.
	int book_at:
%s
	u8 book_bits:
%s
	u16 huff:
%s
	# the scale factors' square root tables (D.1.1, 6 bits; D.1.2, 7 bits)
	int scale6:
%s
	int scale7:
%s
	# the quantisers' step sizes (D.2), times 2^22: lossy, and lossless (RATE 31)
	int step_lossy:
%s
	int step_lossless:
%s
	# joint intensity's scale factors (D.3), times 2^17
	int joint:
%s
	# the 32-band filter bank's coefficients (D.8), times 2^30: perfect reconstruction, and not
	int fir_perfect:
%s
	int fir_lossy:
%s
}
''' % (' '.join(NAMES), rows_of(book_at), rows_of(book_bits), rows_of(table), rows_of(scale6), rows_of(scale7), rows_of(lossy),
       rows_of(lossless), rows_of(q(joint, 17)), rows_of(q(perfect, 30)), rows_of(q(lossy_fir, 30))))
print('wrote', os.path.relpath(out), '(%d Huffman entries)' % len(table))
