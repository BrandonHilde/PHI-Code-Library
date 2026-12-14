#!/usr/bin/env python3
"""Make medialib's Opus test files and their references (libs/media/tests/media/opus.*):

    python3 -I tools/media/make_opus_test.py

Needs ffmpeg built with libopus (its encoder makes the files; its decoder, libopus's, gives the
references: outside evidence, never medialib's own first answer). Four short files, one for each of
Opus's modes and each container medialib reads:

  opus.silk.ogg      SILK only: the CC0 recording philosophy.oga, mono, 12 kbit/s, wideband, 60 ms
                     packets with in-band FEC (LBRR) data, which the decoder must read past
  opus.hybrid.webm   hybrid (SILK and CELT): the same speech with a little hiss above 6 kHz, made
                     stereo (one side delayed), 24 kbit/s, 20 ms, fullband
  opus.celt.mp4      CELT only: 0.6 s of made music (tones, plucks and hiss), stereo, 128 kbit/s,
                     60 ms packets (code 3: three 20 ms frames each)
  opus.surround.ogg  channel mapping family 1: 0.3 s of 5.1 (four streams, two of them coupled)

Each reference is ffmpeg's libopus decoding as 16-bit samples at 48 kHz, pre-skip dropped and the
end trimmed: opus.NAME.ref.raw, mono for the mono file and stereo for the rest. The MP4 is the Ogg
encoding's packets moved into MP4 (ffmpeg -c copy), and its reference is the Ogg's decoding: ffmpeg's
MP4 reader drops the pre-skip its edit list says but not the end the edit cuts off, which RFC 7845's
granule position (and the edit) do. For seeking, opus.hybrid.seek.raw and opus.celt.seek.raw are libopus
decoding, from a clean start, an Ogg stream of the packets from the one 80 ms before the packet that
holds the place sought (300 ms and 250 ms) on, as MdMedia.SeekAudio does: the 200 ms from that
packet's start. (Against the whole file's decoding a seek's first 100 ms or more differ, the
decoder's state not yet caught up: libopus's as much as medialib's.) The surround file's reference is libopus's six channels mixed to
two here the way medialib mixes them (MdOpus.Downmix: centre and surrounds at -3 dB, no LFE, each side
scaled to add up to 1).
"""
import os, struct, subprocess, sys, tempfile, array

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'media', 'tests', 'media')
tmp = tempfile.mkdtemp()


