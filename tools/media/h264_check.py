#!/usr/bin/env python3
"""Check medialib's H.264 decoder against ffmpeg's, every sample of every picture.

    python3 tools/media/h264_check.py FILE|DIR ... [--threads 8] [--plain] [--match TEXT] [--exe H264DUMP]

Files are streams of start codes: the conformance streams of ITU-T H.264.1 (from
https://www.itu.int/wftp3/av-arch/jvt-site/draft_conformance/AVCv1/: a folder of them unpacked, each in a folder of its
own; where ffmpeg differs, the pictures in the package are the judge), or ffmpeg's own (ffmpeg -i x -c:v libx264 x.264).
What the decoder says it can't decode (interlaced, 10 bits, 4:2:2 ...) is counted apart, as refused.
"""
import argparse
import glob
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
KINDS = ('264', 'h264', 'jsv', 'avc', '26l', 'jvt', 'bit', 'bits')


def build():
    out = os.path.join(REPO, 'build', 'media', 'h264')
    os.makedirs(out, exist_ok=True)
    for n, at in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'), ('h264dump.phi', 'tools/media/h264dump.phi')):
        if not os.path.lexists(os.path.join(out, n)):
            os.symlink(os.path.join(REPO, at), os.path.join(out, n))
    r = subprocess.run([os.environ.get('PHI_EXE', 'phi'), 'build', 'h264dump.phi', '--target', 'linux64', '-o', 'out'], cwd=out, env=dict(os.environ, NASMENV='-O1'), capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(out, 'out', 'h264dump')


def same(a, b):
    x, y = (np.memmap(k, np.uint8, 'r') if os.path.exists(k) and os.path.getsize(k) else np.zeros(0, np.uint8) for k in (a, b))
    if len(x) != len(y) or not len(x):
        return False, len(x), len(y), x, y
    return all(np.array_equal(x[i:i + (1 << 26)], y[i:i + (1 << 26)]) for i in range(0, len(x), 1 << 26)), len(x), len(y), x, y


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
        note = '%d pictures of %dx%d, %d ms%s' % (n, w, h, ms, ', %d errors: %s' % (bad, why) if bad else '')
        if bad and re.search(r"interlaced|bit|4:2:2|4:4:4|profile|isn't|can't|not supported", why):
            return 'refused', note
        subprocess.run(['ffmpeg', '-v', 'quiet', '-y', '-i', f, '-fps_mode', 'passthrough', '-f', 'rawvideo', d + '/b'], timeout=a.timeout)
        ok, x, y, p, q = same(d + '/a', d + '/b')
        if ok:
            return 'exact', note
        for k in glob.glob(os.path.dirname(f) + '/*'):
            if k.lower().endswith(('.yuv', '.qcif', '.cif')) and same(d + '/a', k)[0]:
                return 'exact', note + " (as the package's pictures are; ffmpeg differs)"
        size = max(1, w * h + 2 * cw * ch)
        first = ''
        for i in range(min(x, y) // size):
            if not np.array_equal(p[i * size:(i + 1) * size], q[i * size:(i + 1) * size]):
                at = int(np.flatnonzero(p[i * size:(i + 1) * size] != q[i * size:(i + 1) * size])[0])
                first = '; first in picture %d at %s' % (i, '%d, %d' % (at % w, at // w) if at < w * h else 'its colours')
                break
        return 'WRONG', note + '; ours %.2f pictures, ffmpeg %.2f%s' % (x / size, y / size, first)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--threads', type=int, default=0)
    ap.add_argument('--plain', action='store_true', help="without h264vec.phi's quicker loops")
    ap.add_argument('--match', default='')
    ap.add_argument('--exe', default='', help='an h264dump built before')
    ap.add_argument('--jobs', type=int, default=8)
    ap.add_argument('--timeout', type=int, default=300)
    ap.add_argument('--tmp', default=None)
    ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args()
    files = []
    for p in a.paths:
        if os.path.isdir(p):
            for e in KINDS:
                files += glob.glob(p + '/**/*.' + e, recursive=True)
        else:
            files.append(p)
    files = sorted(f for f in set(files) if a.match.lower() in f.lower())
    exe = a.exe or build()
    tally = {}
    with ThreadPoolExecutor(a.jobs) as pool:
        for f, (what, note) in zip(files, pool.map(lambda f: one(exe, f, a), files)):
            tally[what] = tally.get(what, 0) + 1
            if what not in ('exact', 'refused') or not a.quiet:
                print('%-7s %-40s %s' % (what, os.path.basename(f), note), flush=True)
    print(', '.join('%d %s' % (n, k) for k, n in sorted(tally.items())))
    return 0 if set(tally) <= {'exact', 'refused'} else 1


if __name__ == '__main__':
    sys.exit(main())
