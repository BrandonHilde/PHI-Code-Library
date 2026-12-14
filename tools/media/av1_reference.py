#!/usr/bin/env python3
"""The pictures of a file's AV1 video as dav1d makes them, for medialib's test.

    python3 tools/media/av1_reference.py FILE > FILE.av1.crcs
    python3 tools/media/av1_reference.py FILE --check          (dav1d and libaom must agree)
    python3 tools/media/av1_reference.py FILE --dump 0,5 DIR   (also frames 0 and 5 as DIR/ref.N.yuv)

ffmpeg decodes the first video track with libdav1d (VideoLAN's decoder) and hands over each picture
as it is shown, at its own size (never scaled to the first picture's); each gets "frame N crc Y/UV"
as medialib's test prints them: a CRC-32 of the visible Y plane, then of the U and V planes one after
the other. AV1's decoding process is exact, film grain included, so every conforming decoder gives
these pictures; --check decodes again with libaom (AOM's own) and says whether the two agree.
Dumped frames are raw I420 (Y, then U, then V, visible size). Needs ffmpeg built with libdav1d (and
libaom for --check)."""
import re, subprocess, sys, zlib


def pictures(path, decoder):
    """Each picture shown, as (width, height, bytes of I420)."""
    cmd = ['ffmpeg', '-v', 'info', '-nostdin', '-c:v', decoder, '-i', path, '-map', '0:v:0',
           '-noautoscale', '-fps_mode', 'passthrough', '-vf', 'showinfo',
           '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1']
    run = subprocess.run(cmd, capture_output=True)
    if run.returncode != 0:
        sys.exit('ffmpeg failed:\n' + run.stderr.decode(errors='replace')[-600:])
    sizes = [(int(w), int(h)) for w, h in
             re.findall(r'\[Parsed_showinfo[^\]]*\] n:\s*\d+ .*? s:(\d+)x(\d+)', run.stderr.decode(errors='replace'))]
    data = run.stdout
    out = []
    at = 0
    for w, h in sizes:
        cw, ch = (w + 1) // 2, (h + 1) // 2
        n = w * h + 2 * cw * ch
        if at + n > len(data):
            sys.exit('ffmpeg gave fewer bytes than its pictures need')
        out.append((w, h, data[at:at + n]))
        at += n
    if at != len(data):
        sys.exit('ffmpeg gave more bytes than its pictures need')
    return out


def crcs(pics):
    lines = []
    for k, (w, h, b) in enumerate(pics):
        y = w * h
        lines.append('frame %d crc %d/%d' % (k, zlib.crc32(b[:y]), zlib.crc32(b[y:])))
    return lines


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    path = sys.argv[1]
    pics = pictures(path, 'libdav1d')
    if '--check' in sys.argv:
        other = pictures(path, 'libaom-av1')
        a, b = crcs(pics), crcs(other)
        if a == b:
            print('dav1d and libaom agree on all %d pictures' % len(a))
            return
        for k in range(max(len(a), len(b))):
            if k >= len(a) or k >= len(b) or a[k] != b[k]:
                sys.exit('they differ from picture %d (dav1d %d pictures, libaom %d)' % (k, len(a), len(b)))
    if '--dump' in sys.argv:
        i = sys.argv.index('--dump')
        for k in (int(v) for v in sys.argv[i + 1].split(',')):
            with open('%s/ref.%d.yuv' % (sys.argv[i + 2], k), 'wb') as f:
                f.write(pics[k][2])
    print('\n'.join(crcs(pics)))


if __name__ == '__main__':
    main()
