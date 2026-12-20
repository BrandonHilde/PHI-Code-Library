// Temporal (ECMA-262's dates and times) for the engine, run the first time a script looks at the global
// Temporal (js/builtins/temporal.phi; temporaljs.phi holds it, made by tools/web/make_temporal.py, with
// the time zones' data put in at the "@data" line).
//
// It follows the standard's algorithms step by step, with the standard's names, so that what a script
// can see (which property is read when, which error comes first) is what the standard says. Epoch
// times and time durations are BigInt nanoseconds, as the standard's exact arithmetic needs; dates and
// clock times are records of small integers.
//
// Calendars: "iso8601" and "gregory" in full, and the other calendars ECMA-402 lists, worked out by their
// arithmetic rules (the Chinese and Korean ones from a table of new moons). Time zones: UTC, offsets,
// and the IANA zones with their history (from the data at "@data"). Formatting for a locale goes
// through Intl.DateTimeFormat and Intl.DurationFormat (intl.js), which load when first needed.
(function (global, exports) {
  "use strict";

  // @data

  // ---- what the script uses, taken now: a page changing these later changes nothing here ----

  var Obj = Object, defProp = Obj.defineProperty, create = Obj.create;
  var ObjProto = Obj.prototype, getOwnDesc = Obj.getOwnPropertyDescriptor;
  var ownKeys = Reflect.ownKeys, reflectApply = Reflect.apply;
  var FnProto = Function.prototype, call = FnProto.call, bind = FnProto.bind;
  var uncurry = bind.bind(call);
  var SLOTS = new WeakMap();
  var wmGet = uncurry(WeakMap.prototype.get), wmSet = uncurry(WeakMap.prototype.set);
  var NumberCtor = Number, BigIntCtor = BigInt;
  var TypeErr = TypeError, RangeErr = RangeError;
  var strSlice = uncurry(String.prototype.slice), strIndexOf = uncurry(String.prototype.indexOf);
  var toUpper = uncurry(String.prototype.toUpperCase);
  var charCodeAt = uncurry(String.prototype.charCodeAt);
  var strSplit = uncurry(String.prototype.split);
  var bigToString = uncurry(BigInt.prototype.toString);
  var dateGetTime = uncurry(Date.prototype.getTime);
  var dateOffset = uncurry(Date.prototype.getTimezoneOffset);
  var dateNow = Date.now;
  var NativeDate = Date;
  var symTag = Symbol.toStringTag, symToPrimitive = Symbol.toPrimitive;

  // ---- small things ----

  // (Math's and Number's functions are written here: Temporal loads the first time a script looks at
  // it, by when the script could have put its own in their places)
  function isFiniteNum(x) {
    return typeof x === "number" && x === x && x !== Infinity && x !== -Infinity;
  }

  function floor(x) {
    var f = x % 1;
    if (f === 0 || f !== f) return x;
    return x > 0 ? x - f : x - f - 1;
  }

  function trunc(x) {
    var f = x % 1;
    if (f === 0 || f !== f) return x;
    return x - f;
  }

  function abs(x) {
    return x < 0 ? -x : x;
  }

  function min(a, b) {
    return a < b ? a : b;
  }

  function max(a, b) {
    return a > b ? a : b;
  }

  // x to the power n, for a whole n from 0 up
  function pow(x, n) {
    var r = 1;
    while (n > 0) {
      if (n % 2 === 1) r *= x;
      x *= x;
      n = (n - n % 2) / 2;
    }
    return r;
  }

  var DIGIT_VALUES = "0123456789abcdefghijklmnopqrstuvwxyz";

  // a whole number written in a base (up to 36), with perhaps a "-" first
  function parseBase(text, base) {
    var neg = text[0] === "-";
    var v = 0;
    for (var i = neg ? 1 : 0; i < text.length; i++) v = v * base + strIndexOf(DIGIT_VALUES, text[i]);
    return neg ? -v : v;
  }

  function isObject(v) {
    return (typeof v === "object" && v !== null) || typeof v === "function";
  }

  function isCallable(v) {
    return typeof v === "function";
  }

  function toStr(v) {
    if (typeof v === "symbol") throw new TypeErr("Cannot convert a Symbol to a string");
    return `${v}`;
  }

  function newList() {
    var a = [];
    Obj.setPrototypeOf(a, null);
    return a;
  }

  function add(a, v) {
    a[a.length] = v;
  }

  function has(list, v) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] === v) return true;
    }
    return false;
  }

  function pad(n, width) {
    var s = toStr(n);
    while (s.length < width) s = "0" + s;
    return s;
  }

  function hidden(o, k, v) {
    defProp(o, k, { value: v, writable: true, enumerable: false, configurable: true });
  }

  function own(o, k, v) {
    defProp(o, k, { value: v, writable: true, enumerable: true, configurable: true });
  }

  // ToPrimitive, with a hint
  function toPrimitive(v, hint) {
    if (!isObject(v)) return v;
    var exotic = v[symToPrimitive];
    if (exotic !== undefined && exotic !== null) {
      if (!isCallable(exotic)) throw new TypeErr("Symbol.toPrimitive is not a function");
      var r = reflectApply(exotic, v, [hint]);
      if (isObject(r)) throw new TypeErr("Cannot convert object to primitive value");
      return r;
    }
    var order = hint === "string" ? ["toString", "valueOf"] : ["valueOf", "toString"];
    for (var i = 0; i < 2; i++) {
      var m = v[order[i]];
      if (isCallable(m)) {
        var x = reflectApply(m, v, []);
        if (!isObject(x)) return x;
      }
    }
    throw new TypeErr("Cannot convert object to primitive value");
  }

  function toNumber(v) {
    if (typeof v === "bigint") throw new TypeErr("Cannot convert a BigInt to a number");
    if (typeof v === "symbol") throw new TypeErr("Cannot convert a Symbol to a number");
    if (isObject(v)) v = toPrimitive(v, "number");
    if (typeof v === "bigint") throw new TypeErr("Cannot convert a BigInt to a number");
    if (typeof v === "symbol") throw new TypeErr("Cannot convert a Symbol to a number");
    return +v;
  }

  function toBigInt(v) {
    var p = toPrimitive(v, "number");
    switch (typeof p) {
      case "bigint": return p;
      case "boolean": return p ? 1n : 0n;
      case "string": return BigIntCtor(p);
    }
    throw new TypeErr("Cannot convert " + (p === null ? "null" : typeof p) + " to a BigInt");
  }

  // ToIntegerWithTruncation
  function toIntegerWithTruncation(v) {
    var n = toNumber(v);
    if (n !== n || n === Infinity || n === -Infinity) throw new RangeErr("A whole number is needed, not " + n);
    n = trunc(n);
    return n === 0 ? 0 : n;
  }

  function toPositiveIntegerWithTruncation(v) {
    var n = toIntegerWithTruncation(v);
    if (n <= 0) throw new RangeErr("A positive whole number is needed, not " + n);
    return n;
  }

  // ToIntegerIfIntegral
  function toIntegerIfIntegral(v) {
    var n = toNumber(v);
    if (!isFiniteNum(n) || trunc(n) !== n) throw new RangeErr("A whole number is needed, not " + n);
    return n === 0 ? 0 : n;
  }

  // ---- exact arithmetic ----

  var NS_PER_DAY = 86400000000000n;
  var NS_PER_DAY_NUM = 86400000000000;
  var NS_MAX_INSTANT = 8640000000000000000000n;
  var NS_MIN_INSTANT = -8640000000000000000000n;
  var MAX_TIME_DURATION = 9007199254740991999999999n;   // 2**53 * 10**9 - 1

  function bigAbs(x) {
    return x < 0n ? -x : x;
  }

  function bigSign(x) {
    return x < 0n ? -1 : x > 0n ? 1 : 0;
  }

  // floor division and the remainder that goes with it
  function bigFloorDiv(a, b) {
    var q = a / b;
    if ((a % b !== 0n) && ((a < 0n) !== (b < 0n))) q -= 1n;
    return q;
  }

  function bigMod(a, b) {
    var r = a % b;
    if (r !== 0n && ((r < 0n) !== (b < 0n))) r += b;
    return r;
  }

  function floorDiv(a, b) {
    return floor(a / b);
  }

  function mod(a, b) {
    var r = a % b;
    if (r !== 0 && (r < 0) !== (b < 0)) r += b;
    return r === 0 ? 0 : r;
  }

  function bitLength(x) {
    return x === 0n ? 0 : bigToString(x, 2).length;
  }

  // a BigInt quotient as the nearest Number (ties to even)
  function ratioToNumber(num, den) {
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    var neg = num < 0n;
    if (neg) num = -num;
    if (num === 0n) return 0;
    if (num % den === 0n) {
      var exact = NumberCtor(num / den);
      return neg ? -exact : exact;
    }
    // a quotient of at least 65 bits, with a sticky bit for what's left, rounds once, rightly
    var shift = 66 - (bitLength(num) - bitLength(den));
    if (shift < 0) shift = 0;
    var n2 = num << BigIntCtor(shift);
    var q = n2 / den;
    if (n2 % den !== 0n) q = q | 1n;
    var v = NumberCtor(q);
    while (shift > 1000) {
      v = v / pow(2, 1000);
      shift -= 1000;
    }
    v = v / pow(2, shift);
    return neg ? -v : v;
  }

  // ---- rounding ----

  var ROUNDING_MODES = ["ceil", "floor", "expand", "trunc", "halfCeil", "halfFloor", "halfExpand", "halfTrunc", "halfEven"];

  // GetUnsignedRoundingMode: "zero", "infinity", "half-zero", "half-infinity", "half-even"
  function unsignedRoundingMode(mode, negative) {
    switch (mode) {
      case "ceil": return negative ? "zero" : "infinity";
      case "floor": return negative ? "infinity" : "zero";
      case "expand": return "infinity";
      case "trunc": return "zero";
      case "halfCeil": return negative ? "half-zero" : "half-infinity";
      case "halfFloor": return negative ? "half-infinity" : "half-zero";
      case "halfExpand": return "half-infinity";
      case "halfTrunc": return "half-zero";
    }
    return "half-even";
  }

  // ApplyUnsignedRoundingMode for x = r1 + rem / den (0 <= rem < den, r2 = r1 + 1), all BigInt: true to take r2
  function roundsUp(r1, rem, den, umode) {
    if (rem === 0n) return false;
    if (umode === "zero") return false;
    if (umode === "infinity") return true;
    var twice = rem * 2n;
    if (twice < den) return false;
    if (twice > den) return true;
    if (umode === "half-zero") return false;
    if (umode === "half-infinity") return true;
    return r1 % 2n !== 0n;
  }

  // RoundNumberToIncrement, on BigInt
  function roundToIncrement(x, increment, mode) {
    var negative = x < 0n;
    var ax = negative ? -x : x;
    var r1 = ax / increment, rem = ax % increment;
    var q = roundsUp(r1, rem, increment, unsignedRoundingMode(mode, negative)) ? r1 + 1n : r1;
    return (negative ? -q : q) * increment;
  }

  // RoundNumberToIncrementAsIfPositive
  function roundToIncrementAsIfPositive(x, increment, mode) {
    var r1 = bigFloorDiv(x, increment), rem = x - r1 * increment;
    var q = roundsUp(r1, rem, increment, unsignedRoundingMode(mode, false)) ? r1 + 1n : r1;
    return q * increment;
  }

  // RoundNumberToIncrement for a Number that's a whole number
  function roundNumberToIncrement(x, increment, mode) {
    return NumberCtor(roundToIncrement(BigIntCtor(x), BigIntCtor(increment), mode));
  }

  function negateRoundingMode(mode) {
    switch (mode) {
      case "ceil": return "floor";
      case "floor": return "ceil";
      case "halfCeil": return "halfFloor";
      case "halfFloor": return "halfCeil";
    }
    return mode;
  }

  // ---- units ----

  // Table 21: the units, largest first, with their lengths in nanoseconds (the date units have none)
  var UNITS = ["year", "month", "week", "day", "hour", "minute", "second", "millisecond", "microsecond", "nanosecond"];
  var UNIT_PLURALS = ["years", "months", "weeks", "days", "hours", "minutes", "seconds", "milliseconds", "microseconds", "nanoseconds"];
  var UNIT_NS = {
    day: 86400000000000n, hour: 3600000000000n, minute: 60000000000n, second: 1000000000n,
    millisecond: 1000000n, microsecond: 1000n, nanosecond: 1n
  };
  var UNIT_NS_NUM = {
    day: 86400000000000, hour: 3600000000000, minute: 60000000000, second: 1000000000,
    millisecond: 1000000, microsecond: 1000, nanosecond: 1
  };

  function unitIndex(u) {
    for (var i = 0; i < UNITS.length; i++) {
      if (UNITS[i] === u) return i;
    }
    return -1;
  }

  function largerUnit(a, b) {
    return unitIndex(a) <= unitIndex(b) ? a : b;
  }

  function isCalendarUnit(u) {
    return u === "year" || u === "month" || u === "week";
  }

  function unitCategory(u) {
    return unitIndex(u) <= 3 ? "date" : "time";
  }

  // MaximumTemporalDurationRoundingIncrement
  function maxRoundingIncrement(u) {
    switch (u) {
      case "hour": return 24;
      case "minute": case "second": return 60;
      case "millisecond": case "microsecond": case "nanosecond": return 1000;
    }
    return undefined;
  }

  // ---- options ----

  // GetOptionsObject
  function getOptionsObject(options) {
    if (options === undefined) return create(null);
    if (isObject(options)) return options;
    throw new TypeErr("Options must be an object or undefined");
  }

  var REQUIRED = {};

  // GetOption for a string
  function getOption(options, name, values, fallback) {
    var v = options[name];
    if (v === undefined) {
      if (fallback === REQUIRED) throw new RangeErr("The " + name + " option is required");
      return fallback;
    }
    v = toStr(v);
    if (values !== undefined && !has(values, v)) throw new RangeErr(v + " is not a valid value for " + name);
    return v;
  }

  function getRoundingModeOption(options, fallback) {
    return getOption(options, "roundingMode", ROUNDING_MODES, fallback);
  }

  function getRoundingIncrementOption(options) {
    var v = options.roundingIncrement;
    if (v === undefined) return 1;
    var n = toIntegerWithTruncation(v);
    if (n < 1 || n > 1e9) throw new RangeErr("roundingIncrement must be between 1 and 10**9, not " + n);
    return n;
  }

  // ValidateTemporalRoundingIncrement
  function validateRoundingIncrement(increment, dividend, inclusive) {
    var maximum = inclusive ? dividend : dividend - 1;
    if (increment > maximum) throw new RangeErr("roundingIncrement " + increment + " is too big");
    if (dividend % increment !== 0) throw new RangeErr("roundingIncrement " + increment + " doesn't divide " + dividend);
  }

  function getOverflowOption(options) {
    return getOption(options, "overflow", ["constrain", "reject"], "constrain");
  }

  function getDisambiguationOption(options) {
    return getOption(options, "disambiguation", ["compatible", "earlier", "later", "reject"], "compatible");
  }

  function getOffsetOption(options, fallback) {
    return getOption(options, "offset", ["prefer", "use", "ignore", "reject"], fallback);
  }

  function getShowCalendarOption(options) {
    return getOption(options, "calendarName", ["auto", "always", "never", "critical"], "auto");
  }

  // GetTemporalFractionalSecondDigitsOption: "auto" or 0 to 9
  function getFractionalSecondDigitsOption(options) {
    var v = options.fractionalSecondDigits;
    if (v === undefined) return "auto";
    if (typeof v !== "number") {
      if (toStr(v) !== "auto") throw new RangeErr("fractionalSecondDigits must be 'auto' or 0 to 9");
      return "auto";
    }
    if (v !== v || v === Infinity || v === -Infinity) throw new RangeErr("fractionalSecondDigits must be 'auto' or 0 to 9");
    var d = floor(v);
    if (d < 0 || d > 9) throw new RangeErr("fractionalSecondDigits must be 'auto' or 0 to 9");
    return d;
  }

  // GetTemporalUnitValuedOption: undefined (unset), "auto", or a singular unit
  var UNIT_VALUES = UNITS.concat(UNIT_PLURALS, ["auto"]);

  function getUnitOption(options, key, fallback) {
    var v = getOption(options, key, UNIT_VALUES, fallback);
    if (v === undefined || v === "auto") return v;
    for (var i = 0; i < UNIT_PLURALS.length; i++) {
      if (UNIT_PLURALS[i] === v) return UNITS[i];
    }
    return v;
  }

  // ValidateTemporalUnitValue
  function validateUnit(value, group, extra) {
    if (value === undefined) return;
    if (extra !== undefined && has(extra, value)) return;
    var i = unitIndex(value);
    if (i < 0) throw new RangeErr(value + " is not allowed here");
    var category = i <= 3 ? "date" : "time";
    if (category === "date" && (group === "date" || group === "datetime")) return;
    if (category === "time" && (group === "time" || group === "datetime")) return;
    throw new RangeErr(value + " is not allowed here");
  }

  // ToSecondsStringPrecisionRecord
  function secondsPrecision(smallestUnit, digits) {
    switch (smallestUnit) {
      case "minute": return { precision: "minute", unit: "minute", increment: 1 };
      case "second": return { precision: 0, unit: "second", increment: 1 };
      case "millisecond": return { precision: 3, unit: "millisecond", increment: 1 };
      case "microsecond": return { precision: 6, unit: "microsecond", increment: 1 };
      case "nanosecond": return { precision: 9, unit: "nanosecond", increment: 1 };
    }
    if (digits === "auto") return { precision: "auto", unit: "nanosecond", increment: 1 };
    if (digits === 0) return { precision: 0, unit: "second", increment: 1 };
    if (digits <= 3) return { precision: digits, unit: "millisecond", increment: pow(10, 3 - digits) };
    if (digits <= 6) return { precision: digits, unit: "microsecond", increment: pow(10, 6 - digits) };
    return { precision: digits, unit: "nanosecond", increment: pow(10, 9 - digits) };
  }

  // GetDifferenceSettings
  function differenceSettings(operation, options, group, disallowed, fallbackSmallest, smallestLargestDefault) {
    var largestUnit = getUnitOption(options, "largestUnit", undefined);
    var roundingIncrement = getRoundingIncrementOption(options);
    var roundingMode = getRoundingModeOption(options, "trunc");
    var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
    validateUnit(largestUnit, group, ["auto"]);
    if (largestUnit === undefined) largestUnit = "auto";
    if (has(disallowed, largestUnit)) throw new RangeErr(largestUnit + " is not allowed here");
    if (operation === "since") roundingMode = negateRoundingMode(roundingMode);
    validateUnit(smallestUnit, group);
    if (smallestUnit === undefined) smallestUnit = fallbackSmallest;
    if (has(disallowed, smallestUnit)) throw new RangeErr(smallestUnit + " is not allowed here");
    var defaultLargest = largerUnit(smallestLargestDefault, smallestUnit);
    if (largestUnit === "auto") largestUnit = defaultLargest;
    if (largerUnit(largestUnit, smallestUnit) !== largestUnit) {
      throw new RangeErr("largestUnit " + largestUnit + " is smaller than smallestUnit " + smallestUnit);
    }
    var maximum = maxRoundingIncrement(smallestUnit);
    if (maximum !== undefined) validateRoundingIncrement(roundingIncrement, maximum, false);
    return { smallestUnit: smallestUnit, largestUnit: largestUnit, roundingMode: roundingMode, roundingIncrement: roundingIncrement };
  }

  // ======== ISO dates and times ========

  function isLeap(y) {
    return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  }

  function isoDaysInMonth(y, m) {
    if (m === 2) return isLeap(y) ? 29 : 28;
    if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
    return 31;
  }

  function isValidISODate(y, m, d) {
    if (m < 1 || m > 12) return false;
    return d >= 1 && d <= isoDaysInMonth(y, m);
  }

  // days since 1970-01-01 of a proleptic Gregorian date (month 1 to 12)
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = floor(y / 400);
    var yoe = y - era * 400;
    var doy = floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + floor(yoe / 4) - floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  // ISODateToEpochDays: month may be out of 1 to 12 (it's balanced into the year), day any whole number
  function isoDateToEpochDays(y, m, d) {
    y += floor((m - 1) / 12);
    m = mod(m - 1, 12) + 1;
    return daysFromCivil(y, m, 1) + d - 1;
  }

  // EpochDaysToISODate
  function epochDaysToISODate(z) {
    z += 719468;
    var era = floor(z / 146097);
    var doe = z - era * 146097;
    var yoe = floor((doe - floor(doe / 1460) + floor(doe / 36524) - floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe + floor(yoe / 4) - floor(yoe / 100));
    var mp = floor((5 * doy + 2) / 153);
    var d = doy - floor((153 * mp + 2) / 5) + 1;
    var m = mp < 10 ? mp + 3 : mp - 9;
    return isoDate(m <= 2 ? y + 1 : y, m, d);
  }

  function isoDate(y, m, d) {
    return { year: y, month: m, day: d };
  }

  // BalanceISODate
  function balanceISODate(y, m, d) {
    return epochDaysToISODate(isoDateToEpochDays(y, m, d));
  }

  function addDaysToISODate(date, days) {
    return balanceISODate(date.year, date.month, date.day + days);
  }

  // BalanceISOYearMonth
  function balanceISOYearMonth(y, m) {
    return { year: y + floor((m - 1) / 12), month: mod(m - 1, 12) + 1 };
  }

  function compareISODate(a, b) {
    if (a.year !== b.year) return a.year > b.year ? 1 : -1;
    if (a.month !== b.month) return a.month > b.month ? 1 : -1;
    if (a.day !== b.day) return a.day > b.day ? 1 : -1;
    return 0;
  }

  // RegulateISODate
  function regulateISODate(y, m, d, overflow) {
    if (overflow === "constrain") {
      m = m < 1 ? 1 : m > 12 ? 12 : m;
      var dim = isoDaysInMonth(y, m);
      d = d < 1 ? 1 : d > dim ? dim : d;
    } else if (!isValidISODate(y, m, d)) {
      throw new RangeErr("No such date: " + y + "-" + m + "-" + d);
    }
    return isoDate(y, m, d);
  }

  function isoDayOfWeek(date) {
    var d = mod(isoDateToEpochDays(date.year, date.month, date.day) + 4, 7);
    return d === 0 ? 7 : d;
  }

  function isoDayOfYear(date) {
    return isoDateToEpochDays(date.year, date.month, date.day) - isoDateToEpochDays(date.year, 1, 1) + 1;
  }

  // ISOWeekOfYear: the week and the year it's in
  function isoWeekOfYear(date) {
    var y = date.year;
    var wday = isoDayOfWeek(date);
    var doy = isoDayOfYear(date);
    var week = floor((doy - wday + 10) / 7);
    if (week < 1) {
      var jan1 = isoDayOfWeek(isoDate(y, 1, 1));
      // the last week of the year before: 53 if that year started on a Thursday, or a leap year on a Wednesday
      var prevJan1 = mod(jan1 - (isLeap(y - 1) ? 366 : 365) - 1, 7) + 1;
      week = (prevJan1 === 4 || (prevJan1 === 3 && isLeap(y - 1))) ? 53 : 52;
      return { week: week, year: y - 1 };
    }
    if (week === 53) {
      var daysInYear = isLeap(y) ? 366 : 365;
      if (daysInYear - doy < 4 - wday) return { week: 1, year: y + 1 };
    }
    return { week: week, year: y };
  }

  // ---- times ----

  function timeRecord(h, mi, s, ms, us, ns) {
    return { hour: h, minute: mi, second: s, millisecond: ms, microsecond: us, nanosecond: ns };
  }

  function midnight() {
    return timeRecord(0, 0, 0, 0, 0, 0);
  }

  function isValidTime(h, mi, s, ms, us, ns) {
    return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 59 &&
      ms >= 0 && ms <= 999 && us >= 0 && us <= 999 && ns >= 0 && ns <= 999;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // RegulateTime
  function regulateTime(h, mi, s, ms, us, ns, overflow) {
    if (overflow === "constrain") {
      return timeRecord(clamp(h, 0, 23), clamp(mi, 0, 59), clamp(s, 0, 59), clamp(ms, 0, 999), clamp(us, 0, 999), clamp(ns, 0, 999));
    }
    if (!isValidTime(h, mi, s, ms, us, ns)) throw new RangeErr("No such time");
    return timeRecord(h, mi, s, ms, us, ns);
  }

  // nanoseconds since midnight
  function timeToNs(t) {
    return BigIntCtor(((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + t.millisecond) * 1000000n +
      BigIntCtor(t.microsecond * 1000 + t.nanosecond);
  }

  // a time from nanoseconds since midnight (0 <= ns < a day), as a Number
  function timeFromNs(ns) {
    var n = NumberCtor(ns);
    var nsPart = n % 1000;
    n = (n - nsPart) / 1000;
    var us = n % 1000;
    n = (n - us) / 1000;
    var ms = n % 1000;
    n = (n - ms) / 1000;
    var s = n % 60;
    n = (n - s) / 60;
    var mi = n % 60;
    return timeRecord((n - mi) / 60, mi, s, ms, us, nsPart);
  }

  // BalanceTime for a time plus nanoseconds (BigInt): {days, time}
  function addNsToTime(t, ns) {
    var total = timeToNs(t) + ns;
    var days = bigFloorDiv(total, NS_PER_DAY);
    var rest = total - days * NS_PER_DAY;
    var r = timeFromNs(rest);
    r.days = NumberCtor(days);
    return r;
  }

  // AddTime
  function addTime(t, timeDuration) {
    return addNsToTime(t, timeDuration);
  }

  function compareTime(a, b) {
    var fields = ["hour", "minute", "second", "millisecond", "microsecond", "nanosecond"];
    for (var i = 0; i < 6; i++) {
      var k = fields[i];
      if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1;
    }
    return 0;
  }

  // DifferenceTime: a time duration
  function differenceTime(a, b) {
    return timeToNs(b) - timeToNs(a);
  }

  // RoundTime: {days, time}
  function roundTime(t, increment, unit, mode) {
    var quantity;
    switch (unit) {
      case "day": case "hour":
        quantity = timeToNs(t);
        break;
      case "minute":
        quantity = timeToNs(t) - BigIntCtor(t.hour) * UNIT_NS.hour;
        break;
      case "second":
        quantity = timeToNs(t) - BigIntCtor(t.hour * 60 + t.minute) * UNIT_NS.minute;
        break;
      case "millisecond":
        quantity = BigIntCtor(t.millisecond * 1000000 + t.microsecond * 1000 + t.nanosecond);
        break;
      case "microsecond":
        quantity = BigIntCtor(t.microsecond * 1000 + t.nanosecond);
        break;
      default:
        quantity = BigIntCtor(t.nanosecond);
    }
    var unitLength = UNIT_NS[unit];
    var result = roundToIncrement(quantity, BigIntCtor(increment) * unitLength, mode);
    switch (unit) {
      case "day": {
        var r = midnight();
        r.days = NumberCtor(result / NS_PER_DAY);
        return r;
      }
      case "hour":
        return addNsToTime(midnight(), result);
      case "minute":
        return addNsToTime(timeRecord(t.hour, 0, 0, 0, 0, 0), result);
      case "second":
        return addNsToTime(timeRecord(t.hour, t.minute, 0, 0, 0, 0), result);
      case "millisecond":
        return addNsToTime(timeRecord(t.hour, t.minute, t.second, 0, 0, 0), result);
      case "microsecond":
        return addNsToTime(timeRecord(t.hour, t.minute, t.second, t.millisecond, 0, 0), result);
    }
    return addNsToTime(timeRecord(t.hour, t.minute, t.second, t.millisecond, t.microsecond, 0), result);
  }

  // ---- date-times ----

  function isoDateTime(date, time) {
    return { isoDate: date, time: time };
  }

  // GetUTCEpochNanoseconds
  function utcEpochNs(dt) {
    var d = dt.isoDate;
    return BigIntCtor(isoDateToEpochDays(d.year, d.month, d.day)) * NS_PER_DAY + timeToNs(dt.time);
  }

  function compareISODateTime(a, b) {
    var c = compareISODate(a.isoDate, b.isoDate);
    return c !== 0 ? c : compareTime(a.time, b.time);
  }

  // BalanceISODateTime with nanoseconds added (BigInt)
  function addNsToDateTime(dt, ns) {
    var t = addNsToTime(dt.time, ns);
    var date = addDaysToISODate(dt.isoDate, t.days);
    return isoDateTime(date, timeRecord(t.hour, t.minute, t.second, t.millisecond, t.microsecond, t.nanosecond));
  }

  function stripDays(t) {
    return timeRecord(t.hour, t.minute, t.second, t.millisecond, t.microsecond, t.nanosecond);
  }

  // GetISODateTimeFor's second half: epoch nanoseconds (BigInt) as a UTC date-time, with an offset added
  function epochNsToDateTime(ns, offsetNs) {
    ns += BigIntCtor(offsetNs);
    var days = bigFloorDiv(ns, NS_PER_DAY);
    var rest = ns - days * NS_PER_DAY;
    return isoDateTime(epochDaysToISODate(NumberCtor(days)), timeFromNs(rest));
  }

  function isValidEpochNs(ns) {
    return ns >= NS_MIN_INSTANT && ns <= NS_MAX_INSTANT;
  }

  // ISODateTimeWithinLimits
  function isoDateTimeWithinLimits(dt) {
    var d = dt.isoDate;
    if (abs(isoDateToEpochDays(d.year, d.month, d.day)) > 100000001) return false;
    var ns = utcEpochNs(dt);
    return ns > NS_MIN_INSTANT - NS_PER_DAY && ns < NS_MAX_INSTANT + NS_PER_DAY;
  }

  function isoDateWithinLimits(d) {
    return isoDateTimeWithinLimits(isoDateTime(d, timeRecord(12, 0, 0, 0, 0, 0)));
  }

  function isoYearMonthWithinLimits(d) {
    if (d.year < -271821 || d.year > 275760) return false;
    if (d.year === -271821 && d.month < 4) return false;
    if (d.year === 275760 && d.month > 9) return false;
    return true;
  }

  // CheckISODaysRange
  function checkISODaysRange(d) {
    if (abs(isoDateToEpochDays(d.year, d.month, d.day)) > 100000000) throw new RangeErr("The date is too far away");
  }

  // ---- formatting ----

  // PadISOYear
  function padISOYear(y) {
    if (y >= 0 && y <= 9999) return pad(y, 4);
    return (y < 0 ? "-" : "+") + pad(abs(y), 6);
  }

  // FormatFractionalSeconds
  function formatFractionalSeconds(subSecondNs, precision) {
    if (precision === "auto") {
      if (subSecondNs === 0) return "";
      var s = pad(subSecondNs, 9);
      while (s[s.length - 1] === "0") s = strSlice(s, 0, -1);
      return "." + s;
    }
    if (precision === 0) return "";
    return "." + strSlice(pad(subSecondNs, 9), 0, precision);
  }

  // FormatTimeString
  function formatTimeString(h, mi, s, subSecondNs, precision) {
    var hm = pad(h, 2) + ":" + pad(mi, 2);
    if (precision === "minute") return hm;
    return hm + ":" + pad(s, 2) + formatFractionalSeconds(subSecondNs, precision);
  }

  function timeToString(t, precision) {
    return formatTimeString(t.hour, t.minute, t.second, t.millisecond * 1000000 + t.microsecond * 1000 + t.nanosecond, precision);
  }

  function dateToString(d) {
    return padISOYear(d.year) + "-" + pad(d.month, 2) + "-" + pad(d.day, 2);
  }

  // FormatCalendarAnnotation
  function calendarAnnotation(id, show) {
    if (show === "never") return "";
    if (show === "auto" && id === "iso8601") return "";
    return "[" + (show === "critical" ? "!" : "") + "u-ca=" + id + "]";
  }

  // ISODateTimeToString
  function dateTimeToString(dt, calendar, precision, show) {
    return dateToString(dt.isoDate) + "T" + timeToString(dt.time, precision) + calendarAnnotation(calendar, show);
  }

  // FormatOffsetTimeZoneIdentifier
  function formatOffsetMinutes(minutes) {
    var sign = minutes < 0 ? "-" : "+";
    var a = abs(minutes);
    return sign + pad(floor(a / 60), 2) + ":" + pad(a % 60, 2);
  }

  // FormatUTCOffsetNanoseconds
  function formatOffsetNs(offsetNs) {
    var sign = offsetNs < 0 ? "-" : "+";
    var a = abs(offsetNs);
    var subSecond = a % 1000000000;
    var secs = (a - subSecond) / 1000000000;
    var s = secs % 60, mi = floor(secs / 60) % 60, h = floor(secs / 3600);
    var text = sign + pad(h, 2) + ":" + pad(mi, 2);
    if (s === 0 && subSecond === 0) return text;
    return text + ":" + pad(s, 2) + formatFractionalSeconds(subSecond, "auto");
  }

  // FormatDateTimeUTCOffsetRounded
  function formatOffsetRounded(offsetNs) {
    var rounded = roundNumberToIncrement(offsetNs, 60000000000, "halfExpand");
    return formatOffsetMinutes(rounded / 60000000000);
  }

  // ======== reading ISO 8601 and RFC 9557 strings ========
  //
  // Each production is a function given the string and where to start, which returns where it ended,
  // or -1, filling in a record as it goes. A goal matches only if it ends at the end of the string.

  function codeAt(s, i) {
    return i < s.length ? charCodeAt(s, i) : -1;
  }

  function isDigitAt(s, i) {
    var c = codeAt(s, i);
    return c >= 48 && c <= 57;
  }

  // n digits at i, as a number, or -1
  function digitsAt(s, i, n) {
    var v = 0;
    for (var k = 0; k < n; k++) {
      var c = codeAt(s, i + k);
      if (c < 48 || c > 57) return -1;
      v = v * 10 + (c - 48);
    }
    return v;
  }

  function isAlphaCode(c) {
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  }

  function parseYear(s, i, r) {
    var c = codeAt(s, i);
    if (c === 43 || c === 45) {
      var v = digitsAt(s, i + 1, 6);
      if (v < 0) return -1;
      if (c === 45 && v === 0) return -1;     // -000000
      r.year = c === 45 ? -v : v;
      return i + 7;
    }
    var y = digitsAt(s, i, 4);
    if (y < 0) return -1;
    r.year = y;
    return i + 4;
  }

  function parseMonth(s, i, r) {
    var m = digitsAt(s, i, 2);
    if (m < 1 || m > 12) return -1;
    r.month = m;
    return i + 2;
  }

  function parseDay(s, i, r) {
    var d = digitsAt(s, i, 2);
    if (d < 1 || d > 31) return -1;
    r.day = d;
    return i + 2;
  }

  // DateSpec, extended or basic
  function parseDate(s, i, r) {
    i = parseYear(s, i, r);
    if (i < 0) return -1;
    if (codeAt(s, i) === 45) {
      i = parseMonth(s, i + 1, r);
      if (i < 0 || codeAt(s, i) !== 45) return -1;
      return parseDay(s, i + 1, r);
    }
    i = parseMonth(s, i, r);
    if (i < 0) return -1;
    return parseDay(s, i, r);
  }

  // DateSpecYearMonth
  function parseYearMonth(s, i, r) {
    i = parseYear(s, i, r);
    if (i < 0) return -1;
    if (codeAt(s, i) === 45) i++;
    return parseMonth(s, i, r);
  }

  // DateSpecMonthDay
  function parseMonthDay(s, i, r) {
    if (codeAt(s, i) === 45 && codeAt(s, i + 1) === 45) i += 2;
    i = parseMonth(s, i, r);
    if (i < 0) return -1;
    if (codeAt(s, i) === 45) i++;
    i = parseDay(s, i, r);
    if (i < 0) return -1;
    var m = r.month, d = r.day;
    if (d > 29 && m === 2) return -1;
    if (d === 31 && (m === 4 || m === 6 || m === 9 || m === 11)) return -1;
    return i;
  }

  // TemporalDecimalFraction: its digits (1 to 9), or "" if there's none
  function parseFraction(s, i, r) {
    var c = codeAt(s, i);
    if (c !== 46 && c !== 44) {
      r.fraction = "";
      return i;
    }
    var j = i + 1;
    while (isDigitAt(s, j)) j++;
    var n = j - i - 1;
    if (n < 1 || n > 9) return -1;
    r.fraction = strSlice(s, i + 1, j);
    return j;
  }

  // TimeSpec
  function parseTime(s, i, r) {
    var h = digitsAt(s, i, 2);
    if (h < 0 || h > 23) return -1;
    i += 2;
    var mi = 0, sec = 0;
    r.fraction = "";
    if (codeAt(s, i) === 58) {
      mi = digitsAt(s, i + 1, 2);
      if (mi < 0 || mi > 59) return -1;
      i += 3;
      if (codeAt(s, i) === 58) {
        sec = digitsAt(s, i + 1, 2);
        if (sec < 0 || sec > 60) return -1;
        i = parseFraction(s, i + 3, r);
        if (i < 0) return -1;
      }
    } else if (isDigitAt(s, i)) {
      mi = digitsAt(s, i, 2);
      if (mi < 0 || mi > 59) return -1;
      i += 2;
      if (isDigitAt(s, i)) {
        sec = digitsAt(s, i, 2);
        if (sec < 0 || sec > 60) return -1;
        i = parseFraction(s, i + 2, r);
        if (i < 0) return -1;
      }
    }
    if (sec === 60) sec = 59;
    var f = r.fraction + "000000000";
    r.time = timeRecord(h, mi, sec, digitsAt(f, 0, 3), digitsAt(f, 3, 3), digitsAt(f, 6, 3));
    return i;
  }

  // UTCOffset, with or without sub-minute precision: r.offset is {ns, text, seconds}
  function parseUTCOffset(s, i, subMinute, r) {
    var start = i;
    var c = codeAt(s, i);
    if (c !== 43 && c !== 45) return -1;
    var sign = c === 45 ? -1 : 1;
    var h = digitsAt(s, i + 1, 2);
    if (h < 0 || h > 23) return -1;
    i += 3;
    var mi = 0, sec = 0, frac = "", hasSeconds = false;
    var f = {};
    if (codeAt(s, i) === 58) {
      mi = digitsAt(s, i + 1, 2);
      if (mi < 0 || mi > 59) return -1;
      i += 3;
      if (subMinute && codeAt(s, i) === 58) {
        sec = digitsAt(s, i + 1, 2);
        if (sec < 0 || sec > 59) return -1;
        hasSeconds = true;
        i = parseFraction(s, i + 3, f);
        if (i < 0) return -1;
        frac = f.fraction;
      }
    } else if (isDigitAt(s, i)) {
      mi = digitsAt(s, i, 2);
      if (mi < 0 || mi > 59) return -1;
      i += 2;
      if (subMinute && isDigitAt(s, i)) {
        sec = digitsAt(s, i, 2);
        if (sec < 0 || sec > 59) return -1;
        hasSeconds = true;
        i = parseFraction(s, i + 2, f);
        if (i < 0) return -1;
        frac = f.fraction;
      }
    }
    var fracNs = frac === "" ? 0 : digitsAt(frac + "000000000", 0, 9);
    r.offset = {
      ns: sign * (((h * 60 + mi) * 60 + sec) * 1000000000 + fracNs),
      text: strSlice(s, start, i), seconds: hasSeconds
    };
    return i;
  }

  // a whole string as an offset: its nanoseconds, or undefined
  function parseOffsetString(s, subMinute) {
    var r = {};
    var end = parseUTCOffset(s, 0, subMinute, r);
    return end === s.length ? r.offset.ns : undefined;
  }

  // ParseDateTimeUTCOffset
  function parseDateTimeUTCOffset(s) {
    var ns = parseOffsetString(s, true);
    if (ns === undefined) throw new RangeErr(s + " is not a UTC offset");
    return ns;
  }

  // TimeZoneIANAName
  function isIANAName(s) {
    var n = s.length;
    if (n === 0) return false;
    var start = 0;
    for (var i = 0; i <= n; i++) {
      var c = i < n ? charCodeAt(s, i) : 47;
      if (c === 47) {
        if (i === start) return false;
        var comp = strSlice(s, start, i);
        if (comp === "." || comp === "..") return false;
        start = i + 1;
        continue;
      }
      var leading = isAlphaCode(c) || c === 46 || c === 95;
      if (i === start) {
        if (!leading) return false;
      } else if (!leading && !(c >= 48 && c <= 57) && c !== 45 && c !== 43) {
        return false;
      }
    }
    return true;
  }

  // TimeZoneIdentifier: {name} or {offsetMinutes}, or undefined
  function parseTimeZoneIdentifierSyntax(s) {
    if (isIANAName(s)) return { name: s };
    var ns = parseOffsetString(s, false);
    if (ns === undefined) return undefined;
    return { offsetMinutes: ns / 60000000000 };
  }

  function isAnnotationKey(s) {
    if (s.length === 0) return false;
    for (var i = 0; i < s.length; i++) {
      var c = charCodeAt(s, i);
      var lower = c >= 97 && c <= 122;
      if (i === 0 ? !(lower || c === 95) : !(lower || c === 95 || c === 45 || (c >= 48 && c <= 57))) return false;
    }
    return true;
  }

  // AnnotationValue: alphanumeric pieces joined by "-"
  function isAnnotationValue(s) {
    var n = s.length;
    if (n === 0) return false;
    var run = 0;
    for (var i = 0; i < n; i++) {
      var c = charCodeAt(s, i);
      if (c === 45) {
        if (run === 0) return false;
        run = 0;
      } else if (isAlphaCode(c) || (c >= 48 && c <= 57)) {
        run++;
      } else {
        return false;
      }
    }
    return run > 0;
  }

  // TimeZoneAnnotation (optional) then Annotations; r.tz, r.annotations
  function parseAnnotations(s, i, r, tzRequired) {
    r.annotations = newList();
    var first = true;
    while (codeAt(s, i) === 91) {
      var close = strIndexOf(s, "]", i);
      if (close < 0) return -1;
      var body = strSlice(s, i + 1, close);
      var critical = false;
      if (body[0] === "!") {
        critical = true;
        body = strSlice(body, 1);
      }
      var eq = strIndexOf(body, "=");
      if (eq < 0) {
        if (!first) return -1;
        if (parseTimeZoneIdentifierSyntax(body) === undefined) return -1;
        r.tz = body;
      } else {
        var key = strSlice(body, 0, eq), value = strSlice(body, eq + 1);
        if (!isAnnotationKey(key) || !isAnnotationValue(value)) return -1;
        add(r.annotations, { key: key, value: value, critical: critical });
      }
      first = false;
      i = close + 1;
    }
    if (tzRequired && r.tz === undefined) return -1;
    return i;
  }

  // DateTimeUTCOffset, with Z if it's allowed
  function parseDateTimeOffset(s, i, r, allowZ) {
    var c = codeAt(s, i);
    if (c === 90 || c === 122) {
      if (!allowZ) return -1;
      r.z = true;
      return i + 1;
    }
    if (c === 43 || c === 45) return parseUTCOffset(s, i, true, r);
    return i;
  }

  // AnnotatedDateTime[Zoned, TimeRequired]
  function matchDateTime(s, zoned, timeRequired) {
    var r = { time: undefined, z: false, offset: undefined, tz: undefined };
    var i = parseDate(s, 0, r);
    if (i < 0) return null;
    var c = codeAt(s, i);
    if ((c === 84 || c === 116 || c === 32) && isDigitAt(s, i + 1)) {
      i = parseTime(s, i + 1, r);
      if (i < 0) return null;
      i = parseDateTimeOffset(s, i, r, zoned);
      if (i < 0) return null;
    } else if (timeRequired) {
      return null;
    }
    i = parseAnnotations(s, i, r, zoned);
    if (i !== s.length) return null;
    r.kind = "date";
    return r;
  }

  // TemporalInstantString
  function matchInstant(s) {
    var r = { time: undefined, z: false, offset: undefined, tz: undefined };
    var i = parseDate(s, 0, r);
    if (i < 0) return null;
    var c = codeAt(s, i);
    if (!(c === 84 || c === 116 || c === 32)) return null;
    i = parseTime(s, i + 1, r);
    if (i < 0) return null;
    i = parseDateTimeOffset(s, i, r, true);
    if (i < 0 || (!r.z && r.offset === undefined)) return null;
    i = parseAnnotations(s, i, r, false);
    if (i !== s.length) return null;
    r.kind = "date";
    return r;
  }

  // the whole string is a DateSpecMonthDay or a DateSpecYearMonth
  function isMonthDayOrYearMonth(s) {
    return parseMonthDay(s, 0, {}) === s.length || parseYearMonth(s, 0, {}) === s.length;
  }

  // AnnotatedTime, or a date-time with a time
  function matchTime(s) {
    var r = { time: undefined, z: false, offset: undefined, tz: undefined };
    var c = codeAt(s, 0);
    var i;
    if (c === 84 || c === 116) {
      i = parseTime(s, 1, r);
      if (i < 0) return null;
      i = parseDateTimeOffset(s, i, r, false);
      if (i < 0) return null;
    } else {
      i = parseTime(s, 0, r);
      if (i >= 0) i = parseDateTimeOffset(s, i, r, false);
      if (i < 0 || isMonthDayOrYearMonth(strSlice(s, 0, i))) return matchDateTime(s, false, true);
    }
    var j = parseAnnotations(s, i, r, false);
    if (j !== s.length) return c === 84 || c === 116 ? null : matchDateTime(s, false, true);
    r.kind = "time";
    return r;
  }

  function matchYearMonth(s) {
    var r = { time: undefined, z: false, offset: undefined, tz: undefined };
    var i = parseYearMonth(s, 0, r);
    if (i >= 0) {
      i = parseAnnotations(s, i, r, false);
      if (i === s.length) {
        r.kind = "yearmonth";
        r.day = undefined;
        return r;
      }
    }
    return matchDateTime(s, false, false);
  }

  function matchMonthDay(s) {
    var r = { time: undefined, z: false, offset: undefined, tz: undefined };
    var i = parseMonthDay(s, 0, r);
    if (i >= 0) {
      i = parseAnnotations(s, i, r, false);
      if (i === s.length) {
        r.kind = "monthday";
        r.year = undefined;
        return r;
      }
    }
    return matchDateTime(s, false, false);
  }

  function matchGoal(s, goal) {
    switch (goal) {
      case "zoned": return matchDateTime(s, true, false);
      case "datetime": return matchDateTime(s, false, false);
      case "instant": return matchInstant(s);
      case "time": return matchTime(s);
      case "yearmonth": return matchYearMonth(s);
      case "monthday": return matchMonthDay(s);
    }
    return null;
  }

  // ParseISODateTime: the first of the goals the string is, with its calendar; a RangeError if none
  function parseISODateTime(s, goals) {
    for (var g = 0; g < goals.length; g++) {
      var r = matchGoal(s, goals[g]);
      if (r === null) continue;
      var calendar, calendarCritical = false;
      for (var k = 0; k < r.annotations.length; k++) {
        var a = r.annotations[k];
        if (a.key === "u-ca") {
          if (calendar === undefined) {
            calendar = a.value;
            if (a.critical) calendarCritical = true;
          } else if (a.critical || calendarCritical) {
            throw new RangeErr("More than one calendar in " + s + ", one of them critical");
          }
        } else if (a.critical) {
          throw new RangeErr("Unknown critical annotation " + a.key + " in " + s);
        }
      }
      if ((r.kind === "yearmonth" || r.kind === "monthday") && calendar !== undefined && toLowerASCII(calendar) !== "iso8601") {
        throw new RangeErr("A year and month or month and day with a calendar other than ISO 8601 needs a whole date: " + s);
      }
      r.calendar = calendar;
      var y = r.year === undefined ? 1972 : r.year;
      var d = r.day === undefined ? 1 : r.day;
      if (!isValidISODate(y, r.month, d)) throw new RangeErr("No such date in " + s);
      return r;
    }
    throw new RangeErr("Invalid ISO 8601 string: " + s);
  }

  var LOWER = "abcdefghijklmnopqrstuvwxyz";

  function toLowerASCII(s) {
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var c = charCodeAt(s, i);
      out += c >= 65 && c <= 90 ? LOWER[c - 65] : s[i];
    }
    return out;
  }

  var ALL_GOALS = ["zoned", "datetime", "instant", "time", "monthday", "yearmonth"];

  // ParseTemporalTimeString
  function parseTimeString(s) {
    var r = parseISODateTime(s, ["time"]);
    if (r.z) throw new RangeErr("A time can't have Z: " + s);
    return r.time;
  }

  // ---- durations ----

  // ParseTemporalDurationString
  function parseDurationString(s) {
    var n = s.length, i = 0;
    var sign = 1;
    var c = codeAt(s, 0);
    if (c === 43 || c === 45) {
      if (c === 45) sign = -1;
      i++;
    }
    c = codeAt(s, i);
    if (c !== 80 && c !== 112) throw new RangeErr("Invalid duration: " + s);
    i++;
    var v = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var inTime = false, any = false, timeAny = false, fractionSeen = false;
    var lastIndex = -1;
    var DATE_UNITS = "YMWD", TIME_UNITS = "HMS";
    var fracNs = 0n;
    while (i < n) {
      c = codeAt(s, i);
      if (c === 84 || c === 116) {
        if (inTime) throw new RangeErr("Invalid duration: " + s);
        inTime = true;
        i++;
        if (i >= n) throw new RangeErr("Invalid duration: " + s);
        continue;
      }
      if (fractionSeen) throw new RangeErr("Invalid duration: " + s);
      var start = i;
      while (isDigitAt(s, i)) i++;
      if (i === start) throw new RangeErr("Invalid duration: " + s);
      var whole = strSlice(s, start, i);
      var frac = "";
      c = codeAt(s, i);
      if (c === 46 || c === 44) {
        var fs = i + 1;
        i++;
        while (isDigitAt(s, i)) i++;
        frac = strSlice(s, fs, i);
        if (frac.length < 1 || frac.length > 9) throw new RangeErr("Invalid duration: " + s);
      }
      if (i >= n) throw new RangeErr("Invalid duration: " + s);
      var u = toUpper(s[i]);
      i++;
      var index;
      if (!inTime) {
        index = strIndexOf(DATE_UNITS, u);
        if (index < 0 || frac !== "") throw new RangeErr("Invalid duration: " + s);
      } else {
        index = strIndexOf(TIME_UNITS, u);
        if (index < 0) throw new RangeErr("Invalid duration: " + s);
        index += 4;
        timeAny = true;
      }
      if (index <= lastIndex) throw new RangeErr("Invalid duration: " + s);
      lastIndex = index;
      any = true;
      v[index] = NumberCtor(whole);
      if (frac !== "") {
        fractionSeen = true;
        var scaled = BigIntCtor(strSlice(frac + "000000000", 0, 9));
        // the fraction of this unit, in nanoseconds
        fracNs = scaled * (index === 4 ? 3600n : index === 5 ? 60n : 1n);
      }
    }
    if (!any || (inTime && !timeAny)) throw new RangeErr("Invalid duration: " + s);
    if (fracNs !== 0n) {
      // spread over the units after the one with the fraction
      var unitsAfter = [60000000000n, 1000000000n, 1000000n, 1000n, 1n];
      var lens = [5, 6, 7, 8, 9];
      for (var k = 0; k < 5; k++) {
        if (lens[k] <= lastIndex) continue;
        var q = fracNs / unitsAfter[k];
        v[lens[k]] = NumberCtor(q);
        fracNs -= q * unitsAfter[k];
      }
    }
    for (var j = 0; j < 10; j++) {
      v[j] = v[j] === 0 ? 0 : v[j] * sign;
    }
    return v;
  }

  // ======== time zones ========
  //
  // A time zone is its identifier, a string: "UTC", an offset ("+05:30"), or an IANA name as the
  // database writes it. What a named zone's offsets were and will be comes from ZONE_DATA, read the
  // first time it's needed (make_temporal.py says how it's written).

  var zoneIndexCache = null;

  // lower-case name -> [name, its line in ZONE_DATA or undefined, the name it's a link to or undefined]
  function zoneIndex() {
    if (zoneIndexCache !== null) return zoneIndexCache;
    var index = create(null);
    var lines = strSplit(ZONE_DATA, "\n");
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line === "") continue;
      var bar = strIndexOf(line, "|");
      var eq = strIndexOf(line, "=");
      if (bar < 0 && eq > 0) {
        var name = strSlice(line, 0, eq);
        index[toLowerASCII(name)] = [name, undefined, strSlice(line, eq + 1)];
      } else {
        var zname = strSlice(line, 0, bar);
        index[toLowerASCII(zname)] = [zname, line, undefined];
      }
    }
    zoneIndexCache = index;
    return index;
  }

  var UTC_NAMES = create(null);
  UTC_NAMES["Etc/UTC"] = true;
  UTC_NAMES["Etc/GMT"] = true;
  UTC_NAMES.GMT = true;
  UTC_NAMES.UTC = true;

  // GetAvailableNamedTimeZoneIdentifier: {identifier, primary}, or undefined
  function availableNamedZone(name) {
    var e = zoneIndex()[toLowerASCII(name)];
    if (e === undefined) return undefined;
    var primary = e[2] !== undefined ? e[2] : e[0];
    if (UTC_NAMES[primary] === true || UTC_NAMES[e[0]] === true) primary = "UTC";
    return { identifier: e[0], primary: primary };
  }

  // a named zone's changes, read from its line: {times (seconds), offsets after each (seconds), first, rule}
  var zoneCache = create(null);

  function zoneRecord(id) {
    var z = zoneCache[id];
    if (z !== undefined) return z;
    var e = zoneIndex()[toLowerASCII(id)];
    if (e[1] === undefined) e = zoneIndex()[toLowerASCII(e[2])];
    var parts = strSplit(e[1], "|");
    var offs = strSplit(parts[1], ",");
    var offsets = newList();
    for (var i = 0; i < offs.length; i++) add(offsets, parseBase(offs[i], 36));
    var times = newList(), after = newList();
    var text = parts[2], k = 0, t = 0;
    while (k < text.length) {
      var which = charCodeAt(text, k) - 65;
      k++;
      var start = k;
      while (k < text.length && !(charCodeAt(text, k) >= 65 && charCodeAt(text, k) <= 90)) k++;
      t += parseBase(strSlice(text, start, k), 32);
      add(times, t);
      add(after, offsets[which]);
    }
    z = { times: times, after: after, first: offsets[0], rule: parts[3] === "" ? undefined : parseRule(parts[3]) };
    zoneCache[id] = z;
    return z;
  }

  // a POSIX TZ rule, as tzfile(5) has it at the end of each zone's file
  function parseRule(text) {
    var i = 0;
    function name() {
      var start;
      if (text[i] === "<") {
        start = i + 1;
        i = strIndexOf(text, ">", i) + 1;
        return strSlice(text, start, i - 1);
      }
      start = i;
      while (i < text.length && isAlphaCode(charCodeAt(text, i))) i++;
      return strSlice(text, start, i);
    }
    function number() {
      var start = i;
      while (i < text.length && isDigitAt(text, i)) i++;
      return NumberCtor(strSlice(text, start, i));
    }
    function clock() {
      var sign = 1;
      if (text[i] === "+") i++;
      else if (text[i] === "-") {
        sign = -1;
        i++;
      }
      var s = number() * 3600;
      if (text[i] === ":") {
        i++;
        s += number() * 60;
        if (text[i] === ":") {
          i++;
          s += number();
        }
      }
      return sign * s;
    }
    function when() {
      var w = { month: undefined, week: 0, weekday: 0, julian: undefined, day: 0, time: 7200 };
      if (text[i] === "M") {
        i++;
        w.month = number();
        i++;
        w.week = number();
        i++;
        w.weekday = number();
      } else if (text[i] === "J") {
        i++;
        w.julian = number();
      } else {
        w.day = number();
      }
      if (text[i] === "/") {
        i++;
        w.time = clock();
      }
      return w;
    }
    var r = { stdOffset: 0, dstOffset: 0, start: undefined, end: undefined };
    name();
    r.stdOffset = 0 - clock();
    r.dstOffset = r.stdOffset;
    if (i < text.length && text[i] !== ",") {
      name();
      r.dstOffset = i < text.length && text[i] !== "," ? 0 - clock() : r.stdOffset + 3600;
    }
    if (text[i] === ",") {
      i++;
      r.start = when();
      i++;
      r.end = when();
    }
    return r;
  }

  // when, in UTC seconds, a rule's change comes in a year, given the offset before it
  function changeAt(w, year, offset) {
    var day;
    if (w.month !== undefined) {
      var first = daysFromCivil(year, w.month, 1);
      var wd = mod(first + 4, 7);
      day = first + mod(w.weekday - wd, 7) + (w.week - 1) * 7;
      var next = w.month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, w.month + 1, 1);
      while (day >= next) day -= 7;
    } else if (w.julian !== undefined) {
      day = daysFromCivil(year, 1, 1) + w.julian - 1;
      if (w.julian >= 60 && isLeap(year)) day++;
    } else {
      day = daysFromCivil(year, 1, 1) + w.day;
    }
    return day * 86400 + w.time - offset;
  }

  // the changes a rule makes in a year: [time, offset after], in order
  function ruleChanges(r, year) {
    var a = changeAt(r.start, year, r.stdOffset);
    var b = changeAt(r.end, year, r.dstOffset);
    if (a < b) return [[a, r.dstOffset], [b, r.stdOffset]];
    return [[b, r.stdOffset], [a, r.dstOffset]];
  }

  function yearOfSeconds(secs) {
    return epochDaysToISODate(floor(secs / 86400)).year;
  }

  // the offset (seconds) of a rule at a time (seconds)
  function ruleOffset(r, secs) {
    if (r.start === undefined) return r.stdOffset;
    var year = yearOfSeconds(secs + r.stdOffset);
    var off = r.stdOffset;
    // the last change at or before secs, looking back as far as the year before
    var best = -Infinity;
    for (var y = year - 1; y <= year + 1; y++) {
      var ch = ruleChanges(r, y);
      for (var k = 0; k < 2; k++) {
        if (ch[k][0] <= secs && ch[k][0] > best) {
          best = ch[k][0];
          off = ch[k][1];
        }
      }
    }
    return off;
  }

  // the offset of a named zone, in seconds, at a time in seconds
  function zoneOffsetSeconds(z, secs) {
    var times = z.times, n = times.length;
    if (n === 0 || secs < times[0]) {
      if (n === 0 && z.rule !== undefined) return ruleOffset(z.rule, secs);
      return z.first;
    }
    if (secs >= times[n - 1]) {
      if (z.rule === undefined || z.rule.start === undefined) return z.after[n - 1];
      // the rule takes over once its own changes come after the last one written
      var off = ruleOffset(z.rule, secs);
      var lastYear = yearOfSeconds(times[n - 1]);
      if (yearOfSeconds(secs) > lastYear + 1) return off;
      var ch = ruleNextChange(z.rule, times[n - 1]);
      return secs >= ch[0] ? off : z.after[n - 1];
    }
    var lo = 0, hi = n - 1;
    while (lo < hi) {
      var m = (lo + hi + 1) >> 1;
      if (times[m] <= secs) lo = m;
      else hi = m - 1;
    }
    return z.after[lo];
  }

  // the first change a rule makes after a time (seconds): [time, offset after]
  function ruleNextChange(r, secs) {
    var year = yearOfSeconds(secs) - 1;
    for (var y = year; y <= year + 3; y++) {
      var ch = ruleChanges(r, y);
      for (var k = 0; k < 2; k++) {
        if (ch[k][0] > secs) return ch[k];
      }
    }
    return undefined;
  }

  function rulePreviousChange(r, secs) {
    var year = yearOfSeconds(secs) + 1;
    for (var y = year; y >= year - 3; y--) {
      var ch = ruleChanges(r, y);
      for (var k = 1; k >= 0; k--) {
        if (ch[k][0] < secs) return ch[k];
      }
    }
    return undefined;
  }

  var NS_PER_SECOND = 1000000000n;

  function nsToSeconds(ns) {
    return NumberCtor(bigFloorDiv(ns, NS_PER_SECOND));
  }

  // ParseTimeZoneIdentifier, for an identifier already checked: {name} or {offsetMinutes}
  function parseZoneId(id) {
    var c = charCodeAt(id, 0);
    if (c === 43 || c === 45) return { offsetMinutes: parseOffsetString(id, false) / 60000000000 };
    return { name: id };
  }

  function isOffsetZone(id) {
    var c = charCodeAt(id, 0);
    return c === 43 || c === 45;
  }

  // GetOffsetNanosecondsFor: a Number
  function offsetNsFor(tz, ns) {
    if (isOffsetZone(tz)) return parseOffsetString(tz, false);
    if (tz === "UTC") return 0;
    var z = zoneRecord(tz);
    return zoneOffsetSeconds(z, nsToSeconds(ns)) * 1000000000;
  }

  // GetISODateTimeFor
  function dateTimeFor(tz, ns) {
    return epochNsToDateTime(ns, offsetNsFor(tz, ns));
  }

  // GetPossibleEpochNanoseconds
  function possibleEpochNs(tz, dt) {
    var out = newList();
    var local;
    if (isOffsetZone(tz)) {
      var off = parseOffsetString(tz, false);
      var balanced = addNsToDateTime(dt, BigIntCtor(-off));
      checkISODaysRange(balanced.isoDate);
      add(out, utcEpochNs(balanced));
    } else {
      if (!isoDateTimeWithinLimits(dt)) throw new RangeErr("The date-time is too far away");
      local = utcEpochNs(dt);
      if (tz === "UTC") {
        add(out, local);
      } else {
        var z = zoneRecord(tz);
        var secs = nsToSeconds(local);
        var tried = newList();
        var probes = [secs - 86400, secs, secs + 86400];
        for (var p = 0; p < 3; p++) {
          var o = zoneOffsetSeconds(z, probes[p]);
          if (has(tried, o)) continue;
          add(tried, o);
          var candidate = local - BigIntCtor(o) * NS_PER_SECOND;
          if (zoneOffsetSeconds(z, nsToSeconds(candidate)) === o) add(out, candidate);
        }
        if (out.length === 2 && out[0] > out[1]) {
          var t = out[0];
          out[0] = out[1];
          out[1] = t;
        }
      }
    }
    for (var i = 0; i < out.length; i++) {
      if (!isValidEpochNs(out[i])) throw new RangeErr("The date-time is too far away");
    }
    return out;
  }

  // DisambiguatePossibleEpochNanoseconds
  function disambiguate(possible, tz, dt, disambiguation) {
    var n = possible.length;
    if (n === 1) return possible[0];
    if (n !== 0) {
      if (disambiguation === "earlier" || disambiguation === "compatible") return possible[0];
      if (disambiguation === "later") return possible[n - 1];
      throw new RangeErr("The local time is ambiguous in " + tz);
    }
    if (disambiguation === "reject") throw new RangeErr("The local time doesn't exist in " + tz);
    var epochNs = utcEpochNs(dt);
    var dayBefore = epochNs - NS_PER_DAY;
    if (!isValidEpochNs(dayBefore)) throw new RangeErr("The date-time is too far away");
    var offsetBefore = offsetNsFor(tz, dayBefore);
    var dayAfter = epochNs + NS_PER_DAY;
    if (!isValidEpochNs(dayAfter)) throw new RangeErr("The date-time is too far away");
    var offsetAfter = offsetNsFor(tz, dayAfter);
    var nanoseconds = offsetAfter - offsetBefore;
    if (disambiguation === "earlier") {
      var earlier = addNsToDateTime(dt, BigIntCtor(-nanoseconds));
      return possibleEpochNs(tz, earlier)[0];
    }
    var later = addNsToDateTime(dt, BigIntCtor(nanoseconds));
    var p = possibleEpochNs(tz, later);
    return p[p.length - 1];
  }

  // GetEpochNanosecondsFor
  function epochNsFor(tz, dt, disambiguation) {
    return disambiguate(possibleEpochNs(tz, dt), tz, dt, disambiguation);
  }

  // GetStartOfDay
  function startOfDay(tz, date) {
    var dt = isoDateTime(date, midnight());
    var possible = possibleEpochNs(tz, dt);
    if (possible.length > 0) return possible[0];
    // midnight is in a gap: the day starts when the gap ends
    var local = utcEpochNs(dt);
    var before = offsetNsFor(tz, local - NS_PER_DAY);
    var t = previousTransition(tz, local - BigIntCtor(before) + 1n);
    return t;
  }

  // GetNamedTimeZoneNextTransition: epoch nanoseconds or null
  function nextTransition(tz, ns) {
    if (tz === "UTC") return null;
    var z = zoneRecord(tz);
    var secs = nsToSeconds(ns);
    var times = z.times, n = times.length;
    var found;
    if (n > 0 && secs < times[n - 1]) {
      var lo = 0, hi = n - 1;
      while (lo < hi) {
        var m = (lo + hi) >> 1;
        if (times[m] > secs) hi = m;
        else lo = m + 1;
      }
      found = times[lo];
    } else if (z.rule !== undefined && z.rule.start !== undefined) {
      var from = n > 0 && secs < times[n - 1] ? times[n - 1] : secs;
      var last = n > 0 ? zoneOffsetSeconds(z, from) : undefined;
      var ch = ruleNextChange(z.rule, from);
      // (a change that doesn't change the offset isn't one)
      while (ch !== undefined && last !== undefined && ch[1] === last) ch = ruleNextChange(z.rule, ch[0]);
      if (ch !== undefined) found = ch[0];
    }
    if (found === undefined) return null;
    var result = BigIntCtor(found) * NS_PER_SECOND;
    if (result > NS_MAX_INSTANT) return null;
    return result;
  }

  // GetNamedTimeZonePreviousTransition
  function previousTransition(tz, ns) {
    if (tz === "UTC") return null;
    var z = zoneRecord(tz);
    // a transition strictly before ns: seconds, rounded up when ns isn't a whole second
    var secs = nsToSeconds(ns);
    if (BigIntCtor(secs) * NS_PER_SECOND !== ns) secs += 1;
    var times = z.times, n = times.length;
    var found;
    if (z.rule !== undefined && z.rule.start !== undefined && (n === 0 || secs > times[n - 1])) {
      var ch = rulePreviousChange(z.rule, secs);
      if (ch !== undefined && (n === 0 || ch[0] > times[n - 1])) {
        // the rule's change counts only if it's after the last written one and changes the offset
        var before = zoneOffsetSeconds(z, ch[0] - 1);
        while (ch !== undefined && before === ch[1] && (n === 0 || ch[0] > times[n - 1])) {
          ch = rulePreviousChange(z.rule, ch[0]);
          if (ch !== undefined) before = zoneOffsetSeconds(z, ch[0] - 1);
        }
        if (ch !== undefined && (n === 0 || ch[0] > times[n - 1])) found = ch[0];
      }
    }
    if (found === undefined && n > 0 && secs > times[0]) {
      var lo = 0, hi = n - 1;
      while (lo < hi) {
        var m = (lo + hi + 1) >> 1;
        if (times[m] < secs) lo = m;
        else hi = m - 1;
      }
      found = times[lo];
    }
    if (found === undefined) return null;
    var result = BigIntCtor(found) * NS_PER_SECOND;
    if (result < NS_MIN_INSTANT) return null;
    return result;
  }

  // ToTemporalTimeZoneIdentifier
  function toTimeZoneIdentifier(v) {
    if (isObject(v)) {
      var s = wmGet(SLOTS, v);
      if (s !== undefined && s.kind === "ZonedDateTime") return s.tz;
    }
    if (typeof v !== "string") throw new TypeErr("A time zone must be a string");
    var parsed = parseTimeZoneString(v);
    if (parsed.offsetMinutes !== undefined) return formatOffsetMinutes(parsed.offsetMinutes);
    var rec = availableNamedZone(parsed.name);
    if (rec === undefined) throw new RangeErr("Unknown time zone " + parsed.name);
    return rec.identifier;
  }

  // ParseTemporalTimeZoneString
  function parseTimeZoneString(s) {
    var id = parseTimeZoneIdentifierSyntax(s);
    if (id !== undefined) return id;
    var r = parseISODateTime(s, ALL_GOALS);
    if (r.tz !== undefined) return parseTimeZoneIdentifierSyntax(r.tz);
    if (r.z) return { name: "UTC" };
    if (r.offset !== undefined) {
      if (r.offset.seconds) throw new RangeErr("A time zone's offset can't have seconds: " + s);
      return { offsetMinutes: r.offset.ns / 60000000000 };
    }
    throw new RangeErr(s + " has no time zone");
  }

  // TimeZoneEquals
  function timeZoneEquals(one, two) {
    if (one === two) return true;
    var a = isOffsetZone(one), b = isOffsetZone(two);
    if (!a && !b) {
      var r1 = availableNamedZone(one), r2 = availableNamedZone(two);
      return r1 !== undefined && r2 !== undefined && r1.primary === r2.primary;
    }
    if (a && b) return parseOffsetString(one, false) === parseOffsetString(two, false);
    return false;
  }

  // SystemTimeZoneIdentifier: the engine knows only the host's offset now, so that's what it is
  function systemTimeZone() {
    var mins = -dateOffset(new NativeDate(dateNow()));
    if (mins === 0) return "UTC";
    return formatOffsetMinutes(mins);
  }

  // ======== calendars ========
  //
  // "iso8601" is worked out directly, as the standard writes it. Every other calendar is an object in
  // CALENDARS with the same few operations (what a date is in it, and back; how long its months and
  // years are; which month a month code is), and the arithmetic on them is ECMA-402's, written once.

  var CALENDARS = create(null);
  var CALENDAR_ALIASES = create(null);
  CALENDAR_ALIASES["ethiopic-amete-alem"] = "ethioaa";
  CALENDAR_ALIASES.islamicc = "islamic-civil";

  function availableCalendar(id) {
    var lower = toLowerASCII(id);
    if (CALENDAR_ALIASES[lower] !== undefined) lower = CALENDAR_ALIASES[lower];
    if (lower === "iso8601" || CALENDARS[lower] !== undefined) return lower;
    return undefined;
  }

  // CanonicalizeCalendar
  function canonicalizeCalendar(id) {
    var c = availableCalendar(id);
    if (c === undefined) throw new RangeErr("Unknown calendar " + id);
    return c;
  }

  // ToTemporalCalendarIdentifier
  function toCalendarIdentifier(v) {
    if (isObject(v)) {
      var s = wmGet(SLOTS, v);
      if (s !== undefined && s.cal !== undefined) return s.cal;
    }
    if (typeof v !== "string") throw new TypeErr("A calendar must be a string");
    return canonicalizeCalendar(parseCalendarString(v));
  }

  // ParseTemporalCalendarString
  function parseCalendarString(s) {
    var r;
    try {
      r = parseISODateTime(s, ALL_GOALS);
    } catch (e) {
      if (!isAnnotationValue(s)) throw new RangeErr("Invalid calendar: " + s);
      return s;
    }
    return r.calendar === undefined ? "iso8601" : r.calendar;
  }

  // GetTemporalCalendarIdentifierWithISODefault
  function calendarWithISODefault(item) {
    var s = wmGet(SLOTS, item);
    if (s !== undefined && s.cal !== undefined) return s.cal;
    var c = item.calendar;
    if (c === undefined) return "iso8601";
    return toCalendarIdentifier(c);
  }

  function calendarHasEras(cal) {
    return cal !== "iso8601" && CALENDARS[cal].eras !== undefined;
  }

  // ---- what a date is in a calendar ----

  // CalendarISOToDate
  function calendarISOToDate(cal, d) {
    if (cal === "iso8601") {
      var w = isoWeekOfYear(d);
      return {
        era: undefined, eraYear: undefined, year: d.year, month: d.month, monthCode: monthCodeFor(d.month, false),
        day: d.day, dayOfWeek: isoDayOfWeek(d), dayOfYear: isoDayOfYear(d), weekOfYear: w.week, yearOfWeek: w.year,
        daysInWeek: 7, daysInMonth: isoDaysInMonth(d.year, d.month), daysInYear: isLeap(d.year) ? 366 : 365,
        monthsInYear: 12, inLeapYear: isLeap(d.year)
      };
    }
    var c = CALENDARS[cal];
    var cd = c.fromISO(d);
    var era = undefined, eraYear = undefined;
    if (c.eras !== undefined) {
      var e = c.eraOf(cd.year, cd.month, cd.day, d);
      era = e[0];
      eraYear = e[1];
    }
    var startOfYear = c.toISO(cd.year, 1, 1);
    return {
      era: era, eraYear: eraYear, year: cd.year, month: cd.month, monthCode: c.monthCode(cd.year, cd.month),
      day: cd.day, dayOfWeek: isoDayOfWeek(d),
      dayOfYear: isoDateToEpochDays(d.year, d.month, d.day) - isoDateToEpochDays(startOfYear.year, startOfYear.month, startOfYear.day) + 1,
      weekOfYear: undefined, yearOfWeek: undefined, daysInWeek: 7, daysInMonth: c.daysInMonth(cd.year, cd.month),
      daysInYear: c.daysInYear(cd.year), monthsInYear: c.monthsInYear(cd.year), inLeapYear: c.inLeapYear(cd.year)
    };
  }

  function monthCodeFor(n, leap) {
    return "M" + pad(n, 2) + (leap ? "L" : "");
  }

  // a month code's number and whether it's a leap month; a RangeError if it isn't one at all
  function parseMonthCode(code) {
    var n = code.length;
    if ((n !== 3 && n !== 4) || code[0] !== "M") throw new RangeErr("Invalid month code " + code);
    var v = digitsAt(code, 1, 2);
    if (v < 0) throw new RangeErr("Invalid month code " + code);
    if (n === 4 && code[3] !== "L") throw new RangeErr("Invalid month code " + code);
    if (v === 0 && n === 3) throw new RangeErr("Invalid month code " + code);
    return [v, n === 4];
  }

  // ToMonthCode
  function toMonthCode(v) {
    var p = toPrimitive(v, "string");
    if (typeof p !== "string") throw new TypeErr("A month code must be a string");
    parseMonthCode(p);
    return p;
  }

  // ToOffsetString
  function toOffsetString(v) {
    var p = toPrimitive(v, "string");
    if (typeof p !== "string") throw new TypeErr("An offset must be a string");
    parseDateTimeUTCOffset(p);
    return p;
  }

  // ---- fields ----

  // Table 19, by property key (in the order they're read: by code unit)
  var FIELD_ORDER = ["day", "era", "eraYear", "hour", "microsecond", "millisecond", "minute", "month", "monthCode",
    "nanosecond", "offset", "second", "timeZone", "year"];
  var TIME_FIELDS = ["hour", "minute", "second", "millisecond", "microsecond", "nanosecond"];
  var DATE_FIELDS = ["year", "month", "monthCode", "day"];

  function convertField(name, v) {
    switch (name) {
      case "era": return toStr(toPrimitive(v, "string"));
      case "month": case "day": return toPositiveIntegerWithTruncation(v);
      case "monthCode": return toMonthCode(v);
      case "offset": return toOffsetString(v);
      case "timeZone": return toTimeZoneIdentifier(v);
    }
    return toIntegerWithTruncation(v);
  }

  // PrepareCalendarFields: required is a list of names, or "partial"
  function prepareCalendarFields(cal, fields, calendarNames, nonCalendarNames, required) {
    var names = calendarNames.concat(nonCalendarNames);
    if (calendarHasEras(cal) && has(calendarNames, "year")) names = names.concat(["era", "eraYear"]);
    var result = create(null);
    var any = false;
    for (var i = 0; i < FIELD_ORDER.length; i++) {
      var name = FIELD_ORDER[i];
      if (!has(names, name)) continue;
      var v = fields[name];
      if (v !== undefined) {
        any = true;
        result[name] = convertField(name, v);
      } else if (required !== "partial") {
        if (has(required, name)) throw new TypeErr("The " + name + " field is required");
        if (has(TIME_FIELDS, name)) result[name] = 0;
      }
    }
    if (required === "partial" && !any) throw new TypeErr("At least one field is required");
    return result;
  }

  // IsPartialTemporalObject
  function isPartialTemporalObject(v) {
    if (!isObject(v)) return false;
    var s = wmGet(SLOTS, v);
    if (s !== undefined && s.kind !== "Duration" && s.kind !== "Instant") return false;
    if (v.calendar !== undefined) return false;
    if (v.timeZone !== undefined) return false;
    return true;
  }

  // CalendarFieldKeysToIgnore
  function fieldKeysToIgnore(cal, keys) {
    var out = newList();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      add(out, k);
      if (k === "month") add(out, "monthCode");
      else if (k === "monthCode") add(out, "month");
      if (calendarHasEras(cal) && (k === "era" || k === "eraYear" || k === "year")) {
        add(out, "era");
        add(out, "eraYear");
        add(out, "year");
      }
      if (cal === "japanese" && (k === "day" || k === "month" || k === "monthCode")) {
        // (an era can start in the middle of a year)
        add(out, "era");
        add(out, "eraYear");
      }
    }
    return out;
  }

  // CalendarMergeFields
  function calendarMergeFields(cal, fields, additional) {
    var additionalKeys = newList();
    for (var i = 0; i < FIELD_ORDER.length; i++) {
      if (additional[FIELD_ORDER[i]] !== undefined) add(additionalKeys, FIELD_ORDER[i]);
    }
    var overridden = fieldKeysToIgnore(cal, additionalKeys);
    var merged = create(null);
    for (var j = 0; j < FIELD_ORDER.length; j++) {
      var k = FIELD_ORDER[j];
      var v = undefined;
      if (fields[k] !== undefined && !has(overridden, k)) v = fields[k];
      if (has(additionalKeys, k)) v = additional[k];
      if (v !== undefined) merged[k] = v;
    }
    return merged;
  }

  // ISODateToFields
  function isoDateToFields(cal, d, type) {
    var cd = calendarISOToDate(cal, d);
    var f = create(null);
    if (type === "date" || type === "year-month") f.year = cd.year;
    f.monthCode = cd.monthCode;
    if (type === "date" || type === "month-day") f.day = cd.day;
    return f;
  }

  // CalendarResolveFields
  function calendarResolveFields(cal, fields, type) {
    if (cal === "iso8601") {
      if ((type === "date" || type === "year-month") && fields.year === undefined) throw new TypeErr("year is required");
      if ((type === "date" || type === "month-day") && fields.day === undefined) throw new TypeErr("day is required");
      var month = fields.month, monthCode = fields.monthCode;
      if (monthCode === undefined) {
        if (month === undefined) throw new TypeErr("month or monthCode is required");
        return;
      }
      var mc = parseMonthCode(monthCode);
      if (mc[1] || mc[0] < 1 || mc[0] > 12) throw new RangeErr("No month " + monthCode + " in the ISO 8601 calendar");
      if (month !== undefined && month !== mc[0]) throw new RangeErr("month and monthCode don't agree");
      fields.month = mc[0];
      return;
    }
    nonISOResolveFields(CALENDARS[cal], cal, fields, type);
  }

  // CalendarDateToISO
  function calendarDateToISO(cal, fields, overflow) {
    if (cal === "iso8601") return regulateISODate(fields.year, fields.month, fields.day, overflow);
    return nonISODateToISO(CALENDARS[cal], fields, overflow);
  }

  // CalendarDateFromFields
  function calendarDateFromFields(cal, fields, overflow) {
    calendarResolveFields(cal, fields, "date");
    var result = calendarDateToISO(cal, fields, overflow);
    if (!isoDateWithinLimits(result)) throw new RangeErr("The date is out of range");
    return result;
  }

  // CalendarYearMonthFromFields
  function calendarYearMonthFromFields(cal, fields, overflow) {
    calendarResolveFields(cal, fields, "year-month");
    fields.day = 1;
    var result = calendarDateToISO(cal, fields, overflow);
    if (!isoYearMonthWithinLimits(result)) throw new RangeErr("The year and month are out of range");
    return result;
  }

  // CalendarMonthDayFromFields
  function calendarMonthDayFromFields(cal, fields, overflow) {
    calendarResolveFields(cal, fields, "month-day");
    if (cal === "iso8601") {
      var y = fields.year === undefined ? 1972 : fields.year;
      var r = regulateISODate(y, fields.month, fields.day, overflow);
      return isoDate(1972, r.month, r.day);
    }
    return nonISOMonthDayToISO(CALENDARS[cal], fields, overflow);
  }

  // InterpretTemporalDateTimeFields
  function interpretDateTimeFields(cal, fields, overflow) {
    var d = calendarDateFromFields(cal, fields, overflow);
    var t = regulateTime(fields.hour, fields.minute, fields.second, fields.millisecond, fields.microsecond, fields.nanosecond, overflow);
    return isoDateTime(d, t);
  }

  // ---- arithmetic ----

  function dateDuration(years, months, weeks, days) {
    return { years: years, months: months, weeks: weeks, days: days };
  }

  // CalendarDateAdd
  function calendarDateAdd(cal, d, dur, overflow) {
    var result;
    if (cal === "iso8601") {
      var ym = balanceISOYearMonth(d.year + dur.years, d.month + dur.months);
      var regulated = regulateISODate(ym.year, ym.month, d.day, overflow);
      result = addDaysToISODate(regulated, dur.days + 7 * dur.weeks);
    } else {
      result = nonISODateAdd(CALENDARS[cal], d, dur, overflow);
    }
    if (!isoDateWithinLimits(result)) throw new RangeErr("The date is out of range");
    return result;
  }

  // ISODateSurpasses: whether y1-m1-d1 is past isoDate2 in the direction of sign
  function surpasses(sign, y1, m1, d1, two) {
    var c;
    if (y1 !== two.year) c = y1 > two.year ? 1 : -1;
    else if (m1 !== two.month) c = m1 > two.month ? 1 : -1;
    else if (d1 !== two.day) c = d1 > two.day ? 1 : -1;
    else return false;
    return sign * c > 0;
  }

  // CalendarDateUntil
  function calendarDateUntil(cal, one, two, largestUnit) {
    if (cal !== "iso8601") return nonISODateUntil(CALENDARS[cal], one, two, largestUnit);
    var sign = -compareISODate(one, two);
    if (sign === 0) return dateDuration(0, 0, 0, 0);
    var years = 0, months = 0;
    if (largestUnit === "year") {
      years = two.year - one.year;
      while (years !== 0 && surpasses(sign, one.year + years, one.month, one.day, two)) years -= sign;
    }
    if (largestUnit === "year" || largestUnit === "month") {
      months = (two.year - (one.year + years)) * 12 + (two.month - one.month);
      var ym = balanceISOYearMonth(one.year + years, one.month + months);
      while (months !== 0 && surpasses(sign, ym.year, ym.month, one.day, two)) {
        months -= sign;
        ym = balanceISOYearMonth(one.year + years, one.month + months);
      }
    }
    var inter = balanceISOYearMonth(one.year + years, one.month + months);
    var constrained = regulateISODate(inter.year, inter.month, one.day, "constrain");
    var days = isoDateToEpochDays(two.year, two.month, two.day) -
      isoDateToEpochDays(constrained.year, constrained.month, constrained.day);
    var weeks = 0;
    if (largestUnit === "week") {
      weeks = trunc(days / 7);
      days -= weeks * 7;
    }
    return dateDuration(years, months, weeks === 0 ? 0 : weeks, days === 0 ? 0 : days);
  }

  // ---- calendars other than ISO 8601: ECMA-402's arithmetic on what each calendar says ----

  // c.fromISO(isoDate) -> {year, month (ordinal), day}; c.toISO(year, month, day) -> isoDate;
  // c.monthsInYear(y), c.daysInMonth(y, m), c.daysInYear(y), c.inLeapYear(y);
  // c.monthCode(y, m) -> code; c.monthFromCode(y, number, leap) -> ordinal, or 0 if the year has no such
  //   month, with c.constrainCode(y, number, leap) -> the ordinal to use instead;
  // c.eras: their names (with aliases in c.eraAlias); c.eraOf(y, m, d, iso) -> [era, eraYear];
  // c.yearOf(era, eraYear) -> year; c.validCode(number, leap) -> whether the calendar has such a month code.

  function nonISOResolveFields(c, cal, fields, type) {
    var hasEras = c.eras !== undefined;
    if (hasEras && (fields.era === undefined) !== (fields.eraYear === undefined)) {
      throw new TypeErr("era and eraYear go together");
    }
    var hasYear = fields.year !== undefined || (hasEras && fields.era !== undefined && fields.eraYear !== undefined);
    if ((type === "date" || type === "year-month") && !hasYear) throw new TypeErr("year is required");
    if ((type === "date" || type === "month-day") && fields.day === undefined) throw new TypeErr("day is required");
    if (fields.month === undefined && fields.monthCode === undefined) throw new TypeErr("month or monthCode is required");
    if (type === "month-day" && fields.month !== undefined && !hasYear) {
      throw new TypeErr("A month needs a year in the " + cal + " calendar; or give monthCode");
    }
    if (fields.monthCode !== undefined) {
      var mc = parseMonthCode(fields.monthCode);
      if (!c.validCode(mc[0], mc[1])) throw new RangeErr("No month " + fields.monthCode + " in the " + cal + " calendar");
    }
    if (hasEras && fields.era !== undefined) {
      var era = c.eraAlias !== undefined && c.eraAlias[fields.era] !== undefined ? c.eraAlias[fields.era] : fields.era;
      if (!has(c.eras, era)) throw new RangeErr(fields.era + " is not an era of the " + cal + " calendar");
      var y = c.yearOf(era, fields.eraYear);
      if (fields.year !== undefined && fields.year !== y) throw new RangeErr("year and era and eraYear don't agree");
      fields.year = y;
    }
    if (fields.year !== undefined && fields.monthCode !== undefined && fields.month !== undefined) {
      var code = parseMonthCode(fields.monthCode);
      var ordinal = c.monthFromCode(fields.year, code[0], code[1]);
      if (ordinal !== fields.month) throw new RangeErr("month and monthCode don't agree");
    }
  }

  // the month's ordinal in a year, from fields (monthCode first), constrained or rejected
  function nonISOMonthOf(c, year, fields, overflow) {
    if (fields.monthCode !== undefined) {
      var code = parseMonthCode(fields.monthCode);
      var m = c.monthFromCode(year, code[0], code[1]);
      if (m === 0) {
        if (overflow === "reject") throw new RangeErr("No month " + fields.monthCode + " in year " + year);
        return c.constrainCode(year, code[0], code[1]);
      }
      return m;
    }
    var n = c.monthsInYear(year);
    if (fields.month > n) {
      if (overflow === "reject") throw new RangeErr("No month " + fields.month + " in year " + year);
      return n;
    }
    return fields.month;
  }

  function nonISODateToISO(c, fields, overflow) {
    var year = fields.year;
    var month = nonISOMonthOf(c, year, fields, overflow);
    var dim = c.daysInMonth(year, month);
    var day = fields.day;
    if (day > dim) {
      if (overflow === "reject") throw new RangeErr("No day " + day + " in that month");
      day = dim;
    }
    return c.toISO(year, month, day);
  }

  // the latest ISO date from 1900 to 1972 that is a month code and day in the calendar, else the first
  // after 1972 (to 2035, as far as test262 has ECMA-402 look), or undefined
  function findReference(c, number, leap, day) {
    var top = c.fromISO(isoDate(1972, 12, 31)).year;
    var bottom = c.fromISO(isoDate(1900, 1, 1)).year;
    for (var y = top; y >= bottom; y--) {
      var m = c.monthFromCode(y, number, leap);
      if (m === 0 || day > c.daysInMonth(y, m)) continue;
      var r = c.toISO(y, m, day);
      if (r.year <= 1972 && r.year >= 1900) return r;
    }
    // (a leap month that didn't come in those years: the first time after)
    var last = c.fromISO(isoDate(2035, 12, 31)).year;
    for (var y2 = top; y2 <= last; y2++) {
      var m2 = c.monthFromCode(y2, number, leap);
      if (m2 === 0 || day > c.daysInMonth(y2, m2)) continue;
      var r2 = c.toISO(y2, m2, day);
      if (r2.year > 1972 && r2.year <= 2035) return r2;
    }
    return undefined;
  }

  // CalendarMonthDayToISOReferenceDate: with a year, the month and day are those of that year (constrained
  // or rejected), then the date is the latest from 1900 to 1972 with that month code and day
  function nonISOMonthDayToISO(c, fields, overflow) {
    var day = fields.day, code;
    if (fields.year !== undefined) {
      var y = fields.year;
      var m = nonISOMonthOf(c, y, fields, overflow);
      var dim = c.daysInMonth(y, m);
      if (day > dim) {
        if (overflow === "reject") throw new RangeErr("No day " + day + " in that month");
        day = dim;
      }
      if (!isoDateWithinLimits(c.toISO(y, m, day))) throw new RangeErr("The date is out of range");
      code = parseMonthCode(c.monthCode(y, m));
    } else {
      code = parseMonthCode(fields.monthCode);
      var most = c.maxDaysInMonth(code[0], code[1]);
      if (day > most) {
        if (overflow === "reject") throw new RangeErr("No day " + day + " in " + fields.monthCode);
        day = most;
      }
    }
    var r = findReference(c, code[0], code[1], day);
    if (r !== undefined) return r;
    if (overflow === "reject") throw new RangeErr("No such month and day in the calendar");
    var leap = code[1];
    if (leap) {
      // a leap month day that doesn't come: that day of the month without the leap
      leap = false;
      day = min(day, c.maxDaysInMonth(code[0], false));
      r = findReference(c, code[0], false, day);
      if (r !== undefined) return r;
    }
    for (var d = day - 1; d >= 1; d--) {
      r = findReference(c, code[0], leap, d);
      if (r !== undefined) return r;
    }
    throw new RangeErr("No such month and day in the calendar");
  }

  // the month after adding months to (year, ordinal month): [year, month]
  function nonISOAddMonths(c, year, month, months) {
    month += months;
    while (month > c.monthsInYear(year)) {
      month -= c.monthsInYear(year);
      year++;
    }
    while (month < 1) {
      year--;
      month += c.monthsInYear(year);
    }
    return [year, month];
  }

  // NonISODateAdd
  function nonISODateAdd(c, d, dur, overflow) {
    var cd = c.fromISO(d);
    var year = cd.year + dur.years;
    var code = parseMonthCode(c.monthCode(cd.year, cd.month));
    var month = c.monthFromCode(year, code[0], code[1]);
    if (month === 0) {
      if (overflow === "reject") throw new RangeErr("No month " + c.monthCode(cd.year, cd.month) + " in year " + year);
      month = c.constrainCode(year, code[0], code[1]);
    }
    var ym = nonISOAddMonths(c, year, month, dur.months);
    var dim = c.daysInMonth(ym[0], ym[1]);
    var day = cd.day;
    if (day > dim) {
      if (overflow === "reject") throw new RangeErr("No day " + day + " in that month");
      day = dim;
    }
    var start = c.toISO(ym[0], ym[1], day);
    return addDaysToISODate(start, dur.days + 7 * dur.weeks);
  }

  // CompareMonthCodes: by number, and a leap month after the month it follows
  function compareMonthCodes(a, b) {
    if (a === b) return 0;
    var pa = parseMonthCode(a), pb = parseMonthCode(b);
    if (pa[0] !== pb[0]) return pa[0] < pb[0] ? -1 : 1;
    return pa[1] ? 1 : -1;
  }

  // CompareSurpasses: whether year, month code, day is past the date `b` (a calendar record) by sign
  function compareSurpasses(sign, y, code, d, b) {
    if (y !== b.year) return sign * (y - b.year) > 0;
    if (code !== b.monthCode) return sign * compareMonthCodes(code, b.monthCode) > 0;
    if (d !== b.day) return sign * (d - b.day) > 0;
    return false;
  }

  function calendarRecord(c, iso) {
    var r = c.fromISO(iso);
    return { year: r.year, month: r.month, monthCode: c.monthCode(r.year, r.month), day: r.day };
  }

  // the ordinal month a month code is in a year, constrained to one there is
  function constrainedMonth(c, y, code) {
    var mc = parseMonthCode(code);
    var m = c.monthFromCode(y, mc[0], mc[1]);
    return m === 0 ? c.constrainCode(y, mc[0], mc[1]) : m;
  }

  // NonISODateSurpasses, for years and months
  function nonISOSurpasses(c, sign, a, b, years, months) {
    var y0 = a.year + years;
    if (compareSurpasses(sign, y0, a.monthCode, a.day, b)) return true;
    var ym = nonISOAddMonths(c, y0, constrainedMonth(c, y0, a.monthCode), months);
    return compareSurpasses(sign, ym[0], c.monthCode(ym[0], ym[1]), a.day, b);
  }

  // the months from (y1, m1) to (y2, m2), counting the months of the years between
  function monthsBetween(c, y1, m1, y2, m2) {
    if (y1 === y2) return m2 - m1;
    if (y1 > y2) return -monthsBetween(c, y2, m2, y1, m1);
    var n = c.monthsInYear(y1) - m1;
    for (var y = y1 + 1; y < y2; y++) n += c.monthsInYear(y);
    return n + m2;
  }

  // NonISODateUntil
  function nonISODateUntil(c, one, two, largestUnit) {
    var sign = -compareISODate(one, two);
    if (sign === 0) return dateDuration(0, 0, 0, 0);
    var a = calendarRecord(c, one), b = calendarRecord(c, two);
    var years = 0, months = 0;
    if (largestUnit === "year") {
      years = b.year - a.year;
      if (sign * years < 0) years = 0;
      while (years !== 0 && nonISOSurpasses(c, sign, a, b, years, 0)) years -= sign;
      while (!nonISOSurpasses(c, sign, a, b, years + sign, 0)) years += sign;
    }
    if (largestUnit === "year" || largestUnit === "month") {
      var y0 = a.year + years;
      months = monthsBetween(c, y0, constrainedMonth(c, y0, a.monthCode), b.year, b.month);
      if (sign * months < 0) months = 0;
      while (months !== 0 && nonISOSurpasses(c, sign, a, b, years, months)) months -= sign;
      while (!nonISOSurpasses(c, sign, a, b, years, months + sign)) months += sign;
    }
    var y1 = a.year + years;
    var ym = nonISOAddMonths(c, y1, constrainedMonth(c, y1, a.monthCode), months);
    var day = a.day;
    var dim = c.daysInMonth(ym[0], ym[1]);
    if (day > dim) day = dim;
    var constrained = c.toISO(ym[0], ym[1], day);
    var days = epochDaysOf(two) - epochDaysOf(constrained);
    var weeks = 0;
    if (largestUnit === "week") {
      weeks = trunc(days / 7);
      days -= weeks * 7;
    }
    return dateDuration(years, months, weeks === 0 ? 0 : weeks, days === 0 ? 0 : days);
  }

  // ---- the calendars other than ISO 8601 ----

  function epochDaysOf(d) {
    return isoDateToEpochDays(d.year, d.month, d.day);
  }

  // a calendar whose months are the Gregorian ones: only the years and eras differ
  function gregorianLike(id, offset, eras, eraAlias, eraOf, yearOf) {
    var c = {
      id: id, eras: eras, eraAlias: eraAlias,
      fromISO: function (d) { return { year: d.year + offset, month: d.month, day: d.day }; },
      toISO: function (y, m, d) { return isoDate(y - offset, m, d); },
      monthsInYear: function () { return 12; },
      daysInMonth: function (y, m) { return isoDaysInMonth(y - offset, m); },
      daysInYear: function (y) { return isLeap(y - offset) ? 366 : 365; },
      inLeapYear: function (y) { return isLeap(y - offset); },
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 12; },
      maxDaysInMonth: function (n) { return n === 2 ? 29 : isoDaysInMonth(1972, n); },
      eraOf: eraOf, yearOf: yearOf
    };
    return c;
  }

  CALENDARS.gregory = gregorianLike("gregory", 0, ["ce", "bce"], { ad: "ce", bc: "bce" },
    function (y) { return y > 0 ? ["ce", y] : ["bce", 1 - y]; },
    function (era, ey) { return era === "ce" ? ey : 1 - ey; });

  CALENDARS.buddhist = gregorianLike("buddhist", 543, ["be"], undefined,
    function (y) { return ["be", y]; },
    function (era, ey) { return ey; });

  CALENDARS.roc = gregorianLike("roc", -1911, ["roc", "broc"], { minguo: "roc", "before-roc": "broc", minguoqian: "broc" },
    function (y) { return y > 0 ? ["roc", y] : ["broc", 1 - y]; },
    function (era, ey) { return era === "roc" ? ey : 1 - ey; });

  // the Japanese eras since the calendar became the Gregorian one (Meiji 6): [era, first day, year it began]
  var JAPANESE_ERAS = [["reiwa", 2019, 5, 1], ["heisei", 1989, 1, 8], ["showa", 1926, 12, 25], ["taisho", 1912, 7, 30],
    ["meiji", 1873, 1, 1]];
  var JAPANESE_ERA_YEARS = { reiwa: 2019, heisei: 1989, showa: 1926, taisho: 1912, meiji: 1868 };

  CALENDARS.japanese = gregorianLike("japanese", 0, ["reiwa", "heisei", "showa", "taisho", "meiji", "ce", "bce"],
    { ad: "ce", bc: "bce" },
    function (y, m, d) {
      for (var i = 0; i < JAPANESE_ERAS.length; i++) {
        var e = JAPANESE_ERAS[i];
        if (compareISODate(isoDate(y, m, d), isoDate(e[1], e[2], e[3])) >= 0) return [e[0], y - JAPANESE_ERA_YEARS[e[0]] + 1];
      }
      return y > 0 ? ["ce", y] : ["bce", 1 - y];
    },
    function (era, ey) {
      if (era === "ce") return ey;
      if (era === "bce") return 1 - ey;
      return JAPANESE_ERA_YEARS[era] + ey - 1;
    });

  // ---- 13 months: twelve of 30 days and one of 5 or 6 (Coptic, Ethiopic) ----

  function thirteenMonths(id, epoch, eras, eraOf, yearOf) {
    // epoch: the epoch day of 1-1-1
    var leapOf = function (y) { return mod(y, 4) === 3; };
    var start = function (y) { return epoch + 365 * (y - 1) + floor(y / 4); };
    var c = {
      id: id, eras: eras, eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d);
        var y = floor((4 * (e - epoch) + 1463) / 1461);
        var doy = e - start(y);
        return { year: y, month: floor(doy / 30) + 1, day: mod(doy, 30) + 1 };
      },
      toISO: function (y, m, d) { return epochDaysToISODate(start(y) + 30 * (m - 1) + d - 1); },
      monthsInYear: function () { return 13; },
      daysInMonth: function (y, m) { return m < 13 ? 30 : leapOf(y) ? 6 : 5; },
      daysInYear: function (y) { return leapOf(y) ? 366 : 365; },
      inLeapYear: leapOf,
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 13; },
      maxDaysInMonth: function (n) { return n < 13 ? 30 : 6; },
      eraOf: eraOf, yearOf: yearOf
    };
    return c;
  }

  // (1-1-1 Coptic is 284-08-29 Julian, 284-08-29 + 1 Gregorian; Ethiopic 8-08-29 Julian)
  var COPTIC_EPOCH = isoDateToEpochDays(284, 8, 29);
  var ETHIOPIC_EPOCH = isoDateToEpochDays(8, 8, 27);

  CALENDARS.coptic = thirteenMonths("coptic", COPTIC_EPOCH, ["am"],
    function (y) { return ["am", y]; },
    function (era, ey) { return ey; });

  CALENDARS.ethiopic = thirteenMonths("ethiopic", ETHIOPIC_EPOCH, ["am", "aa"],
    function (y) { return y > 0 ? ["am", y] : ["aa", y + 5500]; },
    function (era, ey) { return era === "am" ? ey : ey - 5500; });

  CALENDARS.ethioaa = thirteenMonths("ethioaa", ETHIOPIC_EPOCH - 5500 * 365 - 1375, ["aa"],
    function (y) { return ["aa", y]; },
    function (era, ey) { return ey; });

  // ---- Indian national (Saka) ----

  (function () {
    var start = function (y) {
      // 1 Chaitra: 22 March of Gregorian year y + 78, 21 March in a leap year
      var g = y + 78;
      return isoDateToEpochDays(g, 3, isLeap(g) ? 21 : 22);
    };
    var dim = function (y, m) {
      if (m === 1) return isLeap(y + 78) ? 31 : 30;
      return m <= 6 ? 31 : 30;
    };
    var c = {
      id: "indian", eras: ["shaka"], eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d);
        var y = d.year - 78;
        if (e < start(y)) y--;
        var doy = e - start(y);
        var m = 1;
        while (doy >= dim(y, m)) {
          doy -= dim(y, m);
          m++;
        }
        return { year: y, month: m, day: doy + 1 };
      },
      toISO: function (y, m, d) {
        var e = start(y);
        for (var k = 1; k < m; k++) e += dim(y, k);
        return epochDaysToISODate(e + d - 1);
      },
      monthsInYear: function () { return 12; },
      daysInMonth: dim,
      daysInYear: function (y) { return isLeap(y + 78) ? 366 : 365; },
      inLeapYear: function (y) { return isLeap(y + 78); },
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 12; },
      maxDaysInMonth: function (n) { return n <= 6 ? 31 : 30; },
      eraOf: function (y) { return ["shaka", y]; },
      yearOf: function (era, ey) { return ey; }
    };
    CALENDARS.indian = c;
  })();

  // ---- Persian (solar Hijri), by ICU's 33-year arithmetic ----

  (function () {
    var EPOCH = isoDateToEpochDays(622, 3, 22);
    var CUMULATIVE = [0, 31, 62, 93, 124, 155, 186, 216, 246, 276, 306, 336];
    var notLeap = create(null);
    for (var i = 0; i < PERSIAN_NOT_LEAP.length; i++) notLeap[PERSIAN_NOT_LEAP[i]] = true;
    var leapOf = function (y) {
      if (notLeap[y] === true) return false;
      if (notLeap[y - 1] === true) return true;
      return mod(25 * y + 11, 33) < 8;
    };
    var start = function (y) { return EPOCH - 1 + 365 * (y - 1) + floor((8 * y + 21) / 33) - (notLeap[y - 1] === true ? 1 : 0); };
    var c = {
      id: "persian", eras: ["ap"], eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d);
        var since = e - EPOCH + 1;
        var y = 1 + floor((33 * since + 3) / 12053);
        var doy = e - start(y);
        if (doy < 0) {
          y--;
          doy = e - start(y);
        } else if (doy >= (leapOf(y) ? 366 : 365)) {
          doy -= leapOf(y) ? 366 : 365;
          y++;
        }
        var m = doy < 216 ? floor(doy / 31) : floor((doy - 6) / 30);
        return { year: y, month: m + 1, day: doy - CUMULATIVE[m] + 1 };
      },
      toISO: function (y, m, d) { return epochDaysToISODate(start(y) + CUMULATIVE[m - 1] + d - 1); },
      monthsInYear: function () { return 12; },
      daysInMonth: function (y, m) { return m <= 6 ? 31 : m <= 11 ? 30 : leapOf(y) ? 30 : 29; },
      daysInYear: function (y) { return leapOf(y) ? 366 : 365; },
      inLeapYear: leapOf,
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 12; },
      maxDaysInMonth: function (n) { return n <= 6 ? 31 : 30; },
      eraOf: function (y) { return ["ap", y]; },
      yearOf: function (era, ey) { return ey; }
    };
    CALENDARS.persian = c;
  })();

  // ---- Islamic: arithmetic (civil, tbla), and Umm al-Qura from its table ----

  function islamicEraOf(y) {
    return y > 0 ? ["ah", y] : ["bh", 1 - y];
  }

  function islamicYearOf(era, ey) {
    return era === "ah" ? ey : 1 - ey;
  }

  function islamicArithmetic(id, epoch) {
    var leapOf = function (y) { return mod(14 + 11 * y, 30) < 11; };
    var start = function (y) { return epoch + 354 * (y - 1) + floor((3 + 11 * y) / 30); };
    var monthStart = function (y, m) { return start(y) + 29 * (m - 1) + floor(m / 2); };
    var c = {
      id: id, eras: ["ah", "bh"], eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d);
        var y = floor((30 * (e - epoch) + 10646) / 10631);
        if (e < start(y)) y--;
        else if (e >= start(y + 1)) y++;
        var m = 1;
        while (m < 12 && e >= monthStart(y, m + 1)) m++;
        return { year: y, month: m, day: e - monthStart(y, m) + 1 };
      },
      toISO: function (y, m, d) { return epochDaysToISODate(monthStart(y, m) + d - 1); },
      monthsInYear: function () { return 12; },
      daysInMonth: function (y, m) { return m === 12 ? (leapOf(y) ? 30 : 29) : m % 2 === 1 ? 30 : 29; },
      daysInYear: function (y) { return leapOf(y) ? 355 : 354; },
      inLeapYear: leapOf,
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 12; },
      maxDaysInMonth: function (n) { return n % 2 === 1 || n === 12 ? 30 : 29; },
      eraOf: islamicEraOf, yearOf: islamicYearOf
    };
    return c;
  }

  // (1 Muharram 1 AH: 16 July 622 Julian, which is 19 July Gregorian; tbla's is a day earlier)
  CALENDARS["islamic-civil"] = islamicArithmetic("islamic-civil", isoDateToEpochDays(622, 7, 19));
  CALENDARS["islamic-tbla"] = islamicArithmetic("islamic-tbla", isoDateToEpochDays(622, 7, 18));

  // a calendar of years made of months from a table (Umm al-Qura, Chinese, Korean): each year has a first
  // day and its months' lengths, and perhaps a leap month; outside the table, fallback is asked
  function tableCalendar(c, table, fallback) {
    // table: {first: the first year, starts: each year's first epoch day, lengths: [[29 or 30, ...]], leaps: ordinal of the leap month or 0}
    var inTable = function (y) { return y >= table.first && y < table.first + table.starts.length; };
    c.fromISO = function (d) {
      var e = epochDaysOf(d);
      var n = table.starts.length;
      if (e < table.starts[0] || e >= table.end) return fallback.fromISO(d);
      var lo = 0, hi = n - 1;
      while (lo < hi) {
        var mid = (lo + hi + 1) >> 1;
        if (table.starts[mid] <= e) lo = mid;
        else hi = mid - 1;
      }
      var doy = e - table.starts[lo];
      var lengths = table.lengths[lo];
      var m = 0;
      while (doy >= lengths[m]) {
        doy -= lengths[m];
        m++;
      }
      return { year: table.first + lo, month: m + 1, day: doy + 1 };
    };
    c.toISO = function (y, m, d) {
      if (!inTable(y)) return fallback.toISO(y, m, d);
      var i = y - table.first;
      var e = table.starts[i];
      for (var k = 0; k < m - 1; k++) e += table.lengths[i][k];
      return epochDaysToISODate(e + d - 1);
    };
    c.monthsInYear = function (y) { return inTable(y) ? table.lengths[y - table.first].length : fallback.monthsInYear(y); };
    c.daysInMonth = function (y, m) { return inTable(y) ? table.lengths[y - table.first][m - 1] : fallback.daysInMonth(y, m); };
    c.daysInYear = function (y) {
      if (!inTable(y)) return fallback.daysInYear(y);
      var l = table.lengths[y - table.first], t = 0;
      for (var k = 0; k < l.length; k++) t += l[k];
      return t;
    };
    c.leapMonth = function (y) { return inTable(y) ? table.leaps[y - table.first] : fallback.leapMonth(y); };
    return c;
  }

  // the table data: each year's first day (days after the year before's first), then its months' lengths
  // as bits (1: 30 days), then the leap month (a letter: A none, B the 1st...)
  function readTable(text, first, firstStart) {
    var t = { first: first, starts: newList(), lengths: newList(), leaps: newList(), end: 0 };
    var items = strSplit(text, " ");
    var e = firstStart;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it === "") continue;
      var leap = charCodeAt(it, it.length - 1) - 65;
      var count = leap > 0 ? 13 : 12;
      var bits = parseBase(strSlice(it, 0, it.length - 1), 32);
      var lengths = newList();
      var total = 0;
      for (var k = 0; k < count; k++) {
        var len = (bits >> (count - 1 - k)) & 1 ? 30 : 29;
        add(lengths, len);
        total += len;
      }
      add(t.starts, e);
      add(t.lengths, lengths);
      add(t.leaps, leap);
      e += total;
    }
    t.end = e;
    return t;
  }

  (function () {
    var civil = CALENDARS["islamic-civil"];
    var c = {
      id: "islamic-umalqura", eras: ["ah", "bh"], eraAlias: undefined,
      inLeapYear: function (y) { return c.daysInYear(y) > 354; },
      monthCode: function (y, m) { return monthCodeFor(m, false); },
      monthFromCode: function (y, n, leap) { return leap ? 0 : n; },
      constrainCode: function (y, n) { return n; },
      validCode: function (n, leap) { return !leap && n >= 1 && n <= 12; },
      maxDaysInMonth: function () { return 30; },
      eraOf: islamicEraOf, yearOf: islamicYearOf
    };
    var table = null;
    var lazyTable = function () {
      if (table === null) table = readTable(UMALQURA_DATA, UMALQURA_FIRST, isoDateToEpochDays(UMALQURA_START[0], UMALQURA_START[1], UMALQURA_START[2]));
      return table;
    };
    // (the table is read the first time it's needed)
    var made = null;
    var get = function () {
      if (made === null) made = tableCalendar({}, lazyTable(), civil);
      return made;
    };
    c.fromISO = function (d) { return get().fromISO(d); };
    c.toISO = function (y, m, d) { return get().toISO(y, m, d); };
    c.monthsInYear = function () { return 12; };
    c.daysInMonth = function (y, m) { return get().daysInMonth(y, m); };
    c.daysInYear = function (y) { return get().daysInYear(y); };
    CALENDARS["islamic-umalqura"] = c;
  })();

  // ---- Hebrew ----

  (function () {
    // (Dershowitz and Reingold's arithmetic; the epoch is 1 Tishri AM 1, as days since 1970)
    var EPOCH = -1373427 - 719163;
    var leapOf = function (y) { return mod(7 * y + 1, 19) < 7; };
    var elapsed = function (y) {
      var months = floor((235 * y - 234) / 19);
      var parts = 12084 + 13753 * months;
      var day = 29 * months + floor(parts / 25920);
      return mod(3 * (day + 1), 7) < 3 ? day + 1 : day;
    };
    var newYear = function (y) {
      var ny0 = elapsed(y - 1), ny1 = elapsed(y), ny2 = elapsed(y + 1);
      var correction = ny2 - ny1 === 356 ? 2 : ny1 - ny0 === 382 ? 1 : 0;
      return EPOCH + ny1 + correction;
    };
    var yearLength = function (y) { return newYear(y + 1) - newYear(y); };
    var dim = function (y, m) {
      var leap = leapOf(y);
      if (m === 2) return yearLength(y) % 10 === 5 ? 30 : 29;
      if (m === 3) return yearLength(y) % 10 === 3 ? 29 : 30;
      if (leap) return [30, 0, 0, 29, 30, 30, 29, 30, 29, 30, 29, 30, 29][m - 1];
      return [30, 0, 0, 29, 30, 29, 30, 29, 30, 29, 30, 29][m - 1];
    };
    var c = {
      id: "hebrew", eras: ["am"], eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d);
        var y = floor((e - EPOCH) / 365.2468) + 1;
        while (newYear(y + 1) <= e) y++;
        while (newYear(y) > e) y--;
        var doy = e - newYear(y);
        var m = 1;
        while (doy >= dim(y, m)) {
          doy -= dim(y, m);
          m++;
        }
        return { year: y, month: m, day: doy + 1 };
      },
      toISO: function (y, m, d) {
        var e = newYear(y);
        for (var k = 1; k < m; k++) e += dim(y, k);
        return epochDaysToISODate(e + d - 1);
      },
      monthsInYear: function (y) { return leapOf(y) ? 13 : 12; },
      daysInMonth: dim,
      daysInYear: yearLength,
      inLeapYear: leapOf,
      monthCode: function (y, m) {
        if (!leapOf(y) || m < 6) return monthCodeFor(m, false);
        if (m === 6) return "M05L";
        return monthCodeFor(m - 1, false);
      },
      monthFromCode: function (y, n, leap) {
        if (leap) return n === 5 && leapOf(y) ? 6 : 0;
        return leapOf(y) && n >= 6 ? n + 1 : n;
      },
      // (Adar I, in a year with one Adar, is that Adar)
      constrainCode: function (y, n) { return leapOf(y) && n >= 6 ? n + 1 : n === 5 ? 6 : n; },
      validCode: function (n, leap) { return leap ? n === 5 : n >= 1 && n <= 12; },
      maxDaysInMonth: function (n, leap) { return leap ? 30 : [30, 30, 30, 29, 30, 29, 30, 29, 30, 29, 30, 29][n - 1]; },
      eraOf: function (y) { return ["am", y]; },
      yearOf: function (era, ey) { return ey; }
    };
    CALENDARS.hebrew = c;
  })();

  // ---- Chinese and Korean (Dangi): lunisolar, from tables of their years ----

  function lunisolar(id, data, first, start) {
    var table = null;
    var get = function () {
      if (table === null) table = readTable(data, first, isoDateToEpochDays(start[0], start[1], start[2]));
      return table;
    };
    // outside the table: the nearest year in it with the same leap month or none, shifted (not exact)
    var calc = null;
    var t = function () {
      if (calc === null) calc = tableCalendar({}, get(), null);
      return calc;
    };
    var inRange = function (y) { var tb = get(); return y >= tb.first && y < tb.first + tb.starts.length; };
    var clampYear = function (y) { var tb = get(); return y < tb.first ? tb.first : tb.first + tb.starts.length - 1; };
    var c = {
      id: id, eras: undefined, eraAlias: undefined,
      fromISO: function (d) {
        var e = epochDaysOf(d), tb = get();
        if (e >= tb.starts[0] && e < tb.end) return t().fromISO(d);
        // (approximate: as the table's year at the same place in the 19-year cycle)
        var shiftYears = d.year < tb.first + 10 ? (tb.first + 38 - d.year) : (tb.first + tb.starts.length - 38 - d.year);
        shiftYears = shiftYears - mod(shiftYears, 19);
        var days = isoDateToEpochDays(d.year + shiftYears, d.month, d.day) - e;
        var r = t().fromISO(epochDaysToISODate(e + days));
        return { year: r.year - shiftYears, month: r.month, day: r.day };
      },
      toISO: function (y, m, d) {
        if (inRange(y)) return t().toISO(y, m, d);
        var shiftYears = y < get().first ? get().first + 38 - y : get().first + get().starts.length - 38 - y;
        shiftYears = shiftYears - mod(shiftYears, 19);
        var r = t().toISO(y + shiftYears, min(m, t().monthsInYear(y + shiftYears)), d);
        return addDaysToISODate(r, isoDateToEpochDays(r.year - shiftYears, r.month, r.day) - isoDateToEpochDays(r.year, r.month, r.day));
      },
      monthsInYear: function (y) { return t().monthsInYear(inRange(y) ? y : clampYear(y)); },
      daysInMonth: function (y, m) { return t().daysInMonth(inRange(y) ? y : clampYear(y), m); },
      daysInYear: function (y) { return t().daysInYear(inRange(y) ? y : clampYear(y)); },
      inLeapYear: function (y) { return c.monthsInYear(y) === 13; },
      monthCode: function (y, m) {
        var leap = t().leapMonth(inRange(y) ? y : clampYear(y));
        if (leap === 0 || m < leap) return monthCodeFor(m, false);
        if (m === leap) return monthCodeFor(m - 1, true);
        return monthCodeFor(m - 1, false);
      },
      monthFromCode: function (y, n, isLeapMonth) {
        var leap = t().leapMonth(inRange(y) ? y : clampYear(y));
        if (isLeapMonth) return leap !== 0 && leap === n + 1 ? leap : 0;
        return leap !== 0 && n >= leap ? n + 1 : n;
      },
      constrainCode: function (y, n) { return c.monthFromCode(y, n, false); },
      validCode: function (n) { return n >= 1 && n <= 12; },
      maxDaysInMonth: function () { return 30; },
      eraOf: undefined, yearOf: undefined
    };
    return c;
  }

  CALENDARS.chinese = lunisolar("chinese", CHINESE_DATA, CHINESE_FIRST, CHINESE_START);
  CALENDARS.dangi = lunisolar("dangi", DANGI_DATA, DANGI_FIRST, DANGI_START);

  // ======== durations ========

  var DURATION_FIELDS = ["years", "months", "weeks", "days", "hours", "minutes", "seconds", "milliseconds", "microseconds", "nanoseconds"];
  var TWO_32 = 4294967296;

  function signedZero(x) {
    return x === 0 ? 0 : x;
  }

  // DurationSign, of a list of the ten values
  function durationSign(v) {
    for (var i = 0; i < 10; i++) {
      if (v[i] < 0) return -1;
      if (v[i] > 0) return 1;
    }
    return 0;
  }

  // TimeDurationFromComponents
  function timeDurationFrom(h, mi, s, ms, us, ns) {
    return BigIntCtor(h) * 3600000000000n + BigIntCtor(mi) * 60000000000n + BigIntCtor(s) * 1000000000n +
      BigIntCtor(ms) * 1000000n + BigIntCtor(us) * 1000n + BigIntCtor(ns);
  }

  // IsValidDuration
  function isValidDuration(v) {
    var sign = 0;
    for (var i = 0; i < 10; i++) {
      var x = v[i];
      if (!isFiniteNum(x)) return false;
      if (x < 0) {
        if (sign > 0) return false;
        sign = -1;
      } else if (x > 0) {
        if (sign < 0) return false;
        sign = 1;
      }
    }
    if (abs(v[0]) >= TWO_32 || abs(v[1]) >= TWO_32 || abs(v[2]) >= TWO_32) return false;
    // (a quick look first: each is under 2**53 seconds' worth, or it can't be)
    if (abs(v[3]) > 1.05e11 || abs(v[4]) > 2.6e12 || abs(v[5]) > 1.6e14 || abs(v[6]) > 9.1e15 ||
        abs(v[7]) > 9.1e18 || abs(v[8]) > 9.1e21 || abs(v[9]) > 9.1e24) return false;
    var total = BigIntCtor(v[3]) * NS_PER_DAY + timeDurationFrom(v[4], v[5], v[6], v[7], v[8], v[9]);
    return bigAbs(total) <= MAX_TIME_DURATION;
  }

  function durationValues(s) {
    return [s.years, s.months, s.weeks, s.days, s.hours, s.minutes, s.seconds, s.milliseconds, s.microseconds, s.nanoseconds];
  }

  // CreateDateDurationRecord
  function createDateDuration(years, months, weeks, days) {
    if (!isValidDuration([years, months, weeks, days, 0, 0, 0, 0, 0, 0])) throw new RangeErr("The duration is out of range");
    return dateDuration(years, months, weeks, days);
  }

  // AdjustDateDurationRecord
  function adjustDateDuration(dd, days, weeks, months) {
    return createDateDuration(dd.years, months === undefined ? dd.months : months, weeks === undefined ? dd.weeks : weeks, days);
  }

  function dateDurationSign(dd) {
    var v = [dd.years, dd.months, dd.weeks, dd.days];
    for (var i = 0; i < 4; i++) {
      if (v[i] < 0) return -1;
      if (v[i] > 0) return 1;
    }
    return 0;
  }

  function internalDuration(date, time) {
    return { date: date, time: time };
  }

  function zeroDateDuration() {
    return dateDuration(0, 0, 0, 0);
  }

  // InternalDurationSign
  function internalSign(d) {
    var s = dateDurationSign(d.date);
    return s !== 0 ? s : bigSign(d.time);
  }

  // Add24HourDaysToTimeDuration
  function add24HourDays(td, days) {
    var r = td + BigIntCtor(days) * NS_PER_DAY;
    if (bigAbs(r) > MAX_TIME_DURATION) throw new RangeErr("The duration is out of range");
    return r;
  }

  // AddTimeDuration
  function addTimeDuration(a, b) {
    var r = a + b;
    if (bigAbs(r) > MAX_TIME_DURATION) throw new RangeErr("The duration is out of range");
    return r;
  }

  // ToInternalDurationRecord
  function toInternal(s) {
    return internalDuration(dateDuration(s.years, s.months, s.weeks, s.days),
      timeDurationFrom(s.hours, s.minutes, s.seconds, s.milliseconds, s.microseconds, s.nanoseconds));
  }

  // ToInternalDurationRecordWith24HourDays
  function toInternalWith24HourDays(s) {
    var td = timeDurationFrom(s.hours, s.minutes, s.seconds, s.milliseconds, s.microseconds, s.nanoseconds);
    td = add24HourDays(td, s.days);
    return internalDuration(dateDuration(s.years, s.months, s.weeks, 0), td);
  }

  // ToDateDurationRecordWithoutTime
  function toDateDurationWithoutTime(s) {
    var internal = toInternalWith24HourDays(s);
    var days = NumberCtor(internal.time / NS_PER_DAY);
    return createDateDuration(internal.date.years, internal.date.months, internal.date.weeks, days);
  }

  // RoundTimeDurationToIncrement
  function roundTimeDurationToIncrement(d, increment, mode) {
    var r = roundToIncrement(d, increment, mode);
    if (bigAbs(r) > MAX_TIME_DURATION) throw new RangeErr("The duration is out of range");
    return r;
  }

  // RoundTimeDuration
  function roundTimeDuration(d, increment, unit, mode) {
    return roundTimeDurationToIncrement(d, BigIntCtor(increment) * UNIT_NS[unit], mode);
  }

  // TotalTimeDuration
  function totalTimeDuration(d, unit) {
    return ratioToNumber(d, UNIT_NS[unit]);
  }

  // TemporalDurationFromInternal: the ten values, checked
  function durationFromInternal(internal, largestUnit) {
    var sign = bigSign(internal.time);
    var ns = bigAbs(internal.time);
    var us = 0n, ms = 0n, s = 0n, mi = 0n, h = 0n, d = 0n;
    var li = unitIndex(largestUnit);
    if (li <= 9 - 1) {
      us = ns / 1000n;
      ns = ns % 1000n;
    }
    if (li <= 9 - 2) {
      ms = us / 1000n;
      us = us % 1000n;
    }
    if (li <= 9 - 3) {
      s = ms / 1000n;
      ms = ms % 1000n;
    }
    if (li <= 9 - 4) {
      mi = s / 60n;
      s = s % 60n;
    }
    if (li <= 9 - 5) {
      h = mi / 60n;
      mi = mi % 60n;
    }
    if (li <= 9 - 6) {
      d = h / 24n;
      h = h % 24n;
    }
    var v = [internal.date.years, internal.date.months, internal.date.weeks,
      signedZero(internal.date.days + NumberCtor(d) * sign),
      signedZero(NumberCtor(h) * sign), signedZero(NumberCtor(mi) * sign), signedZero(NumberCtor(s) * sign),
      signedZero(NumberCtor(ms) * sign), signedZero(NumberCtor(us) * sign), signedZero(NumberCtor(ns) * sign)];
    if (!isValidDuration(v)) throw new RangeErr("The duration is out of range");
    return v;
  }

  // DefaultTemporalLargestUnit
  function defaultLargestUnit(v) {
    for (var i = 0; i < 9; i++) {
      if (v[i] !== 0) return UNITS[i];
    }
    return "nanosecond";
  }

  // ---- rounding a duration relative to a date ----

  // the epoch nanoseconds of a date-time, in a zone or (with no zone) as if in UTC
  function epochNsOf(dt, tz) {
    if (tz === undefined) return utcEpochNs(dt);
    return epochNsFor(tz, dt, "compatible");
  }

  // NudgeToCalendarUnit: {duration, nudgedEpochNs, didExpandCalendarUnit, total}
  function nudgeToCalendarUnit(sign, duration, originEpochNs, destEpochNs, dt, tz, cal, increment, unit, mode) {
    var r1, r2;
    var dd = duration.date;
    var weeksExtra = 0;
    if (unit === "year") {
      r1 = NumberCtor(roundToIncrement(BigIntCtor(dd.years), BigIntCtor(increment), "trunc"));
    } else if (unit === "month") {
      r1 = NumberCtor(roundToIncrement(BigIntCtor(dd.months), BigIntCtor(increment), "trunc"));
    } else if (unit === "week") {
      var yearsMonths = adjustDateDuration(dd, 0, 0);
      var weeksStart = calendarDateAdd(cal, dt.isoDate, yearsMonths, "constrain");
      var weeksEnd = addDaysToISODate(weeksStart, dd.days);
      var untilResult = calendarDateUntil(cal, weeksStart, weeksEnd, "week");
      r1 = NumberCtor(roundToIncrement(BigIntCtor(dd.weeks + untilResult.weeks), BigIntCtor(increment), "trunc"));
    } else {
      r1 = NumberCtor(roundToIncrement(BigIntCtor(dd.days), BigIntCtor(increment), "trunc"));
    }
    // the duration with r of the unit, and the epoch nanoseconds it reaches
    function durationWith(r) {
      if (unit === "year") return createDateDuration(r, 0, 0, 0);
      if (unit === "month") return adjustDateDuration(dd, 0, 0, r);
      if (unit === "week") return adjustDateDuration(dd, 0, r);
      return adjustDateDuration(dd, r);
    }
    function reach(d) {
      var date = calendarDateAdd(cal, dt.isoDate, d, "constrain");
      return epochNsOf(isoDateTime(date, dt.time), tz);
    }
    r2 = r1 + increment * sign;
    var startDuration = durationWith(r1), endDuration = durationWith(r2);
    // (where the duration starts is where it started: the date-time again could be the other of two)
    var startEpochNs = dateDurationSign(startDuration) === 0 ? originEpochNs : reach(startDuration);
    var endEpochNs = reach(endDuration);
    // (a day that had to be constrained can leave the destination past the end: the window moves on)
    while (sign === 1 ? destEpochNs > endEpochNs : destEpochNs < endEpochNs) {
      r1 = r2;
      r2 = r1 + increment * sign;
      startDuration = endDuration;
      startEpochNs = endEpochNs;
      endDuration = durationWith(r2);
      endEpochNs = reach(endDuration);
    }
    if (sign === 1) {
      if (startEpochNs > destEpochNs) throw new RangeErr("The duration can't be rounded");
    } else if (destEpochNs > startEpochNs) {
      throw new RangeErr("The duration can't be rounded");
    }
    var num = destEpochNs - startEpochNs, den = endEpochNs - startEpochNs;
    // total = r1 + progress * increment * sign
    var totalNum = BigIntCtor(r1) * den + num * BigIntCtor(increment * sign);
    var total = ratioToNumber(totalNum, den);
    var expand;
    if (num === den) {
      expand = true;
    } else {
      var umode = unsignedRoundingMode(mode, sign < 0);
      var r1q = BigIntCtor(abs(r1) / increment);
      expand = roundsUp(r1q, bigAbs(num), bigAbs(den), umode);
    }
    var resultDuration = expand ? endDuration : startDuration;
    return {
      duration: internalDuration(resultDuration, 0n), nudgedEpochNs: expand ? endEpochNs : startEpochNs,
      didExpandCalendarUnit: expand, total: total
    };
  }

  // NudgeToZonedTime
  function nudgeToZonedTime(sign, duration, originEpochNs, dt, tz, cal, increment, unit, mode) {
    var start = calendarDateAdd(cal, dt.isoDate, duration.date, "constrain");
    var startDateTime = isoDateTime(start, dt.time);
    var endDate = addDaysToISODate(start, sign);
    var endDateTime = isoDateTime(endDate, dt.time);
    var startEpochNs = dateDurationSign(duration.date) === 0 ? originEpochNs : epochNsFor(tz, startDateTime, "compatible");
    var endEpochNs = epochNsFor(tz, endDateTime, "compatible");
    var daySpan = endEpochNs - startEpochNs;
    if (bigSign(daySpan) !== sign) throw new RangeErr("The duration can't be rounded");
    var inc = BigIntCtor(increment) * UNIT_NS[unit];
    var rounded = roundTimeDurationToIncrement(duration.time, inc, mode);
    var beyond = addTimeDuration(rounded, -daySpan);
    var didRoundBeyondDay, dayDelta, nudged;
    if (bigSign(beyond) !== -sign) {
      didRoundBeyondDay = true;
      dayDelta = sign;
      rounded = roundTimeDurationToIncrement(beyond, inc, mode);
      nudged = rounded + endEpochNs;
    } else {
      didRoundBeyondDay = false;
      dayDelta = 0;
      nudged = rounded + startEpochNs;
    }
    var dd = adjustDateDuration(duration.date, duration.date.days + dayDelta);
    return { duration: internalDuration(dd, rounded), nudgedEpochNs: nudged, didExpandCalendarUnit: didRoundBeyondDay };
  }

  // NudgeToDayOrTime
  function nudgeToDayOrTime(duration, destEpochNs, largestUnit, increment, smallestUnit, mode) {
    var td = add24HourDays(duration.time, duration.date.days);
    var rounded = roundTimeDurationToIncrement(td, BigIntCtor(increment) * UNIT_NS[smallestUnit], mode);
    var diff = addTimeDuration(rounded, -td);
    var wholeDays = td / NS_PER_DAY;
    var roundedWholeDays = rounded / NS_PER_DAY;
    var dayDelta = roundedWholeDays - wholeDays;
    var dayDeltaSign = bigSign(dayDelta);
    var didExpandDays = dayDeltaSign === bigSign(td);
    var nudged = diff + destEpochNs;
    var days = 0;
    var remainder = rounded;
    if (unitCategory(largestUnit) === "date") {
      days = NumberCtor(roundedWholeDays);
      remainder = rounded - roundedWholeDays * NS_PER_DAY;
    }
    var dd = adjustDateDuration(duration.date, days);
    return { duration: internalDuration(dd, remainder), nudgedEpochNs: nudged, didExpandCalendarUnit: didExpandDays };
  }

  // BubbleRelativeDuration
  function bubbleRelativeDuration(sign, duration, nudgedEpochNs, dt, tz, cal, largestUnit, smallestUnit) {
    if (smallestUnit === largestUnit) return duration;
    var largestIndex = unitIndex(largestUnit);
    var i = unitIndex(smallestUnit) - 1;
    while (i >= largestIndex) {
      var unit = UNITS[i];
      if (unit !== "week" || largestUnit === "week") {
        var endDuration;
        var dd = duration.date;
        if (unit === "year") endDuration = createDateDuration(dd.years + sign, 0, 0, 0);
        else if (unit === "month") endDuration = adjustDateDuration(dd, 0, 0, dd.months + sign);
        else endDuration = adjustDateDuration(dd, 0, dd.weeks + sign);
        var end = calendarDateAdd(cal, dt.isoDate, endDuration, "constrain");
        var endEpochNs = epochNsOf(isoDateTime(end, dt.time), tz);
        var beyondEnd = nudgedEpochNs - endEpochNs;
        if (bigSign(beyondEnd) !== -sign) duration = internalDuration(endDuration, 0n);
        else break;
      }
      i--;
    }
    return duration;
  }

  // RoundRelativeDuration
  function roundRelativeDuration(duration, originEpochNs, destEpochNs, dt, tz, cal, largestUnit, increment, smallestUnit, mode) {
    var irregular = isCalendarUnit(smallestUnit) || (tz !== undefined && smallestUnit === "day");
    var sign = internalSign(duration) < 0 ? -1 : 1;
    var nudge;
    if (irregular) nudge = nudgeToCalendarUnit(sign, duration, originEpochNs, destEpochNs, dt, tz, cal, increment, smallestUnit, mode);
    else if (tz !== undefined) nudge = nudgeToZonedTime(sign, duration, originEpochNs, dt, tz, cal, increment, smallestUnit, mode);
    else nudge = nudgeToDayOrTime(duration, destEpochNs, largestUnit, increment, smallestUnit, mode);
    duration = nudge.duration;
    if (nudge.didExpandCalendarUnit && smallestUnit !== "week") {
      var startUnit = largerUnit(smallestUnit, "day");
      duration = bubbleRelativeDuration(sign, duration, nudge.nudgedEpochNs, dt, tz, cal, largestUnit, startUnit);
    }
    return duration;
  }

  // TotalRelativeDuration
  function totalRelativeDuration(duration, originEpochNs, destEpochNs, dt, tz, cal, unit) {
    if (isCalendarUnit(unit) || (tz !== undefined && unit === "day")) {
      var sign = internalSign(duration) < 0 ? -1 : 1;
      return nudgeToCalendarUnit(sign, duration, originEpochNs, destEpochNs, dt, tz, cal, 1, unit, "trunc").total;
    }
    var td = add24HourDays(duration.time, duration.date.days);
    return totalTimeDuration(td, unit);
  }

  // DifferenceISODateTime
  function differenceISODateTime(dt1, dt2, cal, largestUnit) {
    var td = differenceTime(dt1.time, dt2.time);
    var timeSign = bigSign(td);
    var dateSign = compareISODate(dt2.isoDate, dt1.isoDate);
    var adjusted = dt2.isoDate;
    if (timeSign === -dateSign) {
      adjusted = addDaysToISODate(adjusted, timeSign);
      td = add24HourDays(td, -timeSign);
    }
    var dateLargest = largerUnit("day", largestUnit);
    var dateDifference = calendarDateUntil(cal, dt1.isoDate, adjusted, dateLargest);
    if (largestUnit !== dateLargest) {
      td = add24HourDays(td, dateDifference.days);
      dateDifference = dateDuration(dateDifference.years, dateDifference.months, dateDifference.weeks, 0);
    }
    return internalDuration(dateDifference, td);
  }

  // DifferencePlainDateTimeWithRounding
  function differencePlainDateTimeWithRounding(dt1, dt2, cal, largestUnit, increment, smallestUnit, mode) {
    if (compareISODateTime(dt1, dt2) === 0) return internalDuration(zeroDateDuration(), 0n);
    if (!isoDateTimeWithinLimits(dt1) || !isoDateTimeWithinLimits(dt2)) throw new RangeErr("The date-time is out of range");
    var diff = differenceISODateTime(dt1, dt2, cal, largestUnit);
    if (smallestUnit === "nanosecond" && increment === 1) return diff;
    return roundRelativeDuration(diff, utcEpochNs(dt1), utcEpochNs(dt2), dt1, undefined, cal, largestUnit, increment, smallestUnit, mode);
  }

  // DifferencePlainDateTimeWithTotal
  function differencePlainDateTimeWithTotal(dt1, dt2, cal, unit) {
    if (compareISODateTime(dt1, dt2) === 0) return 0;
    if (!isoDateTimeWithinLimits(dt1) || !isoDateTimeWithinLimits(dt2)) throw new RangeErr("The date-time is out of range");
    var diff = differenceISODateTime(dt1, dt2, cal, unit);
    if (unit === "nanosecond") return ratioToNumber(diff.time, 1n);
    return totalRelativeDuration(diff, utcEpochNs(dt1), utcEpochNs(dt2), dt1, undefined, cal, unit);
  }

  // DifferenceZonedDateTime
  function differenceZonedDateTime(ns1, ns2, tz, cal, largestUnit) {
    if (ns1 === ns2) return internalDuration(zeroDateDuration(), 0n);
    var startDateTime = dateTimeFor(tz, ns1);
    var endDateTime = dateTimeFor(tz, ns2);
    if (compareISODate(startDateTime.isoDate, endDateTime.isoDate) === 0) {
      return internalDuration(zeroDateDuration(), ns2 - ns1);
    }
    var sign = ns2 - ns1 < 0n ? -1 : 1;
    var maxDayCorrection = sign === 1 ? 2 : 1;
    var dayCorrection = 0;
    var td = differenceTime(startDateTime.time, endDateTime.time);
    if (bigSign(td) === -sign) dayCorrection++;
    var success = false;
    var intermediateDateTime;
    while (dayCorrection <= maxDayCorrection && !success) {
      var intermediateDate = addDaysToISODate(endDateTime.isoDate, -dayCorrection * sign);
      intermediateDateTime = isoDateTime(intermediateDate, startDateTime.time);
      var intermediateNs = epochNsFor(tz, intermediateDateTime, "compatible");
      td = ns2 - intermediateNs;
      var timeSign = bigSign(td);
      if (sign !== -timeSign) success = true;
      dayCorrection++;
    }
    if (!success) throw new RangeErr("The difference can't be worked out in " + tz);
    var dateLargest = largerUnit(largestUnit, "day");
    var dateDifference = calendarDateUntil(cal, startDateTime.isoDate, intermediateDateTime.isoDate, dateLargest);
    return internalDuration(dateDifference, td);
  }

  // DifferenceInstant
  function differenceInstant(ns1, ns2, increment, smallestUnit, mode) {
    var td = roundTimeDuration(ns2 - ns1, increment, smallestUnit, mode);
    return internalDuration(zeroDateDuration(), td);
  }

  // DifferenceZonedDateTimeWithRounding
  function differenceZonedDateTimeWithRounding(ns1, ns2, tz, cal, largestUnit, increment, smallestUnit, mode) {
    if (unitCategory(largestUnit) === "time") return differenceInstant(ns1, ns2, increment, smallestUnit, mode);
    var difference = differenceZonedDateTime(ns1, ns2, tz, cal, largestUnit);
    if (smallestUnit === "nanosecond" && increment === 1) return difference;
    var dt = dateTimeFor(tz, ns1);
    return roundRelativeDuration(difference, ns1, ns2, dt, tz, cal, largestUnit, increment, smallestUnit, mode);
  }

  // DifferenceZonedDateTimeWithTotal
  function differenceZonedDateTimeWithTotal(ns1, ns2, tz, cal, unit) {
    if (unitCategory(unit) === "time") return totalTimeDuration(ns2 - ns1, unit);
    var difference = differenceZonedDateTime(ns1, ns2, tz, cal, unit);
    var dt = dateTimeFor(tz, ns1);
    return totalRelativeDuration(difference, ns1, ns2, dt, tz, cal, unit);
  }

  // AddInstant
  function addInstant(ns, td) {
    var r = ns + td;
    if (!isValidEpochNs(r)) throw new RangeErr("The instant is out of range");
    return r;
  }

  // AddZonedDateTime
  function addZonedDateTime(ns, tz, cal, duration, overflow) {
    if (dateDurationSign(duration.date) === 0) return addInstant(ns, duration.time);
    var dt = dateTimeFor(tz, ns);
    var addedDate = calendarDateAdd(cal, dt.isoDate, duration.date, overflow);
    var inter = isoDateTime(addedDate, dt.time);
    if (!isoDateTimeWithinLimits(inter)) throw new RangeErr("The date-time is out of range");
    var interNs = epochNsFor(tz, inter, "compatible");
    return addInstant(interNs, duration.time);
  }

  // ======== the objects ========

  // the global Temporal: the lazy one the engine made (js/builtins/temporal.phi), to fill in
  var Temporal = global["%temporalStub"];
  try { delete global["%temporalStub"]; } catch (e) { }
  if (!isObject(Temporal)) {
    Temporal = {};
    hidden(global, "Temporal", Temporal);
  }
  defProp(Temporal, symTag, { value: "Temporal", writable: false, enumerable: false, configurable: true });

  function slotsOf(o, kind, what) {
    var s = isObject(o) ? wmGet(SLOTS, o) : undefined;
    if (s === undefined || s.kind !== kind) throw new TypeErr(what + " needs a Temporal." + kind);
    return s;
  }

  function slotsIf(o, kind) {
    if (!isObject(o)) return undefined;
    var s = wmGet(SLOTS, o);
    return s !== undefined && s.kind === kind ? s : undefined;
  }

  // OrdinaryCreateFromConstructor, with the slots kept here
  function makeObject(newTarget, proto, slots) {
    var p = proto;
    if (newTarget !== undefined) {
      p = newTarget.prototype;
      if (!isObject(p)) p = proto;
    }
    var o = create(p);
    wmSet(SLOTS, o, slots);
    return o;
  }

  // methods from an object literal: no prototype, not constructors, right name and length
  function methods(target, source) {
    var names = ownKeys(source);
    for (var i = 0; i < names.length; i++) {
      var d = getOwnDesc(source, names[i]);
      d.enumerable = false;
      defProp(target, names[i], d);
    }
  }

  function defineClass(ctor, name, protoSource, staticSource) {
    var proto = create(ObjProto);
    methods(proto, protoSource);
    defProp(proto, symTag, { value: "Temporal." + name, writable: false, enumerable: false, configurable: true });
    defProp(ctor, "prototype", { value: proto, writable: false, enumerable: false, configurable: false });
    hidden(proto, "constructor", ctor);
    methods(ctor, staticSource);
    hidden(Temporal, name, ctor);
    return proto;
  }

  function needNew(newTarget, name) {
    if (newTarget === undefined) throw new TypeErr("Temporal." + name + " must be called with new");
  }

  function notValueOf(name) {
    throw new TypeErr("Use compare() or equals() to compare Temporal." + name + " values, not < or >");
  }

  // the record a round() or total() takes: an options object, or a string for its one option
  function stringOrOptions(v, key, what) {
    if (v === undefined) throw new TypeErr(what + " needs an argument");
    if (typeof v === "string") {
      var o = create(null);
      own(o, key, v);
      return o;
    }
    return getOptionsObject(v);
  }

  // ---- Duration ----

  var DurationProto;

  function durationSlots(v) {
    return {
      kind: "Duration", years: v[0], months: v[1], weeks: v[2], days: v[3], hours: v[4], minutes: v[5],
      seconds: v[6], milliseconds: v[7], microseconds: v[8], nanoseconds: v[9]
    };
  }

  // CreateTemporalDuration
  function createDuration(v, newTarget) {
    if (!isValidDuration(v)) throw new RangeErr("The duration is out of range");
    for (var i = 0; i < 10; i++) v[i] = signedZero(v[i]);
    return makeObject(newTarget, DurationProto, durationSlots(v));
  }

  // ToTemporalPartialDurationRecord: the values given, undefined for the others
  var DURATION_READ_ORDER = [3, 4, 8, 7, 5, 1, 9, 6, 2, 0];

  function partialDuration(like) {
    if (!isObject(like)) throw new TypeErr("A duration must be an object or a string");
    var v = [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined];
    var any = false;
    for (var k = 0; k < 10; k++) {
      var i = DURATION_READ_ORDER[k];
      var x = like[DURATION_FIELDS[i]];
      if (x !== undefined) {
        any = true;
        v[i] = toIntegerIfIntegral(x);
      }
    }
    if (!any) throw new TypeErr("A duration needs at least one of its fields");
    return v;
  }

  // ToTemporalDuration: the ten values, checked
  function toDurationValues(item) {
    var s = slotsIf(item, "Duration");
    if (s !== undefined) return durationValues(s);
    var v;
    if (!isObject(item)) {
      if (typeof item !== "string") throw new TypeErr("A duration must be an object or a string");
      v = parseDurationString(item);
    } else {
      v = partialDuration(item);
      for (var i = 0; i < 10; i++) {
        if (v[i] === undefined) v[i] = 0;
      }
    }
    if (!isValidDuration(v)) throw new RangeErr("The duration is out of range");
    return v;
  }

  function negateValues(v) {
    var out = [];
    for (var i = 0; i < 10; i++) out[i] = signedZero(-v[i]);
    return out;
  }

  // GetTemporalRelativeToOption: {plain: PlainDate slots, zoned: ZonedDateTime slots}
  function relativeToOption(options) {
    var value = options.relativeTo;
    if (value === undefined) return { plain: undefined, zoned: undefined };
    var offsetBehaviour = "option", matchBehaviour = "exactly";
    var cal, tz, offsetString, date, time;
    if (isObject(value)) {
      var s = wmGet(SLOTS, value);
      if (s !== undefined) {
        if (s.kind === "ZonedDateTime") return { plain: undefined, zoned: s };
        if (s.kind === "PlainDate") return { plain: s, zoned: undefined };
        if (s.kind === "PlainDateTime") return { plain: dateSlots(s.dt.isoDate, s.cal), zoned: undefined };
      }
      cal = calendarWithISODefault(value);
      var fields = prepareCalendarFields(cal, value, DATE_FIELDS, TIME_FIELDS.concat(["offset", "timeZone"]), []);
      var result = interpretDateTimeFields(cal, fields, "constrain");
      tz = fields.timeZone;
      offsetString = fields.offset;
      if (offsetString === undefined) offsetBehaviour = "wall";
      date = result.isoDate;
      time = result.time;
    } else {
      if (typeof value !== "string") throw new TypeErr("relativeTo must be a Temporal object, a property bag or a string");
      var r = parseISODateTime(value, ["zoned", "datetime"]);
      offsetString = r.offset === undefined ? undefined : r.offset.text;
      if (r.tz === undefined) {
        tz = undefined;
      } else {
        tz = toTimeZoneIdentifier(r.tz);
        if (r.z) offsetBehaviour = "exact";
        else if (offsetString === undefined) offsetBehaviour = "wall";
        matchBehaviour = r.offset !== undefined && r.offset.seconds ? "exactly" : "minutes";
      }
      cal = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
      date = isoDate(r.year, r.month, r.day);
      time = r.time;
    }
    if (tz === undefined) return { plain: createDateSlots(date, cal), zoned: undefined };
    var offsetNs = offsetBehaviour === "option" ? parseDateTimeUTCOffset(offsetString) : 0;
    var ns = interpretISODateTimeOffset(date, time, offsetBehaviour, offsetNs, tz, "compatible", "reject", matchBehaviour);
    return { plain: undefined, zoned: zonedSlots(ns, tz, cal) };
  }

  // InterpretISODateTimeOffset (time undefined: the start of the day)
  function interpretISODateTimeOffset(date, time, offsetBehaviour, offsetNs, tz, disambiguation, offsetOption, matchBehaviour) {
    if (time === undefined) return startOfDay(tz, date);
    var dt = isoDateTime(date, time);
    if (offsetBehaviour === "wall" || (offsetBehaviour === "option" && offsetOption === "ignore")) {
      return epochNsFor(tz, dt, disambiguation);
    }
    if (offsetBehaviour === "exact" || (offsetBehaviour === "option" && offsetOption === "use")) {
      var balanced = addNsToDateTime(dt, BigIntCtor(-offsetNs));
      checkISODaysRange(balanced.isoDate);
      var ns = utcEpochNs(balanced);
      if (!isValidEpochNs(ns)) throw new RangeErr("The date-time is out of range");
      return ns;
    }
    checkISODaysRange(date);
    var utc = utcEpochNs(dt);
    var possible = possibleEpochNs(tz, dt);
    for (var i = 0; i < possible.length; i++) {
      var candidateOffset = utc - possible[i];
      if (candidateOffset === BigIntCtor(offsetNs)) return possible[i];
      if (matchBehaviour === "minutes") {
        var rounded = roundToIncrement(candidateOffset, 60000000000n, "halfExpand");
        if (rounded === BigIntCtor(offsetNs)) return possible[i];
      }
    }
    if (offsetOption === "reject") throw new RangeErr("The offset doesn't match the time zone " + tz);
    return disambiguate(possible, tz, dt, disambiguation);
  }

  // AddDurations
  function addDurations(operation, s, other) {
    var v2 = toDurationValues(other);
    if (operation === "subtract") v2 = negateValues(v2);
    var v1 = durationValues(s);
    var largest = largerUnit(defaultLargestUnit(v1), defaultLargestUnit(v2));
    if (isCalendarUnit(largest)) throw new RangeErr("Durations with years, months or weeks need relativeTo to be added");
    var d1 = toInternalWith24HourDays(s);
    var d2 = toInternalWith24HourDays(durationSlots(v2));
    var t = addTimeDuration(d1.time, d2.time);
    return createDuration(durationFromInternal(internalDuration(zeroDateDuration(), t), largest));
  }

  // DateDurationDays
  function dateDurationDays(dd, plain) {
    var ymw = adjustDateDuration(dd, 0);
    if (dateDurationSign(ymw) === 0) return dd.days;
    var later = calendarDateAdd(plain.cal, plain.date, ymw, "constrain");
    var d1 = plain.date;
    return dd.days + isoDateToEpochDays(later.year, later.month, later.day) - isoDateToEpochDays(d1.year, d1.month, d1.day);
  }

  // TemporalDurationToString
  function durationToString(v, precision) {
    var sign = durationSign(v);
    var datePart = "";
    var big = function (x) { return bigToString(BigIntCtor(abs(x))); };
    if (v[0] !== 0) datePart += big(v[0]) + "Y";
    if (v[1] !== 0) datePart += big(v[1]) + "M";
    if (v[2] !== 0) datePart += big(v[2]) + "W";
    if (v[3] !== 0) datePart += big(v[3]) + "D";
    var timePart = "";
    if (v[4] !== 0) timePart += big(v[4]) + "H";
    if (v[5] !== 0) timePart += big(v[5]) + "M";
    var zeroMinutesAndHigher = v[0] === 0 && v[1] === 0 && v[2] === 0 && v[3] === 0 && v[4] === 0 && v[5] === 0;
    var secondsDuration = timeDurationFrom(0, 0, v[6], v[7], v[8], v[9]);
    if (secondsDuration !== 0n || zeroMinutesAndHigher || precision !== "auto") {
      var a = bigAbs(secondsDuration);
      var whole = a / 1000000000n;
      var sub = NumberCtor(a % 1000000000n);
      timePart += bigToString(whole) + formatFractionalSeconds(sub, precision) + "S";
    }
    var result = (sign < 0 ? "-" : "") + "P" + datePart;
    if (timePart !== "") result += "T" + timePart;
    return result;
  }

  function Duration() {
    needNew(new.target, "Duration");
    var v = [];
    for (var i = 0; i < 10; i++) {
      var x = arguments[i];
      v[i] = x === undefined ? 0 : toIntegerIfIntegral(x);
    }
    return createDuration(v, new.target);
  }

  DurationProto = defineClass(Duration, "Duration", {
    get years() { return slotsOf(this, "Duration", "get years").years; },
    get months() { return slotsOf(this, "Duration", "get months").months; },
    get weeks() { return slotsOf(this, "Duration", "get weeks").weeks; },
    get days() { return slotsOf(this, "Duration", "get days").days; },
    get hours() { return slotsOf(this, "Duration", "get hours").hours; },
    get minutes() { return slotsOf(this, "Duration", "get minutes").minutes; },
    get seconds() { return slotsOf(this, "Duration", "get seconds").seconds; },
    get milliseconds() { return slotsOf(this, "Duration", "get milliseconds").milliseconds; },
    get microseconds() { return slotsOf(this, "Duration", "get microseconds").microseconds; },
    get nanoseconds() { return slotsOf(this, "Duration", "get nanoseconds").nanoseconds; },
    get sign() { return durationSign(durationValues(slotsOf(this, "Duration", "get sign"))); },
    get blank() { return durationSign(durationValues(slotsOf(this, "Duration", "get blank"))) === 0; },
    with(temporalDurationLike) {
      var s = slotsOf(this, "Duration", "with");
      var p = partialDuration(temporalDurationLike);
      var v = durationValues(s);
      for (var i = 0; i < 10; i++) {
        if (p[i] !== undefined) v[i] = p[i];
      }
      return createDuration(v);
    },
    negated() {
      return createDuration(negateValues(durationValues(slotsOf(this, "Duration", "negated"))));
    },
    abs() {
      var v = durationValues(slotsOf(this, "Duration", "abs"));
      for (var i = 0; i < 10; i++) v[i] = abs(v[i]);
      return createDuration(v);
    },
    add(other) {
      return addDurations("add", slotsOf(this, "Duration", "add"), other);
    },
    subtract(other) {
      return addDurations("subtract", slotsOf(this, "Duration", "subtract"), other);
    },
    round(roundTo) {
      var s = slotsOf(this, "Duration", "round");
      var v = durationValues(s);
      roundTo = stringOrOptions(roundTo, "smallestUnit", "round");
      var smallestPresent = true, largestPresent = true;
      var largestUnit = getUnitOption(roundTo, "largestUnit", undefined);
      var rel = relativeToOption(roundTo);
      var increment = getRoundingIncrementOption(roundTo);
      var mode = getRoundingModeOption(roundTo, "halfExpand");
      var smallestUnit = getUnitOption(roundTo, "smallestUnit", undefined);
      validateUnit(smallestUnit, "datetime");
      if (smallestUnit === undefined) {
        smallestPresent = false;
        smallestUnit = "nanosecond";
      }
      var existingLargest = defaultLargestUnit(v);
      var defaultLargest = largerUnit(existingLargest, smallestUnit);
      if (largestUnit === undefined) {
        largestPresent = false;
        largestUnit = defaultLargest;
      } else if (largestUnit === "auto") {
        largestUnit = defaultLargest;
      } else {
        validateUnit(largestUnit, "datetime");
      }
      if (!smallestPresent && !largestPresent) throw new RangeErr("round needs smallestUnit or largestUnit");
      if (largerUnit(largestUnit, smallestUnit) !== largestUnit) {
        throw new RangeErr("largestUnit " + largestUnit + " is smaller than smallestUnit " + smallestUnit);
      }
      var maximum = maxRoundingIncrement(smallestUnit);
      if (maximum !== undefined) validateRoundingIncrement(increment, maximum, false);
      if (increment > 1 && largestUnit !== smallestUnit && unitCategory(smallestUnit) === "date") {
        throw new RangeErr("roundingIncrement must be 1 when rounding to a date unit below largestUnit");
      }
      var internal;
      if (rel.zoned !== undefined) {
        var z = rel.zoned;
        internal = toInternal(s);
        var target = addZonedDateTime(z.ns, z.tz, z.cal, internal, "constrain");
        internal = differenceZonedDateTimeWithRounding(z.ns, target, z.tz, z.cal, largestUnit, increment, smallestUnit, mode);
        if (unitCategory(largestUnit) === "date") largestUnit = "hour";
        return createDuration(durationFromInternal(internal, largestUnit));
      }
      if (rel.plain !== undefined) {
        var p = rel.plain;
        internal = toInternalWith24HourDays(s);
        var targetTime = addTime(midnight(), internal.time);
        var dd = adjustDateDuration(internal.date, targetTime.days);
        var targetDate = calendarDateAdd(p.cal, p.date, dd, "constrain");
        var startDT = isoDateTime(p.date, midnight());
        var targetDT = isoDateTime(targetDate, stripDays(targetTime));
        internal = differencePlainDateTimeWithRounding(startDT, targetDT, p.cal, largestUnit, increment, smallestUnit, mode);
        return createDuration(durationFromInternal(internal, largestUnit));
      }
      if (isCalendarUnit(existingLargest) || isCalendarUnit(largestUnit)) {
        throw new RangeErr("Rounding a duration with years, months or weeks needs relativeTo");
      }
      internal = toInternalWith24HourDays(s);
      if (smallestUnit === "day") {
        var days = roundToIncrement(internal.time, BigIntCtor(increment) * NS_PER_DAY, mode) / NS_PER_DAY;
        internal = internalDuration(createDateDuration(0, 0, 0, NumberCtor(days)), 0n);
      } else {
        internal = internalDuration(zeroDateDuration(), roundTimeDuration(internal.time, increment, smallestUnit, mode));
      }
      return createDuration(durationFromInternal(internal, largestUnit));
    },
    total(totalOf) {
      var s = slotsOf(this, "Duration", "total");
      totalOf = stringOrOptions(totalOf, "unit", "total");
      var rel = relativeToOption(totalOf);
      var unit = getUnitOption(totalOf, "unit", REQUIRED);
      validateUnit(unit, "datetime");
      var internal;
      if (rel.zoned !== undefined) {
        var z = rel.zoned;
        internal = toInternal(s);
        var target = addZonedDateTime(z.ns, z.tz, z.cal, internal, "constrain");
        return differenceZonedDateTimeWithTotal(z.ns, target, z.tz, z.cal, unit);
      }
      if (rel.plain !== undefined) {
        var p = rel.plain;
        internal = toInternalWith24HourDays(s);
        var targetTime = addTime(midnight(), internal.time);
        var dd = adjustDateDuration(internal.date, targetTime.days);
        var targetDate = calendarDateAdd(p.cal, p.date, dd, "constrain");
        return differencePlainDateTimeWithTotal(isoDateTime(p.date, midnight()), isoDateTime(targetDate, stripDays(targetTime)), p.cal, unit);
      }
      var largest = defaultLargestUnit(durationValues(s));
      if (isCalendarUnit(largest) || isCalendarUnit(unit)) {
        throw new RangeErr("A total of a duration with years, months or weeks needs relativeTo");
      }
      internal = toInternalWith24HourDays(s);
      return totalTimeDuration(internal.time, unit);
    },
    toString(options = undefined) {
      var s = slotsOf(this, "Duration", "toString");
      options = getOptionsObject(options);
      var digits = getFractionalSecondDigitsOption(options);
      var mode = getRoundingModeOption(options, "trunc");
      var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
      validateUnit(smallestUnit, "time");
      if (smallestUnit === "hour" || smallestUnit === "minute") throw new RangeErr("smallestUnit can't be " + smallestUnit + " here");
      var p = secondsPrecision(smallestUnit, digits);
      var v = durationValues(s);
      if (p.unit === "nanosecond" && p.increment === 1) return durationToString(v, p.precision);
      var largest = defaultLargestUnit(v);
      var internal = toInternal(s);
      var td = roundTimeDuration(internal.time, p.increment, p.unit, mode);
      internal = internalDuration(internal.date, td);
      var rounded = durationFromInternal(internal, largerUnit(largest, "second"));
      return durationToString(rounded, p.precision);
    },
    toJSON() {
      return durationToString(durationValues(slotsOf(this, "Duration", "toJSON")), "auto");
    },
    toLocaleString(locales = undefined, options = undefined) {
      slotsOf(this, "Duration", "toLocaleString");
      return formatDuration(this, locales, options);
    },
    valueOf() {
      notValueOf("Duration");
    }
  }, {
    from(item) {
      return createDuration(toDurationValues(item));
    },
    compare(one, two, options = undefined) {
      var v1 = toDurationValues(one), v2 = toDurationValues(two);
      options = getOptionsObject(options);
      var same = true;
      for (var i = 0; i < 10; i++) {
        if (v1[i] !== v2[i]) same = false;
      }
      var rel = relativeToOption(options);
      if (same) return 0;
      var l1 = defaultLargestUnit(v1), l2 = defaultLargestUnit(v2);
      var s1 = durationSlots(v1), s2 = durationSlots(v2);
      var d1 = toInternal(s1), d2 = toInternal(s2);
      if (rel.zoned !== undefined && (unitCategory(l1) === "date" || unitCategory(l2) === "date")) {
        var z = rel.zoned;
        var after1 = addZonedDateTime(z.ns, z.tz, z.cal, d1, "constrain");
        var after2 = addZonedDateTime(z.ns, z.tz, z.cal, d2, "constrain");
        return after1 < after2 ? -1 : after1 > after2 ? 1 : 0;
      }
      var days1, days2;
      if (isCalendarUnit(l1) || isCalendarUnit(l2)) {
        if (rel.plain === undefined) throw new RangeErr("Comparing durations with years, months or weeks needs relativeTo");
        days1 = dateDurationDays(d1.date, rel.plain);
        days2 = dateDurationDays(d2.date, rel.plain);
      } else {
        days1 = v1[3];
        days2 = v2[3];
      }
      var t1 = add24HourDays(d1.time, days1), t2 = add24HourDays(d2.time, days2);
      return t1 < t2 ? -1 : t1 > t2 ? 1 : 0;
    }
  });

  // ---- Instant ----

  var InstantProto;

  // CreateTemporalInstant
  function createInstant(ns, newTarget) {
    if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
    return makeObject(newTarget, InstantProto, { kind: "Instant", ns: ns });
  }

  // ToTemporalInstant: epoch nanoseconds
  function toInstantNs(item) {
    if (isObject(item)) {
      var s = wmGet(SLOTS, item);
      if (s !== undefined && (s.kind === "Instant" || s.kind === "ZonedDateTime")) return s.ns;
      item = toPrimitive(item, "string");
    }
    if (typeof item !== "string") throw new TypeErr("An instant must be a Temporal object or a string");
    var r = parseISODateTime(item, ["instant"]);
    var offsetNs = r.z ? 0 : r.offset.ns;
    var balanced = addNsToDateTime(isoDateTime(isoDate(r.year, r.month, r.day), r.time), BigIntCtor(-offsetNs));
    checkISODaysRange(balanced.isoDate);
    var ns = utcEpochNs(balanced);
    if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
    return ns;
  }

  // RoundTemporalInstant
  function roundInstant(ns, increment, unit, mode) {
    return roundToIncrementAsIfPositive(ns, BigIntCtor(increment) * UNIT_NS[unit], mode);
  }

  // TemporalInstantToString
  function instantToString(ns, tz, precision) {
    var outTz = tz === undefined ? "UTC" : tz;
    var dt = dateTimeFor(outTz, ns);
    var text = dateTimeToString(dt, "iso8601", precision, "never");
    if (tz === undefined) return text + "Z";
    return text + formatOffsetRounded(offsetNsFor(outTz, ns));
  }

  function differenceTemporalInstant(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var otherNs = toInstantNs(other);
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "time", [], "nanosecond", "second");
    var internal = differenceInstant(s.ns, otherNs, settings.roundingIncrement, settings.smallestUnit, settings.roundingMode);
    var v = durationFromInternal(internal, settings.largestUnit);
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToInstant(operation, s, like) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var largest = defaultLargestUnit(v);
    if (unitCategory(largest) === "date") throw new RangeErr("An instant can't have " + largest + "s added");
    var internal = toInternalWith24HourDays(durationSlots(v));
    return createInstant(addInstant(s.ns, internal.time));
  }

  function Instant(epochNanoseconds) {
    needNew(new.target, "Instant");
    var ns = toBigInt(epochNanoseconds);
    if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
    return createInstant(ns, new.target);
  }

  InstantProto = defineClass(Instant, "Instant", {
    get epochMilliseconds() {
      var s = slotsOf(this, "Instant", "get epochMilliseconds");
      return NumberCtor(bigFloorDiv(s.ns, 1000000n));
    },
    get epochNanoseconds() {
      return slotsOf(this, "Instant", "get epochNanoseconds").ns;
    },
    add(temporalDurationLike) {
      return addDurationToInstant("add", slotsOf(this, "Instant", "add"), temporalDurationLike);
    },
    subtract(temporalDurationLike) {
      return addDurationToInstant("subtract", slotsOf(this, "Instant", "subtract"), temporalDurationLike);
    },
    until(other, options = undefined) {
      return differenceTemporalInstant("until", slotsOf(this, "Instant", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalInstant("since", slotsOf(this, "Instant", "since"), other, options);
    },
    round(roundTo) {
      var s = slotsOf(this, "Instant", "round");
      roundTo = stringOrOptions(roundTo, "smallestUnit", "round");
      var increment = getRoundingIncrementOption(roundTo);
      var mode = getRoundingModeOption(roundTo, "halfExpand");
      var smallestUnit = getUnitOption(roundTo, "smallestUnit", REQUIRED);
      validateUnit(smallestUnit, "time");
      var maximum = { hour: 24, minute: 1440, second: 86400, millisecond: 86400000, microsecond: 86400000000, nanosecond: 86400000000000 }[smallestUnit];
      validateRoundingIncrement(increment, maximum, true);
      return createInstant(roundInstant(s.ns, increment, smallestUnit, mode));
    },
    equals(other) {
      var s = slotsOf(this, "Instant", "equals");
      return toInstantNs(other) === s.ns;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "Instant", "toString");
      options = getOptionsObject(options);
      var digits = getFractionalSecondDigitsOption(options);
      var mode = getRoundingModeOption(options, "trunc");
      var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
      var tz = options.timeZone;
      validateUnit(smallestUnit, "time");
      if (smallestUnit === "hour") throw new RangeErr("smallestUnit can't be hour here");
      if (tz !== undefined) tz = toTimeZoneIdentifier(tz);
      var p = secondsPrecision(smallestUnit, digits);
      var ns = roundInstant(s.ns, p.increment, p.unit, mode);
      if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
      return instantToString(ns, tz, p.precision);
    },
    toJSON() {
      return instantToString(slotsOf(this, "Instant", "toJSON").ns, undefined, "auto");
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "Instant", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    valueOf() {
      notValueOf("Instant");
    },
    toZonedDateTimeISO(timeZone) {
      var s = slotsOf(this, "Instant", "toZonedDateTimeISO");
      var tz = toTimeZoneIdentifier(timeZone);
      return createZoned(s.ns, tz, "iso8601");
    }
  }, {
    from(item) {
      return createInstant(toInstantNs(item));
    },
    fromEpochMilliseconds(epochMilliseconds) {
      var n = toNumber(epochMilliseconds);
      if (!isFiniteNum(n) || trunc(n) !== n) throw new RangeErr("epochMilliseconds must be a whole number");
      var ns = BigIntCtor(n) * 1000000n;
      if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
      return createInstant(ns);
    },
    fromEpochNanoseconds(epochNanoseconds) {
      var ns = toBigInt(epochNanoseconds);
      if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
      return createInstant(ns);
    },
    compare(one, two) {
      var a = toInstantNs(one), b = toInstantNs(two);
      return a < b ? -1 : a > b ? 1 : 0;
    }
  });

  // ---- Now ----

  // SystemUTCEpochNanoseconds
  function systemNs() {
    return BigIntCtor(dateNow()) * 1000000n;
  }

  // SystemDateTime
  function systemDateTime(like) {
    var tz = like === undefined ? systemTimeZone() : toTimeZoneIdentifier(like);
    return dateTimeFor(tz, systemNs());
  }

  var Now = create(ObjProto);
  methods(Now, {
    timeZoneId() {
      return systemTimeZone();
    },
    instant() {
      return createInstant(systemNs());
    },
    plainDateTimeISO(temporalTimeZoneLike = undefined) {
      return createDateTime(systemDateTime(temporalTimeZoneLike), "iso8601");
    },
    zonedDateTimeISO(temporalTimeZoneLike = undefined) {
      var tz = temporalTimeZoneLike === undefined ? systemTimeZone() : toTimeZoneIdentifier(temporalTimeZoneLike);
      return createZoned(systemNs(), tz, "iso8601");
    },
    plainDateISO(temporalTimeZoneLike = undefined) {
      return createDate(systemDateTime(temporalTimeZoneLike).isoDate, "iso8601");
    },
    plainTimeISO(temporalTimeZoneLike = undefined) {
      return createTime(systemDateTime(temporalTimeZoneLike).time);
    }
  });
  defProp(Now, symTag, { value: "Temporal.Now", writable: false, enumerable: false, configurable: true });
  hidden(Temporal, "Now", Now);

  // ---- PlainDate ----

  var PlainDateProto, PlainTimeProto, PlainDateTimeProto, PlainYearMonthProto, PlainMonthDayProto, ZonedProto;

  function dateSlots(date, cal) {
    return { kind: "PlainDate", date: date, cal: cal };
  }

  function createDateSlots(date, cal) {
    if (!isoDateWithinLimits(date)) throw new RangeErr("The date is out of range");
    return dateSlots(date, cal);
  }

  // CreateTemporalDate
  function createDate(date, cal, newTarget) {
    if (!isoDateWithinLimits(date)) throw new RangeErr("The date is out of range");
    return makeObject(newTarget, PlainDateProto, dateSlots(date, cal));
  }

  // ToTemporalDate: slots
  function toDateSlots(item, options) {
    if (isObject(item)) {
      var s = wmGet(SLOTS, item);
      if (s !== undefined) {
        if (s.kind === "PlainDate") {
          getOverflowOption(getOptionsObject(options));
          return s;
        }
        if (s.kind === "ZonedDateTime") {
          var dt = dateTimeFor(s.tz, s.ns);
          getOverflowOption(getOptionsObject(options));
          return dateSlots(dt.isoDate, s.cal);
        }
        if (s.kind === "PlainDateTime") {
          getOverflowOption(getOptionsObject(options));
          return dateSlots(s.dt.isoDate, s.cal);
        }
      }
      var cal = calendarWithISODefault(item);
      var fields = prepareCalendarFields(cal, item, DATE_FIELDS, [], []);
      var overflow = getOverflowOption(getOptionsObject(options));
      return dateSlots(calendarDateFromFields(cal, fields, overflow), cal);
    }
    if (typeof item !== "string") throw new TypeErr("A date must be a Temporal object, a property bag or a string");
    var r = parseISODateTime(item, ["datetime"]);
    var c = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
    getOverflowOption(getOptionsObject(options));
    return createDateSlots(isoDate(r.year, r.month, r.day), c);
  }

  function dateGetter(kind, field) {
    return function () {
      var s = slotsOf(this, kind, "get " + field);
      return calendarISOToDate(s.cal, kind === "PlainDateTime" ? s.dt.isoDate : kind === "ZonedDateTime" ? dateTimeFor(s.tz, s.ns).isoDate : s.date)[field];
    };
  }

  // the getters every kind with a date has, for its fields
  function addDateGetters(proto, kind, fields) {
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var g = dateGetter(kind, f);
      defProp(g, "name", { value: "get " + f, writable: false, enumerable: false, configurable: true });
      defProp(proto, f, { get: g, set: undefined, enumerable: false, configurable: true });
    }
  }

  var DATE_GETTERS = ["era", "eraYear", "year", "month", "monthCode", "day", "dayOfWeek", "dayOfYear", "weekOfYear",
    "yearOfWeek", "daysInWeek", "daysInMonth", "daysInYear", "monthsInYear", "inLeapYear"];

  function differenceTemporalPlainDate(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var o = toDateSlots(other);
    if (s.cal !== o.cal) throw new RangeErr("The dates have different calendars");
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "date", [], "day", "day");
    if (compareISODate(s.date, o.date) === 0) return createDuration([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    var dd = calendarDateUntil(s.cal, s.date, o.date, settings.largestUnit);
    var duration = internalDuration(dd, 0n);
    if (settings.smallestUnit !== "day" || settings.roundingIncrement !== 1) {
      var dt = isoDateTime(s.date, midnight());
      var dest = utcEpochNs(isoDateTime(o.date, midnight()));
      duration = roundRelativeDuration(duration, utcEpochNs(dt), dest, dt, undefined, s.cal, settings.largestUnit, settings.roundingIncrement,
        settings.smallestUnit, settings.roundingMode);
    }
    var v = durationFromInternal(duration, "day");
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToDate(operation, s, like, options) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var dd = toDateDurationWithoutTime(durationSlots(v));
    var overflow = getOverflowOption(getOptionsObject(options));
    return createDate(calendarDateAdd(s.cal, s.date, dd, overflow), s.cal);
  }

  // ToTimeRecordOrMidnight
  function toTimeOrMidnight(item) {
    if (item === undefined) return midnight();
    return toTimeSlots(item).time;
  }

  // the time zone and time a toZonedDateTime takes
  function toZonedDateTimeArgs(item) {
    var tz, time;
    if (isObject(item)) {
      var like = item.timeZone;
      if (like === undefined) {
        tz = toTimeZoneIdentifier(item);
      } else {
        tz = toTimeZoneIdentifier(like);
        time = item.plainTime;
      }
    } else {
      tz = toTimeZoneIdentifier(item);
    }
    return [tz, time];
  }

  function PlainDate(isoYear, isoMonth, isoDay) {
    needNew(new.target, "PlainDate");
    var calendar = arguments[3];
    var y = toIntegerWithTruncation(isoYear);
    var m = toIntegerWithTruncation(isoMonth);
    var d = toIntegerWithTruncation(isoDay);
    if (calendar === undefined) calendar = "iso8601";
    if (typeof calendar !== "string") throw new TypeErr("A calendar must be a string");
    calendar = canonicalizeCalendar(calendar);
    if (!isValidISODate(y, m, d)) throw new RangeErr("No such date: " + y + "-" + m + "-" + d);
    return createDate(isoDate(y, m, d), calendar, new.target);
  }

  PlainDateProto = defineClass(PlainDate, "PlainDate", {
    get calendarId() {
      return slotsOf(this, "PlainDate", "get calendarId").cal;
    },
    toPlainYearMonth() {
      var s = slotsOf(this, "PlainDate", "toPlainYearMonth");
      var fields = isoDateToFields(s.cal, s.date, "date");
      return createYearMonth(calendarYearMonthFromFields(s.cal, fields, "constrain"), s.cal);
    },
    toPlainMonthDay() {
      var s = slotsOf(this, "PlainDate", "toPlainMonthDay");
      var fields = isoDateToFields(s.cal, s.date, "date");
      return createMonthDay(calendarMonthDayFromFields(s.cal, fields, "constrain"), s.cal);
    },
    add(temporalDurationLike, options = undefined) {
      return addDurationToDate("add", slotsOf(this, "PlainDate", "add"), temporalDurationLike, options);
    },
    subtract(temporalDurationLike, options = undefined) {
      return addDurationToDate("subtract", slotsOf(this, "PlainDate", "subtract"), temporalDurationLike, options);
    },
    with(temporalDateLike, options = undefined) {
      var s = slotsOf(this, "PlainDate", "with");
      if (!isPartialTemporalObject(temporalDateLike)) throw new TypeErr("with needs an object of the fields to change");
      var fields = isoDateToFields(s.cal, s.date, "date");
      var partial = prepareCalendarFields(s.cal, temporalDateLike, DATE_FIELDS, [], "partial");
      fields = calendarMergeFields(s.cal, fields, partial);
      var overflow = getOverflowOption(getOptionsObject(options));
      return createDate(calendarDateFromFields(s.cal, fields, overflow), s.cal);
    },
    withCalendar(calendarLike) {
      var s = slotsOf(this, "PlainDate", "withCalendar");
      return createDate(s.date, toCalendarIdentifier(calendarLike));
    },
    until(other, options = undefined) {
      return differenceTemporalPlainDate("until", slotsOf(this, "PlainDate", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalPlainDate("since", slotsOf(this, "PlainDate", "since"), other, options);
    },
    equals(other) {
      var s = slotsOf(this, "PlainDate", "equals");
      var o = toDateSlots(other);
      return compareISODate(s.date, o.date) === 0 && s.cal === o.cal;
    },
    toPlainDateTime(temporalTime = undefined) {
      var s = slotsOf(this, "PlainDate", "toPlainDateTime");
      var t = toTimeOrMidnight(temporalTime);
      return createDateTime(isoDateTime(s.date, t), s.cal);
    },
    toZonedDateTime(item) {
      var s = slotsOf(this, "PlainDate", "toZonedDateTime");
      var a = toZonedDateTimeArgs(item);
      var tz = a[0], temporalTime = a[1], ns;
      if (temporalTime === undefined) {
        ns = startOfDay(tz, s.date);
      } else {
        var t = toTimeSlots(temporalTime).time;
        var dt = isoDateTime(s.date, t);
        if (!isoDateTimeWithinLimits(dt)) throw new RangeErr("The date-time is out of range");
        ns = epochNsFor(tz, dt, "compatible");
      }
      return createZoned(ns, tz, s.cal);
    },
    toString(options = undefined) {
      var s = slotsOf(this, "PlainDate", "toString");
      var show = getShowCalendarOption(getOptionsObject(options));
      return dateToString(s.date) + calendarAnnotation(s.cal, show);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "PlainDate", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      var s = slotsOf(this, "PlainDate", "toJSON");
      return dateToString(s.date) + calendarAnnotation(s.cal, "auto");
    },
    valueOf() {
      notValueOf("PlainDate");
    }
  }, {
    from(item, options = undefined) {
      var s = toDateSlots(item, options);
      return createDate(s.date, s.cal);
    },
    compare(one, two) {
      var a = toDateSlots(one), b = toDateSlots(two);
      return compareISODate(a.date, b.date);
    }
  });
  addDateGetters(PlainDateProto, "PlainDate", DATE_GETTERS);

  // ---- PlainTime ----

  // CreateTemporalTime
  function createTime(t, newTarget) {
    return makeObject(newTarget, PlainTimeProto, { kind: "PlainTime", time: stripDays(t) });
  }

  // ToTemporalTimeRecord: complete or partial
  var TIME_READ_ORDER = ["hour", "microsecond", "millisecond", "minute", "nanosecond", "second"];

  function toTimeRecord(like, partial) {
    if (!isObject(like)) throw new TypeErr("A time must be an object or a string");
    var r = create(null);
    var any = false;
    for (var i = 0; i < 6; i++) {
      var k = TIME_READ_ORDER[i];
      var v = like[k];
      if (v !== undefined) {
        any = true;
        r[k] = toIntegerWithTruncation(v);
      } else if (!partial) {
        r[k] = 0;
      }
    }
    if (!any) throw new TypeErr("A time needs at least one of its fields");
    return r;
  }

  // ToTemporalTime: slots
  function toTimeSlots(item, options) {
    var t;
    if (isObject(item)) {
      var s = wmGet(SLOTS, item);
      if (s !== undefined) {
        if (s.kind === "PlainTime") {
          getOverflowOption(getOptionsObject(options));
          return s;
        }
        if (s.kind === "PlainDateTime") {
          getOverflowOption(getOptionsObject(options));
          return { kind: "PlainTime", time: s.dt.time };
        }
        if (s.kind === "ZonedDateTime") {
          var dt = dateTimeFor(s.tz, s.ns);
          getOverflowOption(getOptionsObject(options));
          return { kind: "PlainTime", time: dt.time };
        }
      }
      var r = toTimeRecord(item, false);
      var overflow = getOverflowOption(getOptionsObject(options));
      t = regulateTime(r.hour, r.minute, r.second, r.millisecond, r.microsecond, r.nanosecond, overflow);
    } else {
      if (typeof item !== "string") throw new TypeErr("A time must be a Temporal object, a property bag or a string");
      t = parseTimeString(item);
      getOverflowOption(getOptionsObject(options));
    }
    return { kind: "PlainTime", time: t };
  }

  function differenceTemporalPlainTime(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var o = toTimeSlots(other);
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "time", [], "nanosecond", "hour");
    var td = differenceTime(s.time, o.time);
    td = roundTimeDuration(td, settings.roundingIncrement, settings.smallestUnit, settings.roundingMode);
    var v = durationFromInternal(internalDuration(zeroDateDuration(), td), settings.largestUnit);
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToTime(operation, s, like) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var internal = toInternal(durationSlots(v));
    return createTime(addTime(s.time, internal.time));
  }

  function PlainTime() {
    needNew(new.target, "PlainTime");
    var v = [];
    for (var i = 0; i < 6; i++) {
      var x = arguments[i];
      v[i] = x === undefined ? 0 : toIntegerWithTruncation(x);
    }
    if (!isValidTime(v[0], v[1], v[2], v[3], v[4], v[5])) throw new RangeErr("No such time");
    return createTime(timeRecord(v[0], v[1], v[2], v[3], v[4], v[5]), new.target);
  }

  function timeGetter(kind, field) {
    return function () {
      var s = slotsOf(this, kind, "get " + field);
      var t = kind === "PlainTime" ? s.time : kind === "PlainDateTime" ? s.dt.time : dateTimeFor(s.tz, s.ns).time;
      return t[field];
    };
  }

  function addTimeGetters(proto, kind) {
    for (var i = 0; i < 6; i++) {
      var f = TIME_FIELDS[i];
      var g = timeGetter(kind, f);
      defProp(g, "name", { value: "get " + f, writable: false, enumerable: false, configurable: true });
      defProp(proto, f, { get: g, set: undefined, enumerable: false, configurable: true });
    }
  }

  PlainTimeProto = defineClass(PlainTime, "PlainTime", {
    add(temporalDurationLike) {
      return addDurationToTime("add", slotsOf(this, "PlainTime", "add"), temporalDurationLike);
    },
    subtract(temporalDurationLike) {
      return addDurationToTime("subtract", slotsOf(this, "PlainTime", "subtract"), temporalDurationLike);
    },
    with(temporalTimeLike, options = undefined) {
      var s = slotsOf(this, "PlainTime", "with");
      if (!isPartialTemporalObject(temporalTimeLike)) throw new TypeErr("with needs an object of the fields to change");
      var p = toTimeRecord(temporalTimeLike, true);
      var t = s.time;
      var overflow = getOverflowOption(getOptionsObject(options));
      var f = function (k) { return p[k] !== undefined ? p[k] : t[k]; };
      return createTime(regulateTime(f("hour"), f("minute"), f("second"), f("millisecond"), f("microsecond"), f("nanosecond"), overflow));
    },
    until(other, options = undefined) {
      return differenceTemporalPlainTime("until", slotsOf(this, "PlainTime", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalPlainTime("since", slotsOf(this, "PlainTime", "since"), other, options);
    },
    round(roundTo) {
      var s = slotsOf(this, "PlainTime", "round");
      roundTo = stringOrOptions(roundTo, "smallestUnit", "round");
      var increment = getRoundingIncrementOption(roundTo);
      var mode = getRoundingModeOption(roundTo, "halfExpand");
      var smallestUnit = getUnitOption(roundTo, "smallestUnit", REQUIRED);
      validateUnit(smallestUnit, "time");
      validateRoundingIncrement(increment, maxRoundingIncrement(smallestUnit), false);
      return createTime(roundTime(s.time, increment, smallestUnit, mode));
    },
    equals(other) {
      var s = slotsOf(this, "PlainTime", "equals");
      return compareTime(s.time, toTimeSlots(other).time) === 0;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "PlainTime", "toString");
      options = getOptionsObject(options);
      var digits = getFractionalSecondDigitsOption(options);
      var mode = getRoundingModeOption(options, "trunc");
      var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
      validateUnit(smallestUnit, "time");
      if (smallestUnit === "hour") throw new RangeErr("smallestUnit can't be hour here");
      var p = secondsPrecision(smallestUnit, digits);
      return timeToString(roundTime(s.time, p.increment, p.unit, mode), p.precision);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "PlainTime", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      return timeToString(slotsOf(this, "PlainTime", "toJSON").time, "auto");
    },
    valueOf() {
      notValueOf("PlainTime");
    }
  }, {
    from(item, options = undefined) {
      return createTime(toTimeSlots(item, options).time);
    },
    compare(one, two) {
      return compareTime(toTimeSlots(one).time, toTimeSlots(two).time);
    }
  });
  addTimeGetters(PlainTimeProto, "PlainTime");

  // ---- PlainDateTime ----

  // CreateTemporalDateTime
  function createDateTime(dt, cal, newTarget) {
    if (!isoDateTimeWithinLimits(dt)) throw new RangeErr("The date-time is out of range");
    return makeObject(newTarget, PlainDateTimeProto, { kind: "PlainDateTime", dt: isoDateTime(dt.isoDate, stripDays(dt.time)), cal: cal });
  }

  // ToTemporalDateTime: slots
  function toDateTimeSlots(item, options) {
    var dt, cal;
    if (isObject(item)) {
      var s = wmGet(SLOTS, item);
      if (s !== undefined) {
        if (s.kind === "PlainDateTime") {
          getOverflowOption(getOptionsObject(options));
          return s;
        }
        if (s.kind === "ZonedDateTime") {
          var zdt = dateTimeFor(s.tz, s.ns);
          getOverflowOption(getOptionsObject(options));
          return { kind: "PlainDateTime", dt: zdt, cal: s.cal };
        }
        if (s.kind === "PlainDate") {
          getOverflowOption(getOptionsObject(options));
          dt = isoDateTime(s.date, midnight());
          if (!isoDateTimeWithinLimits(dt)) throw new RangeErr("The date-time is out of range");
          return { kind: "PlainDateTime", dt: dt, cal: s.cal };
        }
      }
      cal = calendarWithISODefault(item);
      var fields = prepareCalendarFields(cal, item, DATE_FIELDS, TIME_FIELDS, []);
      var overflow = getOverflowOption(getOptionsObject(options));
      dt = interpretDateTimeFields(cal, fields, overflow);
    } else {
      if (typeof item !== "string") throw new TypeErr("A date-time must be a Temporal object, a property bag or a string");
      var r = parseISODateTime(item, ["datetime"]);
      var t = r.time === undefined ? midnight() : r.time;
      cal = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
      getOverflowOption(getOptionsObject(options));
      dt = isoDateTime(isoDate(r.year, r.month, r.day), t);
    }
    if (!isoDateTimeWithinLimits(dt)) throw new RangeErr("The date-time is out of range");
    return { kind: "PlainDateTime", dt: dt, cal: cal };
  }

  function differenceTemporalPlainDateTime(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var o = toDateTimeSlots(other);
    if (s.cal !== o.cal) throw new RangeErr("The date-times have different calendars");
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "datetime", [], "nanosecond", "day");
    if (compareISODateTime(s.dt, o.dt) === 0) return createDuration([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    var internal = differencePlainDateTimeWithRounding(s.dt, o.dt, s.cal, settings.largestUnit, settings.roundingIncrement,
      settings.smallestUnit, settings.roundingMode);
    var v = durationFromInternal(internal, settings.largestUnit);
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToDateTime(operation, s, like, options) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var overflow = getOverflowOption(getOptionsObject(options));
    var internal = toInternalWith24HourDays(durationSlots(v));
    var timeResult = addTime(s.dt.time, internal.time);
    var dd = adjustDateDuration(internal.date, timeResult.days);
    var added = calendarDateAdd(s.cal, s.dt.isoDate, dd, overflow);
    return createDateTime(isoDateTime(added, stripDays(timeResult)), s.cal);
  }

  // RoundISODateTime
  function roundISODateTime(dt, increment, unit, mode) {
    var t = roundTime(dt.time, increment, unit, mode);
    return isoDateTime(addDaysToISODate(dt.isoDate, t.days), stripDays(t));
  }

  function PlainDateTime(isoYear, isoMonth, isoDay) {
    needNew(new.target, "PlainDateTime");
    var y = toIntegerWithTruncation(isoYear);
    var m = toIntegerWithTruncation(isoMonth);
    var d = toIntegerWithTruncation(isoDay);
    var t = [];
    for (var i = 0; i < 6; i++) {
      var x = arguments[3 + i];
      t[i] = x === undefined ? 0 : toIntegerWithTruncation(x);
    }
    var calendar = arguments[9];
    if (calendar === undefined) calendar = "iso8601";
    if (typeof calendar !== "string") throw new TypeErr("A calendar must be a string");
    calendar = canonicalizeCalendar(calendar);
    if (!isValidISODate(y, m, d)) throw new RangeErr("No such date: " + y + "-" + m + "-" + d);
    if (!isValidTime(t[0], t[1], t[2], t[3], t[4], t[5])) throw new RangeErr("No such time");
    return createDateTime(isoDateTime(isoDate(y, m, d), timeRecord(t[0], t[1], t[2], t[3], t[4], t[5])), calendar, new.target);
  }

  PlainDateTimeProto = defineClass(PlainDateTime, "PlainDateTime", {
    get calendarId() {
      return slotsOf(this, "PlainDateTime", "get calendarId").cal;
    },
    with(temporalDateTimeLike, options = undefined) {
      var s = slotsOf(this, "PlainDateTime", "with");
      if (!isPartialTemporalObject(temporalDateTimeLike)) throw new TypeErr("with needs an object of the fields to change");
      var fields = isoDateToFields(s.cal, s.dt.isoDate, "date");
      var t = s.dt.time;
      for (var i = 0; i < 6; i++) fields[TIME_FIELDS[i]] = t[TIME_FIELDS[i]];
      var partial = prepareCalendarFields(s.cal, temporalDateTimeLike, DATE_FIELDS, TIME_FIELDS, "partial");
      fields = calendarMergeFields(s.cal, fields, partial);
      for (var j = 0; j < 6; j++) {
        var k = TIME_FIELDS[j];
        if (partial[k] !== undefined) fields[k] = partial[k];
        else if (fields[k] === undefined) fields[k] = t[k];
      }
      var overflow = getOverflowOption(getOptionsObject(options));
      return createDateTime(interpretDateTimeFields(s.cal, fields, overflow), s.cal);
    },
    withPlainTime(plainTimeLike = undefined) {
      var s = slotsOf(this, "PlainDateTime", "withPlainTime");
      return createDateTime(isoDateTime(s.dt.isoDate, toTimeOrMidnight(plainTimeLike)), s.cal);
    },
    withCalendar(calendarLike) {
      var s = slotsOf(this, "PlainDateTime", "withCalendar");
      return createDateTime(s.dt, toCalendarIdentifier(calendarLike));
    },
    add(temporalDurationLike, options = undefined) {
      return addDurationToDateTime("add", slotsOf(this, "PlainDateTime", "add"), temporalDurationLike, options);
    },
    subtract(temporalDurationLike, options = undefined) {
      return addDurationToDateTime("subtract", slotsOf(this, "PlainDateTime", "subtract"), temporalDurationLike, options);
    },
    until(other, options = undefined) {
      return differenceTemporalPlainDateTime("until", slotsOf(this, "PlainDateTime", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalPlainDateTime("since", slotsOf(this, "PlainDateTime", "since"), other, options);
    },
    round(roundTo) {
      var s = slotsOf(this, "PlainDateTime", "round");
      roundTo = stringOrOptions(roundTo, "smallestUnit", "round");
      var increment = getRoundingIncrementOption(roundTo);
      var mode = getRoundingModeOption(roundTo, "halfExpand");
      var smallestUnit = getUnitOption(roundTo, "smallestUnit", REQUIRED);
      validateUnit(smallestUnit, "time", ["day"]);
      if (smallestUnit === "day") validateRoundingIncrement(increment, 1, true);
      else validateRoundingIncrement(increment, maxRoundingIncrement(smallestUnit), false);
      if (smallestUnit === "nanosecond" && increment === 1) return createDateTime(s.dt, s.cal);
      return createDateTime(roundISODateTime(s.dt, increment, smallestUnit, mode), s.cal);
    },
    equals(other) {
      var s = slotsOf(this, "PlainDateTime", "equals");
      var o = toDateTimeSlots(other);
      return compareISODateTime(s.dt, o.dt) === 0 && s.cal === o.cal;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "PlainDateTime", "toString");
      options = getOptionsObject(options);
      var show = getShowCalendarOption(options);
      var digits = getFractionalSecondDigitsOption(options);
      var mode = getRoundingModeOption(options, "trunc");
      var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
      validateUnit(smallestUnit, "time");
      if (smallestUnit === "hour") throw new RangeErr("smallestUnit can't be hour here");
      var p = secondsPrecision(smallestUnit, digits);
      var r = roundISODateTime(s.dt, p.increment, p.unit, mode);
      if (!isoDateTimeWithinLimits(r)) throw new RangeErr("The date-time is out of range");
      return dateTimeToString(r, s.cal, p.precision, show);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "PlainDateTime", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      var s = slotsOf(this, "PlainDateTime", "toJSON");
      return dateTimeToString(s.dt, s.cal, "auto", "auto");
    },
    valueOf() {
      notValueOf("PlainDateTime");
    },
    toZonedDateTime(temporalTimeZoneLike, options = undefined) {
      var s = slotsOf(this, "PlainDateTime", "toZonedDateTime");
      var tz = toTimeZoneIdentifier(temporalTimeZoneLike);
      var disambiguation = getDisambiguationOption(getOptionsObject(options));
      return createZoned(epochNsFor(tz, s.dt, disambiguation), tz, s.cal);
    },
    toPlainDate() {
      var s = slotsOf(this, "PlainDateTime", "toPlainDate");
      return createDate(s.dt.isoDate, s.cal);
    },
    toPlainTime() {
      return createTime(slotsOf(this, "PlainDateTime", "toPlainTime").dt.time);
    }
  }, {
    from(item, options = undefined) {
      var s = toDateTimeSlots(item, options);
      return createDateTime(s.dt, s.cal);
    },
    compare(one, two) {
      return compareISODateTime(toDateTimeSlots(one).dt, toDateTimeSlots(two).dt);
    }
  });
  addDateGetters(PlainDateTimeProto, "PlainDateTime", DATE_GETTERS);
  addTimeGetters(PlainDateTimeProto, "PlainDateTime");

  // ---- PlainYearMonth ----

  // CreateTemporalYearMonth
  function createYearMonth(date, cal, newTarget) {
    if (!isoYearMonthWithinLimits(date)) throw new RangeErr("The year and month are out of range");
    return makeObject(newTarget, PlainYearMonthProto, { kind: "PlainYearMonth", date: date, cal: cal });
  }

  // ToTemporalYearMonth: slots
  function toYearMonthSlots(item, options) {
    var cal, date;
    if (isObject(item)) {
      var s = slotsIf(item, "PlainYearMonth");
      if (s !== undefined) {
        getOverflowOption(getOptionsObject(options));
        return s;
      }
      cal = calendarWithISODefault(item);
      var fields = prepareCalendarFields(cal, item, ["year", "month", "monthCode"], [], []);
      var overflow = getOverflowOption(getOptionsObject(options));
      date = calendarYearMonthFromFields(cal, fields, overflow);
      return { kind: "PlainYearMonth", date: date, cal: cal };
    }
    if (typeof item !== "string") throw new TypeErr("A year and month must be a Temporal object, a property bag or a string");
    var r = parseISODateTime(item, ["yearmonth"]);
    cal = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
    getOverflowOption(getOptionsObject(options));
    date = isoDate(r.year, r.month, r.day === undefined ? 1 : r.day);
    if (!isoYearMonthWithinLimits(date)) throw new RangeErr("The year and month are out of range");
    var f = isoDateToFields(cal, date, "year-month");
    date = calendarYearMonthFromFields(cal, f, "constrain");
    return { kind: "PlainYearMonth", date: date, cal: cal };
  }

  function differenceTemporalPlainYearMonth(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var o = toYearMonthSlots(other);
    if (s.cal !== o.cal) throw new RangeErr("The years and months have different calendars");
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "date", ["week", "day"], "month", "year");
    if (compareISODate(s.date, o.date) === 0) return createDuration([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    var thisFields = isoDateToFields(s.cal, s.date, "year-month");
    thisFields.day = 1;
    var thisDate = calendarDateFromFields(s.cal, thisFields, "constrain");
    var otherFields = isoDateToFields(s.cal, o.date, "year-month");
    otherFields.day = 1;
    var otherDate = calendarDateFromFields(s.cal, otherFields, "constrain");
    var dd = calendarDateUntil(s.cal, thisDate, otherDate, settings.largestUnit);
    var duration = internalDuration(adjustDateDuration(dd, 0, 0), 0n);
    if (settings.smallestUnit !== "month" || settings.roundingIncrement !== 1) {
      var dt = isoDateTime(thisDate, midnight());
      var dest = utcEpochNs(isoDateTime(otherDate, midnight()));
      duration = roundRelativeDuration(duration, utcEpochNs(dt), dest, dt, undefined, s.cal, settings.largestUnit, settings.roundingIncrement,
        settings.smallestUnit, settings.roundingMode);
    }
    var v = durationFromInternal(duration, "day");
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToYearMonth(operation, s, like, options) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var overflow = getOverflowOption(getOptionsObject(options));
    for (var i = 2; i < 10; i++) {
      if (v[i] !== 0) throw new RangeErr("Only years and months can be added to a PlainYearMonth");
    }
    var fields = isoDateToFields(s.cal, s.date, "year-month");
    fields.day = 1;
    var intermediate = calendarDateFromFields(s.cal, fields, "constrain");
    var dd = toDateDurationWithoutTime(durationSlots(v));
    var added = calendarDateAdd(s.cal, intermediate, dd, overflow);
    var addedFields = isoDateToFields(s.cal, added, "year-month");
    return createYearMonth(calendarYearMonthFromFields(s.cal, addedFields, overflow), s.cal);
  }

  function PlainYearMonth(isoYear, isoMonth) {
    needNew(new.target, "PlainYearMonth");
    var calendar = arguments[2], referenceISODay = arguments[3];
    if (referenceISODay === undefined) referenceISODay = 1;
    var y = toIntegerWithTruncation(isoYear);
    var m = toIntegerWithTruncation(isoMonth);
    if (calendar === undefined) calendar = "iso8601";
    if (typeof calendar !== "string") throw new TypeErr("A calendar must be a string");
    calendar = canonicalizeCalendar(calendar);
    var ref = toIntegerWithTruncation(referenceISODay);
    if (!isValidISODate(y, m, ref)) throw new RangeErr("No such date: " + y + "-" + m + "-" + ref);
    return createYearMonth(isoDate(y, m, ref), calendar, new.target);
  }

  PlainYearMonthProto = defineClass(PlainYearMonth, "PlainYearMonth", {
    get calendarId() {
      return slotsOf(this, "PlainYearMonth", "get calendarId").cal;
    },
    with(temporalYearMonthLike, options = undefined) {
      var s = slotsOf(this, "PlainYearMonth", "with");
      if (!isPartialTemporalObject(temporalYearMonthLike)) throw new TypeErr("with needs an object of the fields to change");
      var fields = isoDateToFields(s.cal, s.date, "year-month");
      var partial = prepareCalendarFields(s.cal, temporalYearMonthLike, ["year", "month", "monthCode"], [], "partial");
      fields = calendarMergeFields(s.cal, fields, partial);
      var overflow = getOverflowOption(getOptionsObject(options));
      return createYearMonth(calendarYearMonthFromFields(s.cal, fields, overflow), s.cal);
    },
    add(temporalDurationLike, options = undefined) {
      return addDurationToYearMonth("add", slotsOf(this, "PlainYearMonth", "add"), temporalDurationLike, options);
    },
    subtract(temporalDurationLike, options = undefined) {
      return addDurationToYearMonth("subtract", slotsOf(this, "PlainYearMonth", "subtract"), temporalDurationLike, options);
    },
    until(other, options = undefined) {
      return differenceTemporalPlainYearMonth("until", slotsOf(this, "PlainYearMonth", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalPlainYearMonth("since", slotsOf(this, "PlainYearMonth", "since"), other, options);
    },
    equals(other) {
      var s = slotsOf(this, "PlainYearMonth", "equals");
      var o = toYearMonthSlots(other);
      return compareISODate(s.date, o.date) === 0 && s.cal === o.cal;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "PlainYearMonth", "toString");
      var show = getShowCalendarOption(getOptionsObject(options));
      return yearMonthToString(s, show);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "PlainYearMonth", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      return yearMonthToString(slotsOf(this, "PlainYearMonth", "toJSON"), "auto");
    },
    valueOf() {
      notValueOf("PlainYearMonth");
    },
    toPlainDate(item) {
      var s = slotsOf(this, "PlainYearMonth", "toPlainDate");
      if (!isObject(item)) throw new TypeErr("toPlainDate needs an object with a day");
      var fields = isoDateToFields(s.cal, s.date, "year-month");
      var input = prepareCalendarFields(s.cal, item, ["day"], [], []);
      var merged = calendarMergeFields(s.cal, fields, input);
      return createDate(calendarDateFromFields(s.cal, merged, "constrain"), s.cal);
    }
  }, {
    from(item, options = undefined) {
      var s = toYearMonthSlots(item, options);
      return createYearMonth(s.date, s.cal);
    },
    compare(one, two) {
      return compareISODate(toYearMonthSlots(one).date, toYearMonthSlots(two).date);
    }
  });
  addDateGetters(PlainYearMonthProto, "PlainYearMonth", ["era", "eraYear", "year", "month", "monthCode", "daysInYear",
    "daysInMonth", "monthsInYear", "inLeapYear"]);

  // TemporalYearMonthToString
  function yearMonthToString(s, show) {
    var text = padISOYear(s.date.year) + "-" + pad(s.date.month, 2);
    if (show === "always" || show === "critical" || s.cal !== "iso8601") text += "-" + pad(s.date.day, 2);
    return text + calendarAnnotation(s.cal, show);
  }

  // ---- PlainMonthDay ----

  // CreateTemporalMonthDay
  function createMonthDay(date, cal, newTarget) {
    if (!isoDateWithinLimits(date)) throw new RangeErr("The date is out of range");
    return makeObject(newTarget, PlainMonthDayProto, { kind: "PlainMonthDay", date: date, cal: cal });
  }

  // ToTemporalMonthDay: slots
  function toMonthDaySlots(item, options) {
    var cal, date;
    if (isObject(item)) {
      var s = slotsIf(item, "PlainMonthDay");
      if (s !== undefined) {
        getOverflowOption(getOptionsObject(options));
        return s;
      }
      cal = calendarWithISODefault(item);
      var fields = prepareCalendarFields(cal, item, DATE_FIELDS, [], []);
      var overflow = getOverflowOption(getOptionsObject(options));
      return { kind: "PlainMonthDay", date: calendarMonthDayFromFields(cal, fields, overflow), cal: cal };
    }
    if (typeof item !== "string") throw new TypeErr("A month and day must be a Temporal object, a property bag or a string");
    var r = parseISODateTime(item, ["monthday"]);
    cal = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
    getOverflowOption(getOptionsObject(options));
    if (cal === "iso8601") return { kind: "PlainMonthDay", date: isoDate(1972, r.month, r.day), cal: cal };
    date = isoDate(r.year, r.month, r.day);
    if (!isoDateWithinLimits(date)) throw new RangeErr("The date is out of range");
    var f = isoDateToFields(cal, date, "month-day");
    return { kind: "PlainMonthDay", date: calendarMonthDayFromFields(cal, f, "constrain"), cal: cal };
  }

  function PlainMonthDay(isoMonth, isoDay) {
    needNew(new.target, "PlainMonthDay");
    var calendar = arguments[2], referenceISOYear = arguments[3];
    if (referenceISOYear === undefined) referenceISOYear = 1972;
    var m = toIntegerWithTruncation(isoMonth);
    var d = toIntegerWithTruncation(isoDay);
    if (calendar === undefined) calendar = "iso8601";
    if (typeof calendar !== "string") throw new TypeErr("A calendar must be a string");
    calendar = canonicalizeCalendar(calendar);
    var y = toIntegerWithTruncation(referenceISOYear);
    if (!isValidISODate(y, m, d)) throw new RangeErr("No such date: " + y + "-" + m + "-" + d);
    return createMonthDay(isoDate(y, m, d), calendar, new.target);
  }

  PlainMonthDayProto = defineClass(PlainMonthDay, "PlainMonthDay", {
    get calendarId() {
      return slotsOf(this, "PlainMonthDay", "get calendarId").cal;
    },
    with(temporalMonthDayLike, options = undefined) {
      var s = slotsOf(this, "PlainMonthDay", "with");
      if (!isPartialTemporalObject(temporalMonthDayLike)) throw new TypeErr("with needs an object of the fields to change");
      var fields = isoDateToFields(s.cal, s.date, "month-day");
      var partial = prepareCalendarFields(s.cal, temporalMonthDayLike, DATE_FIELDS, [], "partial");
      fields = calendarMergeFields(s.cal, fields, partial);
      var overflow = getOverflowOption(getOptionsObject(options));
      return createMonthDay(calendarMonthDayFromFields(s.cal, fields, overflow), s.cal);
    },
    equals(other) {
      var s = slotsOf(this, "PlainMonthDay", "equals");
      var o = toMonthDaySlots(other);
      return compareISODate(s.date, o.date) === 0 && s.cal === o.cal;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "PlainMonthDay", "toString");
      var show = getShowCalendarOption(getOptionsObject(options));
      return monthDayToString(s, show);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "PlainMonthDay", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      return monthDayToString(slotsOf(this, "PlainMonthDay", "toJSON"), "auto");
    },
    valueOf() {
      notValueOf("PlainMonthDay");
    },
    toPlainDate(item) {
      var s = slotsOf(this, "PlainMonthDay", "toPlainDate");
      if (!isObject(item)) throw new TypeErr("toPlainDate needs an object with a year");
      var fields = isoDateToFields(s.cal, s.date, "month-day");
      var input = prepareCalendarFields(s.cal, item, ["year"], [], []);
      var merged = calendarMergeFields(s.cal, fields, input);
      return createDate(calendarDateFromFields(s.cal, merged, "constrain"), s.cal);
    }
  }, {
    from(item, options = undefined) {
      var s = toMonthDaySlots(item, options);
      return createMonthDay(s.date, s.cal);
    }
  });
  addDateGetters(PlainMonthDayProto, "PlainMonthDay", ["monthCode", "day"]);

  // TemporalMonthDayToString
  function monthDayToString(s, show) {
    var text = "";
    if (show === "always" || show === "critical" || s.cal !== "iso8601") text = padISOYear(s.date.year) + "-";
    text += pad(s.date.month, 2) + "-" + pad(s.date.day, 2);
    return text + calendarAnnotation(s.cal, show);
  }

  // ---- ZonedDateTime ----

  function zonedSlots(ns, tz, cal) {
    return { kind: "ZonedDateTime", ns: ns, tz: tz, cal: cal };
  }

  // CreateTemporalZonedDateTime
  function createZoned(ns, tz, cal, newTarget) {
    return makeObject(newTarget, ZonedProto, zonedSlots(ns, tz, cal));
  }

  // ToTemporalZonedDateTime: slots
  function toZonedSlots(item, options) {
    var offsetBehaviour = "option", matchBehaviour = "exactly";
    var cal, tz, offsetString, date, time, disambiguation, offsetOption;
    if (isObject(item)) {
      var s = slotsIf(item, "ZonedDateTime");
      if (s !== undefined) {
        var o = getOptionsObject(options);
        getDisambiguationOption(o);
        getOffsetOption(o, "reject");
        getOverflowOption(o);
        return s;
      }
      cal = calendarWithISODefault(item);
      var fields = prepareCalendarFields(cal, item, DATE_FIELDS, TIME_FIELDS.concat(["offset", "timeZone"]), ["timeZone"]);
      tz = fields.timeZone;
      offsetString = fields.offset;
      if (offsetString === undefined) offsetBehaviour = "wall";
      var opts = getOptionsObject(options);
      disambiguation = getDisambiguationOption(opts);
      offsetOption = getOffsetOption(opts, "reject");
      var overflow = getOverflowOption(opts);
      var result = interpretDateTimeFields(cal, fields, overflow);
      date = result.isoDate;
      time = result.time;
    } else {
      if (typeof item !== "string") throw new TypeErr("A zoned date-time must be a Temporal object, a property bag or a string");
      var r = parseISODateTime(item, ["zoned"]);
      tz = toTimeZoneIdentifier(r.tz);
      offsetString = r.offset === undefined ? undefined : r.offset.text;
      if (r.z) offsetBehaviour = "exact";
      else if (offsetString === undefined) offsetBehaviour = "wall";
      cal = canonicalizeCalendar(r.calendar === undefined ? "iso8601" : r.calendar);
      matchBehaviour = r.offset !== undefined && r.offset.seconds ? "exactly" : "minutes";
      var opts2 = getOptionsObject(options);
      disambiguation = getDisambiguationOption(opts2);
      offsetOption = getOffsetOption(opts2, "reject");
      getOverflowOption(opts2);
      date = isoDate(r.year, r.month, r.day);
      time = r.time;
    }
    var offsetNs = offsetBehaviour === "option" ? parseDateTimeUTCOffset(offsetString) : 0;
    var ns = interpretISODateTimeOffset(date, time, offsetBehaviour, offsetNs, tz, disambiguation, offsetOption, matchBehaviour);
    return zonedSlots(ns, tz, cal);
  }

  function differenceTemporalZonedDateTime(operation, s, other, options) {
    var sign = operation === "since" ? -1 : 1;
    var o = toZonedSlots(other);
    if (s.cal !== o.cal) throw new RangeErr("The zoned date-times have different calendars");
    options = getOptionsObject(options);
    var settings = differenceSettings(operation, options, "datetime", [], "nanosecond", "hour");
    var v;
    if (unitCategory(settings.largestUnit) === "time") {
      var internal = differenceInstant(s.ns, o.ns, settings.roundingIncrement, settings.smallestUnit, settings.roundingMode);
      v = durationFromInternal(internal, settings.largestUnit);
      return createDuration(sign < 0 ? negateValues(v) : v);
    }
    if (!timeZoneEquals(s.tz, o.tz)) throw new RangeErr("Differences in days or more need the same time zone");
    if (s.ns === o.ns) return createDuration([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    var d = differenceZonedDateTimeWithRounding(s.ns, o.ns, s.tz, s.cal, settings.largestUnit, settings.roundingIncrement,
      settings.smallestUnit, settings.roundingMode);
    v = durationFromInternal(d, "hour");
    return createDuration(sign < 0 ? negateValues(v) : v);
  }

  function addDurationToZoned(operation, s, like, options) {
    var v = toDurationValues(like);
    if (operation === "subtract") v = negateValues(v);
    var overflow = getOverflowOption(getOptionsObject(options));
    var internal = toInternal(durationSlots(v));
    return createZoned(addZonedDateTime(s.ns, s.tz, s.cal, internal, overflow), s.tz, s.cal);
  }

  // TemporalZonedDateTimeToString
  function zonedToString(s, precision, showCalendar, showTimeZone, showOffset, increment, unit, mode) {
    var ns = roundInstant(s.ns, increment, unit, mode);
    var offsetNs = offsetNsFor(s.tz, ns);
    var dt = epochNsToDateTime(ns, offsetNs);
    var text = dateTimeToString(dt, "iso8601", precision, "never");
    if (showOffset !== "never") text += formatOffsetRounded(offsetNs);
    if (showTimeZone !== "never") text += "[" + (showTimeZone === "critical" ? "!" : "") + s.tz + "]";
    return text + calendarAnnotation(s.cal, showCalendar);
  }

  function ZonedDateTime(epochNanoseconds, timeZone) {
    needNew(new.target, "ZonedDateTime");
    var calendar = arguments[2];
    var ns = toBigInt(epochNanoseconds);
    if (!isValidEpochNs(ns)) throw new RangeErr("The instant is out of range");
    if (typeof timeZone !== "string") throw new TypeErr("A time zone must be a string");
    var parsed = parseTimeZoneIdentifierSyntax(timeZone);
    if (parsed === undefined) throw new RangeErr("Invalid time zone " + timeZone);
    if (parsed.offsetMinutes === undefined) {
      var rec = availableNamedZone(parsed.name);
      if (rec === undefined) throw new RangeErr("Unknown time zone " + timeZone);
      timeZone = rec.identifier;
    } else {
      timeZone = formatOffsetMinutes(parsed.offsetMinutes);
    }
    if (calendar === undefined) calendar = "iso8601";
    if (typeof calendar !== "string") throw new TypeErr("A calendar must be a string");
    calendar = canonicalizeCalendar(calendar);
    return createZoned(ns, timeZone, calendar, new.target);
  }

  function zonedDateTime(s) {
    return dateTimeFor(s.tz, s.ns);
  }

  ZonedProto = defineClass(ZonedDateTime, "ZonedDateTime", {
    get calendarId() {
      return slotsOf(this, "ZonedDateTime", "get calendarId").cal;
    },
    get timeZoneId() {
      return slotsOf(this, "ZonedDateTime", "get timeZoneId").tz;
    },
    get epochMilliseconds() {
      return NumberCtor(bigFloorDiv(slotsOf(this, "ZonedDateTime", "get epochMilliseconds").ns, 1000000n));
    },
    get epochNanoseconds() {
      return slotsOf(this, "ZonedDateTime", "get epochNanoseconds").ns;
    },
    get hoursInDay() {
      var s = slotsOf(this, "ZonedDateTime", "get hoursInDay");
      var today = zonedDateTime(s).isoDate;
      var tomorrow = addDaysToISODate(today, 1);
      var todayNs = startOfDay(s.tz, today);
      var tomorrowNs = startOfDay(s.tz, tomorrow);
      return totalTimeDuration(tomorrowNs - todayNs, "hour");
    },
    get offsetNanoseconds() {
      var s = slotsOf(this, "ZonedDateTime", "get offsetNanoseconds");
      return offsetNsFor(s.tz, s.ns);
    },
    get offset() {
      var s = slotsOf(this, "ZonedDateTime", "get offset");
      return formatOffsetNs(offsetNsFor(s.tz, s.ns));
    },
    with(temporalZonedDateTimeLike, options = undefined) {
      var s = slotsOf(this, "ZonedDateTime", "with");
      if (!isPartialTemporalObject(temporalZonedDateTimeLike)) throw new TypeErr("with needs an object of the fields to change");
      var offsetNs = offsetNsFor(s.tz, s.ns);
      var dt = epochNsToDateTime(s.ns, offsetNs);
      var fields = isoDateToFields(s.cal, dt.isoDate, "date");
      for (var i = 0; i < 6; i++) fields[TIME_FIELDS[i]] = dt.time[TIME_FIELDS[i]];
      fields.offset = formatOffsetNs(offsetNs);
      var partial = prepareCalendarFields(s.cal, temporalZonedDateTimeLike, DATE_FIELDS, TIME_FIELDS.concat(["offset"]), "partial");
      fields = calendarMergeFields(s.cal, fields, partial);
      var opts = getOptionsObject(options);
      var disambiguation = getDisambiguationOption(opts);
      var offset = getOffsetOption(opts, "prefer");
      var overflow = getOverflowOption(opts);
      var result = interpretDateTimeFields(s.cal, fields, overflow);
      var newOffsetNs = parseDateTimeUTCOffset(fields.offset);
      var ns = interpretISODateTimeOffset(result.isoDate, result.time, "option", newOffsetNs, s.tz, disambiguation, offset, "exactly");
      return createZoned(ns, s.tz, s.cal);
    },
    withPlainTime(plainTimeLike = undefined) {
      var s = slotsOf(this, "ZonedDateTime", "withPlainTime");
      var dt = zonedDateTime(s);
      var ns;
      if (plainTimeLike === undefined) {
        ns = startOfDay(s.tz, dt.isoDate);
      } else {
        var t = toTimeSlots(plainTimeLike).time;
        ns = epochNsFor(s.tz, isoDateTime(dt.isoDate, t), "compatible");
      }
      return createZoned(ns, s.tz, s.cal);
    },
    withTimeZone(timeZoneLike) {
      var s = slotsOf(this, "ZonedDateTime", "withTimeZone");
      return createZoned(s.ns, toTimeZoneIdentifier(timeZoneLike), s.cal);
    },
    withCalendar(calendarLike) {
      var s = slotsOf(this, "ZonedDateTime", "withCalendar");
      return createZoned(s.ns, s.tz, toCalendarIdentifier(calendarLike));
    },
    add(temporalDurationLike, options = undefined) {
      return addDurationToZoned("add", slotsOf(this, "ZonedDateTime", "add"), temporalDurationLike, options);
    },
    subtract(temporalDurationLike, options = undefined) {
      return addDurationToZoned("subtract", slotsOf(this, "ZonedDateTime", "subtract"), temporalDurationLike, options);
    },
    until(other, options = undefined) {
      return differenceTemporalZonedDateTime("until", slotsOf(this, "ZonedDateTime", "until"), other, options);
    },
    since(other, options = undefined) {
      return differenceTemporalZonedDateTime("since", slotsOf(this, "ZonedDateTime", "since"), other, options);
    },
    round(roundTo) {
      var s = slotsOf(this, "ZonedDateTime", "round");
      roundTo = stringOrOptions(roundTo, "smallestUnit", "round");
      var increment = getRoundingIncrementOption(roundTo);
      var mode = getRoundingModeOption(roundTo, "halfExpand");
      var smallestUnit = getUnitOption(roundTo, "smallestUnit", REQUIRED);
      validateUnit(smallestUnit, "time", ["day"]);
      if (smallestUnit === "day") validateRoundingIncrement(increment, 1, true);
      else validateRoundingIncrement(increment, maxRoundingIncrement(smallestUnit), false);
      if (smallestUnit === "nanosecond" && increment === 1) return createZoned(s.ns, s.tz, s.cal);
      var dt = zonedDateTime(s);
      var ns;
      if (smallestUnit === "day") {
        var startNs = startOfDay(s.tz, dt.isoDate);
        var endNs = startOfDay(s.tz, addDaysToISODate(dt.isoDate, 1));
        var dayLength = endNs - startNs;
        var progress = s.ns - startNs;
        // (where clocks went back across midnight, a time on the date can come after the next day has
        // started: it's still on its date, and rounds as its last moment)
        if (progress >= dayLength) progress = dayLength - 1n;
        ns = roundTimeDurationToIncrement(progress, dayLength, mode) + startNs;
      } else {
        var r = roundISODateTime(dt, increment, smallestUnit, mode);
        var offsetNs = offsetNsFor(s.tz, s.ns);
        ns = interpretISODateTimeOffset(r.isoDate, r.time, "option", offsetNs, s.tz, "compatible", "prefer", "exactly");
      }
      return createZoned(ns, s.tz, s.cal);
    },
    equals(other) {
      var s = slotsOf(this, "ZonedDateTime", "equals");
      var o = toZonedSlots(other);
      return s.ns === o.ns && timeZoneEquals(s.tz, o.tz) && s.cal === o.cal;
    },
    toString(options = undefined) {
      var s = slotsOf(this, "ZonedDateTime", "toString");
      options = getOptionsObject(options);
      var showCalendar = getShowCalendarOption(options);
      var digits = getFractionalSecondDigitsOption(options);
      var showOffset = getOption(options, "offset", ["auto", "never"], "auto");
      var mode = getRoundingModeOption(options, "trunc");
      var smallestUnit = getUnitOption(options, "smallestUnit", undefined);
      var showTimeZone = getOption(options, "timeZoneName", ["auto", "never", "critical"], "auto");
      validateUnit(smallestUnit, "time");
      if (smallestUnit === "hour") throw new RangeErr("smallestUnit can't be hour here");
      var p = secondsPrecision(smallestUnit, digits);
      return zonedToString(s, p.precision, showCalendar, showTimeZone, showOffset, p.increment, p.unit, mode);
    },
    toLocaleString(locales = undefined, options = undefined) {
      var s = slotsOf(this, "ZonedDateTime", "toLocaleString");
      return formatLocale(s, locales, options);
    },
    toJSON() {
      return zonedToString(slotsOf(this, "ZonedDateTime", "toJSON"), "auto", "auto", "auto", "auto", 1, "nanosecond", "trunc");
    },
    valueOf() {
      notValueOf("ZonedDateTime");
    },
    startOfDay() {
      var s = slotsOf(this, "ZonedDateTime", "startOfDay");
      return createZoned(startOfDay(s.tz, zonedDateTime(s).isoDate), s.tz, s.cal);
    },
    getTimeZoneTransition(directionParam) {
      var s = slotsOf(this, "ZonedDateTime", "getTimeZoneTransition");
      directionParam = stringOrOptions(directionParam, "direction", "getTimeZoneTransition");
      var direction = getOption(directionParam, "direction", ["next", "previous"], REQUIRED);
      if (isOffsetZone(s.tz)) return null;
      var t = direction === "next" ? nextTransition(s.tz, s.ns) : previousTransition(s.tz, s.ns);
      if (t === null) return null;
      return createZoned(t, s.tz, s.cal);
    },
    toInstant() {
      return createInstant(slotsOf(this, "ZonedDateTime", "toInstant").ns);
    },
    toPlainDate() {
      var s = slotsOf(this, "ZonedDateTime", "toPlainDate");
      return createDate(zonedDateTime(s).isoDate, s.cal);
    },
    toPlainTime() {
      return createTime(zonedDateTime(slotsOf(this, "ZonedDateTime", "toPlainTime")).time);
    },
    toPlainDateTime() {
      var s = slotsOf(this, "ZonedDateTime", "toPlainDateTime");
      return createDateTime(zonedDateTime(s), s.cal);
    }
  }, {
    from(item, options = undefined) {
      var s = toZonedSlots(item, options);
      return createZoned(s.ns, s.tz, s.cal);
    },
    compare(one, two) {
      var a = toZonedSlots(one).ns, b = toZonedSlots(two).ns;
      return a < b ? -1 : a > b ? 1 : 0;
    }
  });
  addDateGetters(ZonedProto, "ZonedDateTime", DATE_GETTERS);
  addTimeGetters(ZonedProto, "ZonedDateTime");

  // ---- Date.prototype.toTemporalInstant ----

  methods(NativeDate.prototype, {
    toTemporalInstant() {
      var t = dateGetTime(this);
      if (t !== t) throw new RangeErr("Invalid Date");
      return createInstant(BigIntCtor(t) * 1000000n);
    }
  });

  // ======== formatting for a locale ========
  //
  // through intl.js: it and this share JsLazy's exports, where this puts "%temporalValue" (what a value is,
  // for Intl.DateTimeFormat's format and the like) and intl.js puts "%formatTemporal" and "%DurationFormat".
  // Intl loads the first time it's needed: a look at the lazy Intl (global "%intlStub") does it.

  function wallMs(d, t) {
    return isoDateToEpochDays(d.year, d.month, d.day) * 86400000 + ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + t.millisecond;
  }

  // what intl.js formats: the kind, the calendar, the date and time as ms as if in UTC, the epoch ms, the zone
  function valueForIntl(s) {
    var v = { kind: s.kind, cal: s.cal, wall: undefined, epochMs: undefined, tz: undefined };
    switch (s.kind) {
      case "PlainDate": case "PlainYearMonth": case "PlainMonthDay":
        v.wall = wallMs(s.date, midnight());
        break;
      case "PlainTime":
        v.wall = wallMs(isoDate(1970, 1, 1), s.time);
        break;
      case "PlainDateTime":
        v.wall = wallMs(s.dt.isoDate, s.dt.time);
        break;
      case "Instant":
        v.epochMs = NumberCtor(bigFloorDiv(s.ns, 1000000n));
        break;
      case "ZonedDateTime": {
        var dt = dateTimeFor(s.tz, s.ns);
        v.wall = wallMs(dt.isoDate, dt.time);
        v.epochMs = NumberCtor(bigFloorDiv(s.ns, 1000000n));
        v.tz = s.tz;
        break;
      }
    }
    return v;
  }

  exports["%temporalValue"] = function (x) {
    var s = isObject(x) ? wmGet(SLOTS, x) : undefined;
    if (s === undefined || s.kind === "Duration") return undefined;
    return valueForIntl(s);
  };

  // a Temporal.Duration's fields, or a duration string's, for Intl.DurationFormat; undefined if it's neither
  exports["%temporalDuration"] = function (x) {
    var v;
    var s = slotsIf(x, "Duration");
    if (s !== undefined) v = durationValues(s);
    else if (typeof x === "string") v = toDurationValues(x);
    else return undefined;
    var r = create(null);
    for (var i = 0; i < 10; i++) r[DURATION_FIELDS[i]] = v[i];
    return r;
  };

  // what intl.js has put in exports under a name, loading it if it hasn't loaded
  function fromIntl(name) {
    var f = exports[name];
    if (f === undefined) {
      var stub = global["%intlStub"];
      if (isObject(stub)) f = stub.DateTimeFormat;
      f = exports[name];
    }
    return f;
  }

  // (with no Intl to format with, as when this runs without intl.js, a value is what toJSON says)
  function formatLocale(s, locales, options) {
    var f = fromIntl("%formatTemporal");
    if (typeof f === "function") return f(valueForIntl(s), locales, options);
    switch (s.kind) {
      case "Instant": return instantToString(s.ns, undefined, "auto");
      case "ZonedDateTime": return zonedToString(s, "auto", "auto", "auto", "auto", 1, "nanosecond", "trunc");
      case "PlainDate": return dateToString(s.date) + calendarAnnotation(s.cal, "auto");
      case "PlainTime": return timeToString(s.time, "auto");
      case "PlainDateTime": return dateTimeToString(s.dt, s.cal, "auto", "auto");
      case "PlainYearMonth": return yearMonthToString(s, "auto");
    }
    return monthDayToString(s, "auto");
  }

  function formatDuration(o, locales, options) {
    var DF = fromIntl("%DurationFormat");
    if (typeof DF === "function") return new DF(locales, options).format(o);
    return durationToString(durationValues(wmGet(SLOTS, o)), "auto");
  }

})
