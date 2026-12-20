#!/usr/bin/env python3
"""Check medialib's VP9 against libvpx's own test vectors: every picture's MD5 against the MD5s libvpx
publishes with each (the WebM project's test data, the list in libvpx's test/test_vectors.cc).

    python3 tools/media/vp9_vectors.py [--most MB] [--threads N] [NAME ...]

The vectors (all of them, or those whose names contain a NAME) and their .md5 files are downloaded into
build/vp9vectors/ (not kept: the repository keeps to code and documents), passed over if bigger than
--most megabytes (2 unless it says). tools/media/mdvideo.phi is built there for this computer, against
this repository's medialib (with vp9vec.phi's loops and, with --threads, a pool of N threads more), and
writes each vector's pictures; each picture's MD5 (of its Y, U and V rows, two bytes a sample above 8
bits, as libvpx's test does) must be libvpx's. Profiles 1 and 3 (4:4:4, 4:2:2, 4:4:0), which medialib
refuses, are counted as refused. Nothing is decoded by libvpx here: its MD5s are what it published.
"""
import hashlib, os, re, subprocess, sys, urllib.request

repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
work = os.path.join(repo, 'build', 'vp9vectors')
VECTORS = 'https://storage.googleapis.com/downloads.webmproject.org/test_data/libvpx/'
LIST = 'https://raw.githubusercontent.com/webmproject/libvpx/63fe6131d810bf743e67ce4a727b38a4d0867c90/test/test_vectors.cc'

PROGRAM = '''use medialib;
use memory.mem;
use medialib.vp9vec;
use user.threads;

phi.Vp9Vectors:Program
{
	str args: '';
	args is (OS.Arguments);
	str path: '';
	str dest: '';
	int i: 0;
	while args:i is not 0 and args:i is not ' '
		path++ args:i as chr;
		i++;
	;;
	while args:i is ' '
		i++;
	;;
	while args:i is not 0 and args:i is not ' '
		dest++ args:i as chr;
		i++;
	;;
	while args:i is ' '
		i++;
	;;
	int threads: 0;
	while args:i >= '0' and args:i <= '9'
		threads is threads * 10 + (args:i - '0');
		i++;
	;;
	call MediaLib.Start;
	call MdVp9Vec.Use;
	int size: (OS.FileSize: path) as int;
	ptr<u8> bytes: new u8[size + 1];
	int got: (OS.ReadFile: path bytes size);
	ptr<MdMedia> m: (MdMedia.Open: bytes got as u32);
	if m is 0
		log 'refused: ' MdMedia.error '\\n';
		exit 0;
	;;
	ptr<MdVideo> v: (MdVideo.Open: m);
	if v is 0
		log 'refused: ' MdMedia.error '\\n';
		exit 0;
	;;
	if threads > 0 and v.vp9 is not 0
		v.vp9.run_jobs is addr RunJobs;
		while int t: 0; t < threads; t++;
			int th: (Threads.Start: addr PoolThread t StackSize.HUGE);
		;;
	;;
	ptr<u8> all: new u8[64000000];
	int at_: 0;
	while u32 k: 0; k <= m.vcount; k++;
		if k < m.vcount
			ptr<MdPacket> p: m.vpackets + k * sizeof MdPacket;
			if (v.Decode: p) < 0
				log 'error: packet ' k ': ' v.error '\\n';
			;;
		;;
		else
			call v.Flush;
		;;
		while (v.Peek)
			bln took: (v.Take);
			int bps: 1;
			if v.bit_depth > 8
				bps is 2;
			;;
			log 'picture ' v.w 'x' v.h ' ' bps '\\n';
			int cw: (v.w + 1) >> 1;
			int ch: (v.h + 1) >> 1;
			if at_ + (v.w * v.h + 2 * cw * ch) * bps > 64000000
				int wrote: (OS.AppendFile: dest all at_);
				at_ is 0;
			;;
			while int y: 0; y < v.h; y++;
				call Mem.Copy: all + at_ v.out_y + y * v.ys (v.w * bps) as u32;
				at_++ v.w * bps;
			;;
			while int y: 0; y < ch; y++;
				call Mem.Copy: all + at_ v.out_u + y * v.uvs (cw * bps) as u32;
				at_++ cw * bps;
			;;
			while int y: 0; y < ch; y++;
				call Mem.Copy: all + at_ v.out_v + y * v.uvs (cw * bps) as u32;
				at_++ cw * bps;
			;;
		;;
	;;
	int wrote2: (OS.AppendFile: dest all at_);
	exit 0;

	lock jobs_lock;
	ptr<u8> job_ctx: 0;
	int job_total: 0;
	int job_next: 0;
	int job_done: 0;

	[RunJobs: ptr<u8> ctx: 0; int n: 0;]
		locked jobs_lock
			job_ctx is ctx;
			job_next is 0;
			job_done is 0;
			job_total is n;
		;;
		while true
			int i: -1;
			locked jobs_lock
				if job_next < job_total
					i is job_next;
					job_next++;
				;;
			;;
			if i < 0
				break;
			;;
			call MdVp9Dec.Job: ctx i;
			locked jobs_lock
				job_done++;
			;;
		;;
		while true
			bln all_done: false;
			locked jobs_lock
				all_done is job_done >= job_total;
			;;
			if all_done
				break;
			;;
			call OS.Yield;
		;;
	[end]

	[PoolThread: int id: 0;]
		while true
			int i: -1;
			ptr<u8> ctx: 0;
			locked jobs_lock
				if job_next < job_total
					i is job_next;
					job_next++;
					ctx is job_ctx;
				;;
			;;
			if i < 0
				call OS.Yield;
				continue;
			;;
			call MdVp9Dec.Job: ctx i;
			locked jobs_lock
				job_done++;
			;;
		;;
	[end]
}
'''


