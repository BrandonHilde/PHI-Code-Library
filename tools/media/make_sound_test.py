#!/usr/bin/env python3
"""Make medialib's sound test files and their references (libs/media/tests/media/sound/):

    python3 tools/media/make_sound_test.py

Short files, one for each sound codec test_sound.phi checks, from sound_check.py's made sound and
mpeg_audio_streams.py's made streams, and ffmpeg's decoding of each (outside evidence, never
medialib's own answer) mixed to two channels as medialib mixes: for a lossless codec its length and
CRC-32 (refs.txt: name, frames, crc), and for the rest its samples (NAME.ref.raw, 16-bit stereo).
Needs ffmpeg and numpy.
"""
import os, shutil, zlib
import numpy as np
import sound_check as sc
import mpeg_audio_streams as mas
import sbr_streams

here = os.path.join(sc.repo, 'libs', 'media', 'tests', 'media', 'sound')
os.makedirs(here, exist_ok=True)

EXACT = [
    ('stereo.flac', 44100, 2, 0.4, ['-sample_fmt', 's16']),
    ('six.ogg', 48000, 6, 0.1, ['-sample_fmt', 's32', '-bits_per_raw_sample', '24', '-c:a', 'flac', '-strict', '-2']),
    ('wide.flac', 96000, 2, 0.3, ['-sample_fmt', 's16', '-frame_size', '20000', '-strict', '-2']),
    ('alac.m4a', 44100, 2, 0.4, ['-c:a', 'alac', '-sample_fmt', 's16p']),
    ('alac24.m4a', 48000, 2, 0.15, ['-c:a', 'alac', '-sample_fmt', 's32p']),
    ('big24.mov', 48000, 2, 0.1, ['-c:a', 'pcm_s24be']),
    ('mulaw.wav', 8000, 1, 0.5, ['-c:a', 'pcm_mulaw']),
    ('alac6.m4a', 48000, 6, 0.1, ['-c:a', 'alac', '-sample_fmt', 's16p']),
]
CLOSE = [
    ('layer2.mp2', 48000, 2, 0.3, ['-c:a', 'mp2', '-b:a', '128k']),
    # (noise at a high rate: nothing is left for a decoder to make noise of itself)
    ('loud.ac3', 48000, 1, 0.2, ['-filter_complex', 'anoisesrc=r=48000:a=0.2:d=0.2:seed=4', '-c:a', 'ac3', '-b:a', '640k']),
    ('loud.eac3', 44100, 1, 0.2, ['-filter_complex', 'anoisesrc=r=44100:a=0.2:d=0.2:seed=4', '-c:a', 'eac3', '-b:a', '1024k']),
    ('six.ac3', 48000, 6, 0.2, ['-c:a', 'ac3', '-b:a', '320k', '-cpl_start_band', '1', '-center_mixlev', '0.707', '-surround_mixlev', '0.707']),
    ('adts.aac', 44100, 2, 0.4, ['-c:a', 'aac', '-b:a', '128k', '-aac_pns', '0']),
    ('six.m4a', 48000, 6, 0.25, ['-c:a', 'aac', '-b:a', '256k', '-aac_pns', '0']),
]
MADE = [
    ('joint.mp2', lambda: mas.stream(2, 3, 0, 9, 1, 8, 5)),
    ('sbr.aac', lambda: he(24000, 1, 4)),
    ('sbrpair.aac', lambda: he(22050, 2, 3)),
    ('stereo.aac', lambda: he(16000, 1, 1, True)),
    ('layer1.mp1', lambda: mas.stream(1, 3, 1, 8, 1, 24, 6)),
]


def he(rate, ch, seed, ps=False):
    """HE-AAC: random SBR data in an ordinary stream"""
    core = os.path.join(sc.tmp, 'core.aac')
    sc.ff('-ss', '0.2', '-t', '0.7', '-i', sc.source(rate, ch, 1.5), '-filter:a', 'volume=0.4', '-c:a', 'aac', '-b:a', '%dk' % (24 * ch),
          '-aac_pns', '0', '-bitexact', core)
    return sbr_streams.stream(open(core, 'rb').read(), seed, ps, 6)


def made(name, rate, ch, seconds, args):
    whole = sc.source(rate, ch, 1.5)
    path = os.path.join(here, name)
    sc.ff('-ss', '0.55', '-t', seconds, '-i', whole, *args, '-bitexact', '-fflags', '+bitexact', path)
    return path


def main():
    lines = []
    for name, *rest in EXACT:
        ref = sc.reference(made(name, *rest)).astype('<i2')
        lines.append('%s %d %d' % (name, len(ref), zlib.crc32(ref.tobytes())))
    for name, *rest in CLOSE:
        sc.reference(made(name, *rest)).astype('<i2').tofile(os.path.join(here, name + '.ref.raw'))
    for name, data in MADE:
        path = os.path.join(here, name)
        open(path, 'wb').write(data())
        sc.reference(path).astype('<i2').tofile(path + '.ref.raw')
    open(os.path.join(here, 'refs.txt'), 'w', newline='\n').write('\n'.join(lines) + '\n')
    shutil.rmtree(sc.tmp)


main()
