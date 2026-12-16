#!/usr/bin/env python3
"""Check medialib's AVIF pictures (MdAvif) against libavif's tools:

    python3 tools/media/avif_check.py [--keep]
    python3 tools/media/avif_check.py --files FILE ...
    python3 tools/media/avif_check.py --cases         (make libs/media/avifcases.phi, for test_avif)

It makes pictures of every bit depth, chroma and range with avifenc (by libaom, and others it has), with alpha, grids,
turned and mirrored; decodes each with tools/media/mdavif.phi; and compares the decoded planes, which must be
avifdec's exactly (AV1's decoding is), and the pixels, which must be near avifdec's: how colours at half size are
brought up is each decoder's own. Then each is damaged at random. Its exit code is how many were
wrong. Needs libavif's avifenc and avifdec, numpy and Pillow.
"""
import zlib, os, random, re, shutil, subprocess, sys, tempfile
import numpy as np
from PIL import Image

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
keep = '--keep' in sys.argv
tmp = os.path.join(repo, 'build', 'avif') if keep else tempfile.mkdtemp()
os.makedirs(tmp, exist_ok=True)


def run(*a):
    return subprocess.run([str(x) for x in a], capture_output=True, text=True)


def build():
    d = os.path.join(tmp, 'prog')
    os.makedirs(d, exist_ok=True)
    for name, src in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'), ('mdavif.phi', 'tools/media/mdavif.phi')):
        if not os.path.islink(os.path.join(d, name)):
            os.symlink(os.path.join(repo, src), os.path.join(d, name))
    r = subprocess.run(['phi', 'build', 'mdavif.phi', '--target', 'linux64', '-o', 'out'], cwd=d, env=dict(os.environ, NASMENV='-O1'),
                       capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(d, 'out', 'mdavif')


def y4m(path):
    """a .y4m's planes, as one array of samples, and its colour format"""
    d = open(path, 'rb').read()
    end = d.index(b'\n')
    head = d[:end].decode()
    start = d.index(b'FRAME', end)
    data = d[d.index(b'\n', start) + 1:]
    c = re.search(r' C(\S+)', head).group(1)
    deep = re.search(r'p1[02]|mono1[02]', c) is not None
    return np.frombuffer(data, '<u2' if deep else np.uint8).astype(np.int32), c


def pixels(prog, path):
    out = path + '.px'
    r = run(prog, path, out)
    if r.returncode:
        return None, (r.stdout + r.stderr).strip()[-200:]
    w, h = map(int, r.stdout.split()[:2])
    a = np.fromfile(out, '<u4').reshape(h, w)
    os.remove(out)
    return np.stack([(a >> 16) & 255, (a >> 8) & 255, a & 255, a >> 24], -1).astype(np.int32), r.stdout.strip()


def check(prog, path, name, turn=None, near=40):
    got, said = pixels(prog, path)
    ref = path + '.png'
    r = run('avifdec', '-d', '8', '--ignore-icc', '-u', 'best', path, ref)
    if r.returncode:
        print('%-22s avifdec refuses it; medialib: %s' % (name, said))
        return True
    if got is None:
        print('%-22s %s   <-- WRONG' % (name, said))
        return False
    want = np.array(Image.open(ref).convert('RGBA')).astype(np.int32)
    os.remove(ref)
    if name == '400.8.limited':
        # (avifdec's 8-bit gray comes out as it's kept, 16 to 235, where its 10-bit is made 0 to 255: the
        # planes, which are checked, made so here)
        want[..., :3] = np.clip(np.rint((want[..., :3] - 16) * 255 / 219), 0, 255)
    text, ok = '', True
    if not turn and not name.startswith('file'):
        # the planes themselves
        run(prog, '--planes', path, path + '.pl')
        mine = np.fromfile(path + '.pl', '<u2').astype(np.int32)
        os.remove(path + '.pl')
        if run('avifdec', path, path + '.y4m').returncode == 0:
            planes, c = y4m(path + '.y4m')
            os.remove(path + '.y4m')
            planes = planes[:len(mine)]
            ok = len(planes) == len(mine) and np.array_equal(planes, mine)
            text += 'planes %s (%s), ' % ('exact' if ok else 'WRONG', c)
    if got.shape != want.shape:
        print('%-22s is %s, not %s   <-- WRONG' % (name, got.shape, want.shape))
        return False
    vis = want[..., 3] > 0
    d = np.abs(got[..., :3] - want[..., :3])[vis]
    a = int(np.abs(got[..., 3] - want[..., 3]).max())
    psnr = 99.0 if d.size == 0 or d.max() == 0 else 10 * np.log10(65025 / (d.astype(float) ** 2).mean())
    ok = ok and psnr >= near and a <= 1
    print('%-22s %spixels %.1f dB, by at most %d%s; %s%s' % (name, text, psnr, d.max() if d.size else 0, ', alpha by %d' % a if a else '', said,
                                                             '' if ok else '   <-- WRONG'), flush=True)
    return ok


def scene(w, h, alpha=False):
    y, x = np.mgrid[0:h, 0:w]
    a = np.stack([x * 255 // w, y * 255 // h, (x + y) * 2 % 256, np.full((h, w), 255)], -1).astype(np.uint8)
    rng = np.random.default_rng(3)
    a[h // 8:h // 4, w // 8:w // 2, :3] = rng.integers(0, 256, 3)
    a[h // 2:h // 2 + 12, :w // 2, :3] = rng.integers(0, 256, (12, w // 2, 3))
    r = (x - w * 0.7) ** 2 + (y - h * 0.6) ** 2
    a[r < (h // 5) ** 2, :3] = (250, 30, 60)
    if alpha:
        a[..., 3] = np.clip((x - 20) * 4, 0, 255)
    return a


def small_cases(prog):
    """small ones as PHI, each with the CRC-32 of the pixels it's to be: those checked against avifdec"""
    png = os.path.join(tmp, 'small.png')
    Image.fromarray(scene(53, 38, True)).save(png)
    flat = os.path.join(tmp, 'flat.png')
    Image.fromarray(scene(53, 38)[..., :3]).save(flat)
    big = os.path.join(tmp, 'two.png')
    Image.fromarray(scene(128, 64)[..., :3]).save(big)
    made = [('420', flat, ['-y', '420', '-q', 50], None), ('444', flat, ['-y', '444', '-q', 50], None), ('422.10', flat, ['-y', '422', '-d', 10, '-q', 40], None),
            ('444.12', flat, ['-y', '444', '-d', 12, '-q', 40], None), ('gray', flat, ['-y', '400', '-q', 50], None),
            ('limited', flat, ['-y', '420', '-r', 'limited', '-q', 50], None), ('alpha', png, ['-y', '420', '-q', 40], None),
            ('lossless', flat, ['-l', '-s', 8], None), ('screen', flat, ['-a', 'tune-content=screen', '-y', '444', '-q', 40], None),
            ('turned', flat, ['-y', '420', '-q', 30, '--irot', 1, '--imir', 1], True), ('grid', big, ['--grid', '2x1', '-y', '420', '-q', 20], None)]
    names, at, data, crcs, sizes = [], [0], b'', [], []
    for name, src, args, turn in made:
        path = os.path.join(tmp, 'case.avif')
        r = run('avifenc', *args, src, path)
        if r.returncode or not check(prog, path, name, turn, 35):
            sys.exit(name + ' is wrong: ' + r.stderr)
        got, _ = pixels(prog, path)
        v = got.astype(np.uint32)
        crcs.append(zlib.crc32(((v[..., 3] << 24) | (v[..., 0] << 16) | (v[..., 1] << 8) | v[..., 2]).astype('<u4').tobytes()))
        sizes += [got.shape[1], got.shape[0]]
        data += open(path, 'rb').read()
        at.append(len(data))
        names.append(name)

    def rows(v, per):
        return '\n'.join('\t\t' + ' '.join(map(str, v[i:i + per])) for i in range(0, len(v), per))
    out = ['# Small AVIFs for test_avif, and the CRC-32 of the pixels each holds: made by tools/media/avif_check.py',
           '# --cases (avifenc), and checked there against avifdec. Don\'t change them by hand.', '', 'phi.MdAvifCases:Library', '{',
           '\tstr names:\n' + rows(["'%s'" % n for n in names], 12) + ';', '\tu32 starts:\n' + rows(at, 16) + ';',
           '\tint sizes:\n' + rows(sizes, 24) + ';', '\tu32 crcs:\n' + rows(crcs, 11) + ';', '\tu8 data:\n' + rows(list(data), 40) + ';', '}', '']
    open(os.path.join(repo, 'libs', 'media', 'avifcases.phi'), 'w', newline='\n').write('\n'.join(out))
    print(len(names), 'cases,', len(data), 'bytes')


def main():
    prog = build()
    if '--cases' in sys.argv:
        return small_cases(prog)
    if '--files' in sys.argv:
        for f in sys.argv[sys.argv.index('--files') + 1:]:
            link = os.path.join(tmp, 'file.avif')
            if os.path.lexists(link):
                os.remove(link)
            os.symlink(os.path.realpath(f), link)
            check(prog, link, 'file ' + os.path.basename(f)[:30], near=30)
        return
    plain, clear = os.path.join(tmp, 'plain.png'), os.path.join(tmp, 'clear.png')
    Image.fromarray(scene(197, 131)[..., :3]).save(plain)
    Image.fromarray(scene(197, 131, True)).save(clear)
    cases = []
    for depth in (8, 10, 12):
        for yuv in ('420', '422', '444', '400'):
            for full in (True, False):
                cases.append(('%s.%d.%s' % (yuv, depth, 'full' if full else 'limited'), plain,
                              ['-d', depth, '-y', yuv, '-r', 'full' if full else 'limited', '-q', 70, '-s', 6], None))
    for q, s in ((20, 8), (45, 4), (95, 6), (99, 2)):
        cases.append(('q%d.444' % q, plain, ['-y', '444', '-q', q, '-s', s], None))
        cases.append(('q%d.420' % q, plain, ['-y', '420', '-q', q, '-s', s], None))
    cases += [('lossless', plain, ['-l'], None), ('alpha', clear, ['-y', '444', '-q', 80], None), ('alpha420.10', clear, ['-y', '420', '-d', 10], None),
              ('cicp709', plain, ['--cicp', '1/13/1', '-y', '444'], None), ('cicp2020', plain, ['--cicp', '9/14/9', '-d', 10], None),
              ('ycgco', plain, ['--cicp', '1/13/8', '-y', '444'], None), ('grain', plain, ['-a', 'film-grain-test=3', '-q', 60], None),
              ('tune.screen', plain, ['-a', 'tune-content=screen', '-y', '444', '-q', 60], None),
              ('grid', os.path.join(tmp, 'big.png'), ['--grid', '3x2', '-y', '420', '-s', 9], None),
              ('grid444', os.path.join(tmp, 'big.png'), ['--grid', '2x2', '-y', '444', '-s', 9], None),
              ('tiles', os.path.join(tmp, 'big.png'), ['--tilerowslog2', 2, '--tilecolslog2', 2, '-s', 9], None)]
    Image.fromarray(scene(768, 512)[..., :3]).save(os.path.join(tmp, 'big.png'))
    for k in range(4):
        for m in (None, 0, 1):
            if k or m is not None:
                cases.append(('turn%d%s' % (k, '' if m is None else '.mirror%d' % m), plain,
                              (['--irot', k] if k else []) + ([] if m is None else ['--imir', m]) + ['-y', '444'], True))
    bad, files = 0, []
    for name, src, args, turn in cases:
        path = os.path.join(tmp, name + '.avif')
        r = run('avifenc', *args, src, path)
        if r.returncode:
            print('%-22s avifenc can\'t: %s' % (name, (r.stderr or r.stdout).strip().split('\n')[-1][:100]))
            continue
        files.append(path)
        bad += not check(prog, path, name, turn)
    rng, shown = random.Random(4), 0
    for path in files:
        data = open(path, 'rb').read()
        for k in range(12):
            d = bytearray(data)
            if k % 4 == 3:
                d = d[:rng.randrange(len(d))]
            else:
                for _ in range(1 + k % 3):
                    d[rng.randrange(len(d) if k % 2 else min(len(d), 400))] = rng.choice((0, 1, 127, 128, 255, rng.randrange(256)))
            p = os.path.join(tmp, 'damaged.avif')
            open(p, 'wb').write(d)
            r = run(prog, p, p + '.px')
            shown += r.returncode == 0
            if r.returncode not in (0, 1) or (r.returncode == 1 and not r.stdout.startswith('refused: ') or r.stdout.strip() == 'refused:'):
                bad += 1
                shutil.copy(p, os.path.join(tempfile.gettempdir(), 'damaged.%s.%d.avif' % (os.path.basename(path), k)))
                print('%s damaged: (%d) %s   <-- WRONG' % (os.path.basename(path), r.returncode, (r.stdout + r.stderr)[-200:]))
    print('%d damaged: %d shown, the rest refused' % (12 * len(files), shown))
    print('%d wrong' % bad)
    if not keep:
        shutil.rmtree(tmp)
    sys.exit(min(bad, 100))


main()
