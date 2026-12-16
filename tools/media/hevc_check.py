#!/usr/bin/env python3
"""Check medialib's HEVC decoder against ffmpeg's, every sample of every picture.

    python3 tools/media/hevc_check.py --cases        (make libs/media/hevccases.phi, for test_hevc)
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


def small_cases(exe):
    """libs/media/hevccases.phi: short streams of each kind, and HEICs, with the CRC-32 of what ffmpeg makes of them (of the
    HEICs, of medialib's own pixels once heic_check.py says they're right)"""
    import zlib
    import heic_check
    d = tempfile.mkdtemp()
    cases = []
    for name, fmt, p in (('420', 'yuv420p', ''), ('intra', 'yuv420p', ':keyint=1'), ('420.10', 'yuv420p10le', ''), ('422.10', 'yuv422p10le', ''), ('444', 'yuv444p', ''), ('444.12', 'yuv444p12le', ''),
                         ('gray', 'gray', ''), ('wpp', 'yuv420p', ':wpp=1:ctu=16'), ('slices', 'yuv420p', ':slices=2:ctu=16'), ('tskip', 'yuv420p', ':tskip=1:crf=14'), ('lossless', 'yuv420p', ':lossless=1:frames=1'),
                         ('scaling', 'yuv420p', ':scaling-list=default'), ('weights', 'yuv420p', ':weightb=1:bframes=3'), ('amp', 'yuv420p', ':rect=1:amp=1:ref=4:b-pyramid=1:bframes=4'), ('qg', 'yuv420p', ':aq-mode=3:qg-size=8:crf=24')):
        f = d + '/x.hevc'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=104x72:rate=10,fade=in:0:8', '-frames:v', '1' if 'lossless' in p else '6', '-pix_fmt', fmt, '-c:v', 'libx265', '-x265-params',
                        'log-level=none:info=0:crf=34' + p, f], check=True)
        subprocess.run([exe, f, d + '/a', '0'], check=True, capture_output=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f, '-fps_mode', 'passthrough', '-f', 'rawvideo', d + '/b'], check=True)
        a, b = open(d + '/a', 'rb').read(), open(d + '/b', 'rb').read()
        if a != b:
            sys.exit(name + ' is wrong')
        cases.append((name, open(f, 'rb').read(), zlib.crc32(b)))
    tool = heic_check.build()
    for name, data in heic_check.made(heic_check.scene(88, 72), 64):
        if name in ('yuv420p', 'yuv444p10le', 'turn 1, mirror 1', 'grid', 'alpha'):
            f = d + '/x.heic'
            open(f, 'wb').write(data)
            if heic_check.check(tool, heic_check.Heif(), f, name):
                sys.exit(1)
            subprocess.run([tool, f, d + '/a'], check=True, capture_output=True)
            cases.append(('heic ' + name, data, zlib.crc32(open(d + '/a', 'rb').read())))
    data, starts = b''.join(c[1] for c in cases), [0]
    for c in cases:
        starts.append(starts[-1] + len(c[1]))
    rows = lambda v, n=24: '\n'.join('\t\t' + ' '.join(str(x) for x in v[i:i + n]) for i in range(0, len(v), n))
    with open(os.path.join(REPO, 'libs', 'media', 'hevccases.phi'), 'w', newline='\n') as o:
        o.write("# Short HEVC streams and HEIC files for test_hevc, and the CRC-32 of the samples (or the pixels) each holds: made by\n# tools/media/hevc_check.py --cases (libx265), and checked there against ffmpeg and libheif. Don't change them by hand.\n\n"
                "phi.MdHevcCases:Library\n{\n\tstr names:\n\t\t%s;\n\tu32 starts:\n%s;\n\tu32 crcs:\n%s;\n\tu8 data:\n%s;\n}\n" % (
                    ' '.join("'%s'" % c[0] for c in cases), rows(starts), rows([c[2] for c in cases], 8), rows(data, 40)))
    print(len(cases), 'cases,', len(data), 'bytes')


def main():
    if '--cases' in sys.argv:
        return small_cases(build())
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
