#!/usr/bin/env python3
"""Make medialib's DTS test files and their references (libs/media/tests/media/sound/dts.*):

    python3 tools/media/make_dts_test.py

Short files of sound_check.py's made sound, by ffmpeg's DTS encoder (dca, still "experimental": -strict
-2), in each way DTS comes: a stream by itself, Matroska, MPEG TS, MP4, AVI, and a CD's WAV (14-bit words
in 16-bit PCM, made here from a stream by itself, as DTS CDs were), mono to 5.1; and ffmpeg's decoding
of each (outside evidence, never medialib's own answer) mixed to two channels as medialib mixes, as
NAME.ref.raw (16-bit stereo). Needs ffmpeg and numpy.
"""
import os, shutil, struct
import numpy as np
import sound_check as sc

here = os.path.join(sc.repo, 'libs', 'media', 'tests', 'media', 'sound')
os.makedirs(here, exist_ok=True)
DCA = ['-c:a', 'dca', '-strict', '-2']
FILES = [
    ('dts.stereo.dts', 48000, 2, DCA + ['-b:a', '768k']),
    ('dts.six.mkv', 48000, 6, DCA + ['-b:a', '1509k']),
    ('dts.five.ts', 48000, 5, DCA + ['-b:a', '1152k']),
    ('dts.mono.mp4', 48000, 1, DCA + ['-b:a', '384k']),
    ('dts.quad.avi', 44100, 4, DCA + ['-b:a', '1152k']),
]


def cd(path, source):
    """a DTS CD's WAV: each 14 bits of the stream in a 16-bit word (its top two the 14th's copies), low byte
    first, as 44.1 kHz stereo PCM; from a stream whose frames are 1792 bytes, 2048 as 14-bit words"""
    data = open(source, 'rb').read()
    words = []
    acc, have = 0, 0
    for byte in data:
        acc = (acc << 8) | byte
        have += 8
        while have >= 14:
            have -= 14
            w = (acc >> have) & 0x3FFF
            if w & 0x2000:
                w |= 0xC000
            words.append(w)
    body = struct.pack('<%dH' % len(words), *words)
    fmt = struct.pack('<HHIIHH', 1, 2, 44100, 44100 * 4, 4, 16)
    riff = b'WAVE' + b'fmt ' + struct.pack('<I', len(fmt)) + fmt + b'data' + struct.pack('<I', len(body)) + body
    open(path, 'wb').write(b'RIFF' + struct.pack('<I', len(riff)) + riff)


def main():
    for name, rate, ch, args in FILES:
        path = os.path.join(here, name)
        sc.ff('-ss', '0.55', '-t', '0.4', '-i', sc.source(rate, ch, 1.5), *args, '-bitexact', '-fflags', '+bitexact', path)
        sc.reference(path).astype('<i2').tofile(path + '.ref.raw')
        print(name, os.path.getsize(path), 'bytes')
    # (1792-byte frames: 1234.8 kbit/s at 44.1 kHz)
    source = os.path.join(sc.tmp, 'cd.dts')
    sc.ff('-ss', '0.55', '-t', '0.4', '-i', sc.source(44100, 2, 1.5), *DCA, '-b:a', '1234800', '-bitexact', source)
    path = os.path.join(here, 'dts.cd.wav')
    cd(path, source)
    sc.reference(source).astype('<i2').tofile(path + '.ref.raw')
    print('dts.cd.wav', os.path.getsize(path), 'bytes')
    shutil.rmtree(sc.tmp)


main()
