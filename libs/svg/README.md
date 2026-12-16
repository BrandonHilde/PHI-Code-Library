# svglib

SVG pictures drawn onto pixels, at any size: `0xAARRGGBB` with straight alpha, as [imagelib](../image) gives a
photograph. It reads the file's XML and CSS itself and draws with [vectorlib](../vector); letters come from
[fontlib](../font), pictures inside a drawing from imagelib, and `.svgz` is unpacked by [corelib](../core).

```phi
use svglib;

ptr<SvgDoc> d: (Svg.Open: bytes length);             # 0 if it can't be read: Svg.error says why
if (Svg.Draw: d pixels w h w)                         # over what's in pixels, fitted to w by h
	...                                               # (d.w by d.h is the size it says it is)
;;
call Svg.Free: d;
```

Or have imagelib read SVGs as it does other pictures (`Img.Decode`, `Img.OpenAnimation`):

```phi
Img.svg is addr Svg.ForImg;
Svg.least is 2048;                                    # its longer side at least so many pixels
```

## API

| Name | What it is |
|---|---|
| `Svg.Open: data length` → | A drawing (`SvgDoc`; `w` and `h` are its size in pixels), or 0 with the reason in `Svg.error`. The bytes aren't needed afterwards |
| `Svg.Draw: d pixels w h stride` → | It drawn over what's there, as often and at as many sizes as wanted; false with the reason in `Svg.error` |
| `Svg.Free: d` | Gives it back |
| `Svg.font` | What finds fonts: a method asked, for each letter, for the `FntFace` of a `font-family` (the attribute's text, or 0), a weight, whether it slants, and the letter. 0 for a letter that can't be drawn. Without it no text is |
| `Svg.ForImg`, `Svg.least` | For imagelib's `Img.svg` |

## What's drawn

Paths, rectangles, circles, ellipses, lines and polygons, filled and outlined (joins, caps, dashes, miter limits,
`vector-effect`, `paint-order`); linear and radial gradients, patterns, markers; groups, `use`, `symbol`, nested `svg`s,
`switch`; transforms (`transform-origin` too); opacity, clips, masks and `mix-blend-mode`; text with its `tspan`s,
places, anchors and letter spacing; pictures written into the file (`data:`); and the filters `feGaussianBlur`,
`feOffset`, `feFlood`, `feColorMatrix`, `feComposite`, `feMerge`, `feBlend`, `feDropShadow` and `feComponentTransfer`.
CSS from `style` attributes and `<style>` sheets: selectors of elements, classes, ids and attributes, inside one
another, and `!important`.

**Not done**: text on a path, ligatures and scripts whose letters join, animation, scripts, `foreignObject`, the other
filters (what goes in comes out), CSS's `@media`, variables and pseudo-classes, SVG in UTF-16.

**Nothing's fetched**: a file outside the drawing (a picture, a font, a style sheet) is passed over.

## How it's checked

`tools/svg/check_svg.py DIR ...` draws real files with this and with librsvg, and compares. Of the 15,202 different
SVGs without text on the computer it was written on (desktop icons, mostly, and manuals' pictures), 15,155 have fewer
than 1% of their pixels clearly different, and one more than 5%; none was refused. Files with text differ by the
fonts picked. `tools/svg/cases.py` checks a drawing for each feature, and makes `svgcases.phi` of them.

`tools/svg/fuzz_svg.py DIR ...` damages real files, and makes some that mean harm (a thousand million `use`s, patterns
in themselves, filters of endless size): each is drawn or refused, in under two seconds. What a drawing may take to
draw is limited (`Svg.MOST_OVER`); one that asks for more is left as far as it got.

| Test | What it does |
|---|---|
| `test_svg` | `svgcases.phi`'s drawings, by a sum of their pixels, each damaged 20 ways too, and one read through imagelib |

librsvg (LGPL) is only what it's compared with: nothing of it is here, and nothing was copied from it. The library is
written from the specifications (SVG 1.1 and 2, CSS 2.1, Filter Effects).
