#!/usr/bin/env python3
"""Check medialib's HEVC decoder against ffmpeg's, every sample of every picture.

    python3 tools/media/hevc_check.py FILE|DIR ... [--threads 8] [--plain] [--first] [--match TEXT]

Files are streams of start codes: the conformance streams of ITU-T H.265.1 (from
https://www.itu.int/wftp3/av-arch/jctvc-site/bitstream_exchange/draft_conformance/, HEVC_v1 and RExt: a folder of them
unpacked; where ffmpeg differs, the checksum in the package is the judge), or ffmpeg's own (ffmpeg -i x -c:v libx265 x.hevc). --first says where each one's first difference is.
"""
import argparse
import glob
import hashlib
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


def build():
    out = os.path.join(REPO, 'build', 'media', 'hevc')
    os.makedirs(out, exist_ok=True)
    for n, at in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'), ('hevcdump.phi', 'tools/media/hevcdump.phi')):
        if not os.path.lexists(os.path.join(out, n)):
            os.symlink(os.path.join(REPO, at), os.path.join(out, n))
    r = subprocess.run([os.environ.get('PHI_EXE', 'phi'), 'build', 'hevcdump.phi', '--target', 'linux64', '-o', 'out'], cwd=out, env=dict(os.environ, NASMENV='-O1'), capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(out, 'out', 'hevcdump')


def one(exe, f, a):
    with tempfile.TemporaryDirectory(dir=a.tmp) as d:
        try:
            r = subprocess.run([exe, f, d + '/a', str(a.threads)] + (['plain'] if a.plain else []), capture_output=True, text=True, timeout=a.timeout)
        except subprocess.TimeoutExpired:
            return 'TIMEOUT', ''
        m = re.search(r'(\d+) pictures (\d+) (\d+) (\d+) (\d+) (\d+) ms (\d+) errors (\d+) ?(.*)', r.stdout)
        if not m:
            return 'STOPPED', (r.stdout + r.stderr).strip()[-200:]
        n, w, h, cw, ch, bits, ms, bad = (int(x) for x in m.groups()[:8])
        why = r.stdout.split('\n')[0] if bad else ''
        subprocess.run(['ffmpeg', '-v', 'quiet', '-y', '-i', f, '-fps_mode', 'passthrough', '-f', 'rawvideo', d + '/b'], timeout=a.timeout)
        x, y = (np.memmap(d + '/' + k, np.uint8, 'r') if os.path.exists(d + '/' + k) and os.path.getsize(d + '/' + k) else np.zeros(0, np.uint8) for k in 'ab')
        size = max(1, (w * h + 2 * cw * ch) * (2 if bits > 8 else 1))
        note = '%d pictures of %dx%d, %d bits, %d ms%s' % (n, w, h, bits, ms, ', %d errors: %s' % (bad, why) if bad else '')
        if len(x) == len(y):
            same = True
            for at in range(0, len(x), 1 << 26):
                if not np.array_equal(x[at:at + (1 << 26)], y[at:at + (1 << 26)]):
                    same = False
                    break
            if same and len(x):
                return 'exact', note
        sums = ''
        for k in glob.glob(os.path.dirname(f) + '/*'):
            if 'md5' in k.lower() and os.path.getsize(k) < 4096:
                sums += open(k, errors='replace').read().lower()
        if len(x) and hashlib.md5(x).hexdigest() in sums:
            return 'exact', note + ' (as the official checksum has it; ffmpeg differs)'
        if len(x) and bits > 8 and sums:
            # (planes of two depths: hevcdump gives both the greater, the checksum's of each at its own)
            for k in range(1, 5):
                for chroma in (True, False):
                    v = np.frombuffer(x, '<u2').reshape(-1, w * h + 2 * cw * ch).copy()
                    (v[:, w * h:] if chroma else v[:, :w * h])[...] >>= k
                    if hashlib.md5(v.tobytes()).hexdigest() in sums:
                        return 'exact', note + ' (as the official checksum has it, in two depths)'
        note += '; ours %.2f pictures, ffmpeg %.2f' % (len(x) / size, len(y) / size)
        if a.first and len(x) and len(y):
            b = 2 if bits > 8 else 1
            for i in range(min(len(x), len(y)) // size):
                p, q = x[i * size:(i + 1) * size], y[i * size:(i + 1) * size]
                if not np.array_equal(p, q):
                    if b == 2:
                        p, q = np.frombuffer(p.tobytes(), '<u2'), np.frombuffer(q.tobytes(), '<u2')
                    at = int(np.nonzero(p != q)[0][0])
                    pl, pw, o = (0, w, 0) if at < w * h else (1, cw, w * h) if at < w * h + cw * ch else (2, cw, w * h + cw * ch)
                    note += '; first in picture %d plane %d at (%d, %d): %d for %d; %d samples differ in it' % (i, pl, (at - o) % pw, (at - o) // pw, p[at], q[at], int((p != q).sum()))
                    break
        return 'WRONG', note


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--threads', type=int, default=0)
    ap.add_argument('--plain', action='store_true', help="without hevcvec.phi's quicker loops")
    ap.add_argument('--first', action='store_true')
    ap.add_argument('--match', default='')
    ap.add_argument('--jobs', type=int, default=8)
    ap.add_argument('--timeout', type=int, default=300)
    ap.add_argument('--tmp', default=None)
    ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args()
    files = []
    for p in a.paths:
        if os.path.isdir(p):
            for e in ('bin', 'bit', 'hevc', '265'):
                files += glob.glob(p + '/**/*.' + e, recursive=True)
        else:
            files.append(p)
    files = sorted(f for f in set(files) if a.match.lower() in f.lower())
    exe = build()
    tally = {}
    with ThreadPoolExecutor(a.jobs) as pool:
        for f, (what, note) in zip(files, pool.map(lambda f: one(exe, f, a), files)):
            tally[what] = tally.get(what, 0) + 1
            if what != 'exact' or not a.quiet:
                print('%-7s %-52s %s' % (what, os.path.basename(f), note), flush=True)
    print(', '.join('%d %s' % (n, k) for k, n in sorted(tally.items())))
    return 0 if set(tally) <= {'exact'} else 1


if __name__ == '__main__':
    sys.exit(main())
