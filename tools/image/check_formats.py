#!/usr/bin/env python3
"""Check imagelib's CMYK JPEG, PNM, QOI, TGA, ICO, animated PNG and animated WebP against other decoders:

    python3 tools/image/check_formats.py [--keep]
    python3 tools/image/check_formats.py --cases        (make libs/image/formatcases.phi, for test_formats)

It builds tools/image/imgdump.phi against this repo's imagelib, makes files of every kind each format
has, and compares every pixel of every frame with Pillow's (ffmpeg's for QOI), or where this file made the
pixels, with those. (Pillow 11 mixes an APNG's half see-through frame with what's under it wrongly: ffmpeg
says what those should be.) Then it damages each file at random, which must end in a picture or a reason. Its
exit code is how many were wrong. Needs Pillow, numpy and ffmpeg; nothing's kept (--keep: in
build/image).
"""
import io, os, random, shutil, struct, subprocess, sys, tempfile, zlib
import numpy as np
from PIL import Image, ImageDraw

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
keep = '--keep' in sys.argv
tmp = os.path.join(repo, 'build', 'image') if keep else tempfile.mkdtemp()
os.makedirs(tmp, exist_ok=True)


def build():
    d = os.path.join(tmp, 'prog')
    os.makedirs(d, exist_ok=True)
    for lib, name in (('core', 'corelib'), ('image', 'imagelib')):
        for n in (name, name + '.phi'):
            if not os.path.islink(os.path.join(d, n)):
                os.symlink(os.path.join(repo, 'libs', lib, n), os.path.join(d, n))
    if not os.path.islink(os.path.join(d, 'imgdump.phi')):
        os.symlink(os.path.join(repo, 'tools', 'image', 'imgdump.phi'), os.path.join(d, 'imgdump.phi'))
    r = subprocess.run(['phi', 'build', 'imgdump.phi', '--target', 'linux64', '-o', 'out'], cwd=d,
                       env=dict(os.environ, NASMENV='-O1'), capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(d, 'out', 'imgdump')


def ours(prog, path):
    """(frames as RGBA arrays, their delays, loops, what it said)"""
    r = subprocess.run([prog, path], capture_output=True, text=True, timeout=60)
    frames, delays, loops = [], [], None
    for line in r.stdout.split('\n'):
        w = line.split()
        if line.startswith('frame '):
            raw = '%s.%d.raw' % (path, len(frames))
            a = np.fromfile(raw, '<u4').reshape(int(w[2]), int(w[1]))
            os.remove(raw)
            frames.append(np.stack([(a >> 16) & 255, (a >> 8) & 255, a & 255, a >> 24], -1).astype(np.int32))
            delays.append(int(w[3]))
        elif ' loops ' in line:
            loops = int(w[-1])
    if r.returncode:
        raise RuntimeError('stopped (%d): %s' % (r.returncode, (r.stdout + r.stderr)[-300:]))
    return frames, delays, loops, r.stdout


def seen(a):
    """pixels as they're seen: what's under full transparency is nobody's business"""
    a = a.copy()
    a[a[..., 3] == 0] = 0
    return a


SMALL = '--cases' in sys.argv


def scene(w=13 if SMALL else 61, h=9 if SMALL else 43, alpha=True, seed=1):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w]
    a = np.stack([x * 255 // w, y * 255 // h, (x * y) % 256, np.clip((x + y) * 4, 0, 255)], -1).astype(np.uint8)
    a[h // 3:h // 2, w // 4:w // 2] = rng.integers(0, 256, 4)
    n = a[-8:, :20, :3].shape
    a[-8:, :20, :3] = rng.integers(0, 256, n)
    if not alpha:
        a[..., 3] = 255
    return a


def still():
    """(name, bytes, the pixels, how far off they may be)"""
    s, flat = scene(), scene(alpha=False)
    rgb, gray = flat[..., :3], flat[..., 0]
    h, w = gray.shape

    def full(a):
        a = np.asarray(a)
        if a.ndim == 2:
            a = np.stack([a] * 3, -1)
        if a.shape[2] == 3:
            a = np.dstack([a, np.full(a.shape[:2], 255)])
        return a.astype(np.int32)
    g = np.stack([gray] * 3, -1)
    bits = (gray > 100).astype(np.uint8)
    bw = np.stack([255 * (1 - bits)] * 3, -1)
    out = []
    # ---- PNM
    text = lambda a: ' '.join(map(str, a.ravel())).encode()
    out += [('p1.pbm', b'P1\n# a note\n%d %d\n' % (w, h) + text(bits), full(bw), 0),
            ('p1run.pbm', b'P1 %d %d\n' % (w, h) + ''.join(map(str, bits.ravel())).encode(), full(bw), 0),
            ('p2.pgm', b'P2 %d %d 255\n' % (w, h) + text(gray), full(g), 0),
            ('p3.ppm', b'P3 %d\n%d # note\n255\n' % (w, h) + text(rgb), full(rgb), 0),
            ('p4.pbm', b'P4\n%d %d\n' % (w, h) + np.packbits(bits, axis=1).tobytes(), full(bw), 0),
            ('p5.pgm', b'P5\n%d %d\n255\n' % (w, h) + gray.tobytes(), full(g), 0),
            ('p6.ppm', b'P6\n%d %d\n255\n' % (w, h) + rgb.tobytes(), full(rgb), 0)]
    small = (rgb.astype(int) * 31 + 127) // 255
    out.append(('p6max31.ppm', b'P6 %d %d 31\n' % (w, h) + small.astype(np.uint8).tobytes(), full((small * 255 + 15) // 31), 0))
    big = rgb.astype(int) * 257
    out.append(('p6wide.ppm', b'P6 %d %d 65535\n' % (w, h) + big.astype('>u2').tobytes(), full(rgb), 0))
    pam = lambda d, t: b'P7\nWIDTH %d\nHEIGHT %d\nDEPTH %d\nMAXVAL 255\nTUPLTYPE %s\nENDHDR\n' % (w, h, d, t)
    out.append(('rgba.pam', pam(4, b'RGB_ALPHA') + s.tobytes(), full(s), 0))
    ga = np.stack([s[..., 0], s[..., 3]], -1)
    out.append(('ga.pam', pam(2, b'GRAYSCALE_ALPHA') + ga.tobytes(), np.dstack([g, s[..., 3]]).astype(np.int32), 0))

    # ---- QOI, by ffmpeg
    for name, a, fmt in (('rgba.qoi', s, 'rgba'), ('rgb.qoi', rgb, 'rgb24')):
        r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', '%dx%d' % (w, h), '-i', '-', '-c:v', 'qoi',
                            '-f', 'image2pipe', '-'], input=np.ascontiguousarray(a).tobytes(), capture_output=True)
        out.append((name, r.stdout, full(a), 0))

    # ---- TGA: Pillow's, and the kinds it doesn't write
    for name, im, kw in (('rgb.tga', Image.fromarray(rgb), {}), ('rgbrle.tga', Image.fromarray(rgb), {'compression': 'tga_rle'}),
                         ('rgba.tga', Image.fromarray(s), {}), ('rgbarle.tga', Image.fromarray(s), {'compression': 'tga_rle'}),
                         ('top.tga', Image.fromarray(rgb), {'orientation': 1}), ('gray.tga', Image.fromarray(gray), {}),
                         ('grayrle.tga', Image.fromarray(gray), {'compression': 'tga_rle'}), ('ga.tga', Image.fromarray(s).convert('LA'), {}),
                         ('pal.tga', Image.fromarray(rgb).quantize(200), {}), ('palrle.tga', Image.fromarray(rgb).quantize(90), {'compression': 'tga_rle'})):
        f = io.BytesIO()
        im.save(f, 'TGA', **kw)
        out.append((name, f.getvalue(), full(np.array(im.convert('RGBA'))), 0))
    five = (rgb.astype(int) * 31 + 127) // 255
    words = ((five[..., 0] << 10) | (five[..., 1] << 5) | five[..., 2]).astype('<u2')
    head = lambda t, b, fl, cm=0, n=0, cb=0: struct.pack('<BBBHHBHHHHBB', 0, cm, t, 0, n, cb, 0, 0, w, h, b, fl)
    out.append(('five.tga', head(2, 16, 0x20) + words.tobytes(), full((five * 255 + 15) // 31), 0))
    noalpha = np.dstack([rgb[..., ::-1], np.zeros((h, w), np.uint8)])
    out.append(('noalpha.tga', head(2, 32, 0x28) + noalpha.tobytes(), full(rgb), 0))
    out.append(('mirror.tga', head(2, 24, 0x30) + rgb[:, ::-1, ::-1].tobytes(), full(rgb), 0))

    # ---- JPEG of four inks: CMYK and YCCK, each way of keeping it. Pillow says what they look like
    inks = np.dstack([rgb, np.clip(gray.astype(int) // 2 + 20, 0, 255).astype(np.uint8)])
    kinds = [('cmyk.jpg', {}), ('cmykprog.jpg', {'progressive': True}), ('cmyk420.jpg', {'subsampling': 2}), ('cmykbest.jpg', {'quality': 100})]
    for name, kw in kinds:
        f = io.BytesIO()
        Image.fromarray(inks, 'CMYK').save(f, 'JPEG', **kw)
        d = f.getvalue()
        out.append((name, d, full(np.array(Image.open(io.BytesIO(d)).convert('RGB'))), 0))
        # the same with no Adobe marker: the inks the right way up
        i = d.index(b'\xff\xee')
        e = d[:i] + d[i + 2 + struct.unpack('>H', d[i + 2:i + 4])[0]:]
        out.append(('plain' + name, e, full(np.array(Image.open(io.BytesIO(e)).convert('RGB'))), 0))
        # and said to be YCCK
        e = bytearray(d)
        e[i + 15] = 2
        out.append(('ycck' + name, bytes(e), full(np.array(Image.open(io.BytesIO(bytes(e))).convert('RGB'))), 0))

    # ---- ICO: Pillow's (PNG inside, or BMP), several sizes, and depths made here
    big = 16 if SMALL else 64
    im = Image.fromarray(scene(big, big))
    for name, kw in (('png.ico', {}), ('bmp.ico', {'bitmap_format': 'bmp'}), ('sizes.ico', {'sizes': [(16, 16), (big, big), (big // 2, big // 2)]})):
        f = io.BytesIO()
        im.save(f, 'ICO', **dict({'sizes': [(big, big)]}, **kw))
        out.append((name, f.getvalue(), full(np.array(im)), 0))
    mask = (np.indices((32, 32)).sum(0) % 5 == 0)
    pix = scene(32, 32, False)[..., :3]
    for b in (1, 4, 8, 24):
        if b == 24:
            table, rows, want = b'', pix[::-1, :, ::-1], pix
            body = rows.tobytes()
        else:
            q = Image.fromarray(pix).quantize(1 << b)
            p = np.array(q.getpalette() + [0] * 768)[:768].reshape(-1, 3)[:1 << b]
            idx = np.array(q)
            want = p[idx]
            table = b''.join(bytes([c[2], c[1], c[0], 0]) for c in p.tolist())
            v = idx[::-1].astype(np.uint8)
            if b == 1:
                body = np.packbits(v, axis=1).tobytes()
            elif b == 4:
                body = ((v[:, ::2] << 4) | v[:, 1::2]).tobytes()
            else:
                body = v.tobytes()
        dib = struct.pack('<IiiHHIIiiII', 40, 32, 64, 1, b, 0, 0, 0, 0, 0, 0) + table + body + np.packbits(mask[::-1], axis=1).tobytes()
        for kind, ext in ((1, 'ico'), (2, 'cur')):
            ico = struct.pack('<HHH', 0, kind, 1) + struct.pack('<BBBBHHII', 32, 32, 0, 0, 1, b, len(dib), 22) + dib
            out.append(('%dbit.%s' % (b, ext), ico, np.dstack([want, np.where(mask, 0, 255)]).astype(np.int32), 0))
    return out


def moving():
    """(name, bytes, frames, delays, loops)"""
    out = []
    rng = random.Random(5)

    def pictures(n, alpha):
        for k in range(n):
            im = Image.new('RGBA', (80, 60), (0, 0, 0, 0) if alpha else (30, 60, 90, 255))
            d = ImageDraw.Draw(im)
            d.ellipse([k * 6, 10, k * 6 + 30, 40], (255, 40 * k % 256, 0, 130 if alpha else 255))
            d.rectangle([40, 5 * k, 60, 5 * k + 9], (0, 200, 255 - 20 * k, 255))
            yield im.resize((16, 12), Image.NEAREST) if SMALL else im
    for fmt, ext in (('PNG', 'png'), ('WEBP', 'webp')):
        for dispose in ((0, 1, 2) if fmt == 'PNG' else (0,)):
            for blend in ((0, 1) if fmt == 'PNG' else (0,)):
                for alpha in (False, True):
                    ims = list(pictures(7, alpha))
                    f = io.BytesIO()
                    kw = dict(save_all=True, append_images=ims[1:], duration=[40 + 30 * i for i in range(7)], loop=rng.choice((0, 1, 3)))
                    kw.update(dict(disposal=dispose, blend=blend) if fmt == 'PNG' else dict(lossless=alpha, quality=80, minimize_size=True))
                    ims[0].save(f, fmt, **kw)
                    out.append(('%s%d%d%s.%s' % (ext, dispose, blend, 'a' if alpha else '', ext), f.getvalue()))
    f = io.BytesIO()
    ims = list(pictures(4, False))
    Image.fromarray(scene(*ims[0].size)).save(f, 'PNG', save_all=True, append_images=ims, default_image=True, duration=100)
    out.append(('default.png', f.getvalue()))
    f = io.BytesIO()
    ims[0].quantize(16).save(f, 'PNG', save_all=True, append_images=[i.quantize(16) for i in ims[1:]], duration=70)
    out.append(('palette.png', f.getvalue()))
    return out


def pillow(data):
    im = Image.open(io.BytesIO(data))
    frames, delays = [], []
    first = 1 if getattr(im, 'default_image', False) else 0
    for k in range(first, im.n_frames):
        im.seek(k)
        im.load()
        frames.append(np.array(im.convert('RGBA')).astype(np.int32))
        delays.append(im.info.get('duration', 0))
    times = im.info.get('loop', 1)
    return frames, delays, -1 if times == 1 else 0 if times == 0 else times - 1


def ffmpeg(data, size):
    r = subprocess.run(['ffmpeg', '-v', 'quiet', '-f', 'apng', '-i', '-', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
                       input=data, capture_output=True)
    return list(np.frombuffer(r.stdout, np.uint8).reshape(-1, size[1], size[0], 4).astype(np.int32))


def reference(name, data):
    want, delays, loops = pillow(data)
    if name.startswith('png') and name[4:6] == '1a':
        want = ffmpeg(data, want[0].shape[1::-1])
    return want, delays, loops


def cases():
    """small ones as PHI, with what imagelib should make of each: those it and the reference agree on"""
    prog, names, at, data, crcs, frames = build(), [], [0], b'', [], []
    for item in still() + moving():
        name, d = item[:2]
        path = os.path.join(tmp, name)
        open(path, 'wb').write(d)
        got, delays, _, _ = ours(prog, path)
        want = [item[2]] if len(item) > 2 else reference(name, d)[0]
        if len(got) != len(want) or max(int(np.abs(seen(a) - seen(b)).max()) for a, b in zip(got, want)) > 2:
            sys.exit(name + ' is wrong')
        crc = 0
        for f, t in zip(got, delays):
            v = seen(f).astype(np.uint32)
            crc = zlib.crc32(((v[..., 3] << 24) | (v[..., 0] << 16) | (v[..., 1] << 8) | v[..., 2]).astype('<u4').tobytes(), crc)
            crc = zlib.crc32(struct.pack('<I', t), crc)
        names.append(name)
        data += d
        at.append(len(data))
        crcs.append(crc)
        frames.append(len(got))

    def rows(v, per):
        return '\n'.join('\t\t' + ' '.join(map(str, v[i:i + per])) for i in range(0, len(v), per))
    out = ['# Small files of each kind test_formats reads, and the CRC-32 of the pixels they hold: made by',
           '# tools/image/check_formats.py --cases, from the reference decoders. Don\'t change them by hand.', '', 'phi.ImgFormatCases:Library', '{',
           '\tstr names:\n' + rows(["'%s'" % n for n in names], 8) + ';', '\tu32 starts:\n' + rows(at, 16) + ';',
           '\tint frames:\n' + rows(frames, 30) + ';', '\tu32 crcs:\n' + rows(crcs, 10) + ';', '\tu8 data:\n' + rows(list(data), 40) + ';', '}', '']
    open(os.path.join(repo, 'libs', 'image', 'formatcases.phi'), 'w', newline='\n').write('\n'.join(out))
    print(len(names), 'cases,', len(data), 'bytes')


def main():
    if SMALL:
        return cases()
    prog, bad, files = build(), 0, []

    def say(name, ok, text):
        nonlocal bad
        bad += not ok
        print('%-18s %s%s' % (name, text, '' if ok else '   <-- WRONG'), flush=True)
    for name, data, want, near in still():
        path = os.path.join(tmp, name)
        open(path, 'wb').write(data)
        files.append(path)
        got, _, _, said = ours(prog, path)
        if not got:
            say(name, False, said.strip())
            continue
        if got[0].shape != want.shape:
            say(name, False, 'is %s, not %s' % (got[0].shape, want.shape))
            continue
        off = int(np.abs(seen(got[0]) - seen(want)).max())
        say(name, off <= near and len(got) == 1, 'exact' if off == 0 else 'off by up to %d' % off)
    for name, data in moving():
        path = os.path.join(tmp, name)
        open(path, 'wb').write(data)
        files.append(path)
        got, delays, loops, said = ours(prog, path)
        want, wd, wl = reference(name, data)
        off = [int(np.abs(seen(a) - seen(b)).max()) if a.shape == b.shape else 999 for a, b in zip(got, want)]
        ok = len(got) == len(want) and max(off or [999]) <= 2 and [int(x) for x in wd] == delays and wl == loops
        say(name, ok, '%d frames of %d, off by at most %s%s%s' % (len(got), len(want), max(off or [-1]), '' if [int(x) for x in wd] == delays else
            ', delays %s not %s' % (delays, wd), '' if wl == loops else ', loops %s not %s' % (loops, wl)))
    rng, rounds, read = random.Random(3), 0, 0
    for path in files:
        data = open(path, 'rb').read()
        for k in range(25):
            d = bytearray(data)
            if k % 5 == 4:
                d = d[:rng.randrange(len(d))]
            else:
                for _ in range(1 + k % 4):
                    d[rng.randrange(len(d) if k % 2 else min(len(d), 80))] = rng.choice((0, 1, 127, 128, 255, rng.randrange(256)))
            p = os.path.join(tmp, 'damaged.bin')
            open(p, 'wb').write(d)
            rounds += 1
            try:
                got, _, _, said = ours(prog, p)
                read += bool(got)
                if not got and 'refused: ' not in said:
                    raise RuntimeError('said nothing: ' + said)
            except Exception as e:
                shutil.copy(p, os.path.join(tempfile.gettempdir(), 'imgdamaged.%d.bin' % rounds))
                say(os.path.basename(path), False, 'damaged: %s' % str(e)[:200])
    print('%d damaged files: %d still showed something, the rest refused' % (rounds, read))
    print('%d wrong' % bad)
    if not keep:
        shutil.rmtree(tmp)
    sys.exit(min(bad, 100))


main()
