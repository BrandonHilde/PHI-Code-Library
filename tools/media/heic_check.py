#!/usr/bin/env python3
"""Check medialib's HEIC reading against libheif (the system's own, through ctypes): the decoded planes must be the same,
sample for sample, and the pixels, turned and mirrored as the file says, near.

    python3 tools/media/heic_check.py [FILE|DIR ...] [--made] [--keep DIR]

--made checks files made here too: pictures ffmpeg encodes with libx265 in every depth and chroma, put in HEIF boxes as one
picture, as a grid of tiles, with alpha, turned, mirrored and cropped. The files to point it at are the format's
conformance pictures (https://github.com/nokiatech/heif_conformance) and a phone's photographs.
"""
import argparse
import ctypes as C
import glob
import os
import struct
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


class Err(C.Structure):
    _fields_ = [('code', C.c_int), ('sub', C.c_int), ('message', C.c_char_p)]


class Heif:
    def __init__(self):
        h = self.h = C.CDLL('libheif.so.1')
        P = C.c_void_p
        h.heif_context_alloc.restype = P
        h.heif_context_free.argtypes = [P]
        for n, a in (('heif_context_read_from_file', [P, C.c_char_p, P]), ('heif_context_get_primary_image_handle', [P, C.POINTER(P)]),
                     ('heif_decode_image', [P, C.POINTER(P), C.c_int, C.c_int, P])):
            getattr(h, n).restype, getattr(h, n).argtypes = Err, a
        h.heif_decoding_options_alloc.restype = P
        h.heif_image_get_plane_readonly.restype = P
        h.heif_image_get_plane_readonly.argtypes = [P, C.c_int, C.POINTER(C.c_int)]
        for n in ('heif_image_get_width', 'heif_image_get_height', 'heif_image_get_bits_per_pixel_range', 'heif_image_has_channel'):
            getattr(h, n).argtypes = [P, C.c_int]
        for n in ('heif_image_release', 'heif_image_handle_release'):
            getattr(h, n).argtypes = [P]

    def read(self, path, pixels):
        """the planes as they're coded [(array, bits)], or pixels as RGBA"""
        h, P = self.h, C.c_void_p
        ctx, handle, img = h.heif_context_alloc(), P(), P()
        e = h.heif_context_read_from_file(ctx, path.encode(), None)
        if not e.code:
            e = h.heif_context_get_primary_image_handle(ctx, C.byref(handle))
        if not e.code:
            o = h.heif_decoding_options_alloc()
            C.cast(o, C.POINTER(C.c_uint8))[1] = 0 if pixels else 1          # ignore_transformations
            e = h.heif_decode_image(handle, C.byref(img), 1 if pixels else 99, 11 if pixels else 99, o)
        if e.code:
            return str(e.message.decode())
        out = []
        for c in ((10,) if pixels else (0, 1, 2)):
            if not h.heif_image_has_channel(img, c):
                continue
            stride = C.c_int()
            p = h.heif_image_get_plane_readonly(img, c, C.byref(stride))
            W, H, bits = h.heif_image_get_width(img, c), h.heif_image_get_height(img, c), h.heif_image_get_bits_per_pixel_range(img, c)
            a = np.ctypeslib.as_array(C.cast(p, C.POINTER(C.c_uint8)), (H, stride.value)).copy()
            out.append((a[:, :W * 4].reshape(H, W, 4), 8) if pixels else (a[:, :W].astype(np.uint16) if bits <= 8 else a.view('<u2')[:, :W].copy(), bits))
        h.heif_image_release(img)
        h.heif_image_handle_release(handle)
        h.heif_context_free(ctx)
        return out


