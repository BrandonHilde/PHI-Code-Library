#!/usr/bin/env python3
"""Check svglib against librsvg (the system's own, through ctypes): real SVG files, each drawn by both at the same
size, and how far apart the pictures are.

    python3 tools/svg/check_svg.py DIR ... [--distinct] [--size 128] [--most 500] [--keep OUT] [--font FILE] [--no-text]
        [--worst 20]

Two renderers never agree to the last bit at an edge, so a picture's far from the other when many of its pixels are
clearly different: what's counted is the mean difference, over the pixels either drew on, of premultiplied values of
0 to 255, and the part of them that are more than 48 apart. It needs librsvg, cairo, numpy and (for --keep) Pillow.
"""
import argparse
import ctypes as C
import glob
import os
import random
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


class Rect(C.Structure):
    _fields_ = [(n, C.c_double) for n in 'xywh']


class Rsvg:
    def __init__(self):
        self.r, self.c, self.g = C.CDLL('librsvg-2.so.2'), C.CDLL('libcairo.so.2'), C.CDLL('libgobject-2.0.so.0')
        self.r.rsvg_handle_new_from_data.restype = C.c_void_p
        self.r.rsvg_handle_new_from_data.argtypes = [C.c_char_p, C.c_size_t, C.c_void_p]
        self.r.rsvg_handle_set_dpi.argtypes = [C.c_void_p, C.c_double]
        self.r.rsvg_handle_render_document.argtypes = [C.c_void_p, C.c_void_p, C.POINTER(Rect), C.c_void_p]
        self.c.cairo_image_surface_create_for_data.restype = C.c_void_p
        self.c.cairo_image_surface_create_for_data.argtypes = [C.c_void_p, C.c_int, C.c_int, C.c_int, C.c_int]
        self.c.cairo_create.restype = C.c_void_p
        for f in ('cairo_create', 'cairo_destroy', 'cairo_surface_destroy', 'cairo_surface_flush'):
            getattr(self.c, f).argtypes = [C.c_void_p]
        self.g.g_object_unref.argtypes = [C.c_void_p]

    def draw(self, data, w, h):
        """premultiplied BGRA, or None"""
        if data[:2] == b'\x1f\x8b':
            import gzip
            data = gzip.decompress(data)
        k = self.r.rsvg_handle_new_from_data(data, len(data), None)
        if not k:
            return None
        self.r.rsvg_handle_set_dpi(k, 96.0)
        px = np.zeros((h, w, 4), np.uint8)
        s = self.c.cairo_image_surface_create_for_data(px.ctypes.data, 0, w, h, w * 4)
        cr = self.c.cairo_create(s)
        ok = self.r.rsvg_handle_render_document(k, cr, C.byref(Rect(0, 0, w, h)), None)
        self.c.cairo_surface_flush(s)
        self.c.cairo_destroy(cr)
        self.c.cairo_surface_destroy(s)
        self.g.g_object_unref(k)
        return px if ok else None


def build():
    out = os.path.join(REPO, 'build', 'svg', 'prog')
    os.makedirs(out, exist_ok=True)
    for folder, name in (('core', 'corelib'), ('image', 'imagelib'), ('vector', 'vectorlib'), ('font', 'fontlib'), ('svg', 'svglib')):
        for n in (name, name + '.phi'):
            to = os.path.join(out, n)
            if not os.path.lexists(to):
                os.symlink(os.path.join(REPO, 'libs', folder, n), to)
    to = os.path.join(out, 'svgdump.phi')
    if not os.path.lexists(to):
        os.symlink(os.path.join(HERE, 'svgdump.phi'), to)
    subprocess.run([os.environ.get('PHI_EXE', 'phi'), 'build', 'svgdump.phi', '--target', 'linux64', '-o', 'out'], cwd=out, check=True,
                   env=dict(os.environ, NASMENV='-O1'), stdout=subprocess.DEVNULL)
    return os.path.join(out, 'out', 'svgdump')


