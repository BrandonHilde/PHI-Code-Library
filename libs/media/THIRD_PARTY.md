# What came from elsewhere

medialib's code is its own or this repository's (its VP8 key frames are imagelib's decoder), except
its Opus and VP9 decoders, and nothing in it came from GPL code. What came from elsewhere is fixed
data, test data, and those two decoders.

## Code ported from elsewhere

| Where | What | From | License |
|---|---|---|---|
| `medialib/opus.phi`, `opusrange.phi`, `opussilk.phi`, `opuscelt.phi` | Opus's decoder (RFC 6716): packets and modes, the range decoder, SILK, CELT | libopus's fixed-point decoder (github.com/xiph/opus, master of 2026-12-10, `8d6e81c`): `src/opus_decoder.c`, `src/opus.c`, `celt/` and `silk/`, written again in PHI (RFC 6716's reference decoder is the same code, an earlier version) | BSD 3-clause (Copyright 2001-2023 Xiph.Org, Skype Limited, Octasic, Jean-Marc Valin, Timothy B. Terriberry, CSIRO, Gregory Maxwell, Mark Borgerding, Erik de Castro Lopo, Mozilla, Amazon) |

| `medialib/vp9.phi`, `vp9state.phi`, `vp9tile.phi`, `vp9recon.phi`, `vp9loop.phi`, `vp9hbd.phi`, `vp9vec.phi` | VP9's decoder: headers, probability updates and adaptation, modes, motion vector candidates, tokens, prediction, the loop filter's masks and filters | libvpx's decoder (github.com/webmproject/libvpx, commit `63fe613` of 2026-12): `vp9/decoder/vp9_decodeframe.c`, `vp9_decodemv.c`, `vp9_detokenize.c`, `vp9_dsubexp.c`, `vp9/common/` (`vp9_mvref_common.h`, `vp9_pred_common.c`, `vp9_entropy*.c`, `vp9_reconintra.c`, `vp9_loopfilter.c`, `vp9_scale.c`) and `vpx_dsp/` (`bitreader.h`, `intrapred.c`, `vpx_convolve.c`, `loopfilter.c`, `prob.h`), written again in PHI; the VP9 specification (v0.6) describes the same process | BSD 3-clause (Copyright (c) 2010, The WebM Project authors) |
| `medialib/vp9dct.phi` | VP9's one-dimensional inverse transforms (DCT of 4 to 32, ADST of 4 to 16) | libvpx's `vpx_dsp/inv_txfm.c` (the same commit), written out step by step by `tools/media/vp9_tables.py` from its text | BSD 3-clause (libvpx, above) |

A program that plays Opus carries this code and the tables below, so its notices should include
libopus's BSD license (its `COPYING`), as for VP8's and H.264's tables. The repository's `NOTICE`
carries it (the owner, 2026-12-14), so shipping `NOTICE` with such a program covers it. One that
plays VP9 carries libvpx's, whose BSD license `NOTICE` carries too (2026-12-19). libvpx's `PATENTS`
file grants Google's VP9 patents royalty-free for libvpx itself (and ends for anyone who sues over
them); whether that reaches a decoder written from it, as this one is, isn't for this repository to
say: that's for whoever ships a product with it.

## Data built into programs

| Where | What | From | License |
|---|---|---|---|
| `medialib/mp3tables.phi` | MP3's Huffman code trees (ISO/IEC 11172-3's, as the ISO reference decoder had them) and its synthesis window | PDMP3's `pdmp3.c` (github.com/technosaurus/PDMP3), its text read by `tools/media/mp3_tables.py` | Public domain (the Unlicense) |
| `medialib/vp8tables.phi` | VP8's key frame tables (imagelib's, from libwebp, checked against RFC 6386), and its inter frame tables: modes' and motion vectors' probabilities, partitions, the six-tap and bilinear filters | imagelib's `vp8tables.phi`; RFC 6386's reference decoder (`modemv_data.h`, `vp8_prob_data.h`, `predict.c`) | libwebp's BSD 3-clause license; the RFC's code is under Google's BSD license (its section 20.26) |