def ff(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y'] + list(args), check=True)


def decode(path, channels):
    out = os.path.join(tmp, 'dec.raw')
    ff('-c:a', 'libopus', '-i', path, '-f', 's16le', '-ac', str(channels), out)
    return open(out, 'rb').read()


speech = os.path.join(tmp, 'speech.wav')
ff('-i', os.path.join(here, 'philosophy.oga'), '-ar', '48000', '-ac', '1', speech)
stereo = os.path.join(tmp, 'stereo.wav')
ff('-i', speech, '-f', 'lavfi', '-i', 'anoisesrc=d=0.86:c=pink:a=0.02:r=48000:seed=3',
   '-filter_complex', '[1]highpass=f=6000[n];[0][n]amix=inputs=2:normalize=0,asplit[l][r];'
   '[r]adelay=7,volume=0.8[r2];[l][r2]join=inputs=2:channel_layout=stereo', '-t', '0.6', stereo)
music = os.path.join(tmp, 'music.wav')
ff('-f', 'lavfi', '-i', "aevalsrc='0.25*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*3*t))+0.15*sin(2*PI*554.37*t)"
   "+0.12*sin(2*PI*659.25*t+sin(2*PI*5*t))+0.4*exp(-60*mod(t,0.25))*sin(2*PI*1760*t)*lt(mod(t,0.5),0.25)"
   "|0.2*sin(2*PI*329.63*t)+0.15*sin(2*PI*440*t)*(0.5+0.5*sin(2*PI*2*t))"
   "+0.3*exp(-200*mod(t+0.1,0.33))*sin(2*PI*3000*t):s=48000:d=0.6'",
   '-f', 'lavfi', '-i', 'anoisesrc=d=0.6:c=white:a=0.03:r=48000:seed=5',
   '-filter_complex', '[1]highpass=f=5000[h];[0][h]amix=inputs=2:normalize=0', music)

silk = os.path.join(here, 'opus.silk.ogg')
ff('-i', speech, '-c:a', 'libopus', '-b:a', '12k', '-application', 'voip', '-frame_duration', '60',
   '-fec', '1', '-packet_loss', '10', '-map_metadata', '-1', '-fflags', '+bitexact', silk)
open(os.path.join(here, 'opus.silk.ref.raw'), 'wb').write(decode(silk, 1))

hybrid_ogg = os.path.join(tmp, 'hybrid.ogg')
ff('-i', stereo, '-c:a', 'libopus', '-b:a', '24k', '-application', 'voip', '-map_metadata', '-1', hybrid_ogg)
hybrid = os.path.join(here, 'opus.hybrid.webm')
ff('-i', hybrid_ogg, '-c', 'copy', '-map_metadata', '-1', '-fflags', '+bitexact', hybrid)
open(os.path.join(here, 'opus.hybrid.ref.raw'), 'wb').write(decode(hybrid, 2))

celt_ogg = os.path.join(tmp, 'celt.ogg')
ff('-i', music, '-c:a', 'libopus', '-b:a', '128k', '-frame_duration', '60', '-map_metadata', '-1', celt_ogg)
ff('-i', celt_ogg, '-c', 'copy', '-map_metadata', '-1', '-fflags', '+bitexact', os.path.join(here, 'opus.celt.mp4'))
open(os.path.join(here, 'opus.celt.ref.raw'), 'wb').write(decode(celt_ogg, 2))



def ogg_packets(path):
    """An Ogg file's packets (one stream), headers first."""
    d = open(path, 'rb').read()
    pos, out, cur = 0, [], b''
    while pos + 27 <= len(d) and d[pos:pos + 4] == b'OggS':
        segs = d[pos + 26]
        table = d[pos + 27:pos + 27 + segs]
        body = pos + 27 + segs
        for n in table:
            cur += d[body:body + n]
            body += n
            if n < 255:
                out.append(cur)
                cur = b''
        pos = body
    return out


def samples(p):
    toc = p[0]
    cfg = toc >> 3
    if cfg < 12:
        fs = [480, 960, 1920, 2880][cfg % 4]
    elif cfg < 16:
        fs = [480, 960][cfg % 2]
    else:
        fs = [120, 240, 480, 960][cfg % 4]
    code = toc & 3
    return fs * (1 if code == 0 else 2 if code < 3 else (p[1] & 63))


def crc32_ogg(b):
    c = 0
    for x in b:
        c ^= x << 24
        for _ in range(8):
            c = ((c << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if c & 0x80000000 else (c << 1) & 0xFFFFFFFF
    return c


def ogg_page(seq, granule, flags, packet):
    segs = bytes([255] * (len(packet) // 255) + [len(packet) % 255])
    page = bytearray(b'OggS' + bytes([0, flags]) + struct.pack('<qII', granule, 1, seq) + b'\0\0\0\0'
                     + bytes([len(segs)]) + segs + packet)
    page[22:26] = struct.pack('<I', crc32_ogg(page))
    return bytes(page)


def seek_reference(ogg, ms, name):
    """libopus from a clean start at the packet 80 ms before the one holding ms: 200 ms from that one."""
    packets = ogg_packets(ogg)
    head, audio = packets[0], packets[2:]
    pre_skip = struct.unpack('<H', head[10:12])[0]
    starts, at = [], 0
    for p in audio:
        starts.append(at)
        at += samples(p)
    target = ms * 48 + pre_skip
    k = max(i for i in range(len(audio)) if i == 0 or starts[i] <= target)
    first = k
    while first > 0 and starts[k] - starts[first] < 3840:
        first -= 1
    fresh = bytearray(head)
    fresh[10:12] = b'\0\0'
    out = ogg_page(0, 0, 2, bytes(fresh)) + ogg_page(1, 0, 0, packets[1])
    granule = 0
    for i, p in enumerate(audio[first:]):
        granule += samples(p)
        out += ogg_page(2 + i, granule, 4 if first + i == len(audio) - 1 else 0, p)
    path = os.path.join(tmp, 'fresh.ogg')
    open(path, 'wb').write(out)
    pcm = decode(path, 2)
    skip = (starts[k] - starts[first]) * 4
    open(os.path.join(here, name), 'wb').write(pcm[skip:skip + 9600 * 4])


seek_reference(hybrid_ogg, 300, 'opus.hybrid.seek.raw')
seek_reference(celt_ogg, 250, 'opus.celt.seek.raw')

surround = os.path.join(here, 'opus.surround.ogg')
ff('-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*220*t)|0.3*sin(2*PI*330*t)|0.3*sin(2*PI*440*t)"
   "|0.2*sin(2*PI*55*t)|0.25*sin(2*PI*660*t)*(1+sin(2*PI*4*t))/2|0.25*sin(2*PI*880*t):s=48000:d=0.3:c=5.1'",
   '-c:a', 'libopus', '-b:a', '160k', '-frame_duration', '10', '-map_metadata', '-1', '-fflags', '+bitexact', surround)
six = array.array('h', decode(surround, 6))
# ffmpeg's 5.1 order (FL FR FC LFE BL BR) to Vorbis's (FL C FR RL RR LFE), then MdOpus.Downmix's shares
h, one = 11585, 16384
shares = [(one, 0), (h, h), (0, one), (h, 0), (0, h), (0, 0)]     # Vorbis order
sum_l = sum(s[0] for s in shares)
sum_r = sum(s[1] for s in shares)
shares = [(s[0] * one // sum_l, s[1] * one // sum_r) for s in shares]
order = [0, 2, 1, 4, 5, 3]          # Vorbis channel i is ffmpeg's channel order[i]
mix = array.array('h')
for f in range(len(six) // 6):
    l = r = 0
    for i in range(6):
        v = six[f * 6 + order[i]] << 8
        l += (v * shares[i][0]) >> 14
        r += (v * shares[i][1]) >> 14
    mix.append(max(-32768, min(32767, (l + 128) >> 8)))
    mix.append(max(-32768, min(32767, (r + 128) >> 8)))
open(os.path.join(here, 'opus.surround.ref.raw'), 'wb').write(mix.tobytes())

for name in ('opus.silk.ogg', 'opus.hybrid.webm', 'opus.celt.mp4', 'opus.surround.ogg'):
    print(name, os.path.getsize(os.path.join(here, name)), 'bytes')
