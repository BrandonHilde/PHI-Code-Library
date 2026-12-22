#!/usr/bin/env python3
"""Put a Matroska file's sound frames several to a block (laced), as mkvmerge does and ffmpeg doesn't:

    python3 tools/media/lace_mkv.py IN.mkv OUT.mkv [FRAMES [plain]]

FRAMES to a block (8 without it), their sizes told EBML's way. plain leaves out each track's DefaultDuration, so
how long a frame is must be worked out from what it is. IN is ffmpeg's (its elements' sizes are all known).
"""
import sys

SEGMENT, INFO, TRACKS, TRACK, CLUSTER = 0x18538067, 0x1549A966, 0x1654AE6B, 0xAE, 0x1F43B675
TIMECODE, SIMPLE, NUMBER, TYPE, EACH = 0xE7, 0xA3, 0xD7, 0x83, 0x23E383


def vint(d, p, keep):
    n = 1
    while not d[p] & (0x80 >> (n - 1)):
        n += 1
    v = int.from_bytes(d[p:p + n], 'big')
    return (v if keep else v & ((1 << (7 * n)) - 1)), p + n


def elements(d, p, stop):
    while p < stop:
        i, q = vint(d, p, True)
        size, q = vint(d, q, False)
        yield i, d[q:q + size]
        p = q + size


def make(i, body):
    return i.to_bytes((i.bit_length() + 7) // 8, 'big') + (len(body) | 1 << 56).to_bytes(8, 'big') + body


def size_vint(v):
    n = next(n for n in range(1, 8) if v < (1 << (7 * n)) - 1)
    return (v | 1 << (7 * n)).to_bytes(n, 'big')


def difference(v):
    n = next(n for n in range(1, 8) if abs(v) < (1 << (7 * n - 1)) - 1)
    return ((v + (1 << (7 * n - 1)) - 1) | 1 << (7 * n)).to_bytes(n, 'big')


def lace(d, each, plain):
    top = list(elements(d, 0, len(d)))
    out = make(*top[0])
    segment = b''
    sound = None
    for i, body in elements(top[1][1], 0, len(top[1][1])):
        if i == INFO:
            segment += make(i, body)
        elif i == TRACKS:
            tracks = b''
            for j, t in elements(body, 0, len(body)):
                if j != TRACK:
                    continue
                parts = [(k, v) for k, v in elements(t, 0, len(t)) if not (plain and k == EACH)]
                if int.from_bytes(dict(parts)[TYPE], 'big') == 2:
                    sound = int.from_bytes(dict(parts)[NUMBER], 'big')
                    parts = [(k, v) for k, v in parts if k != 0x9C] + [(0x9C, b'\1')]      # FlagLacing
                tracks += make(j, b''.join(make(k, v) for k, v in parts))
            segment += make(i, tracks)
        elif i == CLUSTER:
            cluster = b''
            held = []

            def let_go():
                if not held:
                    return b''
                head, frames = held[0][0], [f for _, f in held]
                sizes = b''
                if len(frames) > 1:
                    sizes = bytes([len(frames) - 1]) + size_vint(len(frames[0]))
                    sizes += b''.join(difference(len(b) - len(a)) for a, b in zip(frames, frames[1:-1]))
                    head = head[:3] + bytes([head[3] | 6])
                held.clear()
                return make(SIMPLE, head + sizes + b''.join(frames))
            for j, b in elements(body, 0, len(body)):
                if j != SIMPLE:
                    cluster += make(j, b) if j == TIMECODE else b''
                elif b[0] & 0x7F == sound:
                    held.append((b[:4], b[4:]))
                    if len(held) == each:
                        cluster += let_go()
                else:
                    cluster += make(j, b)
            cluster += let_go()
            segment += make(i, cluster)
    return out + make(SEGMENT, segment)


if __name__ == '__main__':
    with open(sys.argv[1], 'rb') as f:
        got = lace(f.read(), int(sys.argv[3]) if len(sys.argv) > 3 else 8, 'plain' in sys.argv[4:])
    with open(sys.argv[2], 'wb') as f:
        f.write(got)