| `medialib/vorbistables.phi` | Vorbis's floor1_inverse_dB_table | The Vorbis I specification (xiph.org), read by `tools/media/vorbis_tables.py` | Xiph.Org's specification (the codec is free of licensing and patents) |
| `medialib/aactables.phi` | AAC's Huffman codebooks and scalefactor bands (ISO/IEC 14496-3's) | The PacketVideo AAC decoder (`hcbtables_binary.cpp`, `decode_huff_cw_binary.cpp`, `sfb.cpp`) in Android's source (android.googlesource.com/platform/frameworks/base, android-2.3.7_r1, media/libstagefright/codecs/aacdec), worked out by `tools/media/aac_tables.py` | Apache 2.0 (PacketVideo) |
| `medialib/opussilktables.phi` | SILK's codebooks and probability tables (NLSF, gains, pitch lags, LTP, pulses, stereo prediction), its LSF cosine table and resampler filters | libopus's `silk/tables_*.c`, `table_LSF_cos.c`, `pitch_est_tables.c`, `resampler_rom.*`, read by `tools/media/opus_silk_tables.py` | BSD 3-clause (libopus, above) |
| `medialib/opusceltables.phi` | CELT's band edges, allocation vectors, energy probability model, pulse cache, PVQ counts and log2 fractions | libopus's `celt/modes.c`, `static_modes_fixed.h`, `quant_bands.c`, `cwrs.c`, `rate.c`, read and checked by `tools/media/opus_celt_tables.py` | BSD 3-clause (libopus, above) |
| `medialib/mpeg2tables.phi` | MPEG-1 and MPEG-2 video's variable length codes, scans, and quantizer tables (ITU-T H.262, Annex B) | libmpeg2 (`impeg2d_vld_tables.c`, `impeg2_globals.c`), Ittiam's, in Android's source (android.googlesource.com/platform/external/libmpeg2), by `tools/media/mpeg2_tables.py` | Apache 2.0 |
| `medialib/sbrtables.phi` | SBR's and parametric stereo's Huffman codebooks, the QMF bank's window, and SBR's noise (ISO/IEC 14496-3's) | The PacketVideo AAC decoder (`sbr_code_book_envlevel.cpp`, `sbr_envelope_calc_tbl.cpp`) in Android's source (android.googlesource.com/platform/frameworks/base, tag android-4.0.4_r2.1, `media/libstagefright/codecs/aacdec`), and libxaac (`ixheaacd_sbr_rom.c`, github.com/ittiam-systems/libxaac), by `tools/media/sbr_tables.py` | Apache 2.0 |
| `medialib/sbr.phi`, `medialib/ps.phi` | Parametric stereo's band-splitting filters, level steps and band layouts, and where SBR's bands start (the standard's numbers, as those decoders have them). The code is written from the standard's formulas, with the same two decoders read for how they're used | as above | Apache 2.0 |
| `medialib/ac3tables.phi` | AC-3's and E-AC-3's bit allocation tables, frame rates, exponent strategies and vector quantizer tables | ATSC A/52B's text (the standard, which ATSC publishes), read by `tools/media/ac3_tables.py` | numbers the standard gives |
| `medialib/h264tables.phi` | H.264's CABAC context initialisation (m, n), rangeTabLPS and state transitions, zigzag scans, 8x8 significance contexts, normAdjust, chroma QP, deblocking alpha/beta/tc0, default scaling lists (ITU-T H.264's tables) | openh264 (`codec/common/src/common_tables.cpp`, `codec/decoder/core/inc/wels_common_basis.h`, `codec/decoder/core/src/deblocking.cpp`, github.com/cisco/openh264), read by `tools/media/h264_tables.py` | BSD 2-clause (Cisco Systems) |
| `medialib/hevctables.phi` | HEVC's context initial values, transform matrix, intra angles, interpolation filters, deblocking tc and beta, default scaling lists | ITU-T H.265's tables (9-5 to 9-37, 8-2 to 8-12, 7-5 and 7-6) | The standard's numbers; its text isn't copied. Using HEVC, as H.264, may need a patent licence where patents on it are held, which the Apache licence here doesn't give: that's for whoever ships a product with it |
| `medialib/vp9tables.phi` | VP9's default probabilities (coefficients, modes, partitions, motion vectors and the rest), key frames' mode probabilities, coding trees, scans and their neighbours, quantizer lookups for 8, 10 and 12 bits, subpixel filters, block size lookups, Pareto's tail probabilities, the delta update's remapping, motion vector candidates' places and the loop filter's masks | libvpx's text (the commit above: `vp9/common/vp9_entropy.c`, `vp9_entropymode.c`, `vp9_entropymv.c`, `vp9_scan.c`, `vp9_quant_common.c`, `vp9_filter.c`, `vp9_common_data.c`, `vp9_loopfilter.c`, `vp9_seg_common.c`, `vp9_mvref_common.h`, `vp9_reconintra.c`, `vp9/decoder/vp9_dsubexp.c`, `vpx_dsp/prob.c`), read and checked by `tools/media/vp9_tables.py` | BSD 3-clause (libvpx, above) |
| `medialib/av1tables.phi` | AV1's constants and tables: default CDFs, scans, quantizer lookups and the fundamental quantizer matrices, filters (interpolation, warp, upscaling, intra), wedge codebook, film grain's Gaussian sequence and the rest of the specification's | The AV1 Bitstream & Decoding Process Specification's source (github.com/AOMediaCodec/av1-spec), read by `tools/media/av1_tables.py`; the default CDFs checked against dav1d's `src/cdf.c` (code.videolan.org/videolan/dav1d), nothing taken from it | The specification is Copyright 2018 The Alliance for Open Media, its licensing at aomedia.org/license; AV1 itself is royalty-free under the AOMedia Patent License 1.0, which ends for anyone who sues over AV1 patents (the owner, 2026-12-14: the library is Apache 2.0, and suing anyone isn't planned) |

