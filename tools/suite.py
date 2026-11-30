#!/usr/bin/env python3
"""A library's everyday tests as one program (docs/testing.md): makes FOLDER/suite.phi, which calls
each test_NAME.phi's SuiteMain in turn. A test that's still a program (`phi.TestX:Program`, its main
code ending with `exit 0;`) is made a library first: `phi.TestX:Library` whose [SuiteMain] is that
code (the variables it declares stay the class's, as they were the program's).

    python3 -I tools/suite.py libs/web           # after adding or renaming a test
    python3 -I tools/suite.py libs/web --dry     # what it would do
    python3 -I tools/suite.py libs/web --release # the release tests (release_NAME.phi), as release_suite.phi
"""
import os
import re
import sys

# a declaration at the class's own level: TYPE NAME, with an array size, a value, or neither
DECL = re.compile(r"^\t(?P<type>[A-Za-z_][\w.]*(?:<[^>]*>)?)\s+(?P<name>[A-Za-z_]\w*)(?P<rest>(?:\[[^\]]*\])?(?::[^#]*?)?)?;\s*(?P<note>#.*)?$")
NOT_TYPES = {"call", "if", "elif", "else", "while", "log", "exit", "return", "free", "throw", "break", "continue", "is"}
SPLIT = re.compile(r"'[^']*'|[^\s']+")     # a value's words: numbers, and texts that may have spaces in them
LITERAL = re.compile(r"-?\d[\w.]*|-?\d+\.\d+|'[^']*'|true|false|\[\d+\]|0x[0-9A-Fa-f]+")


def zero(typ):
    if typ in ("f64", "f32"):
        return "0.0"
    if typ == "bln":
        return "false"
    if typ == "str":
        return "''"
    return "0"


folder = sys.argv[1]
dry = "--dry" in sys.argv
# --release: the release tests (release_NAME.phi) as release_suite.phi, the same way
release = "--release" in sys.argv
prefix = "release_" if release else "test_"
names = sorted(f[:-4] for f in os.listdir(folder) if re.fullmatch(prefix + r"[a-z0-9_]+\.phi", f) and f != "release_suite.phi")
calls = []
uses = []
for name in names:
    path = os.path.join(folder, name + ".phi")
    lines = open(path).read().split("\n")
    done = [i for i, l in enumerate(lines) if re.match(r"phi\.(\w+):Library\s*$", l)]
    if done and any(l.strip() == "[SuiteMain]" for l in lines):
        # (a test made a library already)
        cls = re.match(r"phi\.(\w+):Library", lines[done[0]]).group(1)
        calls.append((name, cls))
        uses.append("use %s;" % name)
        print("%-28s %-22s (a library already)" % (name, cls))
        continue
    head = [i for i, l in enumerate(lines) if re.match(r"phi\.(\w+):Program\s*$", l)]
    if len(head) != 1:
        sys.exit("%s: not one :Program class" % name)
    h = head[0]
    cls = re.match(r"phi\.(\w+):Program", lines[h]).group(1)
    if lines[h + 1].strip() != "{":
        sys.exit("%s: no { after the class" % name)
    closes = [i for i in range(h + 2, len(lines)) if lines[i] == "}"]
    if not closes:
        sys.exit("%s: no } ending the class" % name)
    close = closes[0]

    # The class's own statements, wherever they are among its methods, are the program's main
    # code, in the order they're written: they become SuiteMain. What it declares is the
    # class's, which its methods use: a constant stays as it is; a variable set to a literal
    # (or several, an array's values, or nothing) stays as it is; one set from an expression
    # starts as nothing and is set where it was declared, so the order stays. Methods stay
    # where they are, each with the comment above it.
    fields, kept, methods, waiting = [], [], [], []
    inside = False
    for l in lines[h + 2:close]:
        if inside:
            methods.append(l)
            if re.match(r"\t\[end\b", l):
                inside = False
            continue
        if not l.strip() or l.lstrip().startswith("#"):
            waiting.append(l)       # (a blank line or a comment: it goes with what comes next)
            continue
        if re.match(r"\t\[[A-Za-z_]", l):
            methods += waiting + [l]
            waiting = []
            inside = not re.match(r"\t\[[^\]]*\].*\[end\b", l)
            continue
        if re.match(r"\tconst\s", l):
            fields += [w for w in waiting if w.strip()] + [l]
            waiting = []
            continue
        m = DECL.match(l)
        if not m or m.group("type") in NOT_TYPES:
            kept += waiting + [l]
            waiting = []
            continue
        typ, var, rest = m.group("type"), m.group("name"), m.group("rest") or ""
        written = rest[1:].strip() if rest.startswith(":") else ""
        words = SPLIT.findall(written)
        if not rest.startswith(":") or LITERAL.fullmatch(written) or (words and all(LITERAL.fullmatch(w) for w in words)):
            fields += [w for w in waiting if w.strip()] + [l]
            waiting = []
            continue
        fields.append("\t%s %s: %s;" % (typ, var, zero(typ)) + ("    " + m.group("note") if m.group("note") else ""))
        kept += waiting + ["\t%s is %s;" % (var, written)]
        waiting = []
    kept += waiting
    while kept and not kept[-1].strip():
        kept.pop()
    while kept and not kept[0].strip():
        kept.pop(0)
    body = kept
    run = fields + ([""] if fields else [])
    run += ["\t# (what was the program's main code: suite.phi calls it)", "\t[SuiteMain]"]
    # (exit 0 in the main code ended the program: now it ends the test)
    kept = [re.sub(r"^(\t+)exit 0;$", r"\1return;", l) for l in kept]
    if kept and kept[-1] == "\treturn;":
        kept.pop()
        while kept and not kept[-1].strip():
            kept.pop()
    run += [("\t" + l) if l.strip() else l for l in kept]
    run += ["\t[end]"]
    if methods and methods[0].strip():
        run.append("")
    out = lines[:h] + ["phi.%s:Library" % cls, "{"] + run + methods + lines[close:]
    # (the suite's start parameters are its own: a test gets what comes after --)
    out = [l.replace("(OS.Arguments)", "(Suite.Arguments)") for l in out]
    if not dry:
        open(path, "w").write("\n".join(out))
    calls.append((name, cls))
    uses.append("use %s;" % name)
    print("%-28s %-22s main code %d lines" % (name, cls, len(body)))

