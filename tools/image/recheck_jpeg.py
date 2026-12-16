#!/usr/bin/env python3
"""After the rules in jpeg_reference.py change, put their new verdicts in tests/jpeg's cases.bin and
release.bin, leaving the files in them as they are (making those again needs the same versions of the
encoders):

    python3 tools/image/recheck_jpeg.py 'four components'     # the cases refused with this in the reason

Prints what changed.
"""
import os, struct, sys, zlib
import jpeg_reference as jr
from cases import pixel_crc

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'libs', 'image')


def main():
    for name in ('cases', 'release'):
        path = os.path.join(here, 'tests', 'jpeg', name + '.bin')
        d = open(path, 'rb').read()
        text = open(path[:-3] + 'txt').read().split('\n')
        at, out, datas, changed = 4, bytearray(d[:4]), [], 0

        def take(fmt):
            nonlocal at
            v = struct.unpack_from('<' + fmt, d, at)
            at += struct.calcsize('<' + fmt)
            return v
        for _ in range(struct.unpack('<I', d[:4])[0]):
            start = at
            group, kind, n = take('BBB')
            case = d[at:at + n].decode()
            at += n
            most, = take('I')
            if kind == 0:
                n, = take('B')
                data = open(os.path.join(here, d[at:at + n].decode()), 'rb').read()
                at += n
            elif kind == 1:
                n, = take('I')
                data = d[at:at + n]
                at += n
            elif kind == 2:
                source, n = take('II')
                data = datas[source][:n]
            else:
                source, n = take('IH')
                data = bytearray(datas[source])
                for _ in range(n):
                    where, v = take('IB')
                    data[where] = v
                data = bytes(data)
            datas.append(data)
            out += d[start:at]
            verdict = at
            ok, = take('B')
            if ok:
                take('III')
            else:
                n, = take('B')
                reason = d[at:at + n].decode()
                at += n
                if sys.argv[1] in reason:
                    good, result = jr.decode(data, most or jr.MAX_PIXELS)
                    changed += 1
                    if good:
                        w, h, px = result
                        out += struct.pack('<BIII', 1, w, h, pixel_crc(px))
                        said = 'ok, %d by %d' % (w, h)
                    else:
                        out += struct.pack('<BB', 0, len(result.encode())) + result.encode()
                        said = 'refused: ' + result
                    print(name, group, case, said)
                    if group < 2:
                        text = [t.replace('refused: ' + reason, said) if ' %s ' % case in t else t for t in text]
                    continue
            out += d[verdict:at]
        open(path, 'wb').write(out)
        open(path[:-3] + 'txt', 'w', newline='\n').write('\n'.join(text))
        print(name + ':', changed, 'changed')


main()
