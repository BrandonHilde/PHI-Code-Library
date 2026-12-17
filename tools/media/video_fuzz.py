#!/usr/bin/env python3
"""Damage H.264 and HEVC streams and HEIC files, and see that medialib shows or refuses each, soon, and never stops the program.

    python3 tools/media/video_fuzz.py DIR ... [--count 2000] [--seed 1] [--most BYTES]

DIR has .bit, .bin, .hevc and .heic files (see hevc_check.py and heic_check.py), or with --h264 only H.264 streams (see
h264_check.py).
"""
import argparse
import glob
import os
import random
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

import h264_check
import heic_check
import hevc_check


def damage(r, b):
    c = bytearray(b)
    how = r.randrange(7)
    if how == 0:
        del c[r.randrange(len(c)):]
    elif how == 1:
        for _ in range(r.randrange(1, 30)):
            c[r.randrange(len(c))] = r.randrange(256)
    elif how == 2:
        for _ in range(r.randrange(1, 12)):
            c[r.randrange(len(c))] ^= 1 << r.randrange(8)
    elif how == 3:
        x = r.randrange(len(c))
        del c[x:x + r.randrange(1, 2000)]
    elif how == 4:
        x, n = r.randrange(len(c)), r.randrange(1, 3000)
        c[x:x] = c[x:x + n]
    elif how == 5:
        # (the parameter sets and headers, where it matters most)
        for _ in range(r.randrange(1, 8)):
            c[r.randrange(min(len(c), 200))] = r.randrange(256)
    else:
        # whole NAL units moved about
        at = [i for i in range(len(c) - 3) if c[i] == 0 and c[i + 1] == 0 and c[i + 2] == 1][:400]
        if len(at) > 3:
            x, y = sorted(r.sample(range(len(at) - 1), 2))
            p, q = bytes(c[at[x]:at[x + 1]]), bytes(c[at[y]:at[y + 1]])
            c[at[y]:at[y + 1]] = p
            c[at[x]:at[x + 1]] = q if r.random() < .5 else b''
    return bytes(c)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--count', type=int, default=2000)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--most', type=int, default=400000)
    ap.add_argument('--h264', action='store_true')
    a = ap.parse_args()
    files = sorted(f for p in a.paths for e in (h264_check.KINDS if a.h264 else ('bit', 'bin', 'hevc', 'heic')) for f in glob.glob(p + '/**/*.' + e, recursive=True) if 100 < os.path.getsize(f) <= a.most)
    dump, pic = (h264_check.build(), None) if a.h264 else (hevc_check.build(), heic_check.build())
    r = random.Random(a.seed)
    jobs = [(r.choice(files), r.randrange(1 << 60), i) for i in range(a.count)]
    with tempfile.TemporaryDirectory() as d:
        def one(job):
            f, seed, i = job
            q = random.Random(seed)
            p = '%s/%d%s' % (d, i, os.path.splitext(f)[1])
            open(p, 'wb').write(damage(q, open(f, 'rb').read()))
            cmd = [pic] + q.choice([[], ['--threads']]) + [p, p + '.out'] if f.endswith('.heic') else [dump, p, '-', q.choice('024')] + q.choice([[], ['plain']])
            try:
                o = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
                bad = None if (o.returncode == 0 and ' pictures ' in o.stdout) or (f.endswith('.heic') and o.returncode in (0, 1) and (o.stdout.startswith('refused') or 'took' in o.stdout)) else 'stopped (%d): %s' % (o.returncode, (o.stdout + o.stderr).strip()[-160:])
                shown = not o.stdout.startswith(('refused', '0 pictures'))
            except subprocess.TimeoutExpired:
                bad, shown = 'took too long', False
            if bad:
                keep = os.path.join(os.path.dirname(dump), 'bad_%d%s' % (i, os.path.splitext(f)[1]))
                shutil.move(p, keep)
                print('%s: %s\n    %s  (%s)' % (os.path.basename(f), bad, keep, ' '.join(cmd[2:])), flush=True)
            else:
                os.remove(p)
            if os.path.exists(p + '.out'):
                os.remove(p + '.out')
            return bad is not None, shown
        with ThreadPoolExecutor(12) as pool:
            res = list(pool.map(one, jobs))
    print('%d damaged: %d showed something, %d stopped the program or took too long' % (len(res), sum(s for _, s in res), sum(b for b, _ in res)))
    return 1 if any(b for b, _ in res) else 0


if __name__ == '__main__':
    raise SystemExit(main())
