#!/usr/bin/env python3
"""Make medialib's MPEG-4 Part 2 test files and their references (libs/media/tests/media/video/mpeg4.*,
xvid.*, divx.*):

    python3 tools/media/make_mpeg4_test.py [NAME ...]             (only those, or all)

A second of flower.mp4, made small, by ffmpeg's own MPEG-4 encoder and by libxvid, in each kind of
MPEG-4 Part 2 a DivX or Xvid file has: I-, P- and B-VOPs, four vectors, quarter samples, MPEG's
quantiser with its own matrices, global motion, resync markers, a size that isn't whole macroblocks,
DivX's "packed" B-VOPs (two VOPs in an AVI chunk, then a place holder: made here from an unpacked
stream, as DivX 5 wrote them), interlacing, and a stream by itself. NAME.crcs is ffmpeg's decoding of each
(outside evidence, never medialib's own answer), a line a picture: when it's shown (milliseconds,
from the first), its size, and the CRC-32 of its Y, and of its U then V. ffmpeg is asked for its
"simple" inverse DCT (-idct simple), the one medialib's is: the standard leaves decoders their own
(IEEE 1180's accuracy), and ffmpeg's default on ARM is another.
"""
import os, struct, sys
import video_check as vc

here = os.path.join(vc.repo, 'libs', 'media', 'tests', 'media', 'video')
os.makedirs(here, exist_ok=True)
# (and on one thread: ffmpeg's frame threads don't hand each other the field vectors an interlaced B-VOP's
# direct prediction takes, so it decodes those differently on more than one, 2026-12-19, ffmpeg 8.1)
REF = ['-threads', '1', '-idct', 'simple', '-flags:v', '+bitexact']


def flower(seconds, size, *args):
    return ['-ss', '1', '-t', seconds] + vc.FLOWER + ['-vf', 'scale=' + size, '-an'] + list(args)