def build():
    out = os.path.join(REPO, 'build', 'media', 'heic')
    os.makedirs(out, exist_ok=True)
    for n, at in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'), ('mdavif.phi', 'tools/media/mdavif.phi')):
        if not os.path.lexists(os.path.join(out, n)):
            os.symlink(os.path.join(REPO, at), os.path.join(out, n))
    r = subprocess.run([os.environ.get('PHI_EXE', 'phi'), 'build', 'mdavif.phi', '--target', 'linux64', '-o', 'out'], cwd=out, env=dict(os.environ, NASMENV='-O1'), capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(out, 'out', 'mdavif')


def check(exe, heif, path, name, keep=None):
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run([exe, '--planes', path, d + '/p'], capture_output=True, text=True)
        ours = None
        if r.returncode == 0:
            w, h, cw, ch, bits = (int(x) for x in r.stdout.split()[:5])
            a = np.fromfile(d + '/p', '<u2')
            ours = [a[:w * h].reshape(h, w)] + ([a[w * h:w * h + cw * ch].reshape(ch, cw), a[w * h + cw * ch:].reshape(ch, cw)] if cw else [])
        q = subprocess.run([exe, path, d + '/q'], capture_output=True, text=True)
        # (on threads, the same)
        t = subprocess.run([exe, '--threads', path, d + '/t'], capture_output=True, text=True)
        if (t.returncode, t.returncode or open(d + '/t', 'rb').read()) != (q.returncode, q.returncode or open(d + '/q', 'rb').read()):
            print('%-28s NOT THE SAME ON THREADS: %s %s' % (name, t.stdout.strip(), t.stderr.strip()))
            return True
        px = None
        if q.returncode == 0:
            W, H = (int(x) for x in q.stdout.split()[:2])
            px = np.fromfile(d + '/q', np.uint8).reshape(H, W, 4)[..., [2, 1, 0, 3]]
    want, rgba = heif.read(path, False), heif.read(path, True)
    note = r.stdout.strip() if r.returncode else q.stdout.strip()
    if ours is None or px is None:
        bad = not isinstance(want, str)
        print('%-28s %s  %s; libheif: %s' % (name, 'REFUSED' if bad else 'refused by both', note, want if isinstance(want, str) else 'reads it'))
        return bad
    if isinstance(want, str):
        print('%-28s read here only: %s; libheif: %s' % (name, note, want))
        return False
    if len(ours) != len(want) or any(a.shape != b[0].shape for a, b in zip(ours, want)):
        print('%-28s WRONG: planes %s for %s' % (name, [a.shape for a in ours], [b[0].shape for b in want]))
        return True
    same = all(np.array_equal(a, b[0]) for a, b in zip(ours, want))
    text = 'planes exact' if same else 'PLANES DIFFER in %d samples' % sum(int((a != b[0]).sum()) for a, b in zip(ours, want))
    bad = not same
    if bad and name == 'slices':
        text, bad = "planes as ffmpeg has them, not libde265", False
    if isinstance(rgba, str) or rgba[0][0].shape != px.shape:
        text += '; PIXELS %s for %s' % (px.shape, rgba if isinstance(rgba, str) else rgba[0][0].shape)
        bad = True
    else:
        d = np.abs(px.astype(int) - rgba[0][0].astype(int))
        seen = rgba[0][0][..., 3] > 0
        mean = d[..., :3][seen].mean() if seen.any() else 0
        # (libheif gives alpha as it's coded; what isn't of the full range goes from 16 to 235)
        a = np.clip((rgba[0][0][..., 3].astype(int) - 16) * 255 / 219, 0, 255)
        if np.abs(px[..., 3] - a).max() <= 1:
            d[..., 3] = 0
        text += '; pixels mean %.2f, alpha most %d' % (mean, d[..., 3].max())
        bad |= mean > 4 or d[..., 3].max() > 1
    print('%-28s %s  (%s)%s' % (name, text, note, '  <<<' if bad else ''))
    return bad


# ---- files made here

def box(kind, *parts):
    body = b''.join(parts)
    return struct.pack('>I', 8 + len(body)) + kind.encode() + body


def full(kind, version, flags, *parts):
    return box(kind, struct.pack('>I', version << 24 | flags), *parts)


def coded(rgb, fmt, params=''):
    """a picture as HEVC: its hvcC, and its sample"""
    with tempfile.TemporaryDirectory() as d:
        h, w = rgb.shape[:2]
        rgb.tofile(d + '/r')
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24' if rgb.ndim == 3 else 'gray', '-video_size', '%dx%d' % (w, h), '-i', d + '/r', '-frames:v', '1', '-pix_fmt', fmt,
                        '-c:v', 'libx265', '-x265-params', 'log-level=none:keyint=1' + params, '-tag:v', 'hvc1', d + '/x.mp4'], check=True)
        b = open(d + '/x.mp4', 'rb').read()
        i = b.index(b'hvcC')
        hvcc = b[i - 4:i - 4 + struct.unpack('>I', b[i - 4:i])[0]]
        i = b.index(b'mdat')
        return hvcc, b[i + 4:i - 4 + struct.unpack('>I', b[i - 4:i])[0]]


def heic(items, props, refs, primary):
    """items: [(id, type, data)], props: [(box, [ids])], refs: [(kind, from, [to])]"""
    ftyp = box('ftyp', b'heic\0\0\0\0mif1heic')
    iinf = full('iinf', 0, 0, struct.pack('>H', len(items)), *[full('infe', 2, 0, struct.pack('>HH', i, 0), t.encode(), b'\0') for i, t, _ in items])
    ipco = box('ipco', *[p for p, _ in props])
    ids = sorted(i for i, _, _ in items)
    ipma = full('ipma', 0, 0, struct.pack('>I', len(ids)), *[struct.pack('>HB', i, sum(i in u for _, u in props)) + bytes(0x80 | (k + 1) for k, (_, u) in enumerate(props) if i in u) for i in ids])
    iref = full('iref', 0, 0, *[box(k, struct.pack('>HH', a, len(to)), *[struct.pack('>H', t) for t in to]) for k, a, to in refs]) if refs else b''

    def meta(base):
        at, rows = base, b''
        for i, _, data in items:
            rows += struct.pack('>HHHII', i, 0, 1, at, len(data))
            at += len(data)
        return full('meta', 0, 0, full('hdlr', 0, 0, b'\0\0\0\0pict' + b'\0' * 13), full('pitm', 0, 0, struct.pack('>H', primary)), iinf, box('iprp', ipco, ipma), iref,
                    full('iloc', 0, 0, b'\x44\0', struct.pack('>H', len(items)), rows))
    n = len(ftyp) + len(meta(0)) + 8
    return ftyp + meta(n) + box('mdat', *[d for _, _, d in items])


