# imagelib

Image files in, pixels out. Whatever the file, the pixels are 32-bit `0xAARRGGBB` with straight (not
premultiplied) alpha, a row at a time from the top. It reads BMP, PNG, JPEG (baseline and progressive), GIF
(animations too), WebP (lossless and lossy, with alpha, animations too), animated PNG, PNM (PBM, PGM,
PPM and PAM), QOI, TGA, ICO (and CUR) and TIFF, scales images as Pillow does
([plan.md](../../plan.md#phase-3-image-library)), and writes PNG files. It uses [corelib](../core), so a program using it
has `corelib.philib` beside `imagelib.philib`.

```phi
use imagelib;

call ImageLib.Start;
ptr<ImgImage> image: (Img.Decode: bytes length);        # finds the format from the bytes
if image is 0
	log 'bad image: ' Img.error '\n';
	return;
;;
call Draw.Blit: 10 10 image.w image.h image.pixels image.w;   # when it's opaque
call Img.Free: image;
```

## API

These names are the API. Everything else the library declares (`ImgBmp`, `ImgBmpTables`, `ImgPng`,
`ImgPngTables`, `ImgJpeg`, `ImgJpegTables`, `ImgGif`, `ImgScaler`, `ImgAnimation`'s `gif`, and `Img`'s
`New`, `Limit`, `Done`, `DonePng`, `DoneJpeg`, `OpenGif`, `DoneGif`, `Failed`, `Turned`, `Orient`, `Flip`,
`Turn`, `ExifOrientation`, `Tiff16`, `Tiff32`, `ScaleWith`, `Copy`,
`DecodeSimple`, `ReadSimple`, `OpenFrames` and `DoneFrames`, the methods ending in `For` and `Mine` and `Ours`, and the
structs `ImgSimple` and `ImgFrames`) is how it works, and may change.

| Name | What it is |
|---|---|
| `ImageLib.Start` | Call once, before anything else. It starts corelib too. `ImageLib.VERSION` is 1 |
| `ImgImage` | A struct: `w`, `h` (`int`), and `pixels`, a `ptr<u32>` to `w * h` of them |
| `Img.Decode: data length` → | A `ptr<ImgImage>` from a file in any format imagelib reads, or 0 with the reason in `Img.error` |
| `Img.DecodeBmp: data length` → | The same, for a BMP file |
| `Img.DecodePng: data length` → | The same, for a PNG file |
| `Img.DecodeJpeg: data length` → | The same, for a JPEG file |
| `Img.DecodeGif: data length` → | The same, for a GIF file: its first frame |
| `ImgAnimation` | A struct: `w`, `h` (`int`, the frames' size), `loops` (`int`: how many more times to show it after the first; 0 forever; -1 when the file doesn't say, so once), `frame` (a `ptr<ImgImage>`, the frame now, which the animation owns and draws each frame over), `delay` (`u32`, how long the file says to show the frame, in ms) and `index` (`u32`, which frame it is, from 0) |
| `Img.OpenAnimation: data length` → | A `ptr<ImgAnimation>` with its first frame drawn, or 0 with the reason in `Img.error`. Any format opens: a still image is an animation of one frame. `data` must stay as it is until `CloseAnimation` |
| `Img.OpenGifAnimation: data length` → | The same, as a GIF whatever its first bytes say |
| `Img.Animated: data length` → | Whether a file moves, from its bytes, without decoding it: `Img.GIF` for a GIF with more than one image, `Img.PNG` for an animated PNG (an `acTL`), `Img.WEBP` for an animated WebP, `Img.AVIF` or `Img.HEIC` for an image sequence (see AVIF and HEIC); `Img.UNKNOWN` for a still picture. A program that shows still pictures with `Img.Decode` can keep `OpenAnimation`'s frames (and the file's bytes, which it reads from) for the ones that move |
| `Img.NextFrame: animation` → | Draws the next frame into `animation.frame`: true, or false when there are no more (`Img.error` says why if damage ends it, and is `''` at its end) |
| `Img.CloseAnimation: animation` | Gives back an animation's memory, its frame too (0 does nothing) |
| `Img.Format: data length` → | Which format the bytes are in, from their first few: `Img.BMP`, `Img.PNG`, `Img.JPEG`, `Img.GIF`, `Img.WEBP`, `Img.PNM`, `Img.QOI`, `Img.TGA`, `Img.ICO`, `Img.TIFF`, `Img.AVIF`, `Img.HEIC`, `Img.SVG` (these if the program gives what reads them: `Img.avif`, `Img.svg`), or `Img.UNKNOWN` |
| `Img.Scale: image new_w new_h how` → | A new image, `image` scaled to `new_w` by `new_h`, as Pillow's `Image.resize` scales it; `how` is `Img.BILINEAR` (the default) or `Img.NEAREST`. The old image is left as it was. 0 with the reason in `Img.error` if it can't be (the new size counts against `max_pixels`) |
| `Img.EncodePng: image level size_out` → | The image as a PNG file: its bytes on the heap (the caller frees them), their count in `size_out`; 0 with the reason in `Img.error` if it can't be. `level` is corelib's deflate's, 0 to 9 (6 if it's neither). [Writing PNG](#writing-png) says which kind of PNG it makes |
| `Img.Free: image` | Gives back an image's memory (0 does nothing) |
| `Img.BlendRow: dest src count` | Draws `count` pixels of `src` over `dest`, which is taken as opaque: each color becomes `(src * alpha + dest * (255 - alpha)) / 255`, rounded, and `dest`'s top byte stays as it was |
| `Img.max_pixels` | The most pixels an image may have. 0, as it starts, means `Img.DEFAULT_MAX_PIXELS` (16,777,216: 4096 by 4096, 64 MB of pixels) |
| `Img.orientation` | The last image's EXIF orientation, 1 to 8 (1 when it has none, and for BMP) |
| `Img.ignore_orientation` | False, as it starts: images are turned to their orientation. True leaves the pixels as stored |
| `ImgReader` | For a program that reads pictures on more than one thread: a struct each thread has its own of, with the methods `Decode`, `DecodeBmp`, `DecodePng`, `DecodeJpeg`, `DecodeGif`, `DecodeWebp`, `DecodeTiff`, `DecodeAvif`, `DecodeSvg`, `OpenAnimation`, `OpenGifAnimation`, `NextFrame`, `Scale` and `EncodePng`, which are `Img`'s, but leave why one failed in the reader's `error` and the image's orientation in its `orientation`, not in `Img.error` and `Img.orientation`, which every thread shares (since 1.2.1). `ImgReader reader;` then `(reader.Decode: bytes length)`. PHI warns about a thread that calls `Img`'s own, which write those |

**A bad file** gives 0 and a reason, never a crash or a hang. **Sizes are checked first:** a file that
says it's bigger than `max_pixels` is refused before any memory is taken for it, so a small file can't
claim gigabytes, and one whose pixels would run past its end is refused before they're read. A PNG's
image data is inflated with its exact size as the limit, so it can't inflate to more.

**EXIF orientation** (a JPEG's APP1 `Exif` segment before its first scan, or a PNG's `eXIf` chunk) is
applied by default, as browsers do, so a photo taken with the camera turned comes out upright. It's read
as Chrome reads it: the first block whose TIFF header is `II*\0` or `MM\0*`, and tag 0x0112 in its first
IFD, of type SHORT and count 1, from 1 to 8; anything else is 1. It's applied as Pillow's
`ImageOps.exif_transpose` applies it: 2 mirrored, 3 turned a half, 4 flipped, 5 transposed, 6 turned a
quarter clockwise, 7 transversed, 8 turned a quarter counter-clockwise; 5 to 8 swap the width and height.
Flips are done where the pixels are; a turn takes a second copy of them for a moment. The tests check every
orientation, in both byte orders, against ImageMagick's `-auto-orient` and Pillow's `exif_transpose`.

**One thread at a time:** `Img.error`, `Img.max_pixels` and the orientation settings are shared.

## BMP

Every header size BMP has (12 and 16-byte OS/2, 40, 52, 56, 64, 108 and 124), palettes of 1, 2, 4 and
8 bits, 16, 24 and 32-bit pixels with bit fields of any shape (alpha too, and `BI_ALPHABITFIELDS`), RLE8
and RLE4, and images stored either way up.

Where readers differ, it does what BMP Suite calls correct, which is what the browsers do:

- **Pixels RLE skips over** (with a delta, or an early end of line or of the image) are transparent.
- **A channel of n bits** becomes 8 by scaling, `round(v * 255 / (2^n - 1))`, so a 5-bit channel's top
  value is 255, not 248.
- **Alpha only comes from an alpha mask**, in a header of 56 bytes or more, or `BI_ALPHABITFIELDS`. The
  unused bits of 16 and 32-bit pixels without one are ignored, so those images are opaque.
- **An index past the end of the palette** is opaque black.
- **Lenient where it's harmless:** the file size and image size fields are ignored, as is the planes
  field; the last row may be missing its padding; a palette may be shorter or longer than its bit depth
  (only the first 2^bits count).

**Not done:** 64-bit pixels, Huffman 1D, RLE24, embedded JPEG and PNG (they're refused, saying so), and
color profiles (ignored). **Refused as invalid:** RLE stored top-down, bit fields on 8 or 24-bit pixels,
RLE with the wrong bit depth, masks that aren't one run of bits or are wider than the pixel, and pixels
that start inside the headers.

## PNG

Every color type and bit depth PNG has (gray at 1, 2, 4, 8 and 16 bits, RGB at 8 and 16, palettes of 1,
2, 4 and 8 bits, gray with alpha and RGBA at 8 and 16), interlaced (Adam7) or not, all five filters, and
tRNS transparency of each kind. Gamma, color profiles, `sBIT` and the rest are ignored, so the pixels are
the samples the file holds, as Pillow and ImageMagick also give them.

Where the standard leaves a choice, it does what libpng does, which is what the browsers do:

- **A sample of n bits** becomes 8 by scaling, `round(v * 255 / (2^n - 1))`, as for BMP. So 16-bit samples
  are rounded, not cut to their top byte (which can be 1 lower).
- **tRNS** makes a gray or RGB color transparent when it matches all 16 bits of the sample, before any
  scaling, and the pixel keeps its color.
- **Ancillary chunks that are wrong are ignored:** one with a bad CRC, a tRNS of the wrong length, a second
  one, one after the image data, or one in a palette image before the palette (or longer than it), and a
  PLTE in a gray image. Unknown ancillary chunks are skipped, so APNG's frames after the first are too.
- **Lenient where libpng gives up:** a palette index past the end of the palette is opaque black, as BMP's
  is.

**It shows what it can,** as Pillow and the browsers do:

- **The image is done at the end of the IDATs,** so nothing after them is read: no IEND is needed, and a
  chunk after them that's wrong in any way (a bad CRC, an unknown critical chunk, a late PLTE) is no matter.
- **Image data past what the image needs is ignored.**
- **Image data that ends too soon** (the file cut short, inside an IDAT or before the next, or a zlib stream
  that stops early or has no Adler-32) gives the rows that came whole, and the rest of the image is
  transparent: as a browser shows such a file, and as Pillow gives it with `LOAD_TRUNCATED_IMAGES`. For an
  interlaced image, that's the passes that came whole and the rows of the next.

The image data is inflated with corelib's `ZlibUpTo`, which stops at the image's size and keeps what it made
when the data ends.

**Refused** is what libpng refuses: what PNG doesn't have (color types, bit depths, methods, filter types),
chunks whose names aren't letters, a missing or doubled PLTE in a palette image, an IDAT whose CRC is wrong,
unknown critical chunks before the image data (such as Apple's `CgBI`), image data that's damaged, and a file
with no IDAT. `Img.DecodePng` gives an animated PNG's own still picture; `Img.OpenAnimation` its frames.

## JPEG

Baseline and extended sequential JPEG (SOF0 and SOF1) with Huffman coding and 8-bit samples: gray, or three
components, which are YCbCr unless the file says RGB. Any sampling factors that divide evenly (4:4:4, 4:2:2,
4:2:0, 4:4:0, 4:1:1 and the rest, chroma at a higher resolution than luma too), interleaved scans or one
component a scan, and restart markers.

It gives the **same pixels as libjpeg-turbo**, not merely close ones, damaged files included, because it
decodes as libjpeg-turbo does by default, step for step:

- **The integer IDCT,** libjpeg's "islow", as its C code works it out: its 13-bit constants, its two passes, its
  shortcuts for columns and rows with no AC terms, 64-bit intermediates with a 32-bit work array between the
  passes, and a 16-bit quantization table. A block whose dequantized coefficients are all within 1,173 can't
  overflow 32 bits, so it's done in 32 (as nearly every block of a good file is), and any other in 64.
- **"Fancy" upsampling,** the triangle filter, for chroma at half width, half height or both, with the edges
  repeated; plain repeating for other ratios, and for a component 2 samples across or fewer.
- **YCbCr to RGB** by libjpeg's fixed-point tables.
- **The color space** chosen as libjpeg chooses it: a JFIF marker means YCbCr; otherwise an Adobe marker's
  transform says (0 is RGB); otherwise component IDs R, G and B mean RGB.

- **What it does with a damaged file,** which is to show what it can, as libjpeg does:
  - entropy-coded data that runs out (at a marker, or the end of the file) reads as zero bits, and once a bit
    that isn't there has been used, the MCUs up to the next restart marker are left at zero, which is gray;
  - a code that isn't in its Huffman table takes 17 bits and is 0, and a run of coefficients past the end of a
    block puts its coefficient last;
  - restart markers out of order are resynced by libjpeg's rules (`jpeg_resync_to_restart`);
  - what isn't a marker between segments is skipped, as are restart and TEM markers outside a scan, DNL, and
    APPn or COM segments too short to be one;
  - past the end of the file come EOI markers, again and again, as libjpeg's source managers give them, so a
    file cut short anywhere is read as libjpeg reads it (the file is copied with them after it);
  - a scan that says it isn't sequential is read as if it were;
  - with no Huffman table defined, tables 0 and 1 are the standard ones (from the JPEG standard's Annex K, as
    motion-JPEG frames expect).

Coefficients are kept in 16 bits, as libjpeg keeps them. A file whose first scan has every component goes in
one pass, each block straight to samples, and is done when that scan is (libjpeg finds what comes after too
late to change its pixels). Any other keeps every component's coefficients until the end, as libjpeg does, so
a component in no scan comes out gray, and one in two has the second's coefficients written over the first's;
that takes 2 bytes a sample more while it's read. EXIF orientation is applied (see the API); color
profiles are ignored.

**Progressive JPEG** (SOF2) is read as libjpeg's `jdphuff.c` reads it: DC scans first and refined, AC bands
of one component first (with their end-of-band runs) and refined, each scan's band and bits checked as
libjpeg checks them, every coefficient kept until the end of the file, and the same recovery from damage. A
progressive file has no standard Huffman tables to fall back on, as in libjpeg. **Not done yet:** when a
progressive file's scans stop before its low AC coefficients have all come (a file cut short, say), libjpeg
smooths each block from its neighbors' DC values, and imagelib shows the blocks as they are. Such a file's
pixels aren't compared with libjpeg's; every other is.

**Refused** is only what libjpeg refuses: headers and tables that are wrong, and a file with no image in it.
**Not done** (refused, saying so): lossless, hierarchical and arithmetic coding, and 12-bit samples.

**Four components** are print's inks, CMYK, or YCCK (an Adobe marker says so). They're taken as kept upside
down (255: no ink), as Adobe keeps them, whatever the file says, which is what browsers and Pillow do, and made
RGB by what each ink and the black let through: the same pixels as Pillow 11.1. A color profile isn't applied,
so a print's colors are near, not exact.

## GIF

GIF87a and GIF89a, still and animated: every frame is drawn on a canvas the size of the logical screen, as
browsers draw it, and `Img.DecodeGif` (and `Img.Decode`) give the first. `Img.OpenAnimation` gives them
all, one at a time, with each frame's delay and the loop count: the canvas is the only memory it needs (and,
for disposal 3, a copy of the frame's area), however many frames there are.

What a GIF shows is the browsers' to say, and where Pillow and ImageMagick differ from them, the rules follow
the browsers (each such difference is listed in `make_gif_tests.py`, with its reason):

- **The canvas starts transparent,** and the background color is ignored, as browsers ignore it. Pillow and
  ImageMagick fill the first frame's uncovered area with it.
- **The canvas is the logical screen, grown to hold the first frame** if that's past its right or bottom
  edge, as Chrome grows it (and Pillow, which grows it for later frames too). Later frames are clipped to it.
- **A transparent pixel leaves the canvas as it was.** An index past the end of the color table, or with no
  table at all, is opaque black (Pillow gives a frame with no table a gray one; ImageMagick refuses it).
- **Disposal,** before the next frame is drawn: 2 clears the frame's area to transparent; 3 puts back what it
  held before the frame, and so does 4, as browsers read it; 0, 1 and 5 to 7 leave it. Disposing of the first
  frame with 3 clears it (Pillow keeps it).
- **Each image is a frame,** with the delay its graphic control extension gives, in milliseconds as the file
  has it (browsers show 10 ms or less as 100 ms, which is for the program showing it to do). The loop count
  is NETSCAPE2.0's or ANIMEXTS1.0's.
- **LZW** as the spec has it: the code size grows when the next free code reaches it, up to 12 bits, and a
  full table waits for a clear. Codes after the end code, and pixels past the frame's, are ignored. LZW code
  sizes of 2 to 11 are read (GIF's are 2 to 8; Pillow and ImageMagick read up to 11).
- **Damage shows what can be shown:** a frame whose data ends early, or has a code that can't be, keeps what
  was drawn of it, and is the last; a file that ends between frames ends the animation there; a byte between
  blocks that starts none is skipped, as GIF87a says and Pillow and ImageMagick do.

**Refused:** a header that isn't GIF87a or GIF89a, a canvas of no width or height or over the limit, a file
with no image in it, and a first image whose LZW code size isn't 2 to 11 (for a later frame, that ends the
animation). Plain text extensions, comments and other application extensions are skipped.

## Scaling

`Img.Scale` gives Pillow's pixels exactly, for both ways of scaling, and works a row at a time:

- **Nearest:** each new pixel takes the old pixel under its center, found as Pillow finds it, with a running
  sum of doubles, so that a center exactly between two old pixels goes the way Pillow's goes. (PHI's `f64`
  math is IEEE's, the same in 32 and 64-bit programs.)
- **Bilinear:** Pillow's, which is a triangle filter as wide as an old pixel when growing, and as wide as a new
  one when shrinking, so that shrinking averages every old pixel under each new one rather than taking four
  and missing the rest. The weights are worked out in exact 64-bit integers (Pillow uses doubles, but gives
  the same 22-bit fixed-point weights on every case tested). The image is premultiplied by its alpha first and
  divided by it after, as Pillow does an RGBA image, so transparent pixels' colors don't bleed into their
  neighbors. It's scaled across first, each row rounded to 8 bits, then down.
- **The same size** is an exact copy.

Memory: the new image, a few weights for each new pixel along each axis, and the old rows that one new row
needs, scaled across, kept in a ring (up to 4 million pixels of them; past that, each is scaled across again
when it's needed again).

## WebP

`Img.DecodeWebp` (and `Img.Decode`, which knows a WebP file by its RIFF and WEBP) reads both kinds of WebP
and gives **libwebp's pixels exactly**, for each:

- **Lossless (VP8L, RFC 9649):** the four transforms (predictor, cross-color, subtract green, color
  indexing with 1, 2, 4 or 8 indexes packed to a pixel), Huffman codes changing across the image by an
  image of their own, LZ77 copies and the color cache. A code that isn't complete (but for one symbol
  alone), a copy reaching before the start, or a color from past the cache's end is refused, as libwebp
  refuses them.
- **Lossy (VP8 key frames, RFC 6386):** the boolean decoder, segments, 1 to 8 partitions, 16x16 and 4x4
  intra prediction, the inverse DCT and Walsh-Hadamard transforms, and the simple and normal loop
  filters; then RGB as libwebp makes it, with its "fancy" chroma upsampling and its YUV to RGB, which the
  RFC leaves to the decoder. Its alpha (ALPH) raw or packed losslessly, with each filter.
- **The container:** a simple file, or an extended one (VP8X), whose ICC profile, EXIF and XMP are
  passed over. Of an animation, the first frame is read, placed on its canvas (`Img.OpenAnimation`
  gives them all).

The lossy decoder's fixed tables (about 3,000 probabilities and quantizer steps) are in
`imagelib/vp8tables.phi`, made by `tools/image/vp8_tables.py` from libwebp's own library and checked
there against values RFC 6386 gives, rather than typed in.

Not done: the alpha-plane dithering libwebp only does when asked.

## Animated PNG and WebP

`Img.OpenAnimation` draws each frame on a canvas the size of the image, over what's there or in place of
it, and leaves behind what the file says: the frame, nothing, or (APNG's) what was there before
(`imagelib/frames.phi`). Each frame is put in a small file of its own and read by the still decoder, so
everything they read works in an animation. An APNG whose first picture is only for programs that don't
animate leaves it out. One that can't be read as an animation is read as a still image.

## AVIF and HEIC

AVIF's pictures are AV1's and HEIC's are HEVC's, and those decoders are [medialib](../media)'s: far bigger than all of
imagelib. So imagelib knows one when it sees it (`Img.AVIF`, `Img.HEIC`), and reads it if the program gives it the decoder:

```phi
use imagelib;
use medialib;
Img.avif is addr MdAvif.ForImg;
# and AVIFs and HEICs that move (image sequences), a picture at a time, as Img.OpenAnimation's
Img.avif_open is addr MdAvif.ImgOpen;
Img.avif_next is addr MdAvif.ImgNext;
Img.avif_close is addr MdAvif.ImgClose;
```

An image sequence (a brand `avis`, `msf1` or `hevs`, and a `moov` box: its pictures are a track,
as a video's) moves through `Img.OpenAnimation` and `NextFrame` when the program gives the three
hooks: `Img.Animated` says `Img.AVIF` or `Img.HEIC` for one, each picture is shown until the next
one's time, and it loops, as browsers show them. A sequence's alpha (a track of its own) isn't
read: it moves without it. Without the hooks, or if its track can't be read, its still picture
shows.

## TIFF

`imagelib/tiff.phi` reads a TIFF's first picture: gray either way up, RGB, palette, CMYK and YCbCr; 1 to 16 bits a
sample, and 32, or floating point of 16 or 32 (taken as 0 to 1); alpha, multiplied in or not; strips or tiles;
samples together or in planes; either byte order; any orientation. Packed by PackBits, LZW, Deflate, JPEG, or the
fax codes (Group 3 in one or two dimensions, Group 4, and TIFF's plain one), with either predictor. A page of
4,960 by 7,016 in Group 4 takes about 0.35 s. Data that ends too soon shows what came before it, on white.

**Not done** (refused, saying so): BigTIFF, the JPEG of TIFF's first try (packing 6), LZMA, Zstandard and WebP
inside, L\*a\*b\*, CMYK as JPEG, samples of different sizes. A file's other pages aren't shown.

## PNM, QOI, TGA and ICO

`imagelib/simple.phi` has the small ones:

- **PNM:** P1 to P6, as text or bytes, with any largest sample to 65535 (scaled to 255, rounded), and
  PAM's gray, RGB and either with alpha.
- **QOI:** all of it.
- **TGA:** RGB (15, 16, 24 and 32 bits), gray (with alpha too) and palettes, packed or not, from any corner.
  A 32-bit image whose alpha is 0 everywhere is shown opaque: its maker left it out. TGA has no mark of
  its own, so a file is one only if every number in its header is one TGA has.
- **ICO and CUR:** the biggest picture, and of those the one with the most colors: PNG, or a bitmap of 1
  to 32 bits with its mask (or its own alpha, if any of it isn't 0).

`tools/image/check_formats.py` checks these, TIFF and CMYK JPEGs: 134 files made with every variation, every
pixel of every frame, against Pillow 11.1, ffmpeg (QOI, and APNG's half see-through frames, which Pillow mixes wrongly) or the
pixels they were made from: all exact, but for those frames, within 2. 3,350 files damaged at random come
back without a crash.

## Writing PNG## Writing PNG

`Img.EncodePng` writes nothing an image doesn't need, and loses nothing: read back, every pixel is the
same, alpha too. It chooses the kind from the pixels:

- **256 colors or fewer** (a color's alpha is part of it): a palette of 1, 2, 4 or 8 bits a pixel, as
  few as hold them, with a `tRNS` chunk if any color is see-through. Rows aren't filtered, as libpng
  advises for palettes.
- **More, all opaque:** RGB, 8 bits a channel. **More, some see-through:** RGBA, straight alpha.

RGB and RGBA rows each get the filter whose bytes add up to the least, read as signed: libpng's way of
guessing which packs best. The rows go into one `IDAT`, packed by [corelib's deflate](../core#api). The
file has `IHDR`, `PLTE` and `tRNS` when there's a palette, `IDAT` and `IEND`, and nothing else (no
gamma, no time, no text). Nothing is interlaced, and there's no gray kind or 16-bit kind yet: a gray
image of 256 grays or fewer is a palette, and one of more is RGB.

A 640 by 400 drawing in a few colors, as a paint program has one, is 4,929 bytes (as an 8-bit BMP, 257 KB).

## How it's checked

From the repo's root:

```
pwsh ./build.ps1 image -Test                         # (or .\build.ps1 image -Test on Windows)
python3 -P tools/image/make_bmp_tests.py --bmpsuite DIR    # remakes tests/bmp/cases.bin (it's committed)
python3 -P tools/image/make_png_tests.py                   # remakes tests/png/cases.bin
python3 -P tools/image/make_jpeg_tests.py                  # remakes tests/jpeg/cases.bin
python3 -P tools/image/make_gif_tests.py [--gifsuite DIR]  # remakes tests/gif/cases.bin
python3 -P tools/image/make_scale_tests.py                 # remakes tests/scale/cases.bin
pwsh ./build.ps1 image -Test -Release                      # and the release tests too
python3 -P tools/image/make_png_tests.py --release         # (and the others): remakes release.bin
```

**Two tiers,** as [the conventions](../../docs/conventions.md#tests) say: during development, light, quick
tests; the full suite when preparing a release. The everyday tests (`test_*`, in `cases.bin`) are each
format's outside suite and the cases made for each feature and each kind of error, a few sizes of each, and a
few of every other kind: two good files cut at 7 lengths each and 40 fuzzed files per format, all checked
against the outside decoders, and a short run of each crash fuzzer. All of imagelib's everyday tests, built
and run, take about 20 seconds. The release tests (`release_*`, in `release.bin`) are the full suite: every
size, good files cut short at many lengths, thousands of fuzzed files, and the crash fuzzers' full runs. The release figures below are from their last run (2026-11-08).

Each format's rules are written plainly in Python, in [tools/image](../../tools/image), and checked against
outside evidence before any case is written; imagelib follows them check for check.

**BMP:** the rules are [bmp_reference.py](../../tools/image/bmp_reference.py), and `make_bmp_tests.py` checks
them against BMP Suite's reference images and Pillow before it writes any case: it stops at any difference that isn't listed with its reason. Each case's expected result is then
the rules', and imagelib must give the same size and pixels, or refuse for the same reason. (`DIR` is
BMP Suite 2.8 unpacked, for its reference images. Without it, the script checks against Pillow alone.
`-P` rather than `-I`, since Pillow is usually in the user's site-packages.)

**PNG:** the rules are [png_reference.py](../../tools/image/png_reference.py), and `make_png_tests.py` checks
them against PngSuite (its broken files are named so) and two decoders that share no code: ImageMagick,
which reads PNG with libpng, and Pillow. Every pixel must be what libpng gives, at 16 bits and rounded the
same way, and every file the rules refuse must be refused by libpng too. That goes for the files cut short and
fuzzed as well. libpng refuses a file whose image data ends too soon, which the rules read as far as it goes,
so then a cut file's rows must be the rows of the image it was cut from. A fuzzed one must be what Pillow
gives, reading as far as it goes (`LOAD_TRUNCATED_IMAGES`), on every pixel the rules made, apart from where
Pillow always differs (16-bit samples, tRNS). A file whose IDATs are followed by a broken chunk, which libpng
and Pillow both give up on, must be what libpng gives with an IEND there instead. Images of more than a
million pixels (fuzzed headers claim up to the limit) aren't compared, to keep the checking's memory small.
Every ImageMagick run has limits on its memory, its address space and its time. It needs `magick` on the
path; `--pngsuite DIR` copies PngSuite-2017jul19 in from `DIR` first.

**JPEG:** the rules are [jpeg_reference.py](../../tools/image/jpeg_reference.py). There's no free JPEG test
suite, so `make_jpeg_tests.py` makes its files: with libjpeg-turbo itself, through Pillow and ImageMagick,
and with a small baseline encoder of its own for what those can't write. Every file the rules read must
give exactly the pixels libjpeg-turbo gives, and every file the rules refuse libjpeg must refuse too, unless
it's a kind not read yet: the files made, and every one cut short and every fuzzed one too, as they're
damaged files of every kind. libjpeg-turbo is the system's copy, through ImageMagick, with
`JSIMD_FORCENONE=1`: its C code, the reference its SIMD is tested against. The two give the same pixels for
every block of a good file, but on the garbage blocks of a damaged one the SIMD IDCT saturates where the C one
wraps. Where ImageMagick itself gives up (after a thousand of libjpeg's warnings, as when a segment runs past
the end of the file and its source manager gives an EOI and a warning for every 2 bytes skipped), Pillow's
copy of libjpeg-turbo is asked instead. Pillow is counted too.

| Test | What it proves |
|---|---|
| `test_bmp` | The decoder against the rules, on the everyday cases in [tests/bmp](tests/bmp) (listed in `cases.txt`): BMP Suite's files, and files made for what it doesn't cover |
| `release_bmp` | The same on the release cases (`release.bin`): the made files at every width, good files cut short at many lengths, and files with bytes changed |
| `test_bmp_fuzz`, `release_bmp_fuzz` | The crash fuzzer, in `fuzz_bmp.phi`: a short run every day (2,000 random changes, one file's header bytes, a little noise), and the full run for release. The full run: 100,000 random changes to good files, every value of each of the first 160 bytes of ten of them, troublesome numbers in every header field, and noise. All must come back, with an image within the limit or a reason |
| `test_png` | The same for PNG, on the everyday cases in [tests/png](tests/png): PngSuite's files, and files made for what it doesn't cover (every color type and depth at 4 sizes, interlaced and not, every filter, tRNS and PLTE of each kind, chunks in each wrong place, image data that's damaged, short or too long) |
| `release_png` | The same on the release cases: the made files at 13 sizes, good files cut short, and files with bytes changed, most with their CRCs mended so the change reaches what it was aimed at |
| `test_png_fuzz`, `release_png_fuzz` | The crash fuzzer, in `fuzz_png.phi`: a short run every day (2,000 random changes, one file's header bytes, a little noise), and the full run for release. The full run: 100,000 random changes to good files (three in four with their CRCs mended), every value of each of the first 64 bytes of eight, troublesome numbers in every field of the first 100 bytes, and 30,000 files made from noise: random pixel data of about the right size in stored blocks with the right Adler-32, so that it reaches the filters and the pixels. All must come back, with an image within the limit or a reason |
| `test_jpeg` | The same for JPEG, on the everyday cases in [tests/jpeg](tests/jpeg): files written by libjpeg-turbo (a few sizes, and many qualities and subsamplings, optimized tables, restart markers, RGB), and files made by the encoder for the rest (every sampling layout, one component a scan, scans of two, restart intervals of every length, 16-bit and redefined tables, each way of naming the color space, markers in every wrong place, and damaged entropy-coded data) |
| `release_jpeg` | The same on the release cases: more sizes, good files cut short, and files with bytes changed |
| `test_jpeg_fuzz`, `release_jpeg_fuzz` | The crash fuzzer, in `fuzz_jpeg.phi`: a short run every day (2,000 random changes, one file's header bytes, a little noise), and the full run for release. The full run: 100,000 random changes to good files, every value of each of the first 200 bytes of six, troublesome numbers in every 16-bit field of the first 400 bytes, and 30,000 good headers followed by noise, so that random coefficients reach the IDCT (the 64-bit path too). All must come back, with an image within the limit or a reason. Its limit is 2048 by 2048, so that no image is refused for memory in 32 bits and read in 64 |
| `test_encode` | The PNG writer: eight made images, one of each kind it chooses (palettes of 1, 2, 4 and 8 bits, with and without `tRNS`, RGB, RGBA, stored), each written and read back by the decoder with every pixel the same. Given a folder it writes them out, for `tools/image/check_png_writer.py` |
| `test_formats` | TIFF, CMYK JPEG, PNM, QOI, TGA, ICO, animated PNG and animated WebP: small files of each kind (`formatcases.phi`), each frame's pixels and time by CRC-32, then each damaged 20 ways |
| `test_webp` | WebP against libwebp, on the cases in [tests/webp](tests/webp) (`cases.txt` lists them, made by `tools/image/make_webp_tests.py` with libwebp through ImageMagick): lossless with every transform libwebp chooses and palettes of 2 to 200 colors; lossy at qualities 5 to 100, odd sizes, the simple and normal filter at several strengths and sharpnesses, 1 and 4 segments, 2 to 8 partitions, every encoder method, and alpha packed each way; each must be libwebp's pixels exactly (by CRC-32). And files cut short and changed, which must come back without a crash |
| `test_image` | The API: finding the format, the limit, the reasons, freeing, and `BlendRow` against values worked out in Python |
| `tests/use/test_imagelib` | The compiled `imagelib.philib` on its own, with corelib reached through it (its reader for BMP, its inflate for PNG, and its bit reader for JPEG) |

### WebP, against libwebp (2026-11-20)

| Cases | Result |
|---|---|
| Lossless, 27 files | 27 of 27 exactly libwebp's pixels |
| Lossy, 34 files | 34 of 34 exactly libwebp's pixels |
| Damaged (cut short, changed), 220 files | 220 came back: 63 read, 157 refused |

The same on 32 and 64-bit Linux and macOS.

### Writing PNG, against outside evidence (2026-11-20)

`python3 -I tools/image/check_png_writer.py PHI` has ImageMagick 7.1.2 (which reads PNG with libpng)
read each file `test_encode` writes. **All 8 are read without a warning, with every pixel the same**, and
ImageMagick finds the color type and depth imagelib chose for each.

### BMP: the rules, against outside evidence (2026-11-08)

| Against | Result |
|---|---|
| BMP Suite's reference images, for the 68 files that have one (in PNG) | 59 the same, pixel for pixel; 4 within 1 (channels wider than 8 bits, where no rule, shifting or rounding, matches all four); 1 the same but for the reference being stretched to square pixels (`pal8nonsquare`); 4 refused: Huffman 1D, embedded PNG, RLE24 and 64-bit |
| Pillow 11.1, on the 61 BMP Suite files it reads | 43 the same; 5 within 1 (Pillow widens 5 and 6-bit channels by shifting); 12 differ as noted below; 1 read by Pillow but refused here (`b/rletopdown`) |
| Pillow 11.1, on the 390 files made here | 170 the same; 40 within 1; 37 refused by both; 3 refused here but read by Pillow (bit fields on 24-bit pixels, RLE8 on 4-bit ones, pixels starting inside the headers); 140 Pillow can't judge (it doesn't read 2-bit, most bit-field layouts, 16 and 52-byte headers, alpha in 16 bits, or RLE4 correctly) |

**Where Pillow differs:** it makes RLE's skipped pixels palette color 0 rather than transparent, it
ignores a 16-bit image's alpha mask, and Pillow 11.1 draws every other pixel of an RLE4 run in color 0
(BMP Suite's `g/pal4rle` shows it).

### BMP: imagelib, against the rules (2026-11-08, as 32 and 64-bit Linux programs)

| Cases | Result |
|---|---|
| BMP Suite 2.8: 89 of its 91 files (the two with embedded color profiles are left out) | 89 of 89 as the rules say: 76 read, 13 refused |
| Made here | 390 of 390: 338 read, 52 refused |
| Good files cut short | 4,789 of 4,789: 4,782 refused, and 7 read, which lost only the last row's padding |
| Files with a few bytes changed | 4,000 of 4,000 (2,050 read, 1,950 refused) |
| Fuzzing: 100,000 random changes, 409,600 header bytes, 13,650 troublesome numbers, 3,010 noise | No crash or hang, and every image within the limit |

**Speed,** for a 2048 by 2048 image as a 64-bit Linux program (32-bit is about the same), with Pillow
11.1 decoding and converting to RGBA for comparison:

| Pixels | imagelib | Pillow |
|---|---|---|
| 24-bit | 9 ms | 15 ms |
| 32-bit bit fields, with alpha | 17 ms | 13 ms |
| 16-bit 565 | 9 ms | 19 ms |
| 8-bit palette | 6 ms | 3 ms |
| 1-bit palette | 12 ms | 3 ms |
| RLE8 | 6 ms | 73 ms |

32-bit pixels whose channels are all 8 bits (nearly all of them) skip the scaling, and a 16-bit image
of 65,536 pixels or more works out each of the 65,536 values once.

### PNG: the rules, against outside evidence (2026-11-08)

| Against | Result |
|---|---|
| PngSuite (2017jul19), its 176 files | All as it says: 162 read, and its 14 broken ones refused |
| ImageMagick 7 (libpng), on PngSuite | 162 of 162 the same, pixel for pixel at 16 bits; the 14 broken ones refused by both |
| ImageMagick, on the 531 files made here | 476 the same, pixel for pixel (image data that's too long, and a late PLTE, among them); 44 refused by both; 8 read where libpng refuses (image data that ends too soon, and a palette index past the end of the palette), each the same as Pillow gives; 2 refused for the pixel limit; 1 of more than a million pixels, not compared |
| The 2,226 good files cut short | 1,554 read, each one's rows the rows of the image it was cut from (Pillow gives the same on 1,155, within 1 on 335 of 16 bits, and differs on 40, on the last row it gives, which it shows before the row is all there, or with a 16-bit tRNS); 672 refused by both (cut before the image data) |
| The 4,000 fuzzed files | 282 the same as libpng; 3,522 refused by both; 154 that libpng refuses, as Pillow gives them (140 the same, 12 within 1, 1 differing with a tRNS, 1 with nothing whole, where Pillow gives up too) and 20 more of 16-bit gray, which Pillow clips; 5 whose IDATs are followed by a broken chunk, 4 of them the same as libpng with an IEND there, and 1 within 1 of Pillow then; 17 of more than a million pixels, not compared |
| Pillow 11.1, on PngSuite | 130 the same; 18 within 1 (16-bit color); 13 differ (16-bit gray); 1 differs (`tbbn0g04`, a 4-bit gray image's tRNS); 13 of the 14 broken ones refused, and `xcsn0g01` read, though its IDAT's CRC is wrong |
| Pillow 11.1, on the files made here | 343 the same; 82 within 1; 44 differ, for the reasons below; 37 refused by both; 2 refused for the pixel limit, which Pillow doesn't have (it reads one, and refuses the other); 19 refused here but read by Pillow, which checks less (a missing, short, doubled or late PLTE; IHDR not first, or doubled, or too long; an unknown critical chunk; image data short, too long or without its check; no IEND); 4 read here but refused by Pillow (a tRNS of the wrong length, or a bad CRC on an ancillary chunk, which libpng ignores; and APNG's chunks) |

**Where Pillow differs:** it cuts 16-bit samples to their top byte rather than rounding (within 1, except
where it turns an alpha of 1 into 0); it clips 16-bit gray to 255 rather than scaling it; it compares a gray
image's tRNS color against the scaled sample when there are fewer than 8 bits, so it doesn't match; and it
uses a tRNS that libpng ignores (one longer than the palette, a second one, or one after the image data or
before the palette).

### PNG: imagelib, against the rules (2026-11-08, as 32 and 64-bit Linux programs)

| Cases | Result |
|---|---|
| PngSuite | 176 of 176 as the rules say: 162 read, 14 refused |
| Made here | 531 of 531: 485 read, 46 refused |
| Good files cut short | 2,226 of 2,226: 1,554 read, 672 refused |
| Files with a few bytes changed | 4,000 of 4,000 (478 read, 3,522 refused) |
| Fuzzing: 100,000 random changes, 131,072 values of the first 64 bytes, 14,952 troublesome numbers, 30,000 files from noise | No crash or hang, and every image within the limit |

**Speed,** for 2048 by 2048 images saved by Pillow (a gradient with noise, so each is a few MB), as a 64-bit
Linux program (32-bit is about the same), with Pillow 11.1 decoding and converting to RGBA for comparison.
Most of the time is corelib's inflate, which is about 3 times slower than zlib's on this data; the rest is
unfiltering and making the pixels:

| Pixels | imagelib | of which inflate | Pillow |
|---|---|---|---|
| RGB, 8 bits | 139 ms | 88 ms | 43 ms |
| RGBA, 8 bits | 190 ms | 126 ms | 56 ms |
| RGBA, 8 bits, interlaced | 202 ms | 132 ms | 68 ms |
| Gray, 8 bits | 51 ms | 29 ms | 18 ms |
| Gray, 16 bits | 100 ms | 63 ms | 33 ms |
| Palette, 8 bits | 42 ms | 30 ms | 13 ms |
| Gray, 1 bit | 22 ms | 5 ms | 6 ms |

### JPEG: the rules, against outside evidence (2026-11-08)

| Against libjpeg-turbo 3.1.3's C code (through ImageMagick 7.1) | Result |
|---|---|
| The 124 files written by libjpeg-turbo | 121 the same, pixel for pixel; 3 not read yet (progressive, CMYK, arithmetic coding) |
| The 261 files made by the encoder | 212 the same, pixel for pixel, 15 of them damaged ones libjpeg warns about; 44 refused by both; 3 not read yet (12-bit, four components, arithmetic); 2 for the pixel limit |
| 3,050 good files cut short | 894 the same, pixel for pixel; 2,156 refused by both (cut before the image data) |
| 4,000 files with a few bytes changed | 2,226 the same, pixel for pixel; 1,771 refused by both; 3 where ImageMagick gives up, 2 of them the same as Pillow's libjpeg-turbo, and 1 where Pillow stops short too (a COM segment that claims 63,731 bytes, past the end of the file, after two of three scans) |
| 40,000 more fuzzed files, with another seed, run once | 22,263 the same, pixel for pixel (8,009 of them with libjpeg warning); 17,652 refused by both; 9 not read yet, as libjpeg does (a precision byte changed to 12); 76 where ImageMagick gives up, 65 of them the same as Pillow's libjpeg-turbo, and 11 where Pillow stops short too (several scans and a segment past the end, or a JFIF segment too short for Pillow's own reading) |

Pillow 11.1, with its own copy of libjpeg-turbo, gives the same pixels on every good file both read. It
refuses 2 that libjpeg reads (a JFIF or Adobe segment too short to be one, which Pillow's own reading of the
markers trips on), and stops short on damaged files where its source manager suspends rather than giving EOI.

### GIF: the rules, against outside evidence (2026-11-09)

`make_gif_tests.py` checks [gif_reference.py](../../tools/image/gif_reference.py) against Pillow 11.1 and
ImageMagick 7.1 (each frame, coalesced) on every case it writes, and, with `--gifsuite DIR`, against the
frames of the GIF test suite (`test-suite` in <https://github.com/robert-ancell/pygif>, which isn't kept
here: it's CC-BY-SA). Every pixel the rules draw must be theirs; where the rules leave a pixel transparent,
theirs may be the background color. It stops at any other difference that isn't listed with its reason.

| Against | Result |
|---|---|
| The GIF test suite's frames | 63 of 75 the same; 12 differ as listed: the suite makes one frame of several images with no delay between them, where browsers show each; it clips a first frame that's past the screen, where Chrome grows the screen; it shows an empty screen for a file with no image, or an image with no data, which Pillow and ImageMagick refuse too |
| Pillow, on the 19 files Pillow and ImageMagick write and the 92 made here | The same, but for its background fill, wherever it reads them and isn't listed |
| ImageMagick, on the same | The same, but for its background fill, wherever it reads them and isn't listed |
| The 1,425 cut short and 4,000 fuzzed (the release cases) | Wherever Pillow or ImageMagick read one whole, the rules draw what they draw, but for the differences above |

### GIF: imagelib, against the rules (2026-11-09, as 32 and 64-bit Linux programs)

| Cases | Result |
|---|---|
| Written by Pillow and ImageMagick | 19 of 19 as the rules say, every frame |
| Made here | 92 of 92: 79 read, 13 refused |
| Good files cut short | 1,425 of 1,425: 734 read, 691 refused |
| Files with a few bytes changed | 4,000 of 4,000: 2,764 read, 1,236 refused |
| Fuzzing, every frame (up to 200) of: 100,000 random changes, 186,368 values of the first 64 bytes, 11,816 troublesome numbers, 20,000 files made from noise, with a limit of 2048 by 2048 | No crash or hang, and every frame within the limit |

### Scaling: against Pillow (2026-11-09, as 32 and 64-bit Linux programs)

[scale_reference.py](../../tools/image/scale_reference.py) gives Pillow 11.1's pixels exactly, and
`make_scale_tests.py` stops if it doesn't on any case. A case's pixels are made from a seed, the same way in
the script and in the test: noise, noise that's opaque, noise that's opaque or transparent, a smooth
gradient, and one whose alpha goes from 0 to 255.

| Cases | Result |
|---|---|
| Everyday: 15 sizes, growing, shrinking and both, 1 by 1 to 100 by 3, each way, with and without alpha | 67 of 67 as the rules say, which are Pillow's: 63 scaled, 4 refused |
| Release: the same at 20 sizes and every kind of pixels, and 1,500 at random, 1 to 128 each way | 1,707 of 1,707: 1,703 scaled, 4 refused |

### JPEG: imagelib, against the rules (2026-11-08, as 32 and 64-bit Linux programs)

| Cases | Result |
|---|---|
| Written by libjpeg-turbo | 124 of 124 as the rules say: 121 read, 3 refused |
| Made by the encoder | 261 of 261: 212 read, 49 refused |
| Good files cut short | 3,050 of 3,050: 894 read, 2,156 refused |
| Files with a few bytes changed | 4,000 of 4,000 (2,229 read, 1,771 refused); and the 40,000 more with another seed, run once: 40,000 of 40,000 as a 64-bit program, and 39,998 as a 32-bit one, whose 128 MB heap couldn't fit 2 images of over 4 million pixels beside that run's 96 MB of cases |
| Fuzzing: 100,000 random changes, 307,200 values of the first 200 bytes, 41,059 troublesome numbers, 29,548 headers followed by noise, with a limit of 2048 by 2048 | No crash or hang, and every image within the limit |

**Speed,** for a 2048 by 2048 photo (GNOME's Adwaita background, scaled, with a little noise added), saved
by Pillow at quality 85, with Pillow decoding and converting to RGBA for comparison. libjpeg-turbo uses SIMD
for the IDCT, the upsampling and the color conversion, where this is plain PHI:

| Kind | imagelib, 64-bit | imagelib, 32-bit | Pillow |
|---|---|---|---|
| 4:2:0 | 162 ms | 126 ms | 22 ms |
| 4:2:0, quality 95 | 210 ms | 164 ms | 20 ms |
| 4:4:4 | 250 ms | 190 ms | 17 ms |
| Gray | 91 ms | 72 ms | 7 ms |
