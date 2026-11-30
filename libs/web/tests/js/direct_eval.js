// eval(text), called by that name, runs its code where the call is: it sees the variables there,
// this, new.target and arguments. Any other way of calling it (and a function of the page's own
// called eval) doesn't. The .out is what Node 26 logs for this file, but for one line: a parameter's
// eval declaring `var arguments`, which the standard, test262 and Safari's engine make a
// SyntaxError and V8 lets by.
function a() { var x = 1; return eval("x + 1"); }
console.log("reads a local:", a());
function b() { var x = 1; eval("x = 5"); return x; }
console.log("sets a local:", b());
function c(p) { let q = 10; { const r = 100; return eval("p + q + r"); } }
console.log("params, let, const in a block:", c(1));
function d() { var x = 1; eval("var x = 2"); return x; }
console.log("var of a name the function has:", d());
function e() { eval("var fresh = 3"); return typeof fresh; }
console.log("a new var:", e());
function f() { return eval("this.tag + arguments.length"); }
console.log("this and arguments:", f.call({ tag: "t" }, 1, 2));
function g() { return eval("new.target === g"); }
console.log("new.target:", new g() instanceof g, eval("typeof g"));
var h = (function () { var kept = 7; return function () { return eval("kept++"); }; })();
console.log("an outer function's variable:", h(), h());
function i() { var out = []; for (let k = 0; k < 3; k++) out.push(eval("() => k")); return out.map(function (fn) { return fn(); }).join(); }
console.log("a closure made by eval, per turn of a loop:", i());
function j() { try { eval("early; let early = 1;"); } catch (err) { return err instanceof ReferenceError; } }
console.log("its own let, before it's set:", j());
function k() { try { return eval("late"); } catch (err) { return err instanceof ReferenceError; } let late = 1; }
console.log("the caller's let, before it's set:", k());
function l() { var x = "outer"; return eval("eval('x')"); }
console.log("eval in eval:", l());
function m() { var x = "local"; var e2 = eval; return e2("typeof x"); }
console.log("not by name: global code:", m());
function n() { var x = 1; function inner() { return eval("x"); } return inner(); }
console.log("from a nested function:", n());
function o() { "use strict"; var x = 1; eval("var y = x + 1; x = y;"); return x + " " + typeof y; }
console.log("strict: its var is its own:", o());
function p() { function fn() { return "old"; } eval("function fn() { return 'new'; }"); return fn(); }
console.log("a function of a name the function has:", p());
class Q { constructor() { this.v = 4; } get twice() { return eval("this.v * 2"); } static make() { return eval("new this()"); } }
console.log("in a class:", new Q().twice, Q.make() instanceof Q);
var top = "global"; console.log("at the top:", eval("top"), eval("var made = 1; made"), typeof made);
function r() { var eval = function (t) { return "mine: " + t; }; return eval("x"); }
console.log("a function of the page's called eval:", r());
function s2() { var z = 2; return [1, 2, 3].map(v => eval("v * z")).join(); }
console.log("in an arrow:", s2());
function* gen() { var w = 1; yield eval("w"); w = 2; yield eval("w"); }
console.log("in a generator:", Array.from(gen()).join());
// among the parameters (which have a scope of their own when one has a default): a var of a
// parameter's name, or of arguments, is an error
function t1(a = eval("var a = 2"), b) { return a; }
try { t1(); console.log("no error"); } catch (err) { console.log("a parameter's name:", err instanceof SyntaxError); }
function t2(a = eval("var arguments = 2")) { return a; }
try { t2(); console.log("no error"); } catch (err) { console.log("arguments:", err instanceof SyntaxError); }
function t3(a = eval("var other = 2; other"), b = a + 1) { return b; }
console.log("another name:", t3());
function t4() { let inner = 1; { try { eval("var inner = 2"); } catch (err) { return err instanceof SyntaxError; } } }
console.log("a var past a let:", t4());

// ---- what eval's code declares is the calling function's from then on
function a() { eval("var fresh = 3"); return fresh + " " + typeof fresh; }
console.log("a new var, seen after:", a(), typeof fresh);
function b() { eval("function made() { return 'made ' + (this === undefined || this === globalThis); }"); return made(); }
console.log("a new function:", b(), typeof made);
function c() { var before = typeof later; eval("var later = 1"); return before + " " + later; }
console.log("not there until it runs:", c());
function d() { eval("var x = 1"); eval("x++; var y = x * 10"); return x + " " + y; }
console.log("two evals:", d());
function e() { eval("var gone = 1"); var was = delete gone; return was + " " + typeof gone; }
console.log("delete takes it away:", e());
function f() { eval("var inner = 'eval'"); return (function () { return inner; })(); }
console.log("seen from a nested function:", f());
function g() { var keep = "own"; eval("var keep; var other = keep + '!'"); return keep + " " + other; }
console.log("a var the function has is that one:", g());
function h() { var toString = 1; eval("var valueOf = 2"); return typeof hasOwnProperty + " " + toString + " " + valueOf; }
console.log("an object's names don't leak in:", h());
var top1 = "g"; function i() { eval("var top1 = 'local'"); return top1; }
console.log("shadows a global:", i(), top1);
function j() { return [1, 2].map(function (v) { eval("var doubled = v * 2"); return doubled; }).join(); }
console.log("each call its own:", j());
function k() { for (var n = 0; n < 2; n++) { eval("var count = (typeof count === 'undefined' ? 0 : count) + 1"); } return count; }
console.log("kept across a loop:", k());
function l() { eval("var x = 1"); return (() => { eval("var x = 2"); return x; })() + " " + x; }
console.log("an arrow's own:", l());
function m() { "use strict"; eval("var s = 1"); return typeof s; }
console.log("strict: nothing added:", m());
function n(p = eval("var q = 5; q"), r = () => q) { return p + " " + r(); }
console.log("from a parameter:", n());
function o() { eval("var x = 1; { function blockfn() { return x; } }"); return typeof blockfn; }
console.log("a function in a block of eval's code:", o());
// an arrow function's parameters: what eval declares there is the arrow's, and an earlier parameter's
// function sees it; a function in a block of eval's code sets the caller's parameter of its name
var outside = "outside";
console.log("an arrow's parameters:", ((a = function () { return outside; }, b = (eval('var outside = "inside";'), 1)) => a())(), outside);
(function (same) { eval("{ function same() {} }"); console.log("a block function over a parameter:", typeof same); })(123);

// ---- eval inside a with: its code's names are looked for on the with's object too
(function () {
  var held = { a1: 1, f1: function () { return this === held; } }, a1 = "outer", late1 = "outer";
  with (held) { console.log("in a with:", eval("a1"), eval("a1 = 2; a1"), eval("f1()"), eval("typeof nothere1"), eval("var late1 = 5; late1")); }
  console.log("after it:", held.a1, a1, late1, held.late1);
  function inFn(obj) { var a1 = "local"; with (obj) { return eval("(function () { return a1 + ':' + b1; })()"); } }
  console.log("a function made by eval:", inFn({ a1: "theirs", b1: "b" }), (function () { try { return inFn({}); } catch (e) { return e.name; } })());
  with ({ x1: 1 }) { with ({ y1: 2 }) { console.log("two withs:", eval("x1 + y1"), eval("(() => x1 * 10 + y1)()")); } }
  function mixed() { var v1 = "var"; with ({ w1: "with" }) { eval("var made1 = v1 + '+' + w1"); } return made1; }
  console.log("a var made there:", mixed());
})();
