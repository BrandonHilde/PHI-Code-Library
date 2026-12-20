#!/usr/bin/env python3
"""Check medialib's video decoders and containers against ffmpeg's, over files made here:

    python3 tools/media/video_check.py [SET ...] [--keep]         (every set without any named)
    python3 tools/media/video_check.py --files [--near] FILE ...  (files there are already)

It builds tools/media/mdvideo.phi against this repo's medialib, makes each set's files with ffmpeg's
encoders from flower.mp4 and ffmpeg's test patterns, and compares every picture (CRCs of its planes) and when it's
shown with ffmpeg's decoding. (MPEG-2's inverse DCT may differ by a step between decoders: its pictures are compared
sample by sample, with ffmpeg's floating point DCT, and must be close; MPEG-4 Part 2's is ffmpeg's "simple" one, which
ffmpeg is asked for.) Then a seek to the middle must give what the whole file has from there.
Its exit code is how many files are wrong. Needs ffmpeg; nothing it makes is kept (--keep: in
build/video).
"""
import os, re, shutil, subprocess, sys, tempfile, zlib

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
media = os.path.join(repo, 'libs', 'media', 'tests', 'media')
keep = '--keep' in sys.argv or __name__ != '__main__'
tmp = os.path.join(repo, 'build', 'video') if keep else tempfile.mkdtemp()
os.makedirs(tmp, exist_ok=True)


def ff(*args):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y'] + [str(a) for a in args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])


def build():
    d = os.path.join(tmp, 'prog')
    os.makedirs(d, exist_ok=True)
    for name, src in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'),
                      ('mdvideo.phi', 'tools/media/mdvideo.phi')):
        link = os.path.join(d, name)
        if not os.path.islink(link):
            os.symlink(os.path.join(repo, src), link)
    r = subprocess.run(['phi', 'build', 'mdvideo.phi', '--target', 'linux64', '-o', 'out'], cwd=d,
                       env=dict(os.environ, NASMENV='-O1'), capture_output=True, text=True)
    if r.returncode or 'error:' in r.stdout + r.stderr:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(d, 'out', 'mdvideo')


def reference(path, args=(), stream='0:v:0'):
    """ffmpeg's pictures: (microseconds from the first shown of the file's streams, w, h, crc Y, crc UV), of the
    video stream named (a moving AVIF's sequence is 0:v:1: ffmpeg reads its still picture as the first)"""
    pix = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt', '-of',
                          'csv=p=0', path], capture_output=True, text=True).stdout.split('\n')[0].strip(',')
    deep = re.search(r'(9|10|12|14|16)(le|be)$', pix)
    fmt = 'yuv420p10le' if deep else 'yuv420p'
    if pix.startswith('gray'):
        fmt = 'gray10le' if deep else 'gray'
    raw = os.path.join(tmp, 'ref.yuv')
    r = subprocess.run(['ffmpeg', '-v', 'info', '-nostdin', '-y', *args, '-i', path, '-map', stream, '-noautoscale', '-fps_mode',
                        'passthrough', '-vf', 'showinfo', '-pix_fmt', fmt, '-f', 'rawvideo', raw], capture_output=True, text=True)
    if r.returncode:
        return None
    out = []
    bps = 2 if deep else 1
    with open(raw, 'rb') as f:
        for t, w, h in re.findall(r'Parsed_showinfo.*? n: *\d+ .*?pts_time:(\S+) .*? s:(\d+)x(\d+)', r.stderr):
            w, h = int(w), int(h)
            y = f.read(w * h * bps)
            c = ((w + 1) // 2) * ((h + 1) // 2) * 2
            uv = (bytes([0, 2]) * c if bps == 2 else bytes([128]) * c) if fmt.startswith('gray') else f.read(c * bps)
            us = 0 if t == 'NOPTS' else int(round(float(t) * 1e6))
            out.append((us, w, h, zlib.crc32(y), zlib.crc32(uv)))
    os.remove(raw)
    return out


def ours(prog, path, *args):
    r = subprocess.run([prog, path] + [str(a) for a in args], capture_output=True, text=True)
    out = [tuple(int(x) for x in m) for m in re.findall(r'^frame \d+ us (-?\d+) size (\d+)x(\d+) crc (\d+)/(\d+)$', r.stdout, re.M)]
    rest = [l for l in r.stdout.split('\n') if l and not l.startswith('frame ')]
    if r.returncode:
        rest.append('stopped (%d) %s' % (r.returncode, r.stderr.strip()[-200:]))
    return out, rest


def closeness(prog, path, n):
    """how near ours are to ffmpeg's pictures: the worst one's signal to noise, and the largest difference"""
    import numpy as np
    ours_, ref = os.path.join(tmp, 'our.yuv'), os.path.join(tmp, 'near.yuv')
    subprocess.run([prog, path, '0', 'all', ours_], capture_output=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y', '-idct', 'faani', '-i', path, '-map', stream, '-noautoscale', '-fps_mode',
                    'passthrough', '-vf', 'extractplanes=y', '-pix_fmt', 'gray', '-f', 'rawvideo', ref], capture_output=True)
    a, b = np.fromfile(ours_, np.uint8), np.fromfile(ref, np.uint8)
    size = len(b) // n
    a = a.reshape(n, -1)[:, :size].astype(np.int32)
    d = a - b.reshape(n, size)
    worst = [10 * np.log10(65025 / max((x * x).mean(), 1e-9)) for x in d]
    os.remove(ours_)
    os.remove(ref)
    return min(worst), int(np.abs(d).max()), int(np.argmin(worst))