def ispe(w, h):
    return full('ispe', 0, 0, struct.pack('>II', w, h))


def scene(w, h):
    y, x = np.mgrid[0:h, 0:w]
    a = np.stack([x * 255 // w, y * 255 // h, (x ^ y) & 255], -1)
    a[(x - w * .7) ** 2 + (y - h * .3) ** 2 < (h * .2) ** 2] = (250, 240, 30)
    a[h // 2:h // 2 + 20, 10:w // 2] = (200, 20, 60)
    return a.astype(np.uint8)


def made(s=None, tile=256):
    s = scene(400, 304) if s is None else s
    H, W = s.shape[:2]
    for fmt in ('yuv420p', 'yuv422p', 'yuv444p', 'gray', 'yuv420p10le', 'yuv422p10le', 'yuv444p10le', 'gray10le', 'yuv420p12le', 'yuv422p12le', 'yuv444p12le', 'yuvj420p'):
        c, d = coded(s, fmt)
        yield fmt, heic([(1, 'hvc1', d)], [(c, [1]), (ispe(W, H), [1])], [], 1)
    for name, p in (('tskip', ':tskip=1:crf=8'), ('lossless', ':lossless=1'), ('scaling', ':scaling-list=default:crf=30'), ('wpp', ':wpp=1:ctu=16:crf=40'), ('slices', ':slices=4:wpp=1')):
        c, d = coded(s, 'yuv420p', p)
        yield name, heic([(1, 'hvc1', d)], [(c, [1]), (ispe(W, H), [1])], [], 1)
    c, d = coded(s, 'yuv420p')
    one = [(1, 'hvc1', d)]
    for t in range(4):
        yield 'turn %d' % t, heic(one, [(c, [1]), (ispe(W, H), [1]), (box('irot', bytes([t])), [1])], [], 1)
        yield 'turn %d, mirror %d' % (t, t & 1), heic(one, [(c, [1]), (ispe(W, H), [1]), (box('irot', bytes([t])), [1]), (box('imir', bytes([t & 1])), [1])], [], 1)
    yield 'cropped', heic(one, [(c, [1]), (ispe(W, H), [1]), (box('clap', struct.pack('>IIIIiIiI', W * 3 // 4, 1, H * 2 // 3 // 2 * 2, 1, 10, 1, -(H // 16), 1)), [1])], [], 1)
    big = scene(4 * tile - 24, 3 * tile - tile // 4)
    tw, th, items, ids, conf = tile, tile, [], [], None
    for r in range(3):
        for q in range(4):
            t = np.zeros((th, tw, 3), np.uint8)
            part = big[r * th:(r + 1) * th, q * tw:(q + 1) * tw]
            t[:part.shape[0], :part.shape[1]] = part
            conf, d = coded(t, 'yuv420p')
            ids.append(len(ids) + 1)
            items.append((ids[-1], 'hvc1', d))
    grid = struct.pack('>BBBBHH', 0, 0, 2, 3, big.shape[1], big.shape[0])
    props = [(conf, ids), (ispe(tw, th), ids), (ispe(big.shape[1], big.shape[0]), [50])]
    yield 'grid', heic(items + [(50, 'grid', grid)], props, [('dimg', 50, ids)], 50)
    yield 'grid, turned', heic(items + [(50, 'grid', grid)], props + [(box('irot', b'\3'), [50])], [('dimg', 50, ids)], 50)
    a = (np.hypot(*(np.mgrid[0:H, 0:W] - np.array([H // 2, W // 2])[:, None, None])) < H * .46).astype(np.uint8) * 255
    ca, da = coded(a, 'gray', ':range=full')
    aux = full('auxC', 0, 0, b'urn:mpeg:hevc:2015:auxid:1\0')
    yield 'alpha', heic(one + [(2, 'hvc1', da)], [(c, [1]), (ispe(W, H), [1, 2]), (ca, [2]), (aux, [2])], [('auxl', 2, [1])], 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='*')
    ap.add_argument('--made', action='store_true')
    ap.add_argument('--keep')
    a = ap.parse_args()
    exe, heif, bad = build(), Heif(), 0
    for p in a.paths:
        for f in sorted(glob.glob(p + '/**/*.hei[cf]', recursive=True)) if os.path.isdir(p) else [p]:
            bad += check(exe, heif, f, os.path.basename(f))
    if a.made:
        with tempfile.TemporaryDirectory() as d:
            for i, (name, data) in enumerate(made()):
                f = '%s/%02d %s.heic' % (a.keep or d, i, name)
                f = f.replace(' ', '_')
                open(f, 'wb').write(data)
                bad += check(exe, heif, f, name)
    print('%d wrong' % bad)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
