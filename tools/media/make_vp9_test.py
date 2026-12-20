#!/usr/bin/env python3
"""Make medialib's VP9 test streams and their references (libs/media/tests/media/vp9/):

    python3 tools/media/make_vp9_test.py [NAME ...]            (only those, or all)

Each stream is made by libvpx's encoder (ffmpeg's libvpx-vp9, or vpxenc) from flower.mp4 or ffmpeg's
test patterns, or is one of libvpx's own test vectors (downloaded from the WebM project's test data,
and checked against the MD5s libvpx publishes with it). Its reference is outside evidence, never
medialib's own answer: ffmpeg's VP9 decoder's pictures, which libvpx's decoder (ffmpeg's
-c:v libvpx-vp9) must give too, or the stream isn't kept. NAME.vp9.crcs has a line a picture shown:
"frame N crc Y/UV", the CRC-32 of its Y rows and of its U rows then V rows (two bytes a sample above 8
bits, as av1_reference.py has them), which is what tools/media/vp9check.phi and test_vp9.phi compare.

Needs ffmpeg with libvpx (ffmpeg 8.1 in Lima here: `limactl shell default -- python3 ...`). Another
libvpx than 1.16's may make other streams: their references are made with them, so they still check.
"""
import hashlib, os, re, subprocess, sys, tempfile, urllib.request, zlib

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
media = os.path.join(repo, 'libs', 'media', 'tests', 'media')
here = os.path.join(media, 'vp9')
os.makedirs(here, exist_ok=True)
FLOWER = ['-i', os.path.join(media, 'flower.mp4')]
VECTORS = 'https://storage.googleapis.com/downloads.webmproject.org/test_data/libvpx/'


def ff(*args):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y'] + [str(a) for a in args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])


def flower(start, frames, size, *args):
    return ['-ss', str(start)] + FLOWER + ['-frames:v', str(frames), '-vf', 'scale=' + size, '-an'] + list(args)


VPX = ['-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '4']
# (name, how it's made, what it has)
STREAMS = [
    ('intra', flower(1, 4, '192:112', *VPX, '-g', '1', '-crf', '30', '-b:v', '0'),
     'key frames only: every intra mode, transform size and type'),
    ('inter', flower(1, 16, '320:180', *VPX, '-g', '30', '-crf', '36', '-b:v', '0', '-auto-alt-ref', '1', '-lag-in-frames', '16'),
     'inter frames: a hidden alternate reference in each superframe, golden and last, compound prediction'),
    ('odd', flower(2, 10, '343:197', *VPX, '-g', '30', '-crf', '40', '-b:v', '0'),
     'a size of no 8 (343x197): blocks over the edges'),
    ('lossless', flower(1, 4, '160:96', *VPX, '-g', '30', '-lossless', '1'),
     'lossless: the Walsh-Hadamard transform'),
    ('tiles', flower(3, 6, '640:368', *VPX, '-g', '30', '-crf', '44', '-b:v', '0', '-tile-columns', '2', '-tile-rows', '1'),
     'two tile columns and two tile rows'),
    ('seg', flower(1, 10, '256:144', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k',
                   '-aq-mode', '3', '-g', '60'),
     'segmentation (cyclic refresh: segment maps updated each frame, quantizer by segment)'),
    ('varaq', flower(4, 8, '256:144', *VPX, '-g', '30', '-crf', '38', '-b:v', '0', '-aq-mode', '1'),
     'segmentation (variance adaptive quantization)'),
    ('errres', flower(1, 8, '208:120', *VPX, '-g', '30', '-crf', '40', '-b:v', '0', '-error-resilient', '1'),
     'error resilient: no backward adaptation, contexts reset each frame'),
    ('parallel', flower(2, 8, '224:128', *VPX, '-g', '30', '-crf', '40', '-b:v', '0', '-frame-parallel', '1', '-sharpness', '5'),
     'frame parallel mode (no backward adaptation), loop filter sharpness 5'),
    ('hbd', flower(1, 8, '192:112', *VPX, '-g', '30', '-crf', '34', '-b:v', '0', '-pix_fmt', 'yuv420p10le', '-profile:v', '2'),
     'profile 2: 10 bits'),
    ('in_mp4', flower(1, 12, '256:144', *VPX, '-g', '30', '-crf', '38', '-b:v', '0', '-auto-alt-ref', '1', '-lag-in-frames', '8'),
     'the same kind in MP4 (vp09), then fragmented as a Media Source gets it (in_mp4.video.mp4), and its packets in IVF and AVI'),
    ('hbd12', flower(3, 6, '176:100', *VPX, '-g', '30', '-crf', '30', '-b:v', '0', '-pix_fmt', 'yuv420p12le', '-profile:v', '2',
                     '-auto-alt-ref', '1', '-lag-in-frames', '8'),
     'profile 2: 12 bits, an odd size (176x100 is 22 by 12.5 8x8s), hidden frames'),
]
# libvpx's own test vectors (BSD, as libvpx), each checked against libvpx's MD5s
DOWNLOADS = [
    ('resize_a', 'vp90-2-21-resize_inter_320x180_5_1-2.webm', 'reference scaling: 320x180 to 160x90 and back, inter frames'),
    ('resize_b', 'vp90-2-21-resize_inter_320x180_7_3-4.webm', 'reference scaling: 320x180 to 240x135'),
    ('intra_only', 'vp90-2-16-intra-only.webm', 'intra-only frames, refreshing some references'),
    ('show_existing', 'vp90-2-10-show-existing-frame.webm', 'frames shown again (show_existing_frame)'),
    ('lf_deltas', 'vp90-2-09-lf_deltas.webm', 'the loop filter\'s reference and mode deltas changed from frame to frame'),
    ('bilinear', 'vp90-2-06-bilinear.webm', 'the bilinear interpolation filter'),
    ('deltaq', 'vp90-2-03-deltaq.webm', 'the DC and chroma quantizer deltas'),
    ('segkey', 'vp90-2-15-segkey.webm', 'segmentation on key frames'),
    ('skip', 'vp90-2-19-skip.webm', 'segments whose blocks are skipped'),
    ('resize_tiles', 'vp90-2-14-resize-fp-tiles-1-2.webm', 'a change of size (and of tile columns) on an inter frame, frame parallel'),
    ('tile_4x4', 'vp90-2-08-tile-4x4.webm', 'four tile rows and four tile columns'),
    ('size_8x8', 'vp90-2-02-size-08x08.webm', 'an 8x8 picture'),
    ('size_10x66', 'vp90-2-02-size-10x66.webm', 'a 10x66 picture'),
    ('size_130x132', 'vp90-2-02-size-130x132.webm', 'a 130x132 picture'),
    ('vec10', 'vp92-2-20-10bit-yuv420.webm', 'libvpx\'s 10-bit test vector'),
    ('vec12', 'vp92-2-20-12bit-yuv420.webm', 'libvpx\'s 12-bit test vector'),
]


def pictures(path, *before):
    """ffmpeg's decoding: (w, h, deep, Y bytes, U bytes, V bytes) a picture shown"""
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', path],
                       capture_output=True, text=True)
    deep = '10' in r.stdout or '12' in r.stdout
    fmt = ('yuv420p12le' if '12' in r.stdout else 'yuv420p10le') if deep else 'yuv420p'
    raw = tempfile.mktemp(suffix='.yuv')
    r = subprocess.run(['ffmpeg', '-v', 'info', '-nostdin', '-y', *before, '-i', path, '-map', '0:v:0', '-fps_mode', 'passthrough',
                        '-noautoscale', '-vf', 'showinfo', '-pix_fmt', fmt, '-f', 'rawvideo', raw], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])
    bps = 2 if deep else 1
    out = []
    with open(raw, 'rb') as f:
        for w, h in re.findall(r'Parsed_showinfo.*? n: *\d+ .*? s:(\d+)x(\d+)', r.stderr):
            w, h = int(w), int(h)
            cw, ch = (w + 1) // 2, (h + 1) // 2
            out.append((w, h, deep, f.read(w * h * bps), f.read(cw * ch * bps), f.read(cw * ch * bps)))
    os.remove(raw)
    return out


