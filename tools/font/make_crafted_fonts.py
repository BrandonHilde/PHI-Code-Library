#!/usr/bin/env python3
"""Fonts made to send fontlib what the 2026-12-08 audit found (libs/font/test_font_crafted):

    python3 -I tools/font/make_crafted_fonts.py     # writes libs/font/tests/crafted/*

  composite.ttf   glyph 1 is 1000 components of glyph 2, which is 1000 of glyph 3, which is 1000
                  of glyph 0 (empty): 10^9 glyphs to load, with no cycle, and no points to count
  shorthead.woff2 a cmap of 4052 bytes and a head table of 0, so the font made from it is exactly
                  4096 bytes, its buffer one more: the head's checksum went 8 bytes past it
                  (the Brotli stream is one uncompressed meta-block, written here)
"""
import os
import struct

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', '..', 'libs', 'font', 'tests', 'crafted')


def sfnt(tables):
    tags = sorted(tables)
    n = len(tags)
    head = struct.pack('>IHHHH', 0x00010000, n, 16, 0, 0)
    offset = 12 + 16 * n
    directory = b''
    body = b''
    for tag in tags:
        data = tables[tag]
        directory += tag + struct.pack('>III', 0, offset + len(body), len(data))
        body += data + b'\0' * (-len(data) % 4)
    return head + directory + body


def composite_font():
    k = 1000

    def composite(child):
        parts = b''
        for i in range(k):
            flags = 0x02 | (0x20 if i < k - 1 else 0)     # ARGS_ARE_XY_VALUES, MORE_COMPONENTS
            parts += struct.pack('>HHbb', flags, child, 0, 0)
        return struct.pack('>hhhhh', -1, 0, 0, 100, 100) + parts
    glyphs = [b'', composite(2), composite(3), composite(0)]
    glyf = b''
    loca = []
    for g in glyphs:
        loca.append(len(glyf))
        glyf += g + b'\0' * (-len(g) % 4)
    loca.append(len(glyf))
    head = struct.pack('>IIIIHHQQhhhhHHhhh', 0x00010000, 0x00010000, 0, 0x5F0F3CF5, 0, 1000, 0, 0, 0, 0, 100, 100, 0, 8, 2, 1, 0)
    maxp = struct.pack('>IH', 0x00005000, len(glyphs))
    hhea = struct.pack('>IhhhHhhhhhhhhhhhH', 0x00010000, 800, -200, 0, 600, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, len(glyphs))
    hmtx = struct.pack('>' + 'Hh' * len(glyphs), *([600, 0] * len(glyphs)))
    return sfnt({b'head': head, b'maxp': maxp, b'hhea': hhea, b'hmtx': hmtx,
                 b'loca': struct.pack('>%dI' % len(loca), *loca), b'glyf': glyf})


def short_head_woff2():
    cmap_len = 4052
    stream_data = b'\0' * cmap_len
    # Brotli: WBITS 16 (a 0 bit); a meta-block, not the last, 4 nibbles of MLEN-1, uncompressed;
    # to the byte; its bytes; then the last, empty one (ISLAST, ISLASTEMPTY)
    bits = ((cmap_len - 1) << 4) | (1 << 20)
    brotli = bits.to_bytes(3, 'little') + stream_data + bytes([3])

    def base128(v):
        out = [v & 0x7F]
        v >>= 7
        while v:
            out.append(0x80 | (v & 0x7F))
            v >>= 7
        return bytes(reversed(out))
    directory = bytes([0]) + base128(cmap_len) + bytes([1]) + base128(0)     # cmap, then head (null transforms)
    total_sfnt = 12 + 16 * 2 + cmap_len
    header_len = 48
    length = header_len + len(directory) + len(brotli)
    length += -length % 4
    header = b'wOF2' + struct.pack('>IIHHIIHHIIIII', 0x00010000, length, 2, 0, total_sfnt, len(brotli), 1, 0, 0, 0, 0, 0, 0)
    data = header + directory + brotli
    return data + b'\0' * (length - len(data))


os.makedirs(out, exist_ok=True)
for name, data in (('composite.ttf', composite_font()), ('shorthead.woff2', short_head_woff2())):
    open(os.path.join(out, name), 'wb').write(data)
    print('%-16s %6d bytes' % (name, len(data)))
