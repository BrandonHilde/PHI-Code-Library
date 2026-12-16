#!/usr/bin/env python3
"""Damage media files at random and play them with medialib, looking for crashes and hangs:

    python3 tools/media/fuzz.py ROUNDS FILE ...

Builds tools/media/mdfuzz.phi against this repo's medialib (on the checking heap of PHI's samples when
it's there), and runs ROUNDS on each file, some at once. A file that stops it is named with the
round, which gives the same damage again (mdfuzz FILE 1 ROUND). Its exit code is how many did.
"""
import concurrent.futures, os, subprocess, sys, tempfile

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
d = os.path.join(repo, 'build', 'fuzz')
os.makedirs(d, exist_ok=True)
for name, src in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi'), ('mdfuzz.phi', 'tools/media/mdfuzz.phi')):
    if not os.path.islink(os.path.join(d, name)):
        os.symlink(os.path.join(repo, src), os.path.join(d, name))
phi = os.path.realpath(subprocess.run(['which', 'phi'], capture_output=True, text=True).stdout.strip())
heap = os.path.join(os.path.dirname(phi), 'samples', 'own_heap', 'memory')
if os.path.isdir(heap) and not os.path.islink(os.path.join(d, 'memory')):
    os.symlink(heap, os.path.join(d, 'memory'))
r = subprocess.run(['phi', 'build', 'mdfuzz.phi', '--target', 'linux64', '-o', 'out'], cwd=d, env=dict(os.environ, NASMENV='-O1'),
                   capture_output=True, text=True)
if r.returncode or 'error:' in r.stdout:
    sys.exit(r.stdout + r.stderr)
rounds = int(sys.argv[1])


def one(path):
    link = os.path.join(d, 'f%x' % (hash(path) & 0xFFFFFFFFFFFF)) + os.path.splitext(path)[1]
    if not os.path.lexists(link):
        os.symlink(os.path.realpath(path), link)
    try:
        r = subprocess.run([os.path.join(d, 'out', 'mdfuzz'), link, str(rounds), '0'], capture_output=True, timeout=120 + rounds * 2)
        out, code = r.stdout + r.stderr, r.returncode
    except subprocess.TimeoutExpired as e:
        out, code = (e.stdout or b''), 'HUNG'
    os.remove(link)
    lines = out.decode(errors='replace').replace('\r', '\n').strip().split('\n')
    if code == 0 and lines[-1].startswith('done'):
        return True, '%-40s %s' % (os.path.basename(path), lines[-1])
    return False, '%-40s STOPPED (%s): %s' % (os.path.basename(path), code, ' | '.join(lines[-4:])[-300:])


bad = 0
with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as pool:
    for ok, line in pool.map(one, sorted(set(sys.argv[2:]))):
        bad += not ok
        print(line, flush=True)
sys.exit(min(bad, 100))
