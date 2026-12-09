#!/usr/bin/env python3
"""MP4 files made to send medialib what the 2026-12-08 audit found (libs/media/test_media_crafted):

    python3 -I tools/media/make_crafted_mp4.py      # writes libs/media/tests/media/crafted/*.mp4

  mp3.mp4        a sound track of MP3 frames (from t-rex-roar.mp3), its sample entry '.mp3':
                 medialib's MP3 decoder was made only for .mp3 files, so it was 0
  mp3esds.mp4    the same as an 'mp4a' whose esds says MP3 (object type 0x6B)
  stsc.mp4       mp3.mp4 with sample-to-chunk and time-to-sample counts of 0xFFFFFFFF
  aacrate0.mp4   an AAC track whose AudioSpecificConfig gives an escaped sample rate of 0
  deep.mp4       mp3.mp4's track inside 5000 'mdia' boxes, each inside the next
"""
import os
import struct

here = os.path.dirname(os.path.abspath(__file__))
lib = os.path.join(here, '..', '..', 'libs', 'media')
out = os.path.join(lib, 'tests', 'media', 'crafted')


def box(kind, body):
    return struct.pack('>I', 8 + len(body)) + kind + body


def full(kind, body, version=0):
    return box(kind, struct.pack('>I', version << 24) + body)


def mp3_frames(count):
    data = open(os.path.join(lib, 'tests', 'media', 't-rex-roar.mp3'), 'rb').read()
    pos = 0
    if data[:3] == b'ID3':
        size = (data[6] << 21) | (data[7] << 14) | (data[8] << 7) | data[9]
        pos = 10 + size
    rates = [44100, 48000, 32000]
    kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    frames = []
    while len(frames) < count and pos + 4 <= len(data):
        h = struct.unpack('>I', data[pos:pos + 4])[0]
        if (h >> 21) & 0x7FF != 0x7FF or (h >> 19) & 3 != 3 or (h >> 17) & 3 != 1:
            pos += 1
            continue
        rate = rates[(h >> 10) & 3]
        length = 144 * kbps[(h >> 12) & 15] * 1000 // rate + ((h >> 9) & 1)
        frames.append(data[pos:pos + length])
        pos += length
    return frames, rate


def movie(entry, frames, rate, stsc_count=1, stts_count=1, nest=0):
    mdat_body = b''.join(frames)
    sizes = b''.join(struct.pack('>I', len(f)) for f in frames)

    def build(mdat_at):
        stbl = box(b'stbl',
                   full(b'stsd', struct.pack('>I', 1) + entry) +
                   full(b'stts', struct.pack('>III', stts_count, len(frames), 1152)) +
                   full(b'stsc', struct.pack('>IIII', stsc_count, 1, len(frames), 1)) +
                   full(b'stsz', struct.pack('>II', 0, len(frames)) + sizes) +
                   full(b'stco', struct.pack('>II', 1, mdat_at)))
        mdia = (full(b'mdhd', struct.pack('>IIIIHH', 0, 0, rate, len(frames) * 1152, 0, 0)) +
                full(b'hdlr', struct.pack('>I', 0) + b'soun' + b'\0' * 13) +
                box(b'minf', stbl))
        inner = box(b'mdia', mdia)
        for _ in range(nest):
            inner = box(b'mdia', inner)
        moov = box(b'moov', box(b'trak', inner))
        return box(b'ftyp', b'isom\0\0\0\0isom') + moov
    head = build(0)
    head = build(len(head) + 8)
    return head + box(b'mdat', mdat_body)


def sound_entry(kind, rate, extra=b''):
    return box(kind, b'\0' * 6 + struct.pack('>H', 1) + b'\0' * 8 + struct.pack('>HHHHI', 2, 16, 0, 0, rate << 16) + extra)


def esds(object_type, config=b''):
    dec_specific = (bytes([5, len(config)]) + config) if config else b''
    dec_config = bytes([4, 13 + len(dec_specific), object_type, 0x15]) + b'\0' * 11 + dec_specific
    es = bytes([3, 3 + len(dec_config)]) + struct.pack('>HB', 1, 0) + dec_config
    return full(b'esds', es)


def main():
    os.makedirs(out, exist_ok=True)
    frames, rate = mp3_frames(40)
    files = {
        'mp3.mp4': movie(sound_entry(b'.mp3', rate), frames, rate),
        'mp3esds.mp4': movie(sound_entry(b'mp4a', rate, esds(0x6B)), frames, rate),
        'stsc.mp4': movie(sound_entry(b'.mp3', rate), frames, rate, stsc_count=0xFFFFFFFF, stts_count=0xFFFFFFFF),
        # object 2 (AAC LC), rate index 15 and a 24-bit rate of 0, two channels: 5 + 4 + 24 + 4 bits
        'aacrate0.mp4': movie(sound_entry(b'mp4a', 44100, esds(0x40, (int('00010' + '1111' + '0' * 24 + '0010' + '000', 2)).to_bytes(5, 'big'))), frames, 44100),
        'deep.mp4': movie(sound_entry(b'.mp3', rate), frames, rate, nest=5000),
    }
    for name, data in files.items():
        open(os.path.join(out, name), 'wb').write(data)
        print('%-14s %7d bytes' % (name, len(data)))


main()