A program that plays VP8 carries these tables, so its notices should include libwebp's and RFC 6386's
(<https://www.rfc-editor.org/rfc/rfc6386>); one that plays H.264, openh264's BSD notice (Copyright (c)
2013, Cisco Systems).

## Test data

Read by the tests, never built into a program.

| Where | What | From | License |
|---|---|---|---|
| `tests/media/flower.webm` | A 5-second WebM, VP8 (960x540) and Vorbis | MDN's interactive examples (`interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm`) | CC0 |
| `tests/media/flower.mp4` | The same 5 seconds as MP4: H.264 High profile (960x540) and AAC | MDN's interactive examples (`.../media/cc0-videos/flower.mp4`) | CC0 |
| `tests/media/t-rex-roar.mp3` | A 2-second MP3, 128 kbit/s stereo | MDN's interactive examples (`.../media/cc0-audio/t-rex-roar.mp3`) | CC0 |
| `tests/media/philosophy.oga` | A spoken word, Ogg Vorbis, mono, 11025 Hz | Wikimedia Commons (`File:Philosophy.oga`) | CC0 |
| `tests/media/philosophy.ref.raw` | Its samples as Brave's WebCodecs decoded them | made by `tools/media/audio_reference.py` | (made here) |
| `tests/media/plucks.m4a`, `plucks.ref.raw` | Two seconds of AAC, and Apple's decoding of it | made by `tools/media/make_aac_test.py` | (made here) |
| `tests/media/flower.vp8.crcs` | libvpx's pictures of `flower.webm`, by CRC | made by `tools/media/vp8_reference.py` through Brave's WebCodecs | (made here) |
| `tests/media/flower.h264.crcs` | A browser's decoding of `flower.mp4`'s pictures, by CRC | made by `tools/media/h264_reference.py` through Brave's WebCodecs | (made here) |
| `tests/media/flower.low.video.mp4`, `flower.low.h264.crcs` | `flower.mp4`'s video made small (224x128, 15 pictures a second, 76 of them) and fragmented, and a browser's decoding of its pictures, by CRC: the low quality a player changes from | made from `flower.mp4` by macOS's `avconvert -p PresetLowQuality`, then `tools/media/fragment_mp4.py`; the CRCs by `tools/media/h264_reference.py` on what avconvert made | CC0, as `flower.mp4` |
| `tests/media/opus.silk.ogg`, `opus.hybrid.webm`, `opus.celt.mp4`, `opus.surround.ogg` | Opus in each mode and container: the speech of `philosophy.oga` (SILK, and with made hiss as hybrid), made music (CELT), made 5.1 tones | made by `tools/media/make_opus_test.py` with ffmpeg's libopus encoder | CC0, as `philosophy.oga`, and made here |
| `tests/media/opus.*.ref.raw`, `opus.hybrid.seek.raw`, `opus.celt.seek.raw` | libopus's decoding of them (the 5.1 mixed to two as medialib mixes it), and of the packets from where a seek starts | made by `tools/media/make_opus_test.py` with ffmpeg's libopus decoder | (made here) |
| `tests/media/video/*`, `*.crcs`, `*.yuv` | Half a second of `flower.mp4` made small, in each container and video codec `test_video` checks, and ffmpeg's decoding of its pictures, by CRC or (`.yuv`) whole | made by `tools/media/make_video_test.py` (ffmpeg's encoders) | CC0, as `flower.mp4` |
| `tests/media/sound/*` | Short made sounds in FLAC, ALAC, MP2, MP1, AC-3, E-AC-3, AAC and HE-AAC, and ffmpeg's decoding of them (its length and CRC, or its samples) | made by `tools/media/make_sound_test.py` (ffmpeg's encoders, and streams written by `mpeg_audio_streams.py`) | (made here) |
| `tests/media/shapes.h264`, `shapes.h264.crcs` | A Baseline (CAVLC) stream, 330x186, 20 pictures of moving shapes, and its pictures by CRC | made by `tools/media/make_h264_test.py` (drawn by a script, encoded and decoded by Brave's WebCodecs) | (made here) |
| `tests/media/av1/*.webm`, `*.av1.crcs` | AV1 streams (all intra: i1, i2, i3, f1, f2; inter: p1 to p4; film grain: g1, libaom's grain test vector 15, and g2, made with a grain table; 10 bits: h1 to h6, h1 to h4 and h6 (film grain) by libaom and h5 by SVT-AV1, h2 from ffmpeg's testsrc2 pattern) and dav1d's pictures of them, by CRC | made here from `flower.mp4` by ffmpeg's libaom, SVT-AV1 and rav1e encoders; the CRCs by `tools/media/av1_reference.py` (dav1d, through ffmpeg; libaom agrees on every picture of each but f1, which libaom's decoder doesn't take) | CC0, as `flower.mp4` |
| `tests/media/vp9/*.webm`, `*.vp9.crcs` | VP9 streams and ffmpeg's pictures of them, by CRC (libvpx's decoder agrees on every one): ten made by libvpx (intra, inter, odd, lossless, tiles, seg, varaq, errres, parallel, hbd, hbd12) and four of libvpx's test vectors (`vp90-2-21-resize_inter_320x180_5_1-2`, `_7_3-4`, `vp90-2-16-intra-only`, `vp90-2-10-show-existing-frame`, checked against libvpx's MD5s) | made by `tools/media/make_vp9_test.py` from `flower.mp4` with ffmpeg's libvpx-vp9 encoder; the vectors downloaded from the WebM project's test data (storage.googleapis.com/downloads.webmproject.org/test_data/libvpx) | CC0, as `flower.mp4`; the vectors BSD 3-clause, as libvpx |
