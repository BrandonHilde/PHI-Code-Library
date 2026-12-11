# Testing

How the libraries are tested: what a test is, how they're built and run, how to add one, and what
to run when. `conventions.md` says what the tests are *for* (the everyday and release tiers, and
nothing running over 3 minutes during development); this is how they work.

## What a test is

A test is a PHI file that prints what it found, and a `.expected` file beside it holding what it
must print. A run passes when the two are the same, after each line's trailing spaces and the blank
lines at each end are taken off. Anything a test checks, it checks by printing: a count of cases
that passed, a CRC of decoded pixels, the lines a page's script logged.

There are three kinds, by where they are:

| Kind | Files | What it proves | How it's built |
|---|---|---|---|
| Internal | `libs/NAME/test_*.phi`, beside the library's source | The source works; these can reach the library's own modules | From the library's source |
| Compiled | `libs/NAME/tests/use/test_*.phi` | The `.philib` works alone, with only its API | Against `dist/NAME.philib` |
| Release | `libs/NAME/release_*.phi` | The full sets: every size, thousands of fuzzed cases, stress | From source, only with `-Release`; one program too, `release_suite.phi` |

Where outside evidence exists, the expected output comes from it, never from our own code's first
answer: Brave for weblib's pages (PHI-OS's `tools/mouse_ref.py` prints what a page logged in
headless Brave), libvpx and Brave's WebCodecs for VP8 and H.264, Apple's decoders for MP3 and AAC.
A `.expected` is saved only after it's been read and understood.

## The suite: a library's tests as one program

A test of a library's source builds the whole library into itself. weblib's 42 internal tests,
each its own program, compiled weblib 42 times for each system: about 62 MB of assembly a time.
On this Mac that was about 31 minutes for macOS and 56 for Linux's two targets, before a test had
told us anything. So every library's everyday tests are one program, `suite.phi`, built once for
each system (weblib's since 2026-11-28, all nine since 2026-11-30: no test is a program of its own):

| weblib's 42 tests (2026-11-28, Mac with Lima) | One program each | The suite |
|---|---|---|
| macOS | about 31 min | 78 s (62 s to build, 16 s to run) |
| 64-bit Linux | about 56 min, both | 145 s (18 s, 127 s) |
| 32-bit Linux | | 278 s (16 s, 262 s) |

(Linux's programs are x86, and Lima's machine here is ARM: they run under emulation, which is most
of what's left.)

All nine libraries' everyday tests, on macOS and both Linuxes (2026-11-30): 23 minutes, of which
under one is building. imagelib's 12 tests build in 4 s for a system where each took that much
alone; what's left is running them, 3 s on the Mac, 160 s on emulated 64-bit Linux and 345 s on
32-bit.

**What a test may not do, since others follow it in the same program:** end the program when it
has passed (`exit 0`: a test's `SuiteMain` returns, and so does a runner several tests share, such
as `ImgTestCases.Run`), or leave something the next test would see changed. `tools/suite.py` makes
a test that was a program into a library: its main code, wherever it is among its methods, becomes
`SuiteMain`; what that code declares stays the class's.

**How it works.** Each `test_NAME.phi` is a library, `phi.TestName:Library`, whose `[SuiteMain]`
is what the test does. `suite.phi` is a program that `use`s every test and calls each one's
`SuiteMain` in turn, printing a line before and after:

```
=== suite begin test_page_mse
...what the test printed...
=== suite end test_page_mse
```

`build.ps1` builds `suite.phi` once for each system, runs it once, splits what it printed at those
lines, and checks each test's part against its `.expected`, as it would a program's.

**Start parameters** choose the tests:

```
build/suite.macos/suite                          every test
build/suite.macos/suite test_css test_page_mse   the tests whose names start with those
build/suite.macos/suite --from test_page         that test and every one after it
build/suite.macos/suite test_js262 -- LIST       after --: the tests' own start parameters
```

A test that used to read its program's start parameters reads `Suite.Arguments`, which is what
came after `--` (test_js262 takes a test262 list that way).

**When a test fails.** Its output didn't match: it's run once more by itself (no new build), and
if it still doesn't match, what it printed is saved as `test_NAME.SYSTEM.actual` and the run fails.
If it matches by itself, it passes, and the run says so at its end ("passed only by themselves"),
with what it printed among the others kept as `test_NAME.SYSTEM.first.actual`: the tests share a
program, so something an earlier one left behind is worth a look (it was memory, once: see
phi-notes.md, 2026-12-10).
It stopped the program (a crash, a hang past the time limit, an `exit 1`): its begin line has no
end. It's reported with what it had printed, and the suite is started again with the tests after
it, so one crash doesn't hide the rest. The crash still has to be fixed, and after the fix the run
is repeated anyway.

**What the tests share.** They run one after another in one process, so what one leaves behind the
next one sees: weblib is started once (`Weblib.Start` does nothing the second time), and anything
global stays. A test mustn't depend on running first, or on another having run. One that passes by
itself and fails in the suite (or the other way round) has found something left over: that's a bug
to find, not a flaky test. To see which, run it alone: `suite test_NAME`.

**Making the suite.** `tools/suite.py` writes `suite.phi` from the test files:

```
python3 -I tools/suite.py libs/web          # after adding, renaming or removing a test
python3 -I tools/suite.py libs/web --dry    # what it would do
python3 -I tools/suite.py libs/web --release   # its release tests, as release_suite.phi
```

It also turns a test that's still a program into a library: its main code (up to its `exit 0;`)
becomes `SuiteMain`, an `exit 0` inside it becomes `return`, the variables the main code declared
stay the class's (its functions use them), and `OS.Arguments` becomes `Suite.Arguments`.

Every library's internal tests are a suite, and so are the release tests of the four libraries
that have them (core 3, font 3, image 9, web 4: `release_suite.phi`, which `build.ps1 -Test
-Release` builds and checks the same way). On this Mac (2026-11-30): core's three in 2 s, image's
nine in 44 s, web's four in 20 s after 56 s of building. A compiled test (`tests/use/`) is one
program a library already.

**weblib's `release_js_limits` passes only by itself as a 32-bit program** (found 2026-12-11 on
the Linux PC; so before then, hidden by its failing alone too): after `release_html_perf` in the
same program, "a deep rope" is a `RangeError`. It isn't a leak. The test is sized to sit near a
32-bit heap's 128 MB when it has the heap to itself (118 MB after the rope), and
`release_html_perf` leaves 6 MB of names weblib keeps for good (`WlAtoms`: an atom is never freed,
and one of its shapes makes 100,000 attribute names), with some 12 MB of the heap's free memory in
pieces smaller than the 1.1 MB regions `WlAlloc` asks for. (It left 6 MB of its own buffers too,
which it now frees; that alone wasn't enough.) Even with nothing left behind, the four together
pass by under 1 MB. To settle after PHI 1.2: the suite's order, or a collection in the engine when
a region is refused.

**fontlib's three release tests fail, and did as programs of their own** (found 2026-11-30, by
running the suite and then the same tests alone at the commit before): `tests/ttf/release.bin`
was made before fontlib read OpenType CFF, so its rules say `tag-otto` is refused for "CFF
outlines, which aren't read yet" where fontlib now says "an OpenType font with no CFF table" (as
the everyday `cases.txt`, made again since, also says), and `release_ttf_fuzz.expected` has no
count of bitmaps; `tests/raster/release.bin` isn't in the repository and `release_raster` has no
`.expected`. They need `tools/font/make_font_tests.py --release` and `make_raster_tests.py
--release` run where fontTools, freetype-py and uharfbuzz are installed (not this Mac), and the
two `.expected` files read again.

