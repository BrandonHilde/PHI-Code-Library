#!/usr/bin/env python3
"""An MP4 file made fragmented, as DASH and Media Source Extensions players get it: one file a track.

    python3 -I tools/media/fragment_mp4.py IN.mp4 OUT_PREFIX

writes OUT_PREFIX.video.mp4 and OUT_PREFIX.audio.mp4 (for the tracks IN has). Each is an
initialization segment (ftyp, then moov: the track's own boxes with empty sample tables, an mvex
whose trex gives no defaults, the edit list kept) and media segments, each a moof (mfhd; traf: tfhd
with default-base-is-moof, tfdt, trun with every sample's duration, size, flags and composition
offset) and its mdat. Video is cut at each key frame (one segment a GOP), sound every second. It's
what ffmpeg's -movflags frag_keyframe+empty_moov+default_base_moof makes, without ffmpeg, for
medialib's tests of fragmented MP4 (libs/media/tests/media/flower.*.mp4).

It reads IN's sample tables (stsz, stsc, stco/co64, stts, ctts, stss) and copies the bytes of each
sample; nothing is decoded.
"""
import struct
import sys


def boxes(data, start, stop):
    pos = start
    while pos + 8 <= stop:
        size, kind = struct.unpack(">I4s", data[pos:pos + 8])
        head = 8
        if size == 1:
            size = struct.unpack(">Q", data[pos + 8:pos + 16])[0]
            head = 16
        elif size == 0:
            size = stop - pos
        if size < head or pos + size > stop:
            raise ValueError("a box runs past its parent at %d" % pos)
        yield kind.decode("latin-1"), pos, pos + head, pos + size
        pos += size


def find(data, start, stop, kind):
    for k, at, body, end in boxes(data, start, stop):
        if k == kind:
            return at, body, end
    return None


def box(kind, *parts):
    payload = b"".join(parts)
    return struct.pack(">I4s", 8 + len(payload), kind.encode("latin-1")) + payload


def full(kind, version, flags, *parts):
    return box(kind, struct.pack(">I", (version << 24) | flags), *parts)


class Track:
    pass


def read_track(data, tb, te):
    t = Track()
    t.tkhd = None
    t.edts = None
    mdia = None
    for k, at, body, end in boxes(data, tb, te):
        if k == "tkhd":
            t.tkhd = data[at:end]
            v = data[body]
            t.id = struct.unpack(">I", data[body + (12 if v == 0 else 20):body + (16 if v == 0 else 24)])[0]
        elif k == "edts":
            t.edts = data[at:end]
        elif k == "mdia":
            mdia = (body, end)
    if mdia is None:
        return None
    mb, me = mdia
    hdlr = find(data, mb, me, "hdlr")
    t.handler = data[hdlr[1] + 8:hdlr[1] + 12].decode("latin-1")
    mdhd = find(data, mb, me, "mdhd")
    t.mdhd = data[mdhd[0]:mdhd[2]]
    v = data[mdhd[1]]
    t.timescale = struct.unpack(">I", data[mdhd[1] + (12 if v == 0 else 20):mdhd[1] + (16 if v == 0 else 24)])[0]
    t.hdlr = data[hdlr[0]:hdlr[2]]
    minf = find(data, mb, me, "minf")
    nb, ne = minf[1], minf[2]
    t.header = None
    t.dinf = None
    for k, at, body, end in boxes(data, nb, ne):
        if k in ("vmhd", "smhd", "nmhd"):
            t.header = data[at:end]
        elif k == "dinf":
            t.dinf = data[at:end]
        elif k == "stbl":
            stbl = (body, end)
    sb, se = stbl
    tables = {k: (body, end) for k, at, body, end in boxes(data, sb, se)}
    st = find(data, sb, se, "stsd")
    t.stsd = data[st[0]:st[2]]

    def u32(p):
        return struct.unpack(">I", data[p:p + 4])[0]

    # sizes
    b, _ = tables["stsz"]
    fixed, count = u32(b + 4), u32(b + 8)
    sizes = [fixed] * count if fixed else [u32(b + 12 + 4 * i) for i in range(count)]
    # chunk offsets
    if "stco" in tables:
        b, _ = tables["stco"]
        offsets = [u32(b + 8 + 4 * i) for i in range(u32(b + 4))]
    else:
        b, _ = tables["co64"]
        offsets = [struct.unpack(">Q", data[b + 8 + 8 * i:b + 16 + 8 * i])[0] for i in range(u32(b + 4))]
    # samples to chunks
    b, _ = tables["stsc"]
    runs = [(u32(b + 8 + 12 * i), u32(b + 12 + 12 * i)) for i in range(u32(b + 4))]
    where = []
    for c in range(len(offsets)):
        per = 0
        for first, n in runs:
            if c + 1 >= first:
                per = n
        off = offsets[c]
        for _ in range(per):
            if len(where) == count:
                break
            where.append(off)
            off += sizes[len(where) - 1]
    # decode times
    b, _ = tables["stts"]
    durations = []
    for i in range(u32(b + 4)):
        durations += [u32(b + 12 + 8 * i)] * u32(b + 8 + 8 * i)
    # composition offsets
    ctts = [0] * count
    if "ctts" in tables:
        b, _ = tables["ctts"]
        out = []
        for i in range(u32(b + 4)):
            n, o = u32(b + 8 + 8 * i), struct.unpack(">i", data[b + 12 + 8 * i:b + 16 + 8 * i])[0]
            out += [o] * n
        ctts = out[:count]
    # key frames
    if "stss" in tables:
        b, _ = tables["stss"]
        keys = set(u32(b + 8 + 4 * i) - 1 for i in range(u32(b + 4)))
    else:
        keys = set(range(count))
    t.samples = []
    dts = 0
    for i in range(count):
        t.samples.append((dts, durations[i], ctts[i], i in keys, data[where[i]:where[i] + sizes[i]]))
        dts += durations[i]
    return t


