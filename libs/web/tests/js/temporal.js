// Temporal, as pages use it, and how it loads: the first thing here is Date.prototype.toTemporalInstant,
// before anything has looked at Temporal, then Temporal itself, then Intl formatting Temporal's values.
// What it logs was checked against Node.js 26 (V8 and ICU); it differs where ICU puts a narrow space
// before AM and PM and this a plain space, and in the since() on line 5, where Node gives P47M1W: the
// difference is 47 months exactly, and test262's exact-multiple-of-larger-unit tests (which Node fails)
// say that rounding up to weeks adds no week to it.
const i = new Date(Date.UTC(2026, 10, 21, 15, 4, 5, 123)).toTemporalInstant();
console.log(i.toString(), i.epochNanoseconds, typeof Temporal, Object.prototype.toString.call(Temporal));
console.log(Object.getOwnPropertyNames(Temporal).sort().join());
const d = Temporal.PlainDate.from("2024-01-31");
console.log(d.add({ months: 1 }).toString(), d.add({ months: 1 }, { overflow: "constrain" }).day, d.dayOfWeek, d.weekOfYear, d.inLeapYear);
try { d.add({ months: 1 }, { overflow: "reject" }); } catch (e) { console.log(e.constructor.name); }
console.log(d.until("2026-03-15", { largestUnit: "years" }).toString(), d.since("2020-02-29", { largestUnit: "months", smallestUnit: "weeks", roundingMode: "ceil" }).toString());
const dur = Temporal.Duration.from({ hours: 25, minutes: 90, seconds: 1.5e9, milliseconds: 1 });
console.log(dur.toString(), dur.total("days"), dur.round({ largestUnit: "years", relativeTo: "2024-02-29" }).toString());
console.log(Temporal.Duration.compare({ months: 1 }, { days: 30 }, { relativeTo: d }), Temporal.Duration.from("P1Y2M3W4DT5H6M7.008009010S").toString());
const z = Temporal.ZonedDateTime.from("2026-03-08T02:30[America/New_York]");
console.log(z.toString(), z.hoursInDay, z.offset, z.getTimeZoneTransition("previous").toString());
console.log(Temporal.ZonedDateTime.from("1883-11-18T12:00[America/New_York]").offset, z.withTimeZone("Asia/Kolkata").toString({ smallestUnit: "minute" }));
const fall = Temporal.ZonedDateTime.from("2026-11-01T01:30-05:00[America/New_York]");
console.log(fall.toString(), fall.add({ hours: 1 }).toString(), fall.with({ hour: 1 }, { offset: "prefer" }).toString());
console.log(Temporal.PlainDateTime.from("2026-11-21T15:04:05.123456789").round({ smallestUnit: "minute", roundingIncrement: 15 }).toString());
console.log(Temporal.PlainTime.from("23:59:59.999").add({ milliseconds: 2 }).toString(), Temporal.PlainYearMonth.from("2026-11").daysInMonth, Temporal.PlainMonthDay.from("--02-29").toString());
const h = Temporal.PlainDate.from("2026-11-21").withCalendar("hebrew");
console.log(h.year, h.monthCode, h.day, h.monthsInYear, h.toString(), Temporal.PlainDate.from({ calendar: "japanese", era: "heisei", eraYear: 31, month: 4, day: 30 }).toString());
console.log(Temporal.PlainDate.from("2026-02-17").withCalendar("chinese").monthCode, Temporal.PlainDate.from("2026-11-21").withCalendar("islamic-umalqura").toString());
for (const bad of ["2026-02-30", "2026-01-01T00:00Z", "-000000-01-01", "2026-01-01[!foo=bar]"]) {
  try { Temporal.PlainDate.from(bad); console.log("no error"); } catch (e) { console.log(e.constructor.name); }
}
console.log(d.toLocaleString("en-US"), Temporal.PlainTime.from("13:05").toLocaleString("en-US", { hour: "numeric", minute: "2-digit" }));
console.log(z.toLocaleString("en-US"), new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(d));
console.log(new Intl.DateTimeFormat("en-US").formatRange(d, d.add({ days: 3 })), Temporal.Duration.from({ hours: 1, minutes: 30 }).toLocaleString("en-US"));
try { new Intl.DateTimeFormat("en-US").format(z); } catch (e) { console.log(e.constructor.name); }
try { d.toLocaleString("en-US", { hour: "numeric" }); } catch (e) { console.log(e.constructor.name); }
// builtins written in JavaScript are built-in functions: their text is the standard's NativeFunction
console.log(String(Temporal.PlainDate.prototype.add), String(Object.getOwnPropertyDescriptor(Temporal.PlainDate.prototype, "year").get));
console.log(String(Intl.DateTimeFormat), String(Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format").get), String(function f(a) { return a; }));