def ours(exe, files, size, font):
    """each file's (w, h, ms, premultiplied BGRA or None); a file that stops the program is None"""
    out = []
    while len(out) < len(files):
        rest = files[len(out):]
        with tempfile.TemporaryDirectory() as d:
            with open(d + '/list', 'w') as f:
                f.write('\n'.join(rest) + '\n')
            try:
                subprocess.run([exe, d + '/list', d + '/out', str(size)] + ([font] if font else []), stdout=subprocess.DEVNULL, timeout=60 + 3 * len(rest))
            except subprocess.TimeoutExpired:
                pass
            b = open(d + '/out', 'rb').read() if os.path.exists(d + '/out') else b''
        p = 0
        while p < len(b):
            ok, sw, sh, w, h, ms = struct.unpack('<6I', b[p:p + 24])
            p += 24
            px = None
            if ok:
                px = np.frombuffer(b[p:p + w * h * 4], np.uint8).reshape(h, w, 4).astype(np.int32)
                p += w * h * 4
                a = px[..., 3:]
                px = np.concatenate([(px[..., :3] * a + 127) // 255, a], -1)
            out.append((w, h, ms, px))
        if len(out) < len(files):
            print('STOPPED at', files[len(out)])
            out.append((0, 0, 0, 'stopped'))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--size', type=int, default=128)
    ap.add_argument('--most', type=int, default=500)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--distinct', action='store_true', help='one of each, of files that are the same')
    ap.add_argument('--no-text', action='store_true', help='only files with no text in them, which fonts make different')
    ap.add_argument('--keep')
    ap.add_argument('--font', default='')
    ap.add_argument('--worst', type=int, default=20)
    a = ap.parse_args()
    files = []
    for p in a.paths:
        files += sorted(f for e in ('svg', 'svgz') for f in glob.glob(p + '/**/*.' + e, recursive=True)) if os.path.isdir(p) else [p]
    files = sorted(set(os.path.realpath(f) for f in files if os.path.isfile(f)))
    if a.distinct:
        import hashlib
        files = sorted({hashlib.md5(open(f, 'rb').read()).digest(): f for f in files}.values())
    if a.no_text:
        files = [f for f in files if b'<text' not in open(f, 'rb').read()]
    if len(files) > a.most:
        files = random.Random(a.seed).sample(files, a.most)
    exe = build()
    n = max(1, (os.cpu_count() or 2) // 2)
    parts = [files[i::n] for i in range(n)]
    with ThreadPoolExecutor(n) as pool:
        done = list(pool.map(lambda part: ours(exe, part, a.size, a.font), parts))
    rs, rows, refused, both, stopped, slow = Rsvg(), [], [], 0, 0, []
    for part, res in zip(parts, done):
        for f, (w, h, ms, px) in zip(part, res):
            if isinstance(px, str):
                stopped += 1
                continue
            data = open(f, 'rb').read()
            if px is None:
                if rs.draw(data, a.size, a.size) is None:
                    both += 1
                else:
                    refused.append(f)
                continue
            slow.append((ms, f))
            want = rs.draw(data, w, h)
            if want is None:
                both += 1
                continue
            d = np.abs(px - want.astype(np.int32)).max(-1)
            on = (px[..., 3] > 0) | (want[..., 3] > 0)
            c = max(1, on.sum())
            rows.append((float((d > 48).sum()) / c, float(d.sum()) / c, f, px, want))
    rows.sort(key=lambda r: (-r[0], -r[1]))
    print('%d files: %d drawn by both, %d by neither, %d refused here only, %d stopped the program' % (len(files), len(rows), both, len(refused), stopped))
    if rows:
        far = np.array([r[0] for r in rows])
        print('mean difference %.2f; pixels far apart: under 1%% in %d, 1 to 5%% in %d, 5 to 20%% in %d, more in %d' % (
            np.mean([r[1] for r in rows]), (far < .01).sum(), ((far >= .01) & (far < .05)).sum(), ((far >= .05) & (far < .2)).sum(), (far >= .2).sum()))
    for r in rows[:a.worst]:
        print('%5.1f%%  %6.1f  %s' % (r[0] * 100, r[1], r[2]))
    for f in refused[:a.worst]:
        print('refused:', f)
    slow.sort(reverse=True)
    print('slowest:', ', '.join('%d ms %s' % (m, os.path.basename(f)) for m, f in slow[:3]))
    if a.keep and rows:
        from PIL import Image
        s, k = a.size, min(len(rows), a.worst)
        across = 8
        sheet = np.full(((k + across - 1) // across * (s + 6), across * (2 * s + 10), 3), 255, np.uint8)
        for i, r in enumerate(rows[:k]):
            for j, im in enumerate((r[3], r[4])):
                im = im.astype(np.int32)
                im = np.clip(im[..., [2, 1, 0]] + (235 * (255 - im[..., 3:]) + 127) // 255, 0, 255).astype(np.uint8)
                y, x = i // across * (s + 6), i % across * (2 * s + 10) + j * (s + 2)
                sheet[y:y + im.shape[0], x:x + im.shape[1]] = im
        Image.fromarray(sheet).save(a.keep)
    return 1 if stopped else 0


if __name__ == '__main__':
    sys.exit(main())