table = []
for name, cls in calls:
    table.append("\tif (Wanted: '%s')" % name)
    table.append("\t\tcall Begin: '%s';" % name)
    table.append("\t\tcall %s.SuiteMain;" % cls)
    table.append("\t\tcall Finish: '%s';" % name)
    table.append("\t;;")

suite = """# The library's everyday tests as one program, built once for each system: each test_NAME.phi is a
# library whose SuiteMain is what it checks, called here in turn between two lines that say which it is
# ("=== suite begin NAME" and "=== suite end NAME"); build.ps1 splits what it prints at them and
# compares each test's part with its NAME.expected. A test that stops the program (a crash, or its
# exit 1) has a begin and no end: the tests after it haven't run.
#
#   suite                          every test
#   suite test_css test_page_mse   the tests whose names start with those
#   suite --from test_page         that test (the first whose name starts so) and those after it
#   suite test_js262 -- LIST       what comes after -- is the tests' own start parameters
#
# Made by tools/suite.py (docs/testing.md); the list below is its: run it again after adding a test.
%s

phi.Suite:Program
{
	call Args;
%s
	log '=== suite done\\n';
	exit 0;

	str words[64];
	int count: 0;
	bln from: false;            # --from: the first wanted starts a run of all after it
	bln going: false;
	ptr<u8> rest: '';           # what comes after --: the tests' own parameters

	# what a test is given as its start parameters (what OS.Arguments was when it was a program)
	[Arguments: : ptr<u8>]
	[end: rest]

	# the start parameters, split at spaces, up to --
	[Args]
		rest is '';                 # (set here: what's declared after the exit above is never run past)
		ptr<u8> a: (OS.Arguments);
		if a is 0 return;
		str word: '';
		int i: 0;
		while true
			chr c: a:i as chr;
			if c is 0 or c is ' '
				if word.len > 0
					if word is '--'
						# (the rest, from after its space)
						if c is ' '
							rest is a + i + 1;
						;;
						return;
					;;
					elif word is '--from'
						from is true;
					;;
					elif count < 64
						words:count is word;
						count++;
					;;
				;;
				word is '';
				if c is 0
					break;
				;;
			;;
			else
				word++ c;
			;;
			i++;
		;;
	[end]

	[Wanted: ptr<u8> name: 0;]
		if count is 0 return true;
		if going return true;
		while int k: 0; k < count; k++;
			if (Starts: name words:k)
				if from
					going is true;
				;;
				return true;
			;;
		;;
	[end: false]

	[Starts: ptr<u8> name: 0; ptr<u8> what: 0;]
		int k: 0;
		while what:k is not 0
			if name:k is not what:k return false;
			k++;
		;;
	[end: true]

	[Begin: ptr<u8> name: 0;]
		log '=== suite begin ' name '\\n';
	[end]

	[Finish: ptr<u8> name: 0;]
		log '\\n=== suite end ' name '\\n';
	[end]
}
""" % ("\n".join(uses), "\n".join(table))
if not dry:
    open(os.path.join(folder, "release_suite.phi" if release else "suite.phi"), "w").write(suite)
print("%d tests" % len(calls))
