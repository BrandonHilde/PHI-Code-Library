#!/usr/bin/env python3
"""Check medialib's sound decoders against ffmpeg's, over many files made here:

    python3 tools/media/sound_check.py [FORMAT ...] [--keep]      (every format without any named)
    python3 tools/media/sound_check.py --files FILE ...           (files there are already)

It builds tools/media/mdsound.phi against this repo's medialib, makes the files each format's list
below says (with ffmpeg's encoders, from a made sound with tones, noise, silence and full-scale
peaks), decodes each with both, and prints how they compare: 'exact', or the signal-to-noise ratio
and the largest difference. It ends with how many weren't what their format's list asks for, and
that's its exit code. Needs ffmpeg and numpy; nothing it makes is kept (--keep: in build/sound).

ffmpeg's channels are mixed to two here as medialib mixes them (MdMix: centre and surrounds at
-3 dB, no LFE, each side scaled to add up to 1), from the top 16 bits of each sample.
"""
import os, shutil, subprocess, sys, tempfile
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
keep = '--keep' in sys.argv or __name__ != '__main__'
names = [a for a in sys.argv[1:] if not a.startswith('--')]
tmp = os.path.join(repo, 'build', 'sound') if keep else tempfile.mkdtemp()
os.makedirs(tmp, exist_ok=True)

# ffmpeg's channel layouts, as MdMix's speaker letters, and the ones the made sounds have
LETTERS = {'mono': 'M', 'stereo': 'LR', '3.0': 'LRC', '3.0(back)': 'LRc', '2.1': 'LRE', '4.0': 'LRCc', 'quad': 'LRlr',
           'quad(side)': 'LRlr', '5.0': 'LRClr', '5.0(side)': 'LRClr', '5.1': 'LRCElr', '5.1(side)': 'LRCElr',
           '6.1': 'LRCEclr', '6.1(back)': 'LRCElrc', '7.1': 'LRCElrlr', '7.1(wide)': 'LRCElrLR', '3.1': 'LRCE',
           '4.1': 'LRCEc', '6 channels (FL+FR+FC+LFE+FLC+FRC)': 'LRCELR'}
FF_LAYOUT = {1: 'mono', 2: 'stereo', 3: '3.0', 4: 'quad', 5: '5.0', 6: '5.1', 7: '6.1', 8: '7.1'}


def run(*args, **kw):
    return subprocess.run([str(a) for a in args], check=True, capture_output=True, **kw)


def ff(*args):
    run('ffmpeg', '-v', 'error', '-y', *args)


