// What browsers do beyond the main language (Annex B) and two newer builtins: a function declared
// in a block and the var it makes or doesn't, String's HTML methods, Map and WeakMap's getOrInsert,
// and a with whose body doesn't parse. The .out is what Node 26 logs for this file, but for one
// line: two blocks' functions of one name, where V8 lets the inner one have the var ("inner") and
// the standard, test262 (block-decl-nested-blocks-with-fun-decl.js) and Safari's engine say "outer".

// ---- a function in a block makes a var, set when the declaration is reached
(function () {
  console.log(typeof f);                 // undefined: the var is there, not yet set
  { function f() { return 1; } }
  console.log(typeof f, f());
})();

// ---- but not past a let of its name in a block around it
(function () {
  var threw = false;
  try { g; } catch (e) { threw = e instanceof ReferenceError; }
  console.log("no var before:", threw);
  {
    let g = 123;
    { function g() {} }
    console.log("the let is untouched:", g);
  }
  console.log("no var after:", typeof g);
})();

// ---- nor past a let that comes after the inner block
(function () {
  {
    { function h() {} }
    let h = 5;
    console.log(h);
  }
  console.log(typeof h);
})();

// ---- nor a for's let, nor a catch's pattern; a catch's plain name doesn't count
(function () {
  for (let k = 0; k < 1; k++) { function k() {} }
  console.log(typeof k);
  try { throw [1]; } catch ([m]) { { function m() {} } }
  console.log(typeof m);
  try { throw 1; } catch (n) { { function n() {} } }
  console.log(typeof n);
})();

// ---- a parameter of its name is left alone
(function (p) {
  { function p() {} }
  console.log(p);
})("the argument");
(function (q = "a default") {
  { function q() {} }
  console.log(q);
})();

// ---- two blocks' functions: the outer one's var, the inner one's not (V8 differs: see the top)
(function () {
  {
    function r() { return "outer"; }
    { function r() { return "inner"; } }
  }
  console.log(r());
})();

// ---- in a switch, and after an if
(function () {
  switch (1) { case 1: function s() { return "s"; } }
  console.log(s());
  if (true) function t() { return "t"; }
  console.log(t());
})();

// ---- String's HTML methods
console.log("x".anchor('a"b'), "x".big(), "x".blink(), "x".bold(), "x".fixed());
console.log("x".fontcolor("red"), "x".fontsize(7), "x".italics(), "x".link("u?a=\"1\""));
console.log("x".small(), "x".strike(), "x".sub(), "x".sup());
console.log(String.prototype.anchor.length, String.prototype.big.length, String.prototype.link.name);
try { String.prototype.bold.call(null); } catch (e) { console.log(e instanceof TypeError); }
console.log(String.prototype.sub.call(12), "".anchor(undefined));

// ---- Map and WeakMap: getOrInsert, getOrInsertComputed
var map = new Map([["a", 1]]);
console.log(map.getOrInsert("a", 9), map.getOrInsert("b", 2), map.get("b"), map.size);
console.log(map.getOrInsertComputed("b", function () { return "not called"; }));
console.log(map.getOrInsertComputed("c", function (key) { return key + "!"; }), map.size);
console.log(Object.is(map.getOrInsertComputed(-0, function (key) { return key; }), 0), map.has(0));
try { map.getOrInsertComputed("d", 5); } catch (e) { console.log(e instanceof TypeError, map.has("d")); }
try { Map.prototype.getOrInsert.call({}, 1, 2); } catch (e) { console.log(e instanceof TypeError); }
var key = {}, weak = new WeakMap();
console.log(weak.getOrInsert(key, "w"), weak.getOrInsert(key, "again"), weak.has(key));
console.log(weak.getOrInsertComputed({}, function () { return "made"; }));
try { weak.getOrInsert(1, 2); } catch (e) { console.log(e instanceof TypeError); }
try { weak.getOrInsertComputed(Symbol.for("shared"), function () { return 1; }); } catch (e) { console.log(e instanceof TypeError); }
console.log(Map.prototype.getOrInsert.length, WeakMap.prototype.getOrInsertComputed.name);

// ---- a with whose body doesn't parse leaves nothing behind for the scripts after it
var failed = 0;
for (var i = 0; i < 40; i++) {
  try { (0, eval)("with ({}) { let z; let z; }"); } catch (e) { if (e instanceof SyntaxError) failed++; }
}
console.log(failed, (0, eval)("with ({ inside: 'found' }) inside"), (0, eval)("typeof inside"));

