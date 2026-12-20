#!/usr/bin/env python3
"""Makes libs/web/js/builtins/temporaljs.phi from temporal.js and temporal_data.js in that folder: the
script as PHI text, which JsTemporal runs the first time a script looks at Temporal.

    python3 tools/web/make_temporal.py           makes temporaljs.phi
    python3 tools/web/make_temporal.py --data    first makes temporal_data.js again, then temporaljs.phi
    python3 tools/web/make_temporal.py --calendars   first makes temporal_calendars.js again (needs node)

temporal_data.js holds the time zones of the IANA database, as the compiled zone files in
/usr/share/zoneinfo have them (macOS and Linux both do): for each zone, each change of its offset from
UTC (its history, from its local mean time on), and the POSIX TZ rule that ends the file, which gives the
changes after the last one written. The changes the rule makes anyway are left out. A name that is only
a link to another zone (tzdata.zi's "L" lines) is written as NAME=TARGET.

With --calendars it also writes temporal_calendars.js again: the calendars that are tables, not
arithmetic, as ICU has them, read through Node's Temporal (node 23 or later, on the PATH): the Chinese and
Korean (Dangi) years from 1600 to 2400, the Umm al-Qura years 1300 to 1600 AH (ICU's table; outside
it, ICU and this use the civil calendar's arithmetic), and the Persian years ICU takes out of the 33-year
rule's leap years. Each year is its months' lengths as bits (1 for
30 days, the first month highest) in base 32, then a letter: A for no leap month, B if the first month
is the leap one, C the second...

A zone is one line, NAME|OFFSETS|CHANGES|RULE:
  OFFSETS  the offsets it has had, in seconds east of UTC, in base 36, separated by ","; the first is
           the one before its first change
  CHANGES  each change: a letter (A for the first offset, B for the second...), then the seconds since the
           change before (since 1970 for the first), in base 32 with the digits 0-9 a-v; a "-" before
           those digits when it's negative (the first change can be before 1970)
  RULE     the POSIX TZ rule, or "" if there is none
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import js_to_phi  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'libs', 'web', 'js', 'builtins')
ZONEINFO = '/usr/share/zoneinfo'
DIGITS32 = '0123456789abcdefghijklmnopqrstuv'
DIGITS36 = '0123456789abcdefghijklmnopqrstuvwxyz'


def base(n, digits):
    neg = n < 0
    n = abs(n)
    b = len(digits)
    out = ''
    while True:
        out = digits[n % b] + out
        n //= b
        if n == 0:
            break
    return ('-' if neg else '') + out


def read_tzif(path):
    data = open(path, 'rb').read()
    if not data.startswith(b'TZif'):
        return None

    def header(at):
        return struct.unpack('>6l', data[at + 20:at + 44])

    isutcnt, isstdcnt, leapcnt, timecnt, typecnt, charcnt = header(0)
    v1 = 44 + timecnt * 5 + typecnt * 6 + charcnt + leapcnt * 8 + isstdcnt + isutcnt
    if data[4:5] < b'2':
        raise SystemExit('%s: only a version 1 file' % path)
    isutcnt, isstdcnt, leapcnt, timecnt, typecnt, charcnt = header(v1)
    at = v1 + 44
    times = list(struct.unpack('>%dq' % timecnt, data[at:at + timecnt * 8]))
    at += timecnt * 8
    idx = list(data[at:at + timecnt])
    at += timecnt
    types = []
    for k in range(typecnt):
        utoff, isdst, abbr = struct.unpack('>lBB', data[at + k * 6:at + k * 6 + 6])
        types.append(utoff)
    at += typecnt * 6 + charcnt + leapcnt * 12 + isstdcnt + isutcnt
    footer = data[at:].strip(b'\n').decode('ascii')
    # the offset before the first change: the first type that isn't daylight time (RFC 8536 3.2), which
    # is type 0 in the files zic writes
    first = types[0]
    changes = [(t, types[i]) for t, i in zip(times, idx)]
    return first, changes, footer


# ---- POSIX TZ rules, to see which changes a rule makes anyway ----

def parse_rule(text):
    i = 0

    def name():
        nonlocal i
        if text[i] == '<':
            j = text.index('>', i)
            s = text[i + 1:j]
            i = j + 1
            return s
        j = i
        while i < len(text) and text[i].isalpha():
            i += 1
        return text[j:i]

    def number():
        nonlocal i
        j = i
        while i < len(text) and text[i].isdigit():
            i += 1
        return int(text[j:i])

    def clock():
        nonlocal i
        sign = 1
        if text[i] in '+-':
            sign = -1 if text[i] == '-' else 1
            i += 1
        s = number() * 3600
        if i < len(text) and text[i] == ':':
            i += 1
            s += number() * 60
            if i < len(text) and text[i] == ':':
                i += 1
                s += number()
        return sign * s

    def when():
        nonlocal i
        w = {}
        if text[i] == 'M':
            i += 1
            w['month'] = number()
            i += 1
            w['week'] = number()
            i += 1
            w['weekday'] = number()
        elif text[i] == 'J':
            i += 1
            w['julian'] = number()
        else:
            w['day'] = number()
        w['time'] = 7200
        if i < len(text) and text[i] == '/':
            i += 1
            w['time'] = clock()
        return w

    r = {'std': name()}
    r['stdOffset'] = -clock()
    if i < len(text) and text[i] != ',':
        r['dst'] = name()
        r['dstOffset'] = -clock() if i < len(text) and text[i] != ',' else r['stdOffset'] + 3600
    if i < len(text) and text[i] == ',':
        i += 1
        r['start'] = when()
        i += 1
        r['end'] = when()
    return r


def days_from_civil(y, m, d):
    y -= 1 if m <= 2 else 0
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def is_leap(y):
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def change_at(w, year, offset):
    if 'month' in w:
        first = days_from_civil(year, w['month'], 1)
        wd = (first + 4) % 7
        day = first + (w['weekday'] - wd + 7) % 7 + (w['week'] - 1) * 7
        nxt = days_from_civil(year + 1, 1, 1) if w['month'] == 12 else days_from_civil(year, w['month'] + 1, 1)
        while day >= nxt:
            day -= 7
    elif 'julian' in w:
        day = days_from_civil(year, 1, 1) + w['julian'] - 1
        if w['julian'] >= 60 and is_leap(year):
            day += 1
    else:
        day = days_from_civil(year, 1, 1) + w['day']
    return day * 86400 + w['time'] - offset


def rule_changes(r, year):
    """the changes the rule makes in a year: (time, offset after), in order"""
    if 'start' not in r:
        return []
    a = change_at(r['start'], year, r['stdOffset'])
    b = change_at(r['end'], year, r['dstOffset'])
    return sorted([(a, r['dstOffset']), (b, r['stdOffset'])])


def trim(changes, footer):
    """leaves out the changes at the end that the rule makes anyway"""
    if not footer:
        return changes
    r = parse_rule(footer)
    if 'start' not in r:
        # a rule with no changes: the last change is the one to its offset, which stays
        return changes
    made = set()
    for y in range(1900, 2100):
        for c in rule_changes(r, y):
            made.add(c)
    n = len(changes)
    while n > 1 and changes[n - 1] in made and changes[n - 2][1] in (r['stdOffset'], r['dstOffset']):
        # the one before must leave the zone on the rule too: the offset the rule says for that time
        n -= 1
    return changes[:n]


# zones the "rearguard" form of the database (which macOS has) keeps as zones of their own, and its main
# form has made links since 2024b, as ICU (and so other browsers) has them
REARGUARD_LINKS = {
    'CST6CDT': 'America/Chicago', 'EST5EDT': 'America/New_York', 'MST7MDT': 'America/Denver',
    'PST8PDT': 'America/Los_Angeles', 'EST': 'America/Panama', 'MST': 'America/Phoenix', 'HST': 'Pacific/Honolulu',
}


def links():
    found = dict(REARGUARD_LINKS)
    for line in open(os.path.join(ZONEINFO, 'tzdata.zi')):
        if line.startswith('L '):
            _, target, name = line.split()
            found[name] = REARGUARD_LINKS.get(target, target)
    return found


def make_data():
    import zoneinfo
    names = sorted(zoneinfo.available_timezones())
    linked = links()
    lines = []
    total = 0
    for name in names:
        if name in ('Factory', 'localtime', 'posixrules') or name.startswith('posix/') or name.startswith('right/'):
            continue
        if name in linked:
            target = linked[name]
            while target in linked:
                target = linked[target]
            lines.append('%s=%s' % (name, target))
            continue
        z = read_tzif(os.path.join(ZONEINFO, name))
        if z is None:
            continue
        first, changes, footer = z
        changes = trim(changes, footer)
        # leave out changes that don't change the offset
        kept = []
        last = first
        for t, off in changes:
            if off != last:
                kept.append((t, off))
                last = off
        offsets = [first]
        for t, off in kept:
            if off not in offsets:
                offsets.append(off)
        enc = []
        prev = 0
        for t, off in kept:
            enc.append(chr(65 + offsets.index(off)) + base(t - prev, DIGITS32))
            prev = t
        line = '%s|%s|%s|%s' % (name, ','.join(base(o, DIGITS36) for o in offsets), ''.join(enc), footer)
        total += len(kept)
        lines.append(line)
    out = ['// Made by tools/web/make_temporal.py --data: the time zones of the IANA database (as',
           '// /usr/share/zoneinfo has them). Run that to remake it; it says what the lines are.',
           'var ZONE_DATA = (']
    for line in lines:
        out.append('  "%s\\n" +' % line)
    out.append('  "");')
    open(os.path.join(HERE, 'temporal_data.js'), 'w', encoding='utf-8').write('\n'.join(out) + '\n')
    print('temporal_data.js: %d names, %d changes, %d bytes' % (len(lines), total, sum(len(x) for x in lines)))


NODE_TABLES = r"""
function years(cal, first, last) {
  const out = [];
  const start = Temporal.PlainDate.from({ calendar: cal, year: first, month: 1, day: 1 }).withCalendar("iso8601");
  for (let y = first; y <= last; y++) {
    const d = Temporal.PlainDate.from({ calendar: cal, year: y, month: 1, day: 1 });
    let bits = 0, leap = 0;
    for (let m = 1; m <= d.monthsInYear; m++) {
      const md = Temporal.PlainDate.from({ calendar: cal, year: y, month: m, day: 1 });
      bits = bits * 2 + (md.daysInMonth === 30 ? 1 : 0);
      if (md.monthCode.endsWith("L")) leap = m;
    }
    out.push(bits.toString(32) + String.fromCharCode(65 + leap));
  }
  return [start.year, start.month, start.day, out];
}
const r = {};
r.CHINESE = years("chinese", 1600, 2400);
r.DANGI = years("dangi", 1600, 2400);
r.UMALQURA = years("islamic-umalqura", 1300, 1600);
const nonLeap = [];
for (let y = -1000; y <= 20000; y++) {
  const icu = Temporal.PlainDate.from({ calendar: "persian", year: y, month: 1, day: 1 }).inLeapYear;
  if (!icu && ((25 * y + 11) % 33 + 33) % 33 < 8) nonLeap.push(y);
}
r.PERSIAN = nonLeap;
console.log(JSON.stringify(r));
"""


def make_calendar_data():
    import json
    import subprocess
    out = subprocess.run(['node', '-e', NODE_TABLES], capture_output=True, text=True, check=True).stdout
    r = json.loads(out)
    firsts = {'CHINESE': 1600, 'DANGI': 1600, 'UMALQURA': 1300}
    lines = ['// Made by tools/web/make_temporal.py --calendars: the calendars that are tables, as ICU has',
             '// them (read through Node). Run that to remake it; it says what the lines are.']
    for name in ('CHINESE', 'DANGI', 'UMALQURA'):
        y, m, d, years = r[name]
        lines.append('var %s_FIRST = %d;' % (name, firsts[name]))
        lines.append('var %s_START = [%d, %d, %d];' % (name, y, m, d))
        lines.append('var %s_DATA = (' % name)
        for i in range(0, len(years), 16):
            lines.append('  "%s " +' % ' '.join(years[i:i + 16]))
        lines.append('  "");')
    lines.append('// the Persian years the 33-year rule makes leap years and ICU doesn\'t (the next year is one instead)')
    lines.append('var PERSIAN_NOT_LEAP = [')
    for i in range(0, len(r['PERSIAN']), 16):
        lines.append('  %s,' % ', '.join(str(y) for y in r['PERSIAN'][i:i + 16]))
    lines.append('];')
    open(os.path.join(HERE, 'temporal_calendars.js'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print('temporal_calendars.js: %d bytes' % sum(len(x) + 1 for x in lines))


def make_phi():
    script = open(os.path.join(HERE, 'temporal.js'), encoding='utf-8').read().split('\n')
    data = open(os.path.join(HERE, 'temporal_data.js'), encoding='utf-8').read().split('\n')
    data += open(os.path.join(HERE, 'temporal_calendars.js'), encoding='utf-8').read().split('\n')
    lines = []
    for line in script:
        if line.strip() == '// @data':
            lines += data
        else:
            lines.append(line)
    js_to_phi.make(lines, 'temporaljs.phi', 'JsTemporalJs', 'make_temporal.py from temporal.js and temporal_data.js')


if '--data' in sys.argv:
    make_data()
if '--calendars' in sys.argv:
    make_calendar_data()
make_phi()