def build():
    d = os.path.join(tmp, 'prog')
    os.makedirs(d, exist_ok=True)
    for name, src in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'),
                      ('mdsound.phi', 'tools/media/mdsound.phi')):
        link = os.path.join(d, name)
        if not os.path.islink(link):
            os.symlink(os.path.join(repo, src), link)
    env = dict(os.environ, NASMENV='-O1')
    r = subprocess.run(['phi', 'build', 'mdsound.phi', '--target', 'linux64', '-o', 'out'], cwd=d, env=env,
                       capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(d, 'out', 'mdsound')


def source(rate, channels, seconds):
    """A made sound as a 32-bit WAV: each channel its own tones, with noise, a silence and peaks."""
    path = os.path.join(tmp, 'src.%d.%d.wav' % (rate, channels))
    if not os.path.exists(path):
        n = int(rate * seconds)
        t = np.arange(n) / rate
        rng = np.random.default_rng(7)
        chans = []
        for c in range(channels):
            f = 110.0 * (c + 2)
            x = 0.35 * np.sin(2 * np.pi * f * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 1.5 * t + c))
            x += 0.1 * np.sin(2 * np.pi * min(f * 11.3, rate * 0.4) * t)
            x += 0.02 * rng.standard_normal(n)
            x += 0.5 * np.exp(-60 * np.mod(t + 0.07 * c, 0.4)) * np.sin(2 * np.pi * 900 * t)
            x[int(n * 0.45):int(n * 0.52)] = 0
            a = int(n * 0.8)
            x[a:a + n // 50] = np.sign(np.sin(2 * np.pi * 300 * t[a:a + n // 50]))
            chans.append(np.clip(x, -1, 1))
        data = (np.stack(chans, 1) * 2147483647).astype('<i4').tobytes()
        ff('-f', 's32le', '-ar', rate, '-ac', channels, '-channel_layout', FF_LAYOUT[channels], '-i', write('src.raw', data),
           '-c:a', 'pcm_s32le', path)
    return path


def write(name, data):
    p = os.path.join(tmp, name)
    open(p, 'wb').write(data)
    return p


def shares(letters):
    h = 11585
    table = {'L': (16384, 0), 'R': (0, 16384), 'M': (16384, 16384), 'C': (h, h), 'E': (0, 0), 'l': (h, 0),
             'r': (0, h), 'c': (8192, 8192)}
    pairs = [table[x] for x in letters]
    sl, sr = sum(p[0] for p in pairs), sum(p[1] for p in pairs)
    return [(a * 16384 // sl, b * 16384 // sr) for a, b in pairs]


def probe(path, what):
    r = run('ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=' + what, '-of', 'csv=p=0', path,
            text=True)
    return r.stdout.split('\n')[0].strip(',')


def reference(path, args=()):
    """ffmpeg's decoding, 16 bits, two channels"""
    channels = int(probe(path, 'channels'))
    letters = LETTERS.get(probe(path, 'channel_layout')) or LETTERS[FF_LAYOUT[channels]]
    out = os.path.join(tmp, 'ref.raw')
    w = shares(letters)
    if probe(path, 'codec_name') in ('aac', 'dts') and channels > 2:
        # (its channels can go past full scale, and only the mix is cut to it: so ffmpeg's uncut ones)
        ff(*args, '-i', path, '-map', '0:a:0', '-f', 'f32le', out)
        x = np.fromfile(out, '<f4').reshape(-1, channels).astype(np.float64) * 32768
        mix = np.stack([sum(x[:, c] * w[c][s] for c in range(channels)) / 16384 for s in (0, 1)], 1)
        return np.clip(np.rint(mix), -32768, 32767).astype(np.int64)
    ff(*args, '-i', path, '-map', '0:a:0', '-f', 's32le', out)
    x = np.fromfile(out, '<i4').reshape(-1, channels).astype(np.int64) >> 16
    return np.stack([sum(x[:, c] * w[c][s] for c in range(channels)) >> 14 for s in (0, 1)], 1)


def ours(prog, path, seek=None):
    out = os.path.join(tmp, 'our.raw')
    r = subprocess.run([prog, path, out] + ([str(seek)] if seek is not None else []), capture_output=True, text=True)
    if r.returncode:
        return None, (r.stdout + r.stderr).strip() or 'stopped (%d)' % r.returncode
    words = r.stdout.split()
    return np.fromfile(out, '<i2').reshape(-1, 2).astype(np.int64), dict(zip(words[::2], words[1::2]))


def compare(a, b):
    n = min(len(a), len(b))
    if n == 0:
        return -99.0, 0
    d = a[:n] - b[:n]
    worst = int(np.abs(d).max())
    if worst == 0:
        return 999.0, 0
    return 10 * np.log10(max(1, (b[:n] ** 2).sum()) / (d ** 2).sum()), worst


def flac():
    """lossless: every sample exact, whatever the depth, channels, block size and container"""
    cases = []
    for rate in (8000, 22050, 44100, 48000, 96000, 192000, 37123):
        cases.append(('%d.flac' % rate, rate, 2, ['-sample_fmt', 's16']))
    cases.append(('24.flac', 96000, 2, ['-sample_fmt', 's32', '-bits_per_raw_sample', '24']))
    cases.append(('32.flac', 48000, 2, ['-sample_fmt', 's32', '-bits_per_raw_sample', '32', '-strict', '-2']))
    for ch in (1, 3, 4, 5, 6, 7, 8):
        cases.append(('ch%d.flac' % ch, 48000, ch, ['-sample_fmt', 's16']))
    for level in (0, 3, 8, 12):
        cases.append(('level%d.flac' % level, 44100, 2, ['-sample_fmt', 's16', '-compression_level', level]))
    for size in (16, 192, 1000, 4096, 16384, 65535):
        cases.append(('block%d.flac' % size, 44100, 2, ['-sample_fmt', 's16', '-frame_size', size, '-strict', '-2']))
    for mode in ('left_side', 'right_side', 'mid_side', 'indep'):
        cases.append(('%s.flac' % mode, 44100, 2, ['-sample_fmt', 's16', '-ch_mode', mode]))
    for kind in ('none', 'fixed', 'levinson', 'cholesky'):
        cases.append(('lpc_%s.flac' % kind, 44100, 2, ['-sample_fmt', 's16', '-lpc_type', kind]))
    for ext in ('ogg', 'mka', 'mp4'):
        cases.append(('in.%s' % ext, 44100, 2, ['-sample_fmt', 's16', '-c:a', 'flac', '-strict', '-2']))
        cases.append(('six.%s' % ext, 48000, 6, ['-sample_fmt', 's32', '-c:a', 'flac', '-strict', '-2']))
    return 999.0, cases


def alac():
    """lossless: every sample exact"""
    cases = []
    for rate in (8000, 44100, 48000, 96000, 192000):
        cases.append(('%d.m4a' % rate, rate, 2, ['-c:a', 'alac', '-sample_fmt', 's16p']))
    for ch, layout in ((1, 'mono'), (3, '3.0'), (4, '4.0'), (5, '5.0'), (6, '5.1'), (7, '6.1(back)'), (8, '7.1(wide)')):
        cases.append(('ch%d.m4a' % ch, 48000, ch, ['-c:a', 'alac', '-sample_fmt', 's16p', '-channel_layout', layout]))
    cases.append(('24.m4a', 96000, 2, ['-c:a', 'alac', '-sample_fmt', 's32p']))
    cases.append(('24mono.m4a', 48000, 1, ['-c:a', 'alac', '-sample_fmt', 's32p']))
    for level in (0, 1, 2):
        cases.append(('level%d.m4a' % level, 44100, 2, ['-c:a', 'alac', '-compression_level', level]))
    for ext in ('mov', 'mka'):
        cases.append(('in.%s' % ext, 44100, 2, ['-c:a', 'alac', '-sample_fmt', 's16p']))
    return 999.0, cases


def pcm():
    """samples as they are"""
    cases = []
    for codec in ('pcm_u8', 'pcm_s16le', 'pcm_s24le', 'pcm_s32le'):
        cases.append((codec + '.wav', 44100, 2, ['-c:a', codec]))
    cases.append(('mono.wav', 8000, 1, ['-c:a', 'pcm_s16le']))
    for codec in ('pcm_alaw', 'pcm_mulaw', 'pcm_f32le', 'pcm_f64le'):
        cases.append((codec + '.wav', 44100, 2, ['-c:a', codec]))
    for codec in ('pcm_s8', 'pcm_s16le', 'pcm_s16be', 'pcm_s24be', 'pcm_s24le', 'pcm_s32be', 'pcm_f32be', 'pcm_f64be', 'pcm_alaw',
                  'pcm_mulaw'):
        cases.append((codec + '.mov', 48000, 2, ['-c:a', codec]))
    for codec in ('pcm_s16le', 'pcm_s16be', 'pcm_s24le', 'pcm_f32le', 'pcm_u8'):
        cases.append((codec + '.mkv', 48000, 2, ['-c:a', codec]))
    for codec in ('pcm_s16le', 'pcm_u8', 'pcm_s24le', 'pcm_alaw'):
        cases.append((codec + '.avi', 48000, 2, ['-c:a', codec]))
    cases.append(('pcm_s16be.mp4', 48000, 2, ['-c:a', 'pcm_s16be']))
    return 999.0, cases


def mp2():
    """against ffmpeg's decoder: within rounding"""
    cases = []
    for rate, kbps in ((44100, (64, 96, 112, 128, 192, 384)), (48000, (64, 128, 192, 384)), (32000, (48, 96, 192)),
                       (22050, (32, 64, 160)), (24000, (64,)), (16000, (8, 64))):
        for k in kbps:
            cases.append(('%d.%d.mp2' % (rate, k), rate, 2, ['-c:a', 'mp2', '-b:a', '%dk' % k]))
    for k in (32, 56, 96, 192):
        cases.append(('mono%d.mp2' % k, 44100, 1, ['-c:a', 'mp2', '-b:a', '%dk' % k]))
    cases.append(('in.mka', 48000, 2, ['-c:a', 'mp2', '-b:a', '192k']))
    for ext in ('mp4', 'ts', 'mpg', 'avi'):
        cases.append(('in.%s' % ext, 48000, 2, ['-c:a', 'mp2', '-b:a', '192k']))
    return 70.0, cases


def mp1():
    """made streams (mpeg_audio_streams.py): Layer I, and Layer II's joint stereo and dual channel"""
    import mpeg_audio_streams as mas
    cases = []
    for layer in (1, 2):
        for version in (3, 2):
            for sr in (0, 1, 2):
                for mode, brs in ((0, (2, 5, 14)), (1, (4, 7, 10, 12)), (2, (9,)), (3, (1, 6, 10))):
                    for br in brs:
                        data = mas.stream(layer, version, sr, br, mode, 60, len(cases))
                        name = 'l%d.v%d.s%d.m%d.b%d.mp%d' % (layer, version, sr, mode, br, layer)
                        cases.append((name, mas.RATES[version][sr], 1 if mode == 3 else 2, write(name, data)))
    return 50.0, cases


def ac3():
    """against ffmpeg's decoder, with the mix levels medialib's own mix has. What isn't given bits is made
    noise, and no two decoders' is the same: about 25 to 30 dB here, but where almost everything has
    bits ('loud'), it's the arithmetic that's compared. (Decoding without noise, 2026-12-15, medialib and ffmpeg were
    the same distance from that, in errors that had nothing to do with each other.)"""
    cases = []
    for codec in ('ac3', 'eac3'):
        for rate in (48000, 44100):
            cases.append(('loud.%d.%s' % (rate, codec), rate, 1, ['-filter_complex', 'anoisesrc=r=%d:a=0.2:d=1.5:seed=4' % rate, '-c:a', codec,
                                                                 '-b:a', '%dk' % (640 if codec == 'ac3' else 1536)]))
    for codec in ('ac3', 'eac3'):
        for rate, ch, kbps in ((48000, 2, 192), (44100, 2, 128), (32000, 2, 96), (48000, 1, 64), (48000, 6, 448), (48000, 5, 384),
                               (48000, 3, 256), (48000, 4, 320), (48000, 2, 448), (44100, 6, 320)):
            a = ['-c:a', codec, '-b:a', '%dk' % kbps, '-center_mixlev', '0.707', '-surround_mixlev', '0.707']
            cases.append(('%d.%d.%d.%s' % (rate, ch, kbps, codec), rate, ch, a))
        a = ['-c:a', codec, '-b:a', '192k']
        for ext in ('mkv', 'mp4', 'ts', 'avi', 'mpg'):
            if not (codec == 'eac3' and ext in ('avi', 'mpg')):
                cases.append(('%s.%s' % (codec, ext), 48000, 2, a))
        cases.append(('nocpl.' + codec, 48000, 2, a + ['-channel_coupling', '0', '-stereo_rematrixing', '0']))
        cases.append(('cpl0.' + codec, 48000, 2, a + ['-cpl_start_band', '1']))
        cases.append(('cpl0.6.' + codec, 48000, 6, ['-c:a', codec, '-b:a', '256k', '-cpl_start_band', '1', '-center_mixlev', '0.707',
                                                    '-surround_mixlev', '0.707']))
    return 24.0, cases


def aac():
    """AAC LC against ffmpeg's decoder (without its noise substitution, which no two decoders make alike)"""
    cases = []
    for rate, ch, kbps in ((44100, 2, 128), (48000, 2, 192), (48000, 1, 64), (22050, 2, 48), (32000, 2, 96)):
        cases.append(('%d.%d.m4a' % (rate, ch), rate, ch, ['-c:a', 'aac', '-b:a', '%dk' % kbps, '-aac_pns', '0']))
    for ext in ('aac', 'mka', 'ts', 'mov'):
        cases.append(('in.%s' % ext, 48000, 2, ['-c:a', 'aac', '-b:a', '128k', '-aac_pns', '0']))
    for ch in (3, 4, 5, 6, 8):           # (not 7: ffmpeg's encoder writes its LFE as a channel like the others)
        for ext in ('m4a', 'aac'):
            cases.append(('ch%d.%s' % (ch, ext), 48000, ch, ['-c:a', 'aac', '-b:a', '%dk' % (64 * ch), '-aac_pns', '0']))
    return 60.0, cases


def heaac():
    """HE-AAC: there's no encoder for it here, so sbr_streams.py's random ones (and in LATM). Decoders go on
    from one set of bands to another in their own ways, so a few blocks aren't alike: see sbr_streams.py"""
    import sbr_streams
    cases = []
    for rate in (24000, 22050, 16000):
        for ch, kind in ((1, 'mono'), (2, 'pair'), (1, 'ps')):
            core = os.path.join(tmp, 'core.%d.%d.aac' % (rate, ch))
            ff('-i', source(rate, ch, 4), '-filter:a', 'volume=0.4', '-c:a', 'aac', '-b:a', '%dk' % (32 * ch), '-aac_pns', '0', core)
            for seed in (1, 2, 3):
                name = 'sbr%d.%s.%d.aac' % (seed, kind, rate)
                write(name, sbr_streams.stream(open(core, 'rb').read(), seed, kind == 'ps'))
                cases.append((name, rate * 2, 2 if kind != 'mono' else 1, None))
    ff('-i', os.path.join(tmp, 'sbr1.pair.24000.aac'), '-c', 'copy', '-f', 'latm', os.path.join(tmp, 'sbr.latm'))
    cases.append(('sbr.latm', 48000, 2, None))
    return 29.0, cases


def vorbis():
    cases = []
    for rate, ch in ((44100, 2), (48000, 1), (22050, 2)):
        cases.append(('%d.%d.ogg' % (rate, ch), rate, ch, ['-c:a', 'libvorbis', '-q:a', '5']))
        cases.append(('%d.%d.webm' % (rate, ch), rate, ch, ['-c:a', 'libvorbis', '-q:a', '5']))
    return 60.0, cases


def dts():
    """against ffmpeg's decoder (its subband samples are the reference decoder's 24 bits, as medialib's are): within 1.
    ADPCM prediction (-dca_adpcm 1) isn't here: its codebook isn't in the standard, and medialib plays it without"""
    a = ['-c:a', 'dca', '-strict', '-2']
    cases = []
    for rate, ch, kbps in ((48000, 2, 768), (48000, 2, 1509), (48000, 1, 384), (48000, 6, 1509), (48000, 5, 1152), (48000, 4, 1152),
                           (44100, 2, 1411), (32000, 2, 512), (44100, 6, 1411)):
        cases.append(('%d.%d.%d.dts' % (rate, ch, kbps), rate, ch, a + ['-b:a', '%dk' % kbps]))
    for ext in ('mkv', 'mp4', 'ts', 'avi', 'wav'):
        cases.append(('dts.' + ext, 48000, 2, a + ['-b:a', '768k']))
    return 80.0, cases


FORMATS = {'flac': flac, 'alac': alac, 'pcm': pcm, 'mp2': mp2, 'mp1': mp1, 'ac3': ac3, 'aac': aac, 'heaac': heaac, 'vorbis': vorbis,
           'dts': dts}


def files(prog, paths):
    """each file there is already against ffmpeg's decoding of it"""
    for path in paths:
        link = os.path.join(tmp, 'file' + os.path.splitext(path)[1])
        if os.path.lexists(link):
            os.remove(link)
        os.symlink(os.path.realpath(path), link)          # (mdsound's names have no spaces)
        got, info = ours(prog, link)
        try:
            ref = reference(link)
        except (subprocess.CalledProcessError, IndexError, ValueError):
            ref = None
        if got is None or ref is None:
            said = 'medialib: %s; ffmpeg: %s' % (info if got is None else '%d frames' % len(got),
                                                 'refused' if ref is None else '%d frames' % len(ref))
        else:
            snr, worst = compare(got, ref)
            said = '%s Hz %s ch: %s, %d frames%s, %s ms' % (
                info['rate'], info['channels'], 'exact' if worst == 0 else '%.1f dB, worst %d' % (snr, worst), len(got),
                '' if len(got) == len(ref) else ' (ffmpeg %d)' % len(ref), info['took'])
        print('%-60s %s' % (os.path.basename(path)[:60], said), flush=True)


def main():
    prog = build()
    if '--files' in sys.argv:
        files(prog, [a for a in sys.argv[sys.argv.index('--files') + 1:] if a != '--keep'])
        return
    bad = 0
    for fmt in names or FORMATS:
        want, cases = FORMATS[fmt]()
        most = want
        for name, rate, ch, args in cases:
            want = most
            path = os.path.join(tmp, name)
            if isinstance(args, list):
                ff('-i', source(rate, ch, 1.5), *args, path)
            ref = reference(path)
            got, info = ours(prog, path)
            if got is None:
                print('%s %-20s %s' % (fmt, name, info))
                bad += 1
                continue
            snr, worst = compare(got, ref)
            if name.startswith('loud'):
                want = 70
            if fmt == 'pcm' and '_f' in name:
                want = 75                                     # (made whole numbers by rounding differently)
            # a seek must give what the whole file has from where it says it starts
            sought, sinfo = ours(prog, path, 700)
            at = int(sinfo['from_ms']) * rate // 1000
            ok_seek = want < 30                               # (a seek's noise is its own too)
            for s in range(max(0, at - rate // 500 - 2), at + rate // 500 + 3):
                if len(sought) and len(got) - s == len(sought):
                    ok_seek = compare(sought, got[s:])[0] >= min(want, 30)
                    break
            ok = len(got) == len(ref) and snr >= want and ok_seek
            bad += not ok
            print('%s %-20s %6d Hz %d ch: %s, %d frames%s%s%s' % (
                fmt, name, int(info['rate']), int(info['channels']), 'exact' if worst == 0 else '%.1f dB, worst %d' % (snr, worst),
                len(got), '' if len(got) == len(ref) else ' (ffmpeg %d)' % len(ref), '' if ok_seek else ', SEEK WRONG',
                '' if ok else '   <-- WRONG'))
    print('%d wrong' % bad)
    if not keep:
        shutil.rmtree(tmp)
    sys.exit(min(bad, 100))


if __name__ == '__main__':
    main()
