"""HE-AAC streams made at random, for checking medialib's SBR and parametric stereo against another
decoder where there's no encoder to make them: an ordinary ADTS AAC stream, with a fill element of SBR
data written into each of its blocks (ISO/IEC 14496-3, 4.4.2.8 and 8.4). Every kind of header, grid,
coding direction and coupling comes up; they sound of nothing much.

    data = stream(adts_bytes, seed, ps=False, header=None)

The codebooks are medialib's own (libs/media/medialib/sbrtables.phi); everything else here is written
from the standard, apart from medialib's decoder.
"""
import copy, math, os, random, re

here = os.path.dirname(os.path.abspath(__file__))


def books():
    text = open(os.path.join(here, '..', '..', 'libs', 'media', 'medialib', 'sbrtables.phi')).read()
    at = [int(x) for x in re.search(r'int book_at: ([\d ]+);', text).group(1).split()]
    tree = [int(x) for x in re.search(r'i8 tree:\n(.*?);', text, re.S).group(1).split()]
    out = []
    for start in at:
        codes, todo = {}, [(0, '')]
        while todo:
            node, bits = todo.pop()
            for b in (0, 1):
                v = tree[start + node * 2 + b]
                if v < 0:
                    codes[v + 64] = bits + str(b)
                else:
                    todo.append((v, bits + str(b)))
        out.append(codes)
    return out


BOOKS = books()
OFFSETS = {22050: [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13], 24000: [-5, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 16],
           32000: [-6, -4, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 16],
           44100: [-4, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 16, 20], 48000: [-4, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 16, 20]}


def near(x):
    return int(math.floor(x + 0.5))


def widths(a, b, n):
    v = [near(a * (b / a) ** (i / n)) for i in range(n + 1)]
    return sorted(v[i + 1] - v[i] for i in range(n))