def check(prog, path, name, seek=True, times=True, near=False, refs=()):
    """one file: a line about it, and whether it's right"""
    ref = reference(path, refs)
    got, said = ours(prog, path)
    if ref is None:
        print('%-34s ffmpeg refused it; medialib: %s' % (name, said[-1] if said else ''))
        return True
    same = 0
    while same < min(len(ref), len(got)) and ref[same][1:] == got[same][1:]:
        same += 1
    good = sum(a[1:] == b[1:] for a, b in zip(ref, got))
    off = max([abs(a[0] - b[0] - (ref[0][0] - got[0][0])) for a, b in zip(ref, got)] or [0])
    start = got[0][0] - ref[0][0] if got and ref else 0
    if near and ref and len(ref) == len(got) and [g[1:3] for g in got] == [r[1:3] for r in ref]:
        snr, most, which = closeness(prog, path, len(ref))
        if snr > 40:
            good = len(ref)
            said.insert(1, 'the worst %.1f dB, by at most %d' % (snr, most))
        else:
            said.insert(1, 'picture %d: %.1f dB, by %d' % (which, snr, most))
    ok = len(ref) == len(got) == good and (off < 2500 or not times)
    took = re.search(r'took (\d+)', said[-1]) if said else None
    text = '%d of %d pictures right' % (good, len(ref))
    if len(got) != len(ref):
        text += ', %d shown' % len(got)
    if good != len(ref):
        text += ', the first wrong %d' % same
    if off >= 2500:
        text += ', times %d us off' % off
    if took:
        text += ', %s ms' % took.group(1)
    for l in said[1:-1]:
        text += ' [' + l + ']'
    if not got:
        text = ' '.join(said)
    if seek and ok and len(got) > 8:
        at = got[len(got) // 2][0]
        part, _ = ours(prog, path, at // 1000 + 1)
        want = [g for g in got if g[0] >= (at // 1000 + 1) * 1000]
        if part != want:
            right = sum(a == b for a, b in zip(reversed(part), reversed(want)))
            # (a file whose times are only in order can't say that a key picture is shown after the B pictures
            # stored after it, which can't be decoded from there)
            if not (near and not times and len(part) == right >= len(want) - 3):
                text += ', SEEK: %d of %d right' % (right, len(want))
                ok = False
    print('%-34s %s%s' % (name, text, '' if ok else '   <-- WRONG'), flush=True)
    return ok


FLOWER = ['-i', os.path.join(media, 'flower.mp4')]


def containers():
    """H.264 and sound in every container: pictures and when they're shown"""
    x = ['-t', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-g', '25', '-pix_fmt', 'yuv420p']
    small = ['-vf', 'scale=320:180'] + x
    return [(n, FLOWER + small + a) for n, a in (
        ('aac.mkv', ['-bf', '2', '-c:a', 'aac']), ('aac.mov', ['-bf', '2', '-c:a', 'aac']), ('aac.mp4', ['-bf', '2', '-c:a', 'aac']),
        ('flac.mkv', ['-bf', '3', '-c:a', 'flac']), ('pcm.mkv', ['-c:a', 'pcm_s16le']), ('pcm.mov', ['-c:a', 'pcm_s16be']),
        ('aac.ts', ['-bf', '2', '-c:a', 'aac']), ('mp2.ts', ['-c:a', 'mp2']), ('noaud.ts', ['-bf', '3', '-an', '-x264-params', 'aud=0']),
        ('m2ts.m2ts', ['-c:a', 'mp2']), ('open.ts', ['-bf', '3', '-x264-params', 'open-gop=1', '-c:a', 'aac']),
        ('slices.ts', ['-x264-params', 'slices=4', '-c:a', 'aac']),
        ('mp3.avi', ['-bf', '0', '-c:a', 'libmp3lame']), ('bf.avi', ['-bf', '2', '-c:a', 'libmp3lame']), ('pcm.avi', ['-c:a', 'pcm_s16le']),
        ('mp2.mpg', ['-f', 'vob', '-c:a', 'mp2']))]


def mpeg2():
    """MPEG-2 and MPEG-1: kinds of prediction and block, field pictures aside (ffmpeg's encoder has none)"""
    v = FLOWER + ['-t', '1.5', '-an', '-vf', 'scale=352:288', '-c:v']
    two, one = v + ['mpeg2video', '-q:v', '4'], v + ['mpeg1video', '-q:v', '4']
    ilace = ['-flags', '+ilme+ildct', '-top', '1']
    out = [('plain.mpg', two), ('b.m2v', two + ['-bf', '2']), ('b.ts', two + ['-bf', '2', '-c:a', 'mp2']), ('b.mkv', two + ['-bf', '2']),
           ('b.avi', two + ['-bf', '2']), ('b.mp4', two + ['-bf', '2']), ('b.mov', two + ['-bf', '2']), ('b.mpg', two + ['-bf', '2', '-f', 'vob']),
           ('ilace.mkv', two + ['-bf', '2'] + ilace), ('alt.mkv', two + ['-bf', '2', '-alternate_scan', '1'] + ilace),
           ('vlc.mkv', two + ['-intra_vlc', '1']), ('steps.mkv', two + ['-non_linear_quant', '1', '-qmax', '28', '-b:v', '300k']),
           ('dc10.mkv', two + ['-dc', '10']), ('422.mkv', two + ['-pix_fmt', 'yuv422p', '-bf', '2']),
           ('422i.mkv', two + ['-pix_fmt', 'yuv422p', '-bf', '2'] + ilace), ('low.mkv', v + ['mpeg2video', '-b:v', '100k', '-bf', '2']),
           ('fine.mkv', v + ['mpeg2video', '-q:v', '1', '-bf', '2']), ('size.mkv', [x.replace('352:288', '334:250') for x in two] + ['-bf', '1']),
           ('one.mpg', one + ['-bf', '2']), ('one.mkv', one + ['-bf', '2']), ('onefine.mkv', v + ['mpeg1video', '-q:v', '1'])]
    return out


def hevc():
    """HEVC in every container, and what its encoder can be asked for (every other thing is hevc_check.py's)"""
    v = FLOWER + ['-t', '2', '-vf', 'scale=416:240', '-c:v', 'libx265']
    x = lambda *p: ['-x265-params', ':'.join(('log-level=none',) + p)]
    return [('b.mp4', v + x('bframes=3') + ['-tag:v', 'hvc1', '-c:a', 'aac']), ('hev1.mp4', v + x('keyint=20') + ['-c:a', 'aac']), ('nob.mov', v + x('bframes=0') + ['-c:a', 'aac']),
            ('open.mkv', v + x('open-gop=1', 'keyint=20', 'bframes=4') + ['-c:a', 'libopus']), ('b.ts', v + x() + ['-c:a', 'aac']), ('m2ts.m2ts', v + x() + ['-c:a', 'ac3']),
            ('raw.hevc', v + x() + ['-an']), ('ten.mp4', v + x() + ['-pix_fmt', 'yuv420p10le', '-an']), ('wpp.mkv', v + x('wpp=1', 'ctu=16') + ['-an']),
            ('slices.mkv', v + x('slices=3') + ['-an']), ('weights.mkv', v + x('weightb=1', 'weightp=1') + ['-an']), ('gray.mkv', v + x() + ['-pix_fmt', 'gray', '-an']),
            ('refs.mkv', v + x('ref=6', 'bframes=8', 'b-pyramid=1') + ['-an']), ('lossless.mkv', v + x('lossless=1') + ['-t', '0.5', '-an'])]


def mpeg4():
    """MPEG-4 Part 2 (DivX, Xvid): ffmpeg's encoder's and libxvid's kinds of VOP and block, in each container; compared
    with ffmpeg's decoding by the same inverse DCT (REFS), to the bit"""
    v = FLOWER + ['-t', '1.5', '-an', '-vf', 'scale=352:288', '-c:v']
    lavc, xvid = v + ['mpeg4', '-q:v', '4'], v + ['libxvid', '-q:v', '4']
    return [('sp.avi', lavc + ['-flags', '+mv4+aic']), ('ps.avi', lavc + ['-ps', '400']), ('b.mp4', lavc + ['-bf', '2']),
            ('b.mkv', lavc + ['-bf', '3', '-flags', '+mv4']), ('qpel.mp4', lavc + ['-bf', '2', '-flags', '+qpel+mv4']),
            ('mq.mkv', lavc + ['-bf', '1', '-mpeg_quant', '1']), ('rd.mp4', lavc + ['-bf', '2', '-mbd', 'rd', '-trellis', '1', '-flags', '+mv4+aic+qpel']),
            ('fine.avi', lavc + ['-q:v', '1', '-bf', '1']), ('low.mp4', v + ['mpeg4', '-b:v', '100k', '-bf', '2']),
            ('size.mkv', [x.replace('352:288', '334:250') for x in lavc] + ['-bf', '1', '-flags', '+mv4+qpel']),
            ('b.ts', lavc + ['-bf', '2']), ('raw.m4v', lavc + ['-bf', '1', '-f', 'm4v']),
            ('xvid.avi', xvid + ['-bf', '2', '-vtag', 'XVID']), ('xvidmq.avi', xvid + ['-bf', '1', '-mpeg_quant', '1', '-vtag', 'XVID']),
            ('xvidqpel.avi', xvid + ['-bf', '2', '-flags', '+qpel', '-vtag', 'XVID']), ('xvidgmc.avi', xvid + ['-bf', '2', '-gmc', '1', '-vtag', 'XVID']),
            ('xvidall.mkv', xvid + ['-bf', '2', '-gmc', '1', '-flags', '+qpel+mv4', '-mpeg_quant', '1', '-me_quality', '6']),
            ('xvid0.mp4', xvid + ['-bf', '0']), ('ilace.mkv', lavc + ['-bf', '2', '-flags', '+ildct+ilme', '-top', '1']),
            ('ilaceq.mkv', lavc + ['-bf', '2', '-flags', '+ildct+ilme+qpel+mv4', '-top', '0']), ('ilacexvid.avi', xvid + ['-bf', '1', '-flags', '+ildct+ilme'])]


SETS = {'containers': containers, 'mpeg2': mpeg2, 'hevc': hevc, 'mpeg4': mpeg4}
# (the inverse DCT ffmpeg's to use: MPEG-4 Part 2's is medialib's, ffmpeg's "simple" one; on one thread, since its
# frame threads decode interlaced B-VOPs' direct prediction from fields without the field vectors it takes)
REFS = {'mpeg4': ['-threads', '1', '-idct', 'simple', '-flags:v', '+bitexact']}


def main():
    prog = build()
    names = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--files' in sys.argv:
        for path in names:
            link = os.path.join(tmp, 'file' + os.path.splitext(path)[1])
            if os.path.lexists(link):
                os.remove(link)
            os.symlink(os.path.realpath(path), link)
            check(prog, link, os.path.basename(path)[:60], near='--near' in sys.argv)
        return
    bad = 0
    for s in names or SETS:
        for name, args in SETS[s]():
            path = os.path.join(tmp, s + '.' + name)
            if not (keep and os.path.exists(path)):
                try:
                    ff(*args, path)
                except RuntimeError as e:
                    print('%-34s ffmpeg can\'t make it: %s' % (s + ' ' + name, str(e).strip().split('\n')[-1][:150]))
                    if os.path.exists(path):
                        os.remove(path)
                    continue
            # (a program stream gives few of its pictures times, and ffmpeg guesses the rest its own way)
            bad += not check(prog, path, s + ' ' + name, times=not name.endswith(('.mpg', '.m2v', '.avi') if s == 'mpeg2' else ('.mpg', '.m4v')),
                             near=s in ('mpeg2',), refs=REFS.get(s, ()))
    print('%d wrong' % bad)
    if not keep:
        shutil.rmtree(tmp)
    sys.exit(min(bad, 100))


if __name__ == '__main__':
    main()