LAVC = ['-c:v', 'mpeg4', '-g', '12']
FILES = [
    # Simple profile: I and P, four vectors, AC prediction, resync markers every 250 bytes or so
    ('mpeg4.sp.avi', flower('1', '176:144', *LAVC, '-q:v', '5', '-flags', '+mv4+aic', '-ps', '250')),
    # Advanced Simple: B-VOPs (direct prediction), quarter samples, a size that isn't whole macroblocks
    ('mpeg4.asp.mp4', flower('1', '174:100', *LAVC, '-q:v', '4', '-bf', '2', '-flags', '+mv4+aic+qpel', '-mbd', 'rd',
                             '-trellis', '1')),
    # MPEG's quantiser, with matrices of its own, B-VOPs, in Matroska
    ('mpeg4.mq.mkv', flower('1', '160:96', *LAVC, '-q:v', '5', '-bf', '1', '-mpeg_quant', '1', '-flags', '+mv4',
                            '-intra_matrix', ','.join(str(8 + (i % 8) * 2 + (i // 8) * 3) for i in range(64)),
                            '-inter_matrix', ','.join(str(16 + (i % 8) + (i // 8) * 2) for i in range(64)))),
    # a stream by itself
    ('mpeg4.m4v', flower('1', '128:80', *LAVC, '-q:v', '6', '-bf', '1', '-f', 'm4v')),
    # Xvid's, as its AVIs are
    ('xvid.avi', flower('1', '176:144', '-c:v', 'libxvid', '-q:v', '5', '-bf', '2', '-g', '12', '-vtag', 'XVID')),
    # Xvid's quarter samples and global motion
    ('xvid.gmc.avi', flower('1', '176:144', '-c:v', 'libxvid', '-q:v', '5', '-bf', '1', '-g', '12', '-gmc', '1',
                            '-flags', '+qpel', '-vtag', 'XVID')),
    # interlaced: field DCT, field prediction, B-VOPs' direct prediction from fields, quarter samples
    ('mpeg4.ilace.mkv', flower('0.5', '176:144', *LAVC, '-q:v', '5', '-bf', '2', '-flags', '+ildct+ilme+qpel', '-top', '1')),
    # a kind it refuses (its reason is what's checked): data partitioning
    ('mpeg4.dp.avi', flower('0.2', '176:144', *LAVC, '-q:v', '5', '-ps', '250', '-data_partitioning', '1')),
]
# DivX's packed B-VOPs: made from this, by pack()
PACKED = ('divx.avi', flower('1', '176:144', *LAVC, '-q:v', '5', '-bf', '1', '-flags', '+mv4', '-f', 'm4v'))


class Bits:
    def __init__(self, data):
        self.d, self.p = data, 0

    def get(self, n):
        v = 0
        for _ in range(n):
            v = (v << 1) | ((self.d[self.p >> 3] >> (7 - (self.p & 7))) & 1)
            self.p += 1
        return v


def units(data):
    """the stream cut at its start codes: (code, bytes from the start code on)"""
    at = [i for i in range(len(data) - 3) if data[i] == 0 and data[i + 1] == 0 and data[i + 2] == 1]
    return [(data[a + 3], data[a:b]) for a, b in zip(at, at[1:] + [len(data)])]


def time_bits(vol):
    """the bits of a VOP's time increment, from its video object layer"""
    b = Bits(vol[4:])
    b.get(1)
    b.get(8)
    if b.get(1):
        b.get(7)
    if b.get(4) == 15:
        b.get(16)
    if b.get(1):
        b.get(3)
        if b.get(1):
            b.get(79)
    b.get(2)
    b.get(1)
    res = b.get(16)
    n = 1
    while (1 << n) < res:
        n += 1
    return n


def n_vop(bits):
    """a P-VOP that isn't coded, DivX's place holder after a packed pair"""
    v = ['01', '0', '1', '0' * bits, '1', '0']
    s = ''.join(v)
    s += '0' + '1' * ((8 - (len(s) + 1) % 8) % 8)
    return b'\0\0\1\xb6' + int(s, 2).to_bytes(len(s) // 8, 'big')


def avi(path, chunks, w, h, rate=25):
    """an AVI of one video stream, its chunks as they are"""
    strh = struct.pack('<4s4sIHHIIIIIIIIhhhh', b'vids', b'DIVX', 0, 0, 0, 0, 1, rate, 0, len(chunks), 0, 0xFFFFFFFF, 0, 0, 0, w, h)
    strf = struct.pack('<IiiHH4sIiiII', 40, w, h, 1, 24, b'DIVX', w * h * 3, 0, 0, 0, 0)

    def ck(tag, body):
        return tag + struct.pack('<I', len(body)) + body + (b'\0' if len(body) & 1 else b'')

    def lst(tag, body):
        return ck(b'LIST', tag + body)

    avih = struct.pack('<IIIIIIIIIIIIII', 1000000 // rate, 0, 0, 0x10, len(chunks), 0, 1, 0, w, h, 0, 0, 0, 0)
    hdrl = lst(b'hdrl', ck(b'avih', avih) + lst(b'strl', ck(b'strh', strh) + ck(b'strf', strf)))
    movi, idx, pos = b'', b'', 4
    for c in chunks:
        key = 0x10 if c[4:].find(b'\0\0\1\xb6') >= 0 and (c[c.find(b'\0\0\1\xb6') + 4] >> 6) == 0 else 0
        idx += struct.pack('<4sIII', b'00dc', key, pos, len(c))
        one = ck(b'00dc', c)
        movi += one
        pos += len(one)
    body = b'AVI ' + hdrl + lst(b'movi', movi) + ck(b'idx1', idx)
    with open(path, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', len(body)) + body)


def pack(name, args):
    """DivX's packed B-VOPs, from ffmpeg's stream of one B-VOP between I and P: each P and the B after
    it in one chunk, and a place holder where the B was; "DivX503b2000p" in the user data says so"""
    raw = os.path.join(vc.tmp, 'packed.m4v')
    vc.ff(*args, raw)
    data = open(raw, 'rb').read()
    us = units(data)
    head = b''.join(u for c, u in us[:[c for c, _ in us].index(0xB6)])
    bits = time_bits([u for c, u in us if 0x20 <= c <= 0x2F][0])
    head += b'\0\0\1\xb2DivX503b2000p'
    vops = [u for c, u in us if c == 0xB6]
    kinds = [v[4] >> 6 for v in vops]
    chunks = []
    i = 0
    while i < len(vops):
        if kinds[i] != 2 and i + 1 < len(vops) and kinds[i + 1] == 2 and i > 0:
            chunks += [vops[i] + vops[i + 1], n_vop(bits)]
            i += 2
        else:
            chunks.append(vops[i])
            i += 1
    chunks[0] = head + chunks[0]
    path = os.path.join(here, name)
    avi(path, chunks, 176, 144)
    os.remove(raw)
    return path


def crcs(path, name):
    ref = vc.reference(path, REF)
    with open(path + '.crcs', 'w', newline='\n') as f:
        for us, w, h, y, uv in ref:
            f.write('%d %dx%d %d/%d\n' % ((us - ref[0][0] + 500) // 1000, w, h, y, uv))
    print(name, os.path.getsize(path), 'bytes,', len(ref), 'pictures')


def main():
    for name, args in FILES:
        if sys.argv[1:] and name not in sys.argv[1:]:
            continue
        path = os.path.join(here, name)
        vc.ff(*args, *(['-bitexact'] if 'libxvid' not in args else []), path)
        crcs(path, name)
    name, args = PACKED
    if not sys.argv[1:] or name in sys.argv[1:]:
        crcs(pack(name, args), name)


main()