def bands(rate, h):
    """(high resolution bands, low ones, noise bands) a header gives, or None"""
    k0 = near((4000 if rate >= 32000 else 3000) * 128 / rate) + OFFSETS[rate][h['start']]
    low = near((8000 if rate >= 32000 else 6000) * 128 / rate)
    if h['stop'] < 14:
        k2 = low + sum(sorted(near(low * (64 / low) ** ((i + 1) / 13)) - near(low * (64 / low) ** (i / 13)) for i in range(13))[:h['stop']])
    else:
        k2 = k0 * (h['stop'] - 12)
    k2 = min(k2, 64)
    if not 0 < k2 - k0 <= (48 if rate <= 32000 else 35 if rate == 44100 else 32):
        return None
    if h['scale'] == 0:
        dk = 2 if h['alter'] else 1
        n = 2 * ((k2 - k0 + 2) // 4) if h['alter'] else 2 * ((k2 - k0) // 2)
        d, left, i = [dk] * n, k2 - k0 - n * dk, 0
        if n < 1:
            return None
        while left:
            s = 1 if left > 0 else -1
            d[n - 1 - i if left > 0 else i] += s
            left -= s
            i += 1
    else:
        per = {1: 12, 2: 10, 3: 8}[h['scale']]
        k1 = 2 * k0 if k2 / k0 > 2.2449 else k2
        d = widths(k0, k1, 2 * near(per * math.log2(k1 / k0) / 2)) if near(per * math.log2(k1 / k0) / 2) else []
        if k1 < k2:
            n = 2 * near(per * math.log2(k2 / k1) / (2 * (1.3 if h['alter'] else 1.0)))
            if not d or not n:
                return None
            e = widths(k1, k2, n)
            if e[0] < d[-1]:
                c = min(d[-1] - e[0], (e[-1] - e[0]) // 2)
                e[0] += c
                e[-1] -= c
                e.sort()
            d += e
    if not d or min(d) < 1 or h['xover'] >= len(d):
        return None
    kx = k0 + sum(d[:h['xover']])
    high = len(d) - h['xover']
    # (the standard's limit: the patches must reach, and the core must have what's copied)
    if kx > 32 or high < 2:
        return None
    if not patched(rate, [k0 + sum(d[:i]) for i in range(len(d) + 1)], kx):
        return None
    noise = max(1, near(h['noise'] * math.log2(k2 / kx))) if h['noise'] else 1
    return (high, (high + 1) // 2, noise) if noise <= 5 else None


def patched(rate, master, kx):
    """whether everything from kx up is copied from below (4.6.18.6.3). A last patch of under 3 bands is
    dropped, and decoders differ in what they then make of the bands it was for."""
    k0, goal = master[0], near(2048000 / rate)
    msb, usb, n = k0, kx, 0
    k = next((i for i, m in enumerate(master) if m >= goal), len(master) - 1)
    for _ in range(40):
        j = k
        while master[j] > k0 - 1 + msb - ((master[j] - 2 + k0) & 1):
            j -= 1
        sb = master[j]
        size = sb - usb
        if size > 0:
            usb = msb = sb
            n += 1
        else:
            msb = kx
        if master[k] - sb < 3:
            k = len(master) - 1
        if sb == master[-1]:
            return n == 1 or size >= 3
    return False


class Bits:
    def __init__(self):
        self.s = []

    def put(self, v, n):
        assert 0 <= v < 1 << n, (v, n)
        self.s.append(format(v, '0%db' % n) if n else '')

    def code(self, book, v):
        self.s.append(BOOKS[book][v])

    def __str__(self):
        return ''.join(self.s)


class Channel:
    def __init__(self):
        self.env, self.floor, self.end = None, None, 0


def grid(b, rng, ch, amp):
    """the borders' coding; gives resolutions, how many noise floors, and whether it's in 3 dB steps"""
    while True:
        kind = rng.choice((0, 1, 2, 3)) if ch.end == 0 else rng.choice((2, 3))
        first = ch.end if kind >= 2 else 0
        last = rng.randint(0, 3) if kind in (1, 3) else 0
        lead = [rng.randint(0, 3) for _ in range(rng.randint(0, 3))] if kind >= 2 else []
        trail = [rng.randint(0, 3) for _ in range(rng.randint(0, 3))] if kind in (1, 3) else []
        if kind == 0:
            n = rng.choice((1, 2, 4))
            break
        n = len(lead) + len(trail) + 1
        if n <= 5 and first + sum(2 * x + 2 for x in lead) + sum(2 * x + 2 for x in trail) < 16 + last:
            break
    b.put(kind, 2)
    if kind == 0:
        b.put({1: 0, 2: 1, 4: 2}[n], 2)
        r = rng.randint(0, 1)
        b.put(r, 1)
        ch.end = 0
        return [r] * n, min(n, 2), amp if n > 1 else 0
    if kind >= 2:
        b.put(first, 2)
    if kind != 2:
        b.put(last, 2)
    if kind >= 2:
        b.put(len(lead), 2)
    if kind != 2:
        b.put(len(trail), 2)
    for x in lead + trail:
        b.put(x, 2)
    # (the middle border has to be inside: the pointer that puts it at the start is never sent)
    top = n if kind != 2 else n - 1 + 1
    pointer = rng.randint(0, top)
    if n == 1:
        pointer = rng.randint(0, 1)
    b.put(pointer, math.ceil(math.log2(n + 1)))
    res = [rng.randint(0, 1) for _ in range(n)]
    for r in (res[::-1] if kind == 1 else res):
        b.put(r, 1)
    ch.end = last
    return res, min(n, 2), amp


def high_of(i, res, high):
    return i if res or i == 0 else 2 * i - (high & 1)


def walk(rng, n, lo, hi, step):
    v = [rng.randint(lo, hi)]
    while len(v) < n:
        v.append(min(hi, max(lo, v[-1] + rng.randint(-step, step))))
    return v


def channel_data(b, rng, ch, shape, times, sizes, balance, what):
    res, floors, amp = shape
    high, low, noise = sizes
    if what == 'env':
        book = (4 if amp else 0) + (2 if balance else 0)
        bits = (6 if amp else 7) - (1 if balance else 0)
        for e, r in enumerate(res):
            n = high if r else low
            if balance:
                v = walk(rng, n, 4 if amp else 8, 8 if amp else 16, 2)
            else:
                v = walk(rng, n, 5, 16, 3) if amp else walk(rng, n, 10, 32, 5)
            if times[0][e]:
                for i in range(n):
                    b.code(book, v[i] - ch.env[high_of(i, r, high)])
            else:
                b.put(v[0], bits)
                for i in range(1, n):
                    b.code(book + 1, v[i] - v[i - 1])
            ch.env = [0] * high
            for i in range(n):
                for k in range(high_of(i, r, high), high_of(i + 1, r, high) if i + 1 < n else high):
                    ch.env[k] = v[i]
    else:
        for e in range(floors):
            v = walk(rng, noise, 4, 8, 2) if balance else walk(rng, noise, 2, 18, 4)
            if times[1][e]:
                for i in range(noise):
                    b.code(9 if balance else 8, v[i] - ch.floor[i])
            else:
                b.put(v[0], 5)
                for i in range(1, noise):
                    b.code(7 if balance else 5, v[i] - v[i - 1])
            ch.floor = v


def header(rng, rate):
    while True:
        h = dict(amp=rng.randint(0, 1), start=rng.randint(0, 15), stop=rng.randint(0, 15), xover=rng.randint(0, 3),
                 scale=rng.randint(0, 3), alter=rng.randint(0, 1), noise=rng.randint(0, 3), lim=rng.randint(0, 3),
                 gains=rng.randint(0, 3), inter=rng.randint(0, 1), smooth=rng.randint(0, 1))
        if bands(rate, h):
            return h


def put_header(b, h):
    for name, n in (('amp', 1), ('start', 4), ('stop', 4), ('xover', 3)):
        b.put(h[name], n)
    b.put(0, 2)
    b.put(3, 2)
    for name, n in (('scale', 2), ('alter', 1), ('noise', 2), ('lim', 2), ('gains', 2), ('inter', 1), ('smooth', 1)):
        b.put(h[name], n)


class Stereo:
    """parametric stereo's data"""

    def __init__(self, rng):
        self.rng = rng
        self.fresh = True

    def mode(self):
        rng = self.rng
        self.iid, self.icc = rng.choice((None, 0, 1, 2, 3, 4, 5)), rng.choice((None, 0, 1, 2, 3, 4, 5))
        self.last = [None, None]

    def put(self, b, change, again):
        rng = self.rng
        if self.fresh or change:
            self.mode()
        if self.fresh or change or again:
            # (repeated, as encoders do, or nobody could start in the middle)
            b.put(1, 1)
            for m in (self.iid, self.icc):
                b.put(m is not None, 1)
                if m is not None:
                    b.put(m, 3)
            b.put(0, 1)
            self.fresh = False
        else:
            b.put(0, 1)
        kind, size = rng.randint(0, 1), rng.randint(0, 3)
        if None in (self.last if self.iid is not None and self.icc is not None else [0]) and kind == 0 and size == 0:
            size = 1
        n = ((0, 1, 2, 4), (1, 2, 3, 4))[kind][size]
        b.put(kind, 1)
        b.put(size, 2)
        if kind:
            for e in sorted(rng.sample(range(32), n)):
                b.put(e, 5)
        for which, m in enumerate((self.iid, self.icc)):
            if m is None:
                continue
            count = (10, 20, 34)[m % 3]
            book = 12 if which else (14 if m > 2 else 10)
            lo, hi = (0, 7) if which else ((-15, 15) if m > 2 else (-7, 7))
            for _ in range(n):
                v = walk(rng, count, lo, hi, 3)
                time = self.last[which] is not None and rng.random() < 0.5
                b.put(time, 1)
                for i in range(count):
                    was = self.last[which][i] if time else (v[i - 1] if i else 0)
                    b.code(book + (0 if time else 1), v[i] - was)
                self.last[which] = v


def stream(adts, seed, ps=False, change=12):
    rng = random.Random(seed)
    out, pos, h, n = [], 0, None, 0
    chans, sizes = [Channel(), Channel()], None
    st = Stereo(rng)
    while pos + 7 <= len(adts):
        size = ((adts[pos + 3] & 3) << 11) | (adts[pos + 4] << 3) | (adts[pos + 5] >> 5)
        head = 7 if adts[pos + 1] & 1 else 9
        rate = 2 * (96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025)[(adts[pos + 2] >> 2) & 15]
        pair = ((adts[pos + 2] & 1) << 2 | adts[pos + 3] >> 6) == 2
        block = ''.join(format(x, '08b') for x in adts[pos + head:pos + size]).rstrip('0')
        assert block.endswith('111')
        saved = copy.deepcopy((rng, chans, st, h, sizes))
        b = Bits()
        fresh = n % change == 0
        put_h = fresh or rng.random() < 0.4
        b.put(put_h, 1)
        if fresh:
            h = header(rng, rate)
            sizes = bands(rate, h)
        if b.s[-1] == '1':
            put_header(b, h)
        if fresh:
            for c in chans:
                c.env = c.floor = None
        b.put(0, 1)
        coupled = False
        if pair:
            coupled = rng.random() < 0.5
            if coupled and chans[0].end != chans[1].end:
                coupled = False
            b.put(coupled, 1)
            if coupled != getattr(st, 'was', coupled):
                for c in chans:
                    c.env = c.floor = None
            st.was = coupled
        used = chans[:1 + pair]
        shapes = []
        for i, c in enumerate(used):
            if i and coupled:
                shapes.append(shapes[0])
                c.end = used[0].end
            else:
                shapes.append(grid(b, rng, c, h['amp']))
        # (an envelope in other steps than the last can't be coded from it)
        times = []
        for c, s in zip(used, shapes):
            ok = c.env is not None and getattr(c, 'amp', s[2]) == s[2]
            c.amp = s[2]
            t = ([int((ok or e > 0) and rng.random() < 0.5) for e in range(len(s[0]))],
                 [int((c.floor is not None or e > 0) and rng.random() < 0.5) for e in range(s[1])])
            for x in t[0] + t[1]:
                b.put(x, 1)
            times.append(t)
        for i, c in enumerate(used):
            if not (i and coupled):
                for _ in range(sizes[2]):
                    b.put(rng.randint(0, 3), 2)
        order = [(0, 'env'), (0, 'noise')] if not pair else \
            [(0, 'env'), (0, 'noise'), (1, 'env'), (1, 'noise')] if coupled else [(0, 'env'), (1, 'env'), (0, 'noise'), (1, 'noise')]
        for i, what in order:
            channel_data(b, rng, used[i], shapes[i], times[i], sizes, bool(i and coupled), what)
        for c in used:
            some = rng.random() < 0.4
            b.put(some, 1)
            if some:
                for _ in range(sizes[0]):
                    b.put(rng.random() < 0.2, 1)
        b.put(ps, 1)
        if ps:
            e = Bits()
            e.put(2, 2)
            st.put(e, rng.random() < 0.1, put_h)
            bits = str(e)
            bits += '0' * (-len(bits) % 8)
            count = len(bits) // 8
            b.put(min(count, 15), 4)
            if count >= 15:
                b.put(min(count - 15, 255), 8)         # (more is too big anyway: see below)
            b.s.append(bits)
        data = '1101' + str(b)
        if len(data) > 269 * 8:
            # (more than a fill element holds: made again, from where it was)
            rng, chans, st, h, sizes = saved[0], saved[1], saved[2], saved[3], saved[4]
            st.rng = rng
            rng.seed(rng.random())
            continue
        data += '0' * (-len(data) % 8)
        count = len(data) // 8
        fill = '110' + (format(count, '04b') if count < 15 else '1111' + format(count - 14, '08b')) + data
        block = block[:-3] + fill + '111'
        block += '0' * (-len(block) % 8)
        body = int(block, 2).to_bytes(len(block) // 8, 'big')
        size_ = len(body) + 7
        front = bytearray(adts[pos:pos + 7])
        front[1] |= 1
        front[3] = (front[3] & 0xFC) | (size_ >> 11)
        front[4] = (size_ >> 3) & 255
        front[5] = ((size_ & 7) << 5) | (front[5] & 31)
        out.append(bytes(front) + body)
        pos += size
        n += 1
    return b''.join(out)


if __name__ == '__main__':
    import sys
    open(sys.argv[2], 'wb').write(stream(open(sys.argv[1], 'rb').read(), int(sys.argv[3]), len(sys.argv) > 4))