def build():
    d = os.path.join(work, 'prog')
    os.makedirs(d, exist_ok=True)
    for name, src in (('medialib', 'libs/media/medialib'), ('medialib.phi', 'libs/media/medialib.phi')):
        link = os.path.join(d, name)
        if not os.path.islink(link):
            os.symlink(os.path.join(repo, src), link)
    with open(os.path.join(d, 'vp9vectors.phi'), 'w', newline='\n') as f:
        f.write(PROGRAM)
    target = 'macos' if sys.platform == 'darwin' else 'linux64'
    phi = os.environ.get('PHI_EXE', 'phi')
    r = subprocess.run([phi, 'build', 'vp9vectors.phi', '--target', target, '-o', 'out'], cwd=d, capture_output=True, text=True)
    if r.returncode or 'error:' in r.stdout + r.stderr:
        sys.exit(r.stdout + r.stderr)
    return os.path.join(d, 'out', 'vp9vectors')


def fetch(name):
    path = os.path.join(work, name)
    if not os.path.exists(path):
        data = urllib.request.urlopen(VECTORS + name).read()
        with open(path, 'wb') as f:
            f.write(data)
    return path


def main():
    args = sys.argv[1:]
    most = 2.0
    threads = 0
    if '--most' in args:
        i = args.index('--most')
        most = float(args[i + 1])
        del args[i:i + 2]
    if '--threads' in args:
        i = args.index('--threads')
        threads = int(args[i + 1])
        del args[i:i + 2]
    os.makedirs(work, exist_ok=True)
    names = re.findall(r'"(vp9[0-3]-[^"]+\.(?:webm|ivf|mkv))"', urllib.request.urlopen(LIST).read().decode())
    names = [n for n in dict.fromkeys(names) if not args or any(a in n for a in args)]
    prog = build()
    good = refused = bad = skipped = 0
    for name in names:
        size = int(urllib.request.urlopen(urllib.request.Request(VECTORS + name, method='HEAD')).headers['Content-Length'])
        if size > most * 1e6:
            skipped += 1
            continue
        path = fetch(name)
        sums = [x for x in urllib.request.urlopen(VECTORS + name + '.md5').read().decode().split() if re.fullmatch(r'[0-9a-f]{32}', x)]
        out = os.path.join(work, 'pictures.yuv')
        if os.path.exists(out):
            os.remove(out)
        r = subprocess.run([prog, path, out, str(threads)], capture_output=True, text=True, timeout=600)
        if 'refused' in r.stdout or "aren't decoded" in r.stdout:
            refused += 1
            print('%s: refused (%s)' % (name, r.stdout.strip().split('\n')[0].split(': ')[-1]))
            continue
        pics = re.findall(r'^picture (\d+)x(\d+) (\d)$', r.stdout, re.M)
        mine = []
        if os.path.exists(out):
            with open(out, 'rb') as f:
                for w, h, bps in pics:
                    w, h, bps = int(w), int(h), int(bps)
                    n = (w * h + 2 * ((w + 1) // 2) * ((h + 1) // 2)) * bps
                    mine.append(hashlib.md5(f.read(n)).hexdigest())
        errors = [l for l in r.stdout.split('\n') if l.startswith('error')]
        if mine == sums and r.returncode == 0:
            good += 1
            print('%s: %d pictures, every one libvpx\'s' % (name, len(mine)))
        else:
            bad += 1
            first = next((i for i, (a, b) in enumerate(zip(mine, sums)) if a != b), min(len(mine), len(sums)))
            print('%s: WRONG: %d of %d pictures (first wrong %d) %s %s' % (name, sum(a == b for a, b in zip(mine, sums)), len(sums), first,
                                                                          ' '.join(errors[:2]), r.stderr.strip()[-200:]))
    print('%d right, %d wrong, %d refused, %d passed over (bigger than %g MB)' % (good, bad, refused, skipped, most))
    sys.exit(bad)


if __name__ == '__main__':
    main()