## Writing a test

For a library with a suite (weblib):

```
# What it checks, and against what (the reference, and how its expected output was made).
use weblib;

phi.TestThing:Library
{
	[SuiteMain]
		call Weblib.Start: 900000;
		...
		log 'the thing: ' result '\n';
	[end]
}
```

then `test_thing.expected`, then `python3 -I tools/suite.py libs/web`, then
`.\build.ps1 web -Test -Only test_thing`. For any other library, a test is a program:
`phi.TestThing:Program`, its checks, and `exit 0;`.

- Output is ASCII (`phi test` decodes it by the console's code page).
- Print what's checked, not only "ok": a count, a CRC, the first case that differs.
- A test that loads a page in weblib runs the page's clock itself: `Page.Tick` for timers and
  `Page.Frame` for animation frames and media (a host calls both; a test that skips `Frame` never
  pumps `<video>`).
- Files a test reads are under its folder's `tests/` (`tests/page/` for weblib's pages). A test can
  serve another library's test data rather than copy it (test_page_mse serves medialib's media).
- Don't save a `.expected` through PowerShell's `>`, which re-encodes it.

## What to run, and when

| When | Run | About |
|---|---|---|
| Working on one thing | `.\build.ps1 web -Test -Only test_page_mse` (Mac only) | 4 to 5 min, most of it building the libraries |
| Before a commit | `PHI_LINUX_RUN=lima pwsh ./build.ps1 web -Test` (Mac and Linux) | 14 min for weblib with everything it needs |
| Another library | `.\build.ps1 NAME -Test` | `conventions.md` has each one's time |
| Near a release | `.\build.ps1 -Test -Release` | long: the release tier |

`build.ps1` builds each library it tests (and what it needs) first, into `dist/`, and copies the
`.philib` files beside the tests. It takes one library name a run.

**Which systems.** On a Mac: macOS, and both Linux targets when `PHI_LINUX_RUN` names a Linux
machine (`lima`: Lima's `default`, which sees this Mac's files at the same paths). On Linux, Linux's
two; on Windows, Windows's two. One virtual machine at a time on an 8 GB Mac: stop Lima before
starting the Windows machine, and the other way round.

**Don't change a library's sources or tests while its tests run**: the run builds from them as it
goes, and what passed would be a mix of before and after.

## What a run leaves

- `build/suite.SYSTEM/` (the suite's builds) and `build/test_NAME.SYSTEM/` (a program test's).
  They're made again each run.
- `test_NAME.SYSTEM.actual`: what a failing test printed. A test that failed once and passed when run
  again leaves `test_NAME.SYSTEM.first.actual` (program tests): worth reading, since a test that
  passes only the second time is telling you something.
- `.actual` files aren't committed.
