// with, more of it: a name is found once (on the with's object or not) before it is read and set;
// delete, var x = v, ++ and the assignments that only sometimes assign go to the object that has the
// name; Symbol.unscopables hides one. The .out is what Node 26 logs for this file, but for lines 3
// and 4: a name deleted from the object while its new value was worked out, which the standard,
// test262 (S11.13.1_A5_T1) and Safari's engine still set on the object, and V8 sets outside it.
var o = { a: 1, b: 2, hidden: 3 };
o[Symbol.unscopables] = { hidden: true };
var hidden = "outer", fresh;
with (o) {
  a = 10; b += 5; a++; --b;
  var b = b * 2;
  console.log(a, b, hidden, typeof nothere, delete a, typeof a);
  fresh = "f";
  var made = 1;
}
console.log(JSON.stringify(o), typeof a, b, fresh, made);
var scope = { x: 1 };
with (scope) { x = (delete scope.x, 2); }
console.log(scope.x, typeof x);
var s2 = { y: 1 };
with (s2) { y += (delete s2.y, 4); }
console.log(s2.y);
var s3 = { z: 5 };
with (s3) { z ||= 9; z &&= 7; var q = (z ??= 1); }
console.log(s3.z, q);
with ({ f: function () { return this.tag; }, tag: "the object" }) { console.log(f()); }
with ([1, 2, 3]) { console.log(length, typeof keys, typeof push); }
var tpl = new Function("obj", "var out = ''; with (obj) { out += name + ' is ' + (typeof age !== 'undefined' ? age : '?'); } return out;");
console.log(tpl({ name: "n", age: 3 }), "|", tpl({ name: "m" }));
(function () { "use strict"; var s4 = { w: 1 }; try { new Function("s4", "with (s4) { (function () { 'use strict'; w = (delete s4.w, 2); })(); }")(s4); console.log("no error"); } catch (e) { console.log(e instanceof ReferenceError); } })();