// ---- RegExp's own record of the last match: $1 ... $9, input, lastMatch, lastParen, the contexts
console.log(JSON.stringify([RegExp.$1, RegExp.lastParen, RegExp.leftContext]));
/(a)(b)(x)?/.exec("xaby");
console.log(RegExp.$1, RegExp.$2, JSON.stringify(RegExp.$3), JSON.stringify(RegExp.$9), RegExp.lastMatch, RegExp["$&"]);
console.log(RegExp.leftContext, RegExp["$`"], RegExp.rightContext, RegExp["$'"], RegExp.input, RegExp.$_, JSON.stringify(RegExp.lastParen), JSON.stringify(RegExp["$+"]));
"2026-11-30".replace(/(\d+)-(\d+)-(\d+)/, "x");
console.log(RegExp.$1, RegExp.$2, RegExp.$3, RegExp.lastParen);
/q/.test("zzz");
console.log(RegExp.$1, "(a match that failed leaves them)");
"a1b22".split(/(\d+)/); "k9".match(/(\d)/g); "see 7".search(/(\d)/);
console.log(RegExp.$1, RegExp.leftContext);
RegExp.input = 42;
console.log(typeof RegExp.input, RegExp.$_);
var dollar = Object.getOwnPropertyDescriptor(RegExp, "$1");
console.log(typeof dollar.get, dollar.enumerable, dollar.configurable, dollar.get.name, Object.getOwnPropertyDescriptor(RegExp, "input").set.name);

// ---- Promise.withResolvers and Promise.try
var held = Promise.withResolvers();
held.promise.then(function (v) { console.log("resolved", v); });
held.resolve(7);
Promise.try(function (a, b) { return a + b; }, 1, 2).then(function (v) { console.log("try", v); });
Promise.try(function () { throw new Error("thrown"); }).catch(function (e) { console.log("try caught", e.message); });
console.log(Promise.withResolvers.length, Promise.try.length, Object.keys(held).join());

// ---- a static method's own text, and the names a `with (array)` leaves to the code around it
class Texts { static async *gen() {} static get size() { return 1; } static plain(a) {} }
console.log(Texts.gen.toString(), "|", Object.getOwnPropertyDescriptor(Texts, "size").get.toString(), "|", Texts.plain.toString());
console.log(Object.keys(Array.prototype[Symbol.unscopables]).join(), Object.getPrototypeOf(Array.prototype[Symbol.unscopables]));

// ---- f.caller and f.arguments, as browsers answer them: a sloppy function's caller, null where there's
// none to tell; a TypeError for a strict function's (and never a strict function given out)
function asked() { return asked.caller; }
function asker() { return asked(); }
function strictAsker() { "use strict"; return asked(); }
console.log(asker() === asker, strictAsker(), typeof asked.arguments, "caller" in asked, Object.prototype.hasOwnProperty.call(asked, "caller"));
try { (function () { "use strict"; }).caller; console.log("no error"); } catch (e) { console.log(e instanceof TypeError); }
try { Math.max.caller; console.log("no error"); } catch (e) { console.log(e instanceof TypeError); }
asked.caller = 1; console.log(asked.caller);

// ---- small things: a registry checks what it's given and knows its tokens; a year before 0 in a
// date's text; an async iterator disposed is its return(), awaited
var registry = new FinalizationRegistry(function () {}), tok = {}, other = {};
console.log(registry.register({}, 1, tok), registry.unregister(other), registry.unregister(tok), registry.unregister(tok));
try { registry.register(tok, tok); } catch (e) { console.log(e instanceof TypeError); }
try { registry.register(1, 2); } catch (e) { console.log(e instanceof TypeError); }
try { new WeakMap().set(Symbol.for("shared"), 1); } catch (e) { console.log(e instanceof TypeError); }
console.log(Object.getPrototypeOf(registry) === FinalizationRegistry.prototype, new Date(Date.UTC(-1, 0, 1)).toUTCString());
var asyncProto = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}.prototype));
var closed = 0, it = { return: function () { closed++; return {}; } };
asyncProto[Symbol.asyncDispose].call(it).then(function (v) { console.log("disposed", closed, v); });

// ---- JSON: a value's own text for a reviver, and text to be written as it is
console.log(JSON.stringify(JSON.parse('{"big": 12345678901234567890, "list": [1.0, "s"], "t": true}', function (key, value, context) {
  return typeof value === "object" ? value : key + "=" + context.source;
})));
console.log(JSON.parse("[1, 2]", function (key, value, context) { if (key === "0") this[1] = 9; return context.source === undefined ? value : context.source; }).join());
var raw = JSON.rawJSON("12345678901234567890");
console.log(JSON.stringify({ n: raw, a: [JSON.rawJSON('"text"'), JSON.rawJSON("null")] }), JSON.isRawJSON(raw), JSON.isRawJSON({ rawJSON: "1" }), Object.isFrozen(raw), raw.rawJSON, Object.getPrototypeOf(raw));
["{}", " 1", "", "nope"].forEach(function (bad) { try { JSON.rawJSON(bad); console.log("no error"); } catch (e) { console.log(e instanceof SyntaxError); } });