def write_crcs(name, pics):
    with open(os.path.join(here, name + '.vp9.crcs'), 'w', newline='\n') as f:
        for i, (w, h, deep, y, u, v) in enumerate(pics):
            f.write('frame %d crc %d/%d\n' % (i, zlib.crc32(y), zlib.crc32(u + v)))


def check(name, path):
    """ffmpeg's VP9 decoder and libvpx's must agree on every picture"""
    ours = pictures(path)
    theirs = pictures(path, '-c:v', 'libvpx-vp9')
    if len(ours) != len(theirs) or any(a[3:] != b[3:] for a, b in zip(ours, theirs)):
        raise RuntimeError('%s: ffmpeg\'s decoder and libvpx\'s disagree' % name)
    return ours


def made(name, args):
    mp4 = name.endswith('mp4')
    path = os.path.join(here, name + ('.mp4' if mp4 else '.webm'))
    ff(*args, '-f', 'mp4' if mp4 else 'webm', path)
    pics = check(name, path)
    write_crcs(name, pics)
    if mp4:
        # (and fragmented, NAME.video.mp4, and its packets in IVF and AVI: the same pictures)
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fragment_mp4.py'), path,
                        os.path.join(here, name)], check=True, stdout=subprocess.DEVNULL)
        for kind in ('ivf', 'avi'):
            other = os.path.join(here, name + '.' + kind)
            ff('-i', path, '-c', 'copy', '-f', kind, other)
            if [p[3:] for p in pictures(other)] != [p[3:] for p in pics]:
                raise RuntimeError('%s: its %s has other pictures' % (name, kind))
    sizes = sorted(set('%dx%d' % (p[0], p[1]) for p in pics))
    print('%s: %d bytes, %d pictures, %s' % (os.path.basename(path), os.path.getsize(path), len(pics), ' '.join(sizes)))


def downloaded(name, vector):
    path = os.path.join(here, name + '.webm')
    data = urllib.request.urlopen(VECTORS + vector).read()
    md5s = urllib.request.urlopen(VECTORS + vector + '.md5').read().decode().split()
    with open(path, 'wb') as f:
        f.write(data)
    pics = check(name, path)
    # (libvpx's MD5s: of each picture's planes, 8-bit)
    sums = [x for x in md5s if re.fullmatch(r'[0-9a-f]{32}', x)]
    mine = [hashlib.md5(y + u + v).hexdigest() for w, h, deep, y, u, v in pics]
    if sums != mine:
        raise RuntimeError('%s: the pictures aren\'t libvpx\'s (%d of %d MD5s)' % (name, sum(a == b for a, b in zip(sums, mine)), len(sums)))
    write_crcs(name, pics)
    sizes = sorted(set('%dx%d' % (p[0], p[1]) for p in pics))
    print('%s.webm (%s): %d bytes, %d pictures, every one libvpx\'s MD5, %s' % (name, vector, len(data), len(pics), ' '.join(sizes)))


def main():
    want = sys.argv[1:]
    for name, args, what in STREAMS:
        if not want or name in want:
            made(name, args)
    for name, vector, what in DOWNLOADS:
        if not want or name in want:
            downloaded(name, vector)


if __name__ == '__main__':
    main()
