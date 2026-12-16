"""Random but valid MPEG audio Layer I and II streams, for what no encoder here makes: Layer I, joint
stereo, dual channel, every bitrate and rate. (tools/media/sound_check.py decodes them with ffmpeg too.)"""
import random

CODES = [0, 17, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0, 17, 18, 3, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16,
         0, 17, 18, 3, 19, 4, 5, 16, 0, 17, 18, 16, 0, 17, 18, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
         0, 17, 18, 3, 19, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
RATES = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000)}          # by the header's version bits
KBPS = {(3, 1): [32 * i for i in range(1, 15)],
        (2, 1): [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
        (3, 2): [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
        (2, 2): [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}


def stream(layer, version, sr, br, mode, frames, seed):
    """frames frames: layer 1 or 2, version 3 (MPEG-1) or 2, the header's rate and bitrate numbers, and
    mode 0 stereo, 1 joint, 2 dual, 3 mono"""
    rnd = random.Random(seed)
    rate, kbps = RATES[version][sr], KBPS[version, layer][br - 1]
    ch = 1 if mode == 3 else 2
    out = bytearray()
    for _ in range(frames):
        pad = rnd.randrange(2)
        size = (12000 * kbps // rate + pad) * 4 if layer == 1 else 144000 * kbps // rate + pad
        ext = rnd.randrange(4)
        bits = [(0x7FF, 11), (version, 2), (4 - layer, 2), (1, 1), (br, 4), (sr, 2), (pad, 1), (0, 1),
                (mode, 2), (ext if mode == 1 else 0, 2), (0, 2), (0, 2)]
        if layer == 1:
            runs, bands = [(32, 4, 76)], 32
        elif version == 2:
            runs, bands = [(4, 4, 60), (7, 3, 44), (19, 2, 44)], 30
        else:
            each = kbps // ch
            if each < 56:
                runs, bands = [(2, 4, 44), (10, 3, 44)], 12 if sr == 2 else 8
            else:
                runs, bands = [(3, 4, 0), (8, 4, 16), (12, 3, 32), (7, 2, 40)], 30 if each >= 96 and sr != 1 else 27
        table = [(w, c) for n, w, c in runs for _ in range(n)][:bands]
        joint = min(bands, (ext + 1) * 4) if mode == 1 else bands
        room = size * 8 - 32 - sum(w * (1 if sb >= joint or ch == 1 else 2) for sb, (w, c) in enumerate(table))
        alloc = {}
        for sb in rnd.sample(range(bands), bands):              # bands given bits while there's room
            for c in range(1 if sb >= joint or ch == 1 else 2):
                shared = ch == 2 and sb >= joint
                pick = rnd.randrange(1 << table[sb][0])
                if layer == 1 and pick == 15:
                    pick = 14
                a = CODES[table[sb][1] + pick]
                per = 12 * a if layer == 1 else (12 * {17: 5, 18: 7, 19: 10}[a] if a >= 17 else 36 * a)
                cost = (per + (6 if layer == 1 else 20) * (2 if shared else 1)) if a else 0
                if cost <= room:
                    room -= cost
                    alloc[sb, c] = (pick, a)
                else:
                    alloc[sb, c] = (0, 0)
        each_ch = [(sb, c) for sb in range(bands) for c in range(ch)]
        of = lambda sb, c: alloc[(sb, 0)] if sb >= joint else alloc[(sb, c)]
        for sb, c in each_ch:
            if (sb, c) in alloc:
                bits.append((alloc[sb, c][0], table[sb][0]))
        info = {}
        if layer == 2:
            for sb, c in each_ch:
                if of(sb, c)[1]:
                    info[sb, c] = rnd.randrange(4)
                    bits.append((info[sb, c], 2))
        for sb, c in each_ch:
            if of(sb, c)[1]:
                for _ in range({0: 3, 1: 2, 2: 1, 3: 2}[info.get((sb, c), 2)]):
                    bits.append((rnd.randrange(14, 50), 6))
        for _ in range(12):
            for sb in range(bands):
                for c in range(1 if sb >= joint or ch == 1 else 2):
                    a = alloc[sb, c][1]
                    if a == 0:
                        continue
                    if a >= 17:
                        levels = (1 << (a - 16)) + 1
                        bits.append((rnd.randrange(levels ** 3), {17: 5, 18: 7, 19: 10}[a]))
                    else:
                        for _ in range(1 if layer == 1 else 3):
                            bits.append((rnd.randrange((1 << a) - 1), a))
        text = ''.join(format(v, '0%db' % n) for v, n in bits)
        text = text.ljust(size * 8, '0')
        assert len(text) == size * 8, (len(text), size * 8)
        out += int(text, 2).to_bytes(size, 'big')
    return bytes(out)
