#!/usr/bin/env python3
"""Make medialib's small video test files and their references (libs/media/tests/media/video/):

    python3 tools/media/make_video_test.py [NAME ...]             (only those, or all)

A short, small file for each video codec and container test_video.phi checks, made by ffmpeg's encoders
from flower.mp4 or its test patterns, and ffmpeg's decoding of each (outside evidence, never
medialib's own answer): NAME.crcs has a line a picture: when it's shown (milliseconds, from the
first), its size, and the CRC-32 of its Y, and of its U then V.
"""
import os, subprocess, sys
import video_check as vc

here = os.path.join(vc.repo, 'libs', 'media', 'tests', 'media', 'video')
os.makedirs(here, exist_ok=True)
EXACT = ['-bitexact', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact']


def flower(seconds, size, *args):
    return ['-ss', '1', '-t', seconds] + vc.FLOWER + ['-vf', 'scale=' + size] + list(args)


X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-g', '8', '-bf', '2', '-crf', '30', '-pix_fmt', 'yuv420p']
FILES = [
    ('h264.ts', flower('0.5', '128:72', *X264, '-c:a', 'mp2', '-b:a', '64k')),
    ('h264.avi', flower('0.5', '128:72', *X264, '-c:a', 'libmp3lame', '-b:a', '64k')),
    ('h264.mov', flower('0.5', '128:72', *X264, '-c:a', 'pcm_alaw', '-ar', '16000', '-ac', '1')),
    ('h264.mkv', flower('0.5', '128:72', *X264, '-c:a', 'aac', '-b:a', '64k')),
    # a moving AVIF (an image sequence: ftyp avis, its pictures a track whose handler is pict)
    ('moving.avif', ['-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=5:duration=1.2', '-c:v', 'libaom-av1', '-cpu-used', '8',
                     '-pix_fmt', 'yuv420p', '-f', 'avif']),
]
# (compared with ffmpeg's pictures themselves, NAME.yuv: see video_check.py's closeness)
M2 = ['-c:v', 'mpeg2video', '-q:v', '5', '-g', '6', '-bf', '2']
NEAR = [
    ('mpeg2.mpg', flower('0.4', '128:80', *M2, '-c:a', 'mp2', '-b:a', '64k', '-f', 'vob')),
    ('mpeg2.mkv', flower('0.4', '128:96', *M2, '-flags', '+ilme+ildct', '-top', '1', '-alternate_scan', '1', '-intra_vlc', '1',
                         '-non_linear_quant', '1', '-qmax', '28', '-pix_fmt', 'yuv422p', '-an')),
    ('mpeg1.m1v', flower('0.4', '128:80', '-c:v', 'mpeg1video', '-q:v', '5', '-g', '6', '-bf', '2', '-an')),
]


# A change of quality, as a Media Source player makes one: each codec whose setup is in the MP4's
# sample entry (H.264's is flower.low.video.mp4 and flower.video.mp4), small and big, the same two
# seconds, a key frame every 12 pictures and none leading (each segment starts afresh), made
# fragmented (fragment_mp4.py: NAME.video.mp4) with ffmpeg's pictures of the whole file (NAME.crcs).
# HEVC's x265 has B pictures, and its parameter sets only in the hvcC (hvc1): decoded with the
# other size's, a picture comes out wrong.
X265 = ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'keyint=12:min-keyint=12:open-gop=0:log-level=error', '-pix_fmt', 'yuv420p']
SVT = ['-c:v', 'libsvtav1', '-preset', '10', '-g', '12', '-svtav1-params', 'irefresh-type=2', '-pix_fmt', 'yuv420p']
SWITCH = [
    ('switch.hevc.low', flower('2', '320:180', *X265, '-an')),
    ('switch.hevc', flower('2', '640:360', *X265, '-an')),
    ('switch.av1.low', flower('2', '320:180', *SVT, '-an')),
    ('switch.av1', flower('2', '640:360', *SVT, '-an')),
]


def switch(name, args):
    path = os.path.join(here, name + '.mp4')
    vc.ff(*args, *EXACT, path)
    ref = vc.reference(path)
    with open(os.path.join(here, name + '.crcs'), 'w', newline='\n') as f:
        for us, w, h, y, uv in ref:
            f.write('%d %dx%d %d/%d\n' % ((us - ref[0][0] + 500) // 1000, w, h, y, uv))
    subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fragment_mp4.py'), path,
                    os.path.join(here, name)], check=True, stdout=subprocess.DEVNULL)
    os.remove(path)
    print(name + '.video.mp4', os.path.getsize(os.path.join(here, name + '.video.mp4')), 'bytes,', len(ref), 'pictures')


def main():
    for name, args in SWITCH:
        if not sys.argv[1:] or name in sys.argv[1:]:
            switch(name, args)
    for name, args in FILES + NEAR:
        if sys.argv[1:] and name not in sys.argv[1:]:
            continue
        path = os.path.join(here, name)
        vc.ff(*args, *EXACT, path)
        ref = vc.reference(path, stream='0:v:1' if name.endswith('.avif') else '0:v:0')
        if (name, args) in NEAR:
            vc.ff('-idct', 'faani', '-i', path, '-map', '0:v:0', '-fps_mode', 'passthrough', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', path + '.yuv')
        with open(path + '.crcs', 'w', newline='\n') as f:
            for us, w, h, y, uv in ref:
                f.write('%d %dx%d %d/%d\n' % ((us - ref[0][0] + 500) // 1000, w, h, y, uv))
        print(name, os.path.getsize(path), 'bytes,', len(ref), 'pictures')


main()
