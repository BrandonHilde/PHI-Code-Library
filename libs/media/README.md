# medialib

Sound and video files in, samples and pictures out. It reads the bytes a program gives it; playing
the samples and showing the pictures are the program's (PHI OS's browser plays `<audio>` and
`<video>` with it, through weblib's `page/media.phi`). Its arithmetic is in whole numbers, worked
out from tables made once (from `Float`'s fdlibm functions, the same to the bit everywhere): PHI OS
runs on an emulated x86 whose floating point is slow.

```phi
use medialib;

call MediaLib.Start;
ptr<MdMedia> m: (MdMedia.Open: bytes length);      # finds the format from the bytes
if m is 0
	log 'not one I can read: ' MdMedia.error '\n';
	return;
;;
while (m.ReadAudio) > 0                            # m.frames of left and right in m.pcm, at m.rate
	...                                            # m.audio_us is when the first of them plays
;;
# a video's frames: each packet to the decoder, in order
ptr<MdVp8> d: (MdVp8.New);
while u32 k: 0; k < m.vcount; k++;
	ptr<MdPacket> p: m.vpackets + k * sizeof MdPacket;
	if (d.Decode: (m.VideoBytes: p) p.size) is 1   # 1: a picture to show, at p.us
		call d.ToArgb: pixels;                     # d.w by d.h of 0xAARRGGBB
	;;
;;
call MdVp8.Free: d;
call MdMedia.Close: m;
```

## What it reads

| Format | Codec | Checked against | Result (2026-11-23) |
|---|---|---|---|
| MP3 (MPEG-1, 2 and 2.5 Layer III) | | Apple's decoder (`afconvert`), `tools/media/check_mp3.py` | MDN's `t-rex-roar.mp3`: every sample within 1 of Apple's (82 dB), the same length, gapless (LAME's delay and padding) |
| WAV, MOV, MP4, Matroska, AVI | PCM: 8 to 32 bits, 32- and 64-bit float, either end first, signed or not, A-law and mu-law | ffmpeg, `tools/media/sound_check.py` | as made (floats within 1) |
| FLAC, Ogg, Matroska, MP4 | FLAC: every block size, predictor and channel mode, 4 to 32 bits, any rate, up to 8 channels (mixed to two), files numbered by sample or frame | ffmpeg, and the IETF's conformance files (github.com/ietf-wg-cellar/flac-test-files), `tools/media/sound_check.py` | Every sample the same in 40 made files and all 64 of the conformance set's `subset` (2026-12-15); 24 bits and more given as their top 16, as medialib's sound is. Not followed: a rate or channel count that changes mid-file |
| MP4, MOV, Matroska | ALAC (Apple Lossless), 16 to 32 bits, up to 8 channels (mixed to two) | ffmpeg, `tools/media/sound_check.py` | Every sample the same in 19 made files (2026-12-15) |
| MP2, MP1, Matroska, MP4 | MPEG audio Layers II and I (MPEG-1 and MPEG-2's lower rates; stereo, joint, dual and mono) | ffmpeg, `tools/media/sound_check.py` | 25 files by ffmpeg's encoder and 60 made streams (`mpeg_audio_streams.py`: joint stereo and Layer I, which no encoder here makes): every sample within 1 (2026-12-15) |
| AC3, EC3 (E-AC-3), Matroska, MP4, AVI, MPEG TS and PS | AC-3 (Dolby Digital) and E-AC-3 (Dolby Digital Plus): every channel mode (mixed to two at the stream's own levels), coupling, rematrixing, dynamic range control; E-AC-3's adaptive hybrid transform and spectral extension | ffmpeg, `tools/media/sound_check.py` | 38 files by ffmpeg's encoders: where every coefficient has bits, within 1; elsewhere a decoder makes noise of its own (A/52 7.3.4), and medialib and ffmpeg were the same distance from a decoding without it. A Dolby-encoded E-AC-3 stream with the hybrid transform and spectral extension: the same spectrum in every band. (ffmpeg 7.1's table for hebap 4 lacks the standard's first vector; medialib's is the standard's.) Not done: enhanced coupling (refused), transient pre-noise processing (passed over), 7.1's extra channels (the 5.1 is played) (2026-12-15) |
| WebM (Matroska) | VP8 video | libvpx, through Brave's WebCodecs, `tools/media/vp8_reference.py` | MDN's `flower.webm` (960x540, 150 frames): every frame's Y, U and V the same to the bit |
| MP4 | H.264 video (High profile and below: 8-bit 4:2:0 frames, CABAC and CAVLC, I, P and B with B pyramids, direct prediction spatial and temporal, weighted prediction explicit and implicit, 8x8 transforms, scaling matrices, long-term references) | Brave's WebCodecs, `tools/media/h264_reference.py` | MDN's `flower.mp4` (960x540, 150 frames, High 3.1, 8 references): every frame's Y, U and V the same to the bit, in the order shown (2026-11-23) |
| WebM, MP4 | AV1 video (Main profile: 8- and 10-bit 4:2:0 and monochrome; every tool of the specification's decoding process: all intra modes with palettes, filter intra and chroma from luma; every transform; inter frames with compound, wedge and difference masks, inter-intra, OBMC, warped and global motion, scaled references, reference motion vectors; segmentation; deblocking, CDEF, loop restoration and superres; film grain; tiles; 64x64 and 128x128 superblocks) | dav1d (VideoLAN's), through ffmpeg, `tools/media/av1_reference.py`, which can check libaom (AOM's own) agrees | Streams made by libaom, SVT-AV1 and rav1e from `flower.mp4` (2026-12-14): every picture the same to the bit (`test_av1`'s eleven, and six of 30 to 60 pictures while developing); film grain streams from libaom and SVT-AV1 and libaom's 16 grain test vectors, every picture dav1d's (and libaom's); 10-bit streams from libaom (inter, screen content, monochrome, warped motion and tiles, film grain and its 16 grain test vectors), SVT-AV1 (superres, scaled references) and rav1e, every picture dav1d's; a 3840x2160 YouTube stream (23.976 frames a second, 32 tiles), 79 pictures at two places in it, every one dav1d's |
| WebM, MP4 | VP9 video (profiles 0 and 2: 8, 10 and 12 bits, 4:2:0; every tool of the decoding process: every intra mode, transform size and type, lossless; inter frames with compound prediction, every interpolation filter and scaled references; segmentation; the loop filter with its deltas and sharpness; probabilities updated and adapted; tiles; intra-only frames, frames shown again, superframes) | ffmpeg's VP9 decoder and libvpx's (ffmpeg's `-c:v libvpx-vp9`), which agree on every picture, and libvpx's MD5s of its own test vectors: `tools/media/make_vp9_test.py`, `tools/media/vp9check.phi`, `tools/media/vp9_vectors.py` | libvpx's test vectors (2026-12-19): all 305 of profiles 0 and 2 in its list (`test/test_vectors.cc`), every picture libvpx's (on one thread and on four), the nine of profiles 1 and 3 refused by name; and 15 streams made here: eleven made by libvpx 1.16 from `flower.mp4` (key frames only; inter frames with hidden alternate references in superframes and compound prediction; 343x197; lossless; 2x2 tiles; two kinds of segmentation; error resilient; frame parallel with sharpness 5; 10 and 12 bits) and libvpx's test vectors of reference scaling (two), intra-only frames and frames shown again: every picture the same to the bit; and two 1080p streams of 150 pictures (2.2 and 13.6 Mbit/s, four tile columns), and 720p, every picture too |
| WebM, Ogg | Vorbis | Brave's WebCodecs (`tools/media/audio_reference.py`) | Commons recordings: every sample within 1 (11025 and 22050 Hz mono; 44100 Hz stereo piano, 45 s: 80.6 dB) or 4 (48000 Hz stereo, 74 dB) |
| MP4, M4A | AAC Low Complexity | Apple's decoder | Apple-encoded music (128 kbit/s stereo and 32 kbit/s mono): 79 and 81 dB, within 6 and 3, gapless (iTunes's iTunSMPB); a made clip of attacks and hiss (64 kbit/s, short windows, TNS): 76 dB, within 18 in one frame of attacks |
| MP4, MOV, MKV, MPEG-TS, `.hevc` | HEVC (H.265) video: Main, Main 10, Main Still Picture and the range extensions to 12 bits, 4:0:0 to 4:4:4: every tool, tiles and wavefronts too | The standard's own conformance streams | All 147 of version 1 exactly, and 35 of the range extensions' 49: the others are of 16-bit samples, refused by name (`tools/media/hevc_check.py`) |
| AVIF | Pictures: 8, 10 and 12 bits, 4:2:0, 4:2:2, 4:4:4 and gray, lossless, alpha, grids, cropped, turned and mirrored; image sequences (that move: `MdAvif.OpenMoving`, through `MdMedia` and `MdVideo` as a video's track; without their alpha) | libavif 1's `avifdec`; a sequence's pictures, ffmpeg's (`test_video`'s `moving.avif`, every picture exact) | 53 made with `avifenc` (`tools/media/avif_check.py`): the decoded planes exact in all; pixels within 2, which is each decoder's own way of bringing up colours kept at half size. ICC profiles and HDR's curves aren't applied |
| HEIC | Pictures, as phones take them: every depth and chroma above, grids, alpha, cropped, turned and mirrored, made from one another | libheif | The format's conformance pictures that have a still HEVC picture, and 28 made here: the planes exactly (`tools/media/heic_check.py`) |
| MPEG TS and PS (VOB), MP4, QuickTime, Matroska, AVI, and streams by themselves (`.m2v`, `.m1v`) | MPEG-2 and MPEG-1 video: frame and field pictures, every kind of prediction, interlaced blocks, 4:2:0 and 4:2:2 (given out as 4:2:0) | ffmpeg's decoder, with its floating point inverse DCT (decoders may round theirs differently) | 21 made files and ten of ffmpeg's test clips (DVD, HDV, XDCAM, broadcasts in field pictures): every picture there, on time, the worst 57 dB from ffmpeg's. Frame dual prime is the one kind no clip had. 1920x1080 at 20 Mbit/s: about 74 pictures a second on one thread |
| DTS, Matroska, MP4, MPEG TS and PS (DVD), AVI, WAV (DTS CDs' 14-bit words too) | DTS Coherent Acoustics, its core: mono to 5.1 (mixed to two, the LFE left out), Huffman and block codes, joint intensity, sum and difference, both filter banks, 16- and 14-bit streams either end first; DTS-HD's and DTS-ES's streams by their core (the extensions are passed over) | ffmpeg's decoder (`-c:a pcm_s16le`, and its unclipped channels for more than two), `tools/media/make_dts_test.py`, `sound_check.py` | Every sample within 1 in 14 files by ffmpeg's `dca` encoder (2026-12-19): stereo and mono 81 to 82 dB (the reference is ffmpeg's 16 bits, cut where ours are rounded), 4 to 6 channels 91 to 95 dB; every frame decoded its subband samples as the reference decoder does in its 24 bits (as ffmpeg does). Not done: ADPCM prediction and the high frequency vectors, whose codebooks the standard leaves out (see below) |
| AVI, MP4, Matroska, MPEG TS, streams by themselves (`.m4v`) | MPEG-4 Part 2 video (DivX 4 and later, Xvid, ffmpeg's `mpeg4`, the `mp4v` of old MP4 and 3GP files): the Simple and Advanced Simple profiles: I-, P- and B-VOPs (direct prediction too), AC/DC prediction, H.263's and MPEG's quantisers (with matrices of their own), four vectors, unrestricted vectors, quarter samples, global motion (GMC, by any of 0 to 3 points, as Xvid makes it), not-coded VOPs, resync markers, DivX's and Xvid's packed B-VOPs (two VOPs in an AVI chunk), interlacing (field DCT, field prediction, B-VOPs' direct prediction from fields) | ffmpeg's decoder on one thread, told to use the inverse DCT medialib's is (`-threads 1 -idct simple`: the standard leaves each decoder its own, to IEEE 1180's accuracy), `tools/media/make_mpeg4_test.py`, `video_check.py`'s `mpeg4` set | Every picture the same to the bit (2026-12-19): the eight files `test_mpeg4` checks and the 21 of `video_check.py mpeg4` (ffmpeg's encoder with B-VOPs, quarter samples, four vectors, MPEG's quantiser, resync markers, interlacing, a size that isn't whole macroblocks, in AVI, MP4, Matroska, TS and alone; libxvid's with B-VOPs, quarter samples, global motion, MPEG's quantiser and interlacing, packed in AVI), and 300 pictures at 1280x720 of each, ffmpeg's and libxvid's. On more than one thread, ffmpeg 8.1 decodes an interlaced B-VOP's direct prediction from fields differently: its frame threads don't hand each other the field vectors it takes (each sees zeros), so the reference is made on one. One more picture than ffmpeg where a packed AVI ends with its pair (ffmpeg drops the B-VOP it held back). Against ffmpeg's decoding as it is by default (`-idct auto`: its NEON one on this Mac, and Xvid's own for an Xvid stream), the pictures drift by a step here and there until the next I-VOP: over 300 pictures at 1280x720 with I-VOPs 250 apart, libxvid's stream 54.5 dB at worst (57.6 dB on average), ffmpeg's 57.9 (66.5) |
| AAC (ADTS and LATM), MP4, Matroska, AVI, MPEG TS and PS | HE-AAC, versions 1 and 2 (SBR and parametric stereo, said in any of the ways a stream can say it), and AAC of up to 8 channels, mixed to two | ffmpeg's decoder, and through it the standard's test streams | The standard's SBR and PS streams: 69 to 79 dB; random streams of every grid, coupling and header (`tools/media/sbr_streams.py`): 71 to 73 dB for SBR and 51 to 69 with parametric stereo, whose blocks that go between 20 and 34 bands decoders each do in their own way; 3 to 8 channels: 85 dB |
| Ogg, WebM, MP4 | Opus: SILK, CELT and hybrid, every bandwidth, frame length (2.5 to 60 ms) and packet code (0 to 3), mono and stereo, changes of mode (with their redundant CELT frames); channel mapping family 1 (up to 8 channels, several streams) mixed to two | libopus 1.5.2 (ffmpeg's `-c:a libopus`), `tools/media/make_opus_test.py` | Files made by libopus's encoder (2026-12-14): SILK (narrow, medium and wide band; 10 to 60 ms; mono and stereo; in-band FEC data; a stream switching between all of them) the same to the bit; hybrid 97 to 98 dB, within 1; CELT 80 to 83 dB, within 2 (libopus's float build is the reference: against its float output before rounding, 87 to 89 dB); streams changing between hybrid and CELT 84 and 88 dB; 5.1 mixed to two 79 dB; every length the reference's (pre-skip, and the end by Ogg's granule position, WebM's DiscardPadding or MP4's edit) |

`test_vp9` checks every picture of the VP9 test streams (and a seek, and three on a pool of threads), and
`test_vp9_fuzz` 40 damaged copies of them (`fuzz_vp9.phi`, whose longer runs went through 8,600 on the
checking heap: none read past a block, none ended but in the decoder's own error).

The everyday test (`test_media`) checks VP8 and H.264 to the bit, MP3's length and samples, and
Vorbis and AAC against those references (`tests/media/*.ref.raw`); `test_opus` checks a file of
each Opus mode in each container (and 5.1); `test_sound` a file of each other sound codec, and `test_video` of each other container and video codec; `test_mpeg4` of each kind of MPEG-4 Part 2, `test_dts` of DTS in each container; all of them seeking, damaged files and headers it must refuse.

Opus is decoded at 200 to 600 times real time on a 64-bit Linux PC (2026-12-14: CELT stereo at
128 kbit/s about 225 times, hybrid about 200, SILK about 600). A seek decodes from 80 ms before the
packet that holds the place (RFC 7845 4.6) and drops it: from there medialib's samples are what
libopus gives starting cleanly at the same packet (94 dB hybrid, 81 dB CELT), though for the first
100 ms or so neither is yet what a decoder that played from the start gives. Not done: SILK's
concealment (a lost or empty packet in SILK mode is silence; CELT's is libopus's, pitch and noise,
but its pitch search is fixed-point where libopus's is float, so concealed frames come out 13 to
41 dB from libopus's), decoding SILK's in-band FEC copies (read past: there's nothing lost to
replace), channel mapping families 2, 3 and 255 (refused), Opus in fragmented MP4 untested.

Also checked to the bit (2026-11-23, `tools/media/make_h264_test.py`): Baseline streams (CAVLC,
Chromium's OpenH264 encoder) at 320x240, 1280x720 and 330x186; High and Main streams from Apple's
hardware encoder at 320x240, 1280x720 and 250x150, and at a low bitrate. And (2026-12-16,
`tools/media/h264_check.py`) the conformance streams of ITU-T H.264.1's AVCv1 set: the 77 of 134 it can
decode are exact, every sample of every picture, and the rest are refused by name (52 are interlaced;
slice groups, SP and SI slices). `tools/media/video_fuzz.py` damages them at random.

H.264's bits are read (`h264.phi`, `h264cavlc.phi`), then its samples made and filtered (`h264rec.phi`,
`h264loop.phi`). With no threads each macroblock's made as soon as it's read; with them (`d.run_jobs`,
as AV1's, with `MdH264.Job`) one thread reads a picture while others make the one before it, so it's
ready a `Decode` later. A 64-bit program can have the busiest loops done eight or sixteen samples at a
time, with the same results: `use medialib.h264vec;` and `call MdH264Vec.Use;` (from source, as HEVC's
below). 4K at 35 Mbit/s takes about 25 ms a picture so on a Core Ultra 9 185H, and 1080p at 8 Mbit/s 6; on one
thread 4K takes 47, or 57 without `h264vec.phi`.

AV1 is the specification's decoding process written in PHI: its syntax drafted from the
specification's syntax tables by a script (`av1syntax.phi`), its tables read from its source by
`tools/media/av1_tables.py`. A decoder does its work on one thread, or, when the program gives it
threads (`run_jobs`, below), a frame's tiles at once (each by a copy of the decoder) and the loop
filter, CDEF, film grain and motion field in bands: the target stream's 4K pictures take 18 ms each
with 14 threads of a Core Ultra 9 185H (2026-12-16, over its 4,330 pictures; 22 without `av1vec.phi`:
23.976 frames a second needs 41.7). On one thread its first 40 take 37 ms each, or 67 as they did before
that and before motion was projected only when asked for. A 64-bit program gets the quicker loops, for
8-bit video, with `use medialib.av1vec;` and `call MdAv1Vec.Use;` (from source, as HEVC's below). A stream of one tile decodes on one thread but for its filters. PHI Media
plays it in real time so, making each picture BGRA on the same threads (`ArgbRows`).

Containers: MP4 and MOV, Matroska (WebM and `.mkv`), Ogg, AVI (and OpenDML's past 1 GB), IVF (libvpx's and libaom's
files of VP8, VP9 and AV1), MPEG's
transport stream (`.ts`, `.m2ts`) and program stream (`.mpg`, `.vob`, MPEG-1's too), and files of one
sound stream (MP3, MP2, FLAC, WAV, AAC in ADTS or LATM, AC-3) or one video stream (H.264, MPEG-1 and
MPEG-2). The first video and the first sound track of codecs it
decodes are taken. `tools/media/video_check.py` checks every picture and when it's shown, with H.264
in 16 kinds of file, against ffmpeg (2026-12-15); `tools/media/fuzz.py` damages files of every kind at
random and plays them. Sound that starts later than the pictures has silence put before it.

HEVC is written from the standard (ITU-T H.265), in two goes: a picture's bits are read (`hevcread.phi`), then its samples
made and filtered (`hevcrec.phi`, `hevcloop.phi`), a row of blocks at a time, on as many threads as the program gives
(`MdHevc.run_jobs`, as AV1's, with `MdHevcDec.Job`), while the next picture's read. A 64-bit program can have the busiest
loops done eight samples at a time, with the same results: `use medialib.hevcvec;` and `call MdHevcVec.Use;` (from source:
a compiled medialib, which is for 32 bits too, hasn't it). 4K at 25 Mbit/s takes about 23 ms a picture so on a Core Ultra 9
185H, and 1080p under 7. 4:2:2 and 4:4:4 video is given as 4:2:0 (`MdHevc.native` gives it as it's coded).

VP9 follows libvpx's decoder, which the VP9 Bitstream & Decoding Process Specification describes: a frame's
headers and probability updates (`vp9.phi`), its tiles' blocks read and made (`vp9tile.phi`, `vp9recon.phi`, `vp9hbd.phi`
above 8 bits) and the loop filter (`vp9loop.phi`), then the probabilities adapted to what the frame had. With the
program's threads (`v.vp9.run_jobs`, as AV1's, with `MdVp9Dec.Job`), a frame's tile columns are decoded at once and the
loop filter follows them a row of 64x64s at a time, each row once the one below it is decoded. A 64-bit program can have
the busiest loops done 16, 8 or 4 at a time, with the same results: `use medialib.vp9vec;` and `call MdVp9Vec.Use;` (from
source, as HEVC's above). On this M2 Mac (2026-12-19, `tools/media/vbench.phi`, other work on the machine too, best of
three), 1080p at 2.2 Mbit/s (four tile columns) decodes at 69 pictures a second on one thread and 122 with three threads
more, and 720p at 1.5 Mbit/s at 147 and 205; without `vp9vec.phi`, on one thread, 1080p is 44 and 720p 83. A 1080p
stream of film grain at 13.6 Mbit/s, the hardest kind for VP9 (most of the time goes on its coefficients), decodes at 48
on one thread (32 without `vp9vec.phi`) and 83 on four. So 1080p at 30 pictures a second is real time on one thread,
with or without the quicker loops.

MPEG-4 Part 2 is written from the standard (ISO/IEC 14496-2) in `mpeg4.phi`. Its inverse DCT is ffmpeg's "simple" one
(Michael Niedermayer's: its constants, cos(k pi / 16) times 2^14 with W4 one less, and its rounding, written here from that
description), and where the standard leaves room or encoders went their own way it does as ffmpeg's decoder does, so that
the two are the same to the bit: how far past the picture a reference reaches (its macroblocks' edge, or its own for Xvid
before build 13, DivX before 5 and old ffmpeg), the DC kept for prediction (clipped, but for old Xvid and ffmpeg), the
quarter sample filter's steps, global motion by more than one point (ffmpeg's way of putting the standard's warping in
powers of two), and DivX's packed B-VOPs (told by its user data, "DivX503b1393p"; Xvid writes it too). 1280x720 from
libxvid at 3 Mbit/s with two B-VOPs decodes at about 350 pictures a second on one thread of this Mac (an M-series, 2026-12-19,
`tools/media/vbench.phi`, the best of a few runs), and 1920x1080 at 6 Mbit/s at about 155; ffmpeg's encoder's with quarter
samples, four vectors and two B-VOPs, about 137 at 1280x720 and 63 at 1920x1080 (quarter samples' filter is most of it). Not yet, each refused by name: data
partitioning (and its reversible codes), static sprites and perspective global motion (4 points), shapes,
scalability, NEWPRED, reduced resolution VOPs, complexity estimation headers, studio profiles, more than 8 bits, and
H.263's "short video header" streams; nor what ffmpeg does for old DivX 5 builds' quarter sample chroma and DivX 5.00's
global motion. A damaged video packet shows the picture before's where it was, and decoding goes on at the next resync marker.

DTS is written from the standard (ETSI TS 102 114: clause 5 and Annex C), its tables read from its own text by
`tools/media/dts_tables.py`. Its subband samples are made in 24 bits as the reference decoder makes them (the step size
times the scale factor kept to 23 bits, each sample to 24), which is what other decoders do; the filter bank works in 64
bits, a minute of 5.1 at 1509 kbit/s decoding in about a second on this Mac (about 57 times real time on one thread).
The standard leaves out two codebooks ("due to its extensive size, this table is not included here"): the ADPCM
prediction coefficients' 4096 vectors and the high frequency subbands' 1024. Without them a subband an encoder coded with
ADPCM prediction (ffmpeg's encoder does with `-dca_adpcm 1`) is decoded without its prediction, which leaves that
subband's sound wrong (`d.guessed` says when), and the high frequency vectors (low bit rates) are left silent, which the
standard allows. A program that has the codebooks under a licence that lets it may give them (`MdDts.Codebooks`).
Not yet: more than five channels in the core (AMODE above 9, refused by name), the extensions' channels and rates (XCH,
XXCH, X96, XBR, XLL, LBR: the core is played), dynamic range and dialogue normalisation (not applied, as ffmpeg doesn't by
default), termination frames' partial last block.

Not yet: VP9's profiles 1 and 3 (4:4:4, 4:2:2 and 4:4:0: refused by name); interlaced video shown as anything but whole frames; AV1's High and
Professional profiles (12 bits, 4:2:2 and 4:4:4) and its large scale tiles and spatial layers; H.264's interlacing (fields, MBAFF), 4:2:2, 4:4:4 and more than 8 bits,
and Baseline's slice groups (FMO); AAC's other profiles (Main,
LTP, LD, xHE-AAC), its coupling channels (left out of the sound) and its blocks of 960 samples;
parametric stereo's phase differences (IPD and OPD: left out, as a baseline decoder may).

Fragmented MP4 (`MdSource`, for Media Source Extensions): `test_media` appends `flower.mp4` made
into a video source and a sound source (`tools/media/fragment_mp4.py`) in pieces that don't fall on
boxes, the two in turn: every picture is the whole file's reference's, every sound sample the whole
file's. Not yet: the store keeps what's removed.

WebM sources (2026-12-19), as Chrome reads them: an initialization segment (the EBML header, then a
Segment's Info and Tracks) and Clusters, whose blocks are taken an element at a time as they come,
so a cluster half appended has its blocks in already; a cluster ends where its size says, or at the
next element that can't be in one. A block's length is its BlockDuration, its track's
DefaultDuration, an Opus packet's own, or the gap before it. Vorbis tracks are passed over (only a
whole file gives its packets' times); Opus's CodecDelay isn't dropped (its 6.5 ms play). `test_media`
appends `flower.webm` and `opus.hybrid.webm` in pieces that don't fall on elements: all 150 VP8
pictures are libvpx's, and every sound sample past the pre-skip is the whole file's.

A source's video may change setup as it goes (another initialization segment: a player changing
quality). Every setup is kept (`m.v_setups`), each video packet's flags say which is its
(`MdMedia.SetupOf`), and `MdVideo.Decode` sets the decoder up again when it reaches a packet of
another, once the pictures of the one before have been taken (it answers `MdVideo.AGAIN` until
then). `test_media` plays three seconds at 224x128 (`flower.low.video.mp4`, made from `flower.mp4`
by macOS's `avconvert -p PresetLowQuality` and `tools/media/fragment_mp4.py`) and the rest at
960x540 through one source, every picture against a browser's decoder's, and again from the start
after a `Reset`. HEVC and AV1 change setup the same way (their hvcC and av1C; until 2026-12-17 only
H.264's was given to its decoder, and HEVC's big pictures came out of the small one's parameter
sets): `test_video` plays a pair of each, 320x180 then 640x360 (`switch.*`, made by
`tools/media/make_video_test.py`), every picture against ffmpeg's. A fragmented MP4 kept as one
file opens with `MdSource.OpenFile`.

## API

| Name | What it is |
|---|---|
| `MediaLib.Start` | Call once, before anything else. `MediaLib.VERSION` is 1 |
| `MdMedia.Open: data length` → | A `ptr<MdMedia>` for the file, or 0 with the reason in `MdMedia.error`. The bytes must stay as they are until `Close`. `length` is a `usz`: a file mapped (`mmap`, `MapViewOfFile`) rather than read in can be of any size, and in a 64-bit program MP4, Matroska, AVI and MPEG's readers read past 4 GB (the others read as far as 4 GB; `m.size` is the whole, `m.length` what a 32-bit count holds) |
| `MdMedia.OpenStart: data length first` → / `MdMedia.More: m upto` → | A file opened in steps: as `Open`, but Matroska is read only as far as `first` bytes in (and its tracks), so a film of gigabytes plays at once; `More` reads on as far as `upto` (no cluster that ends past it, but always one), adding to the lists, and gives false once it's all been read. `m.read_to` says how far it's been. Nothing may read `m`'s lists while `More` runs: they grow and move |
| `m.VideoBytes: p` → / `m.Bytes: p` → / `MdMedia.Past: data n` → | Where a video or sound packet's bytes are (`p.pos` is a `usz`: past 4 GB, it's added as 64 bits), and `data` and `n` bytes past it |
| `MdMedia.Close: m` | Lets it go |
| `MdMedia` | `format` (`MdMedia.MP3`, `WAV`, `WEBM`, `OGG`, `MP4`), `duration_us` (-1 if it can't tell); sound: `has_audio`, `codec`, `rate`, `channels`; video: `has_video`, `vcodec` (`MdMedia.CODEC_VP8`, `CODEC_VP9` ...), `width`, `height`, and its packets `vpackets` (`vcount` of `MdPacket`: `pos`, `size`, `us`, `flags` with `MdMedia.KEY` for a key frame) |
| `m.ReadAudio` → | Decodes the next sound: frames (0 at the end) into `m.pcm`, 16-bit left and right, `m.frames` of them, from `m.audio_us`. In Matroska, MP4 and MPEG TS and PS it keeps to the file's own times: where some of the sound's missing there's silence as long, so what's after it stays in time with the pictures (`test_media_gaps`) |
| `m.SeekAudio: us` | The next `ReadAudio` starts at about that time |
| `MdMedia.Decodes: codec` → | Whether medialib decodes a codec (a container's track of one it doesn't is passed over) |
| `MdVp8.New` → / `MdVp8.Free: d` | A VP8 decoder, which keeps the frames a stream's next frames are made from |
| `d.Decode: frame length` → | 1: a picture (`d.out_y`, `out_u`, `out_v`, rows `d.ys` and `d.uvs` apart, `d.w` by `d.h`); 0: a frame not to show; -1: `d.error` says why |
| `d.ToArgb: pixels` | The picture as `0xAARRGGBB` (BT.601, as libwebp converts) |
| `MdVideo.Open: m` → / `MdVideo.Free: v` | A decoder for `m`'s video, whatever its codec (VP8, VP9, H.264, HEVC, AV1, MPEG-1 and 2, MPEG-4 Part 2: `MdMedia.CODEC_MPEG4`), or 0 (`MdMedia.error`) |
| `v.Decode: packet` → | A packet of `m.vpackets`, in order: how many pictures are ready, or -1 (`v.error` says why: each decoder has its own, as `MdH264`'s, `MdHevc`'s, `MdAv1`'s, `MdVp9`'s, `MdVp8`'s, `MdMpeg2`'s and `MdMpeg4`'s do, so threads that each decode a video don't share one), or `MdVideo.AGAIN`: the packet's of another setup than the last (a Media Source that changed quality) and pictures of the one before are still to take; take them and give it again |
| `v.Setup: config n` → | Another setup (H.264's avcC, HEVC's hvcC, AV1's av1C) for the packets from now on, for a caller that has no `m.v_setups` (a decoder fed copies of packets on another thread): false while pictures of the one before are still to take |
| `v.Peek` → / `v.Take` → | Whether a picture is ready (shown at `v.ahead_us`); taking it: `v.out_y`, `out_u`, `out_v`, rows `v.ys` and `v.uvs` apart, `v.w` by `v.h`, shown at `v.us`, good until the next `Decode`. Pictures come in the order they're shown. `v.bit_depth` is 8 (a byte a sample) or more (10-bit AV1; 10- and 12-bit VP9): each sample a `u16`, and `ys` and `uvs` still count bytes |
| `v.Flush` / `v.Reset` | After the last packet (what the decoder holds back is ready) / before a seek (it goes on from a key frame; a stream that stopped at a packet it couldn't decode starts again too) |
| `v.Spare: packet` → | Whether no other picture needs this packet's, so a player that's behind can leave it undecoded: H.264's and HEVC's packets say (false for the others', which may have such pictures too). What's left is the same to the bit (`test_spare`) |
| `v.ToArgb: pixels` | The picture taken as `0xAARRGGBB`, by the stream's colours (BT.709 or BT.601, video or full range) |
| `v.ArgbReady` / `v.ArgbRows: pixels row0 row1` | `ToArgb` in parts, for a big picture made BGRA on several threads: `ArgbReady` once, then `ArgbRows` for any band of rows, at once on any threads (each writes only its rows). Not for VP8 |
| `MdSource.Media` → | An `MdMedia` for Media Source: nothing in it until its sources have had bytes. Its packets are in a store that grows (`m.data` moves: keep places, not pointers); `m.achanged` and `m.vchanged` are the first sound and video packets put in or taken out since a player last set them to `0xFFFFFFFF`, and `m.vsetup` goes up when the video's setup changes |
| `MdSource.New: m` → / `MdSource.Free: s` | One source of `m`'s bytes (a SourceBuffer): fragmented MP4 or WebM, which its first bytes say |
| `MdSource.OpenFile: bytes length` → | A media file opened whichever way it's laid out: `MdMedia.Open`, or for a fragmented MP4 (what a Media Source was given, kept as one file; a DASH download) an `MdMedia` the whole file was appended to (its bytes copied) |
| `MdMedia.SetupOf: packet.flags` → | Which of `m.v_setups` a video packet is of (1 for the first; 0 in a whole file, which has only `m.v_priv`) |
| `s.Append: bytes n` → | Bytes that came, in any pieces: whole initialization segments (`moov`) and media segments (`moof` and its `mdat`) are taken as they're done; false if they can't be played (`MdMedia.error`). A segment for times already there takes their place |
| `s.ranges`, `s.starts:i`, `s.ends:i` | What it has, in microseconds, in order (SourceBuffer.buffered) |
| `s.Remove: from_us to_us` / `s.Abort` / `s.offset_us` | SourceBuffer's `remove` (video's on to its next key frame), `abort` (a part segment goes), `timestampOffset` |
| `MdH264.New` → / `d.Configure: avcc length` → / `d.Decode: sample length us` → / `d.Take` → | An H.264 decoder by itself (no avcC: Annex B start codes); `d.run_jobs` and `d.idle` as HEVC's |
| `MdMp3.New` → / `d.Frame: data length` → | An MP3 decoder by itself: one frame to `d.pcm` (`d.channels` interleaved, `d.rate`) |

| `MdVorbis.New` → / `d.Header: packet length` → / `d.Decode: packet length` → | A Vorbis decoder by itself: its three headers, then audio packets into `d.pcm` |
| `MdAvif.Decode: data length most` → | An AVIF picture's pixels, `0xAARRGGBB`, a row at a time from the top, `MdAvif.w` by `MdAvif.h` (free them); 0 with the reason in `MdAvif.error`. `MdAvif.ForImg` is the same for imagelib's `Img.avif`. One picture is read at a time: a thread that asks while another's is read waits for it (since 1.2.1; before, two at once got each other's) |
| `MdAvif.OpenMoving: data length most` → / `NextMoving: mv px` → / `CloseMoving: mv` | A moving AVIF or HEIC (an image sequence; `MdAvif.Moves: data length` → says whether it is one), a picture at a time: `NextMoving` draws the next into `px` (`mv.w` by `mv.h`) and gives 1, with `mv.delay` the milliseconds it's shown, 0 at the end, -1 if it broke (`mv.error`). `MdAvif.ImgOpen`, `ImgNext` and `ImgClose` are the same for imagelib's `Img.avif_open`, `avif_next` and `avif_close` |
| `MdDts.New` → / `d.Decode: frame length` → / `MdDts.Free: d` | A DTS decoder by itself: one frame or more (16- or 14-bit words, either end first) into `d.pcm`, left and right; -1 with the reason in `d.error`. `d.guessed`: a frame had ADPCM prediction it couldn't follow. `MdDts.Codebooks: adpcm hf` gives the two codebooks the standard leaves out (ADPCM's 4096 × 4 coefficients times 2^13, as `i16`; the high frequency subbands' 1024 × 32 elements times 24, as `i8`) |
| `MdAac.New` → / `d.Config: asc length` → / `d.Decode: block length` → | An AAC decoder by itself: its AudioSpecificConfig, then raw data blocks into `d.pcm` (1024 frames, or 2048 with SBR). `d.Sniff: block length` first, if the configuration may not say there's SBR |
| `MdAv1Dec.New` → / `MdAv1Dec.Free: d` | An AV1 decoder by itself (a `ptr<MdAv1>`) |
| `MdAv1Dec.Configure: d av1c length` → / `MdAv1Dec.Decode: d sample length us` → | Its setup (an av1C's, from MP4 or WebM: the sequence header), then a temporal unit's OBUs: the pictures ready, or -1 (`d.error`) |
| `MdAv1Dec.Take: d` → / `MdAv1Dec.Reset: d` | The next picture shown: `d.out_y`, `out_u`, `out_v`, rows `d.ys` and `d.uvs` bytes apart, `d.w` by `d.h`, at `d.out_us`, of `d.out_bit_depth` bits (above 8, `u16` samples) (good until the next `Take` or `Decode`) / before a seek (decoding goes on from a key frame) |
| `d.run_jobs` | The program's threads, if it gives them: a `method<ptr<u8> int>` that calls `MdAv1Dec.Job: ctx i` for every `i` below `n`, on any threads at once, and returns when all are done. With it, tiles, the loop filter and the motion field are done at once; without it (0), all on the caller's thread. `MdVideo`'s decoder is `v.av1` |
| `MdVp9Dec.New` → / `MdVp9Dec.Free: d` | A VP9 decoder by itself (a `ptr<MdVp9>`) |
| `MdVp9Dec.Decode: d packet length us` → / `MdVp9Dec.Take: d` → / `MdVp9Dec.Reset: d` | A packet (a frame, or a superframe of several): the pictures ready, or -1 (`d.error`); the next picture shown (`d.out_y`, `out_u`, `out_v`, rows `d.ys` and `d.uvs` bytes apart, `d.w` by `d.h`, at `d.out_us`, of `d.out_bit_depth` bits, good until the next `Take` or `Decode`); before a seek (decoding goes on from a key frame, as after a frame it couldn't decode). `d.run_jobs` and `d.idle` as HEVC's; `MdVideo`'s decoder is `v.vp9` |
| `MdOpus.New` → / `MdOpus.Free: d` | An Opus decoder by itself (every stream of a file: SILK's, CELT's and the state between packets) |
| `d.Head: opushead length` → / `d.Dops: dops length` → | Its setup, from an OpusHead (RFC 7845: Ogg's first packet, Matroska's CodecPrivate) or an MP4's `dOps`: false, with `MdOpus.error`, for one it can't play (channel mapping families other than 0 and 1). Then `d.channels`, `d.pre_skip` (48 kHz samples to drop from the start), `d.gain`, `d.family`, `d.streams` |
| `d.Decode: packet length` → | A packet: frames (to 5760, 120 ms) of left and right into `d.pcm`, at 48 kHz, or -1 (`MdOpus.error`). Mono is given as both sides; more than two channels are mixed to two |
| `d.Reset` / `MdOpus.Samples: packet length` → | Back to a clean start (before a seek, then 80 ms decoded and dropped) / how many 48 kHz samples a packet holds, by its TOC (0 if it's damaged) |

Everything else (`MdMp3Math`, `MdMp3Tables`, `MdMp3Bands`, `MdWebm`, `MdOgg`, `MdMp4`, `MdMdct`,
`MdVp8Tables`, `MdVp8Bool`, `MdVp8Frame`, `MdVp8Mb`, `MdVorbisTables`, `MdVorbisBook`, `MdVorbisFloor`,
`MdVorbisResidue`, `MdVorbisMapping`, `MdAacTables`, `MdSbr`, `MdPs`, `MdSbrTables`, `MdLatm`, `MdMpeg2`, `MdMpeg2Tables`, `MdOpusStream`, `MdOpusRange`, `MdOpusSilk`,
`MdOpusCelt` and the rest of `MdOpus*`, `MdAv1` (the decoder's state) and the rest of `MdAv1*`, `MdVp9` (the decoder's state) and the rest of `MdVp9*` (but `MdVp9Dec` and `MdVp9Vec`), `MdIvf`, `MdH264Tables`, `MdH264Bits`, `MdH264Cabac`,
`MdVorbisResidue`, `MdVorbisMapping`, `MdAacTables`, `MdSbr`, `MdPs`, `MdSbrTables`, `MdLatm`, `MdMpeg2`, `MdMpeg2Tables`, `MdMpeg4`, `MdMpeg4Pic`, `MdMpeg4Tables`, `MdDtsTables`, `MdOpusStream`, `MdOpusRange`, `MdOpusSilk`,
`MdOpusCelt` and the rest of `MdOpus*`, `MdAv1` (the decoder's state) and the rest of `MdAv1*`, `MdH264Tables`, `MdH264Bits`, `MdH264Cabac`,
`MdH264Sps`, `MdH264Pps`, `MdH264Pic`, `MdH264Rec`, `MdH264Loop`, `MdH264Cavlc`) is how it works, and
may change.

## Limits

Each video decoder refuses a picture of more pixels than its `limit`, which a program may change
after making it (`d.limit`, or through `MdVideo`: `v.vp8.limit`, `v.h264.limit`, `v.av1.limit`, `v.vp9.limit`),
so that a small file can't ask for gigabytes:

| Decoder | `limit` unless changed | Also |
|---|---|---|
| VP8 | 16384 by 16384 (the most VP8's 14-bit sizes give) | |
| H.264 | 8192 by 4352 (35,651,584) | at most 1024 macroblocks each way |
| VP9 (`MdVp9Dec.MOST_PIXELS`) | 8192 by 4352 (35,651,584) | at most 65536 each way (`MOST_SIDE`, what VP9's sizes can say) |
| MPEG-4 Part 2 (`MdMpeg4.MOST_PIXELS`; `v.mpeg4.limit`) | 8192 by 4352 (35,651,584), from its video object layer's size | |
| AV1 (`MdAv1Dec.MOST_PIXELS`) | 8192 by 4352 (35,651,584: AV1's levels 6 to 6.3) | at most 16384 by 9216 (`MOST_WIDE`, `MOST_HIGH`) and 4096 tiles (`MOST_TILES`, the specification's most); the widest of the frame's coded and upscaled (superres) widths counts |

A frame past them is refused with a reason (the decoder's `Decode` answers -1) before anything its
size sets is made.

## Where things come from

- MP3's Huffman codes and synthesis window: PDMP3's source (public domain), read by
  `tools/media/mp3_tables.py`, which checks every table is a whole prefix code of the values it
  should hold.
- MPEG audio's Layers I and II: written from ISO/IEC 11172-3 and 13818-3, sharing MP3's filterbank.
- FLAC: written from RFC 9639. ALAC: written from Apple's description and reference decoder
  (github.com/macosforge/alac, Apache License 2.0).
- MPEG-1 and MPEG-2 video: written from the standard (ITU-T H.262), with its code tables read by
  `tools/media/mpeg2_tables.py` from libmpeg2 (Ittiam's, in Android's source; Apache 2.0), which also
  settled dual prime's arithmetic.
- SBR and parametric stereo: their formulas are the standard's (ISO/IEC 14496-3), checked against the
  PacketVideo AAC decoder in Android's source and Ittiam's libxaac (both Apache 2.0); the Huffman
  codebooks, the filter bank's window and the noise, which no formula gives, are read from those two by
  `tools/media/sbr_tables.py`. In floating point, unlike the rest.
- MPEG-4 Part 2: written from the standard (ISO/IEC 14496-2), its code tables read by `tools/media/mpeg4_tables.py`
  from the PacketVideo MPEG-4 decoder in Android's source (Apache 2.0), which checks each set of codes is whole and the
  escapes' largest levels and runs are what the codes give. Where it does as ffmpeg's decoder does (above), that's from
  comparing the two, picture by picture; no ffmpeg code is in it.
- DTS: written from ETSI TS 102 114 (V1.6.1 of 2019, and V1.2.1 of 2002, whose tables are laid out a column each: its
  Huffman books and perfect reconstruction filter are taken from there), its tables read from the two PDFs' own text by
  `tools/media/dts_tables.py`, which checks every Huffman book is a whole prefix code of its levels and the same in both
  where both can be read whole, and the block codes against C.3.2's rule (V.7 has a misprint: 47 for 147).
- AC-3 and E-AC-3: written from ATSC A/52B (the 2005 edition, as the FreeBSD project's
  people.freebsd.org has it), its tables read from its text by `tools/media/ac3_tables.py`, which
  checks each against what's known of it.
- VP8: a key frame is imagelib's decoder (`../image/imagelib/vp8.phi`, its shared methods copied in
  `medialib/vp8.phi`); the frames between follow RFC 6386's reference decoder, its tables copied from
  the RFC, and libvpx where the two differ (a loop filter delta that isn't sent keeps its value).
- Vorbis's floor table: the Vorbis I specification, by `tools/media/vorbis_tables.py`.
- AAC's Huffman codebooks and scalefactor bands: the PacketVideo AAC decoder in Android's source
  (Apache 2.0), by `tools/media/aac_tables.py`, which works each codeword out by doing what its
  decoding functions do (its tables are in a layout of its own) and checks each book is whole.
- H.264: written from the standard (ITU-T H.264, 2024 edition's equations); its tables (CABAC's
  contexts, ranges and states, the scans, normAdjust, the loop filter's alpha, beta and tc0, the
  default scaling lists) from openh264 (Cisco, BSD 2-clause) by `tools/media/h264_tables.py`, which
  checks each against values the standard gives.
- HEVC: ITU-T H.265 (free from <https://www.itu.int/rec/T-REC-H.265>), and for HEIC ISO/IEC 23008-12. The conformance streams
  and pictures it's checked with are the ITU's and Nokia's, and aren't here. ffmpeg, libheif and libx265 are only what it's
  compared with, and what made the small files in `hevccases.phi`; nothing was copied from them.
- AV1: the AV1 Bitstream & Decoding Process Specification (AOMedia, its source at
  github.com/AOMediaCodec/av1-spec): the syntax drafted from its syntax tables by a script and then
  finished by hand, the processes written from its text, its tables read by
  `tools/media/av1_tables.py` (each checked against its dimensions; the default CDFs against
  dav1d's, nothing taken from dav1d), and its inverse DCT program written out step by step by
  `tools/media/av1_dct.py`. The test streams are made here from `flower.mp4`, their
  pictures by dav1d (`tools/media/av1_reference.py`).
- VP9: libvpx's decoder (github.com/webmproject/libvpx, BSD 3-clause), written again in PHI from its
  `vp9/decoder/`, `vp9/common/` and `vpx_dsp/` (what's bit-exact about it is libvpx's: a block whose
  coefficients are all zero counts as a skipped one for the contexts after it, the motion vector
  search stops where libvpx's does, a scaled prediction's place is found as libvpx finds it, and the
  loop filter's masks are libvpx's), with the VP9 specification (v0.6) beside it. Its tables are read
  from libvpx's text and checked by `tools/media/vp9_tables.py`, which also writes out its
  one-dimensional inverse transforms (`vp9dct.phi`) from `vpx_dsp/inv_txfm.c`, each a method for
  ints, i64s (above 8 bits) or vecs. The test streams are made by libvpx's encoder or are its own
  test vectors (`tools/media/make_vp9_test.py`); their pictures are ffmpeg's, which libvpx's decoder
  must give too.
- Opus: libopus's decoder (github.com/xiph/opus, BSD 3-clause), its fixed-point build ported to
  PHI: `opussilk.phi` from `silk/` (the same code libopus's float build decodes SILK with, so its
  samples are libopus's to the bit), `opuscelt.phi` from `celt/` (its 24-bit build, ENABLE_RES24,
  with more precision than libopus's in the post-filter, the inverse MDCT's twiddles and window, the
  band gains and the spreading rotation, which took it from 74 to 82 dB of libopus's float output to
  87 to 89), `opus.phi` and `opusrange.phi` from `src/opus_decoder.c`, `opus.c` and
  `celt/entdec.c`. Their tables are read from libopus's source by `tools/media/opus_silk_tables.py`
  and `opus_celt_tables.py` (which checks the band edges, the pulse cache's bounds, the PVQ table
  against its recurrence and the window against its formula); the MDCT's twiddles and window are
  worked out at the start from `Float`'s functions.
- `tests/media`: MDN's CC0 example files (`flower.webm`, `flower.mp4` and its fragmented
  `flower.video.mp4` and `flower.audio.mp4`, `t-rex-roar.mp3`), a CC0 recording from
  Wikimedia Commons (`philosophy.oga`), an AAC clip made here (`tools/media/make_aac_test.py`), and
  Opus files made here from that recording and made sounds (`tools/media/make_opus_test.py`);
  `sound/`, made sounds in the other sound codecs (`tools/media/make_sound_test.py`).
  `sound/` and `video/` aren't in the repository: make them with that and
  `tools/media/make_video_test.py` (they need ffmpeg; another version of it than 7.1's may make them a
  little differently) before running `test_sound` and `test_video`, which stop without them; and
  `video/`'s MPEG-4 Part 2 files with `tools/media/make_mpeg4_test.py` (ffmpeg with libxvid) before `test_mpeg4`, and
  `sound/`'s DTS files with `tools/media/make_dts_test.py` before `test_dts`.

The AV1, VP9 and Opus test files aren't in the repository, which keeps to code and documents: `test_opus`
needs `make_opus_test.py` run first (with ffmpeg), `test_vp9` and `test_vp9_fuzz` need
`make_vp9_test.py` run first (with ffmpeg and its libvpx, and the network for libvpx's test
vectors: in Lima here, `limactl shell default -- python3 tools/media/make_vp9_test.py`; another
libvpx may make other streams, and their references with them, but `test_vp9_fuzz`'s counts are those
of libvpx 1.16's), and `test_av1` and `test_av1_fuzz` need the files in `tests/media/av1/`, which its
history has (commit 079345a, on the branch `formats`).