def init_segment(t, mvhd):
    empty = (full("stts", 0, 0, struct.pack(">I", 0)) + full("stsc", 0, 0, struct.pack(">I", 0)) +
             full("stsz", 0, 0, struct.pack(">II", 0, 0)) + full("stco", 0, 0, struct.pack(">I", 0)))
    stbl = box("stbl", t.stsd, empty)
    minf = box("minf", t.header or b"", t.dinf or b"", stbl)
    mdia = box("mdia", t.mdhd, t.hdlr, minf)
    trak = box("trak", t.tkhd, t.edts or b"", mdia)
    trex = full("trex", 0, 0, struct.pack(">IIIII", t.id, 1, 0, 0, 0))
    mvex = box("mvex", trex)
    ftyp = box("ftyp", b"iso6", struct.pack(">I", 0), b"iso6dashmp41")
    return ftyp + box("moov", mvhd, trak, mvex)


def media_segment(t, seq, run):
    video = t.handler == "vide"
    flags = 0x1 | 0x100 | 0x200 | 0x400 | (0x800 if video else 0)
    entries = b""
    for dts, dur, cto, key, sample in run:
        sflags = 0x02000000 if key else 0x01010000
        entries += struct.pack(">III", dur, len(sample), sflags)
        if video:
            entries += struct.pack(">i", cto)

    def moof(offset):
        trun = full("trun", 1 if video else 0, flags, struct.pack(">Ii", len(run), offset), entries)
        tfhd = full("tfhd", 0, 0x020000, struct.pack(">I", t.id))
        tfdt = full("tfdt", 1, 0, struct.pack(">Q", run[0][0]))
        return box("moof", full("mfhd", 0, 0, struct.pack(">I", seq)), box("traf", tfhd, tfdt, trun))

    size = len(moof(0))
    return moof(size + 8) + box("mdat", b"".join(s[4] for s in run))


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    data = open(sys.argv[1], "rb").read()
    moov = find(data, 0, len(data), "moov")
    if moov is None:
        sys.exit("no moov")
    mvhd = find(data, moov[1], moov[2], "mvhd")
    mvhd = data[mvhd[0]:mvhd[2]]
    for k, at, body, end in boxes(data, moov[1], moov[2]):
        if k != "trak":
            continue
        t = read_track(data, body, end)
        if t is None or t.handler not in ("vide", "soun"):
            continue
        out = init_segment(t, mvhd)
        runs = []
        for s in t.samples:
            if t.handler == "vide":
                cut = s[3]
            else:
                cut = not runs or s[0] - runs[-1][0][0] >= t.timescale
            if cut or not runs:
                runs.append([])
            runs[-1].append(s)
        for i, run in enumerate(runs):
            out += media_segment(t, i + 1, run)
        name = "%s.%s.mp4" % (sys.argv[2], "video" if t.handler == "vide" else "audio")
        open(name, "wb").write(out)
        print("%s: %d samples in %d segments, %d bytes" % (name, len(t.samples), len(runs), len(out)))


if __name__ == "__main__":
    main()
