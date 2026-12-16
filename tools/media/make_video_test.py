#!/usr/bin/env python3
"""Make medialib's small video test files and their references (libs/media/tests/media/video/):

    python3 tools/media/make_video_test.py [NAME ...]             (only those, or all)

A short, small file for each video codec and container test_video.phi checks, made by ffmpeg's encoders
from flower.mp4 or its test patterns, and ffmpeg's decoding of each (outside evidence, never
medialib's own answer): NAME.crcs has a line a picture: when it's shown (milliseconds, from the
first), its size, and the CRC-32 of its Y, and of its U then V.
"""
import os, sys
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
]


def main():
    for name, args in FILES:
        if sys.argv[1:] and name not in sys.argv[1:]:
            continue
        path = os.path.join(here, name)
        vc.ff(*args, *EXACT, path)
        ref = vc.reference(path)
        with open(path + '.crcs', 'w') as f:
            for us, w, h, y, uv in ref:
                f.write('%d %dx%d %d/%d\n' % ((us - ref[0][0] + 500) // 1000, w, h, y, uv))
        print(name, os.path.getsize(path), 'bytes,', len(ref), 'pictures')


main()
