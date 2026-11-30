// The parts of the web platform written in JavaScript, for every page: run once, after the window and
// the DOM's other scripts are set up (page/platform.phi holds it, made by tools/web/make_page_js.py).
//
//   URL and URLSearchParams        the URL standard's parser, for the schemes pages use (special ones,
//                                  http, https, ws, wss, ftp and file, and opaque ones like data:);
//                                  host names are lowercased but not made punycode
//   TextEncoder, TextDecoder       UTF-8 (and decoding UTF-16 and Latin-1)
//   DOMException, AbortController and AbortSignal
//   Blob, File, FileReader, FormData, and blob: URLs
//   Headers, Request, Response     fetch takes a Request and gives a Response (the page's natives do
//                                  the fetching: %fetchText)
//   events                         the classes pages construct and test for
//   DOMRect, DOMPoint, DOMMatrix   (a 2D matrix)
//   URL attributes                 a.href, img.src and the rest resolved; <a>'s and <area>'s parts
//   XMLHttpRequest                 made of fetch, which sends the method, headers and body it's given
//   HTMLMediaElement               under <video> and <audio>: playing them is the page's (page/media.phi)
//   MediaSource, SourceBuffer      Media Source Extensions: fragmented MP4 (page/mse.phi)
//   popovers                       showPopover, hidePopover, togglePopover, ToggleEvent (:popover-open)
//   <select> and <option>          options, selectedIndex, value, add, remove; text, selected, index
//   CSS.supports and CSS.escape, PerformanceObserver, requestIdleCallback, reportError,
//   crypto.getRandomValues and randomUUID (from %randomBytes: PHI's crypto.random), visualViewport,
//   and the names of the classes the window's own objects are made from (History, Location ...)
//   Web Animations: element.animate, getAnimations, Animation, KeyframeEffect (time is kept;
//   nothing moves)
// WebSocket (over the host's ws_open, ws_send and ws_close: page/socket.phi), and CloseEvent.
// Streams (ReadableStream, WritableStream, TransformStream, and the text and compression streams).
// Not kept: TouchEvent (a page would take this for a touch screen), workers.
(function (global) {
  "use strict";
  var randomBytes = global["%randomBytes"];
  delete global["%randomBytes"];
  var popoverNative = global["%popover"];
  delete global["%popover"];
  var clipboardWrite = global["%clipboardWrite"];
  delete global["%clipboardWrite"];
  var execCopy = global["%execCopy"];
  delete global["%execCopy"];

  function hidden(o, name, value) {
    Object.defineProperty(o, name, { value: value, writable: true, configurable: true, enumerable: false });
  }
  function define(name, value) {
    if (typeof global[name] === "undefined") hidden(global, name, value);
  }
  function report(error) {
    setTimeout(function () { throw error; }, 0);
  }

  // ---- DOMException ----

  var codes = { IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4, InvalidCharacterError: 5,
    NoModificationAllowedError: 7, NotFoundError: 8, NotSupportedError: 9, InvalidStateError: 11, SyntaxError: 12,
    InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15, TypeMismatchError: 17,
    SecurityError: 18, NetworkError: 19, AbortError: 20, URLMismatchError: 21, QuotaExceededError: 22,
    TimeoutError: 23, InvalidNodeTypeError: 24, DataCloneError: 25 };
  class DOMException extends Error {
    constructor(message, name) {
      super(message === undefined ? "" : String(message));
      var n = name === undefined ? "Error" : String(name);
      Object.defineProperty(this, "name", { value: n, configurable: true, writable: true });
      Object.defineProperty(this, "code", { value: codes[n] || 0, configurable: true });
    }
  }
  for (var cn in codes) {
    var constName = cn.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase().replace(/_ERROR$/, "_ERR");
    DOMException[constName] = codes[cn];
  }
  define("DOMException", DOMException);

  // ---- URLSearchParams ----

  function formEncode(s) {
    return encodeURIComponent(s).replace(/%20/g, "+").replace(/[!'()~]/g, function (c) {
      return "%" + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }
  function formDecode(s) {
    s = s.replace(/\+/g, " ");
    try { return decodeURIComponent(s); } catch (e) {
      return s.replace(/%([0-9A-Fa-f]{2})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); });
    }
  }

  class URLSearchParams {
    constructor(init) {
      hidden(this, "_list", []);
      hidden(this, "_url", null);
      if (init === undefined || init === null) return;
      if (typeof init === "object" || typeof init === "function") {
        if (typeof init[Symbol.iterator] === "function") {
          for (var pair of init) {
            var p = Array.from(pair);
            if (p.length !== 2) throw new TypeError("Each pair for URLSearchParams must have two items");
            this._list.push([String(p[0]), String(p[1])]);
          }
        } else {
          for (var key of Object.keys(init)) this._list.push([key, String(init[key])]);
        }
        return;
      }
      this._parse(String(init));
    }
    _parse(s) {
      this._list.length = 0;
      if (s.charAt(0) === "?") s = s.slice(1);
      var parts = s.split("&");
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] === "") continue;
        var eq = parts[i].indexOf("=");
        var name = eq < 0 ? parts[i] : parts[i].slice(0, eq);
        var value = eq < 0 ? "" : parts[i].slice(eq + 1);
        this._list.push([formDecode(name), formDecode(value)]);
      }
    }
    _changed() {
      if (this._url !== null) {
        var q = this.toString();
        this._url._r.query = q === "" ? null : q;
      }
    }
    get size() { return this._list.length; }
    append(name, value) { this._list.push([String(name), String(value)]); this._changed(); }
    delete(name, value) {
      name = String(name);
      var v = value === undefined ? undefined : String(value);
      this._list = this._list.filter(function (p) { return !(p[0] === name && (v === undefined || p[1] === v)); });
      this._changed();
    }
    get(name) {
      name = String(name);
      for (var i = 0; i < this._list.length; i++) if (this._list[i][0] === name) return this._list[i][1];
      return null;
    }
    getAll(name) {
      name = String(name);
      return this._list.filter(function (p) { return p[0] === name; }).map(function (p) { return p[1]; });
    }
    has(name, value) {
      name = String(name);
      var v = value === undefined ? undefined : String(value);
      return this._list.some(function (p) { return p[0] === name && (v === undefined || p[1] === v); });
    }
    set(name, value) {
      name = String(name); value = String(value);
      var found = false, out = [];
      for (var i = 0; i < this._list.length; i++) {
        var p = this._list[i];
        if (p[0] !== name) out.push(p);
        else if (!found) { out.push([name, value]); found = true; }
      }
      if (!found) out.push([name, value]);
      this._list = out;
      this._changed();
    }
    sort() {
      var indexed = this._list.map(function (p, i) { return [p, i]; });
      indexed.sort(function (a, b) {
        if (a[0][0] < b[0][0]) return -1;
        if (a[0][0] > b[0][0]) return 1;
        return a[1] - b[1];
      });
      this._list = indexed.map(function (x) { return x[0]; });
      this._changed();
    }
    forEach(fn, thisArg) {
      for (var i = 0; i < this._list.length; i++) fn.call(thisArg, this._list[i][1], this._list[i][0], this);
    }
    *entries() { for (var i = 0; i < this._list.length; i++) yield [this._list[i][0], this._list[i][1]]; }
    *keys() { for (var i = 0; i < this._list.length; i++) yield this._list[i][0]; }
    *values() { for (var i = 0; i < this._list.length; i++) yield this._list[i][1]; }
    [Symbol.iterator]() { return this.entries(); }
    toString() {
      return this._list.map(function (p) { return formEncode(p[0]) + "=" + formEncode(p[1]); }).join("&");
    }
  }
  Object.defineProperty(URLSearchParams.prototype, Symbol.toStringTag, { value: "URLSearchParams", configurable: true });
  define("URLSearchParams", URLSearchParams);

  // ---- URL ----

  var specialPorts = { "ftp": 21, "file": null, "http": 80, "https": 443, "ws": 80, "wss": 443 };
  function isSpecial(scheme) { return Object.prototype.hasOwnProperty.call(specialPorts, scheme); }

  // percent-encodes what's in the set, controls (and with a set, the space), and everything past ASCII
  // (as UTF-8); an empty set is the C0 control set, for opaque paths
  function encodeSet(s, set) {
    var out = "", lowest = set === "" ? 0x20 : 0x21;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), code = s.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < s.length) {
        out += encodeURIComponent(s.slice(i, i + 2));
        i++;
      } else if (code < lowest || code > 0x7E || set.indexOf(c) >= 0) {
        if (code >= 0xD800 && code <= 0xDFFF) out += "%EF%BF%BD";
        else out += encodeURIComponent(c).replace(/[!'()*~]/g, function (x) { return "%" + x.charCodeAt(0).toString(16).toUpperCase(); });
      } else out += c;
    }
    return out;
  }
  var PATH_SET = " \"#<>?`{}";
  var QUERY_SET = " \"#<>";
  var SPECIAL_QUERY_SET = " \"#<>'";
  var FRAGMENT_SET = " \"<>`";
  var USERINFO_SET = " \"#<>?`{}/:;=@[\\]^|";

  function parseHost(input, special) {
    if (input.charAt(0) === "[") {
      if (input.charAt(input.length - 1) !== "]") return null;
      return input.toLowerCase();
    }
    if (!special) return encodeSet(input, " #/<>?@[\\]^|");
    var host;
    try { host = decodeURIComponent(input); } catch (e) { return null; }
    host = host.toLowerCase();
    if (host === "" || /[\u0000\t\n\r #%\/:<>?@[\\\]^|]/.test(host)) return null;
    // a host of numbers is an IPv4 address, written out in full
    var parts = host.split(".");
    if (parts[parts.length - 1] === "") parts.pop();
    var last = parts[parts.length - 1];
    if (parts.length <= 4 && last !== undefined && /^(0x[0-9a-f]*|[0-9]+)$/.test(last)) {
      var nums = [];
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i], n;
        if (/^0x[0-9a-f]*$/.test(p)) n = p.length === 2 ? 0 : parseInt(p.slice(2), 16);
        else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
        else if (/^[0-9]+$/.test(p)) n = parseInt(p, 10);
        else return null;
        nums.push(n);
      }
      var value = 0;
      for (var j = 0; j < nums.length - 1; j++) {
        if (nums[j] > 255) return null;
        value += nums[j] * Math.pow(256, 3 - j);
      }
      if (nums[nums.length - 1] >= Math.pow(256, 5 - nums.length)) return null;
      value += nums[nums.length - 1];
      return [Math.floor(value / 16777216) % 256, Math.floor(value / 65536) % 256, Math.floor(value / 256) % 256, value % 256].join(".");
    }
    return host;
  }

  function normalizePath(segments, special) {
    var out = [];
    for (var i = 0; i < segments.length; i++) {
      var s = segments[i], lower = s.toLowerCase();
      var dot = s === "." || lower === "%2e";
      var dots = s === ".." || lower === ".%2e" || lower === "%2e." || lower === "%2e%2e";
      var last = i === segments.length - 1;
      if (dots) {
        if (out.length) out.pop();
        if (last) out.push("");
      } else if (dot) {
        if (last) out.push("");
      } else out.push(encodeSet(s, PATH_SET));
    }
    return out;
  }

  function splitTail(rest, r, special) {
    var hash = rest.indexOf("#");
    if (hash >= 0) {
      r.fragment = encodeSet(rest.slice(hash + 1), FRAGMENT_SET);
      rest = rest.slice(0, hash);
    }
    var q = rest.indexOf("?");
    if (q >= 0) {
      r.query = encodeSet(rest.slice(q + 1), special ? SPECIAL_QUERY_SET : QUERY_SET);
      rest = rest.slice(0, q);
    }
    return rest;
  }

  function setPath(r, path) {
    var special = isSpecial(r.scheme);
    if (special) path = path.replace(/\\/g, "/");
    if (path === "" && !special) { r.path = []; return; }
    if (path.charAt(0) === "/") path = path.slice(1);
    r.path = normalizePath(path.split("/"), special);
  }

  function authority(rest, r) {
    var special = isSpecial(r.scheme);
    var end = rest.length;
    for (var i = 0; i < rest.length; i++) {
      var c = rest.charAt(i);
      if (c === "/" || c === "?" || c === "#" || (special && c === "\\")) { end = i; break; }
    }
    var auth = rest.slice(0, end);
    var at = auth.lastIndexOf("@");
    if (at >= 0) {
      var info = auth.slice(0, at);
      var colon = info.indexOf(":");
      r.username = encodeSet(colon < 0 ? info : info.slice(0, colon), USERINFO_SET);
      r.password = colon < 0 ? "" : encodeSet(info.slice(colon + 1), USERINFO_SET);
      auth = auth.slice(at + 1);
    }
    var portAt = -1;
    if (auth.charAt(0) === "[") {
      var close = auth.indexOf("]");
      if (close >= 0 && auth.charAt(close + 1) === ":") portAt = close + 1;
    } else portAt = auth.lastIndexOf(":");
    var hostText = portAt >= 0 ? auth.slice(0, portAt) : auth;
    if (portAt >= 0) {
      var portText = auth.slice(portAt + 1);
      if (portText !== "") {
        if (!/^[0-9]+$/.test(portText)) return null;
        var port = parseInt(portText, 10);
        if (port > 65535) return null;
        r.port = port === specialPorts[r.scheme] ? null : port;
      }
    }
    if (hostText === "") {
      if (special && r.scheme !== "file") return null;
      r.host = "";
    } else {
      var host = parseHost(hostText, special);
      if (host === null) return null;
      r.host = host;
    }
    return rest.slice(end);
  }

  function parseURL(input, base) {
    input = String(input).replace(/^[\u0000- ]+|[\u0000- ]+$/g, "").replace(/[\t\n\r]/g, "");
    var r = { scheme: "", username: "", password: "", host: null, port: null, path: [], opaque: null, query: null, fragment: null };
    var m = /^([A-Za-z][A-Za-z0-9+.\-]*):/.exec(input);
    if (m) {
      r.scheme = m[1].toLowerCase();
      var rest = input.slice(m[0].length);
      var special = isSpecial(r.scheme);
      if (special) {
        if (base && base.scheme === r.scheme && !/^[\/\\]/.test(rest)) return relative(rest, base);
        if (r.scheme === "file") {
          rest = rest.replace(/^[\/\\]{0,2}/, "");
          rest = authority(rest, r);
          if (rest === null) return null;
        } else {
          rest = authority(rest.replace(/^[\/\\]*/, ""), r);
          if (rest === null) return null;
        }
        rest = splitTail(rest, r, true);
        setPath(r, rest);
        if (r.path.length === 0) r.path = [""];
        return r;
      }
      if (rest.slice(0, 2) === "//") {
        rest = authority(rest.slice(2), r);
        if (rest === null) return null;
        rest = splitTail(rest, r, false);
        if (rest !== "") setPath(r, rest);
        return r;
      }
      if (rest.charAt(0) === "/") {
        rest = splitTail(rest, r, false);
        setPath(r, rest);
        return r;
      }
      rest = splitTail(rest, r, false);
      r.opaque = encodeSet(rest, "");
      return r;
    }
    if (!base) return null;
    return relative(input, base);
  }

  function copyRecord(b) {
    return { scheme: b.scheme, username: b.username, password: b.password, host: b.host, port: b.port,
      path: b.path.slice(), opaque: b.opaque, query: b.query, fragment: b.fragment };
  }

  function relative(input, base) {
    var special = isSpecial(base.scheme);
    var r = copyRecord(base);
    r.fragment = null;
    if (base.opaque !== null) {
      if (input.charAt(0) !== "#") return null;
      r.fragment = encodeSet(input.slice(1), FRAGMENT_SET);
      return r;
    }
    var slash = special ? /^[\/\\]/ : /^\//;
    if (input.length >= 2 && slash.test(input.charAt(0)) && slash.test(input.charAt(1))) {
      r.username = ""; r.password = ""; r.host = null; r.port = null; r.query = null;
      var rest = authority(input.slice(2), r);
      if (rest === null) return null;
      rest = splitTail(rest, r, special);
      setPath(r, rest);
      if (special && r.path.length === 0) r.path = [""];
      return r;
    }
    if (slash.test(input.charAt(0))) {
      r.query = null;
      var rest2 = splitTail(input, r, special);
      setPath(r, rest2);
      return r;
    }
    if (input.charAt(0) === "?") {
      r.query = null;
      splitTail(input, r, special);
      return r;
    }
    if (input.charAt(0) === "#") {
      r.fragment = encodeSet(input.slice(1), FRAGMENT_SET);
      return r;
    }
    r.query = null;
    var rest3 = splitTail(input, r, special);
    if (special) rest3 = rest3.replace(/\\/g, "/");
    var dir = base.path.slice(0, -1);
    r.path = normalizePath(dir.concat(rest3.split("/")), special);
    if (special && r.path.length === 0) r.path = [""];
    return r;
  }

  function serializeHost(r) {
    var s = r.host === null ? "" : r.host;
    if (r.port !== null) s += ":" + r.port;
    return s;
  }
  function serializePath(r) {
    if (r.opaque !== null) return r.opaque;
    if (r.path.length === 0) return "";
    return "/" + r.path.join("/");
  }
  function serialize(r, noFragment) {
    var s = r.scheme + ":";
    if (r.host !== null) {
      s += "//";
      if (r.username !== "" || r.password !== "") {
        s += r.username;
        if (r.password !== "") s += ":" + r.password;
        s += "@";
      }
      s += serializeHost(r);
    } else if (r.opaque === null && r.path.length > 1 && r.path[0] === "") s += "/.";
    s += serializePath(r);
    if (r.query !== null) s += "?" + r.query;
    if (!noFragment && r.fragment !== null) s += "#" + r.fragment;
    return s;
  }

  function baseRecord(base) {
    if (base === undefined) return null;
    var b = base instanceof URL ? base._r : parseURL(String(base), null);
    if (b === null) throw new TypeError("Invalid base URL: " + base);
    return b;
  }

  class URL {
    constructor(url, base) {
      var r = parseURL(String(url), baseRecord(base));
      if (r === null) throw new TypeError("Invalid URL: " + url);
      hidden(this, "_r", r);
      hidden(this, "_params", null);
    }
    static canParse(url, base) {
      try { return parseURL(String(url), baseRecord(base)) !== null; } catch (e) { return false; }
    }
    static parse(url, base) {
      try { return new URL(url, base); } catch (e) { return null; }
    }
    get href() { return serialize(this._r); }
    set href(v) {
      var r = parseURL(String(v), null);
      if (r === null) throw new TypeError("Invalid URL: " + v);
      this._r = r;
      if (this._params) this._params._parse(r.query || "");
    }
    get origin() {
      var r = this._r;
      if (r.scheme === "blob") {
        var inner = parseURL(serializePath(r), null);
        return inner && (inner.scheme === "http" || inner.scheme === "https") ? new URL(serializePath(r)).origin : "null";
      }
      if (r.scheme === "http" || r.scheme === "https" || r.scheme === "ws" || r.scheme === "wss" || r.scheme === "ftp") {
        return r.scheme + "://" + serializeHost(r);
      }
      return "null";
    }
    get protocol() { return this._r.scheme + ":"; }
    set protocol(v) {
      var s = String(v).replace(/:.*$/, "").toLowerCase();
      if (!/^[a-z][a-z0-9+.\-]*$/.test(s)) return;
      if (isSpecial(s) !== isSpecial(this._r.scheme)) return;
      this._r.scheme = s;
      if (this._r.port === specialPorts[s]) this._r.port = null;
    }
    get username() { return this._r.username; }
    set username(v) { if (this._r.host) this._r.username = encodeSet(String(v), USERINFO_SET); }
    get password() { return this._r.password; }
    set password(v) { if (this._r.host) this._r.password = encodeSet(String(v), USERINFO_SET); }
    get host() { return this._r.host === null ? "" : serializeHost(this._r); }
    set host(v) {
      if (this._r.opaque !== null) return;
      var t = { scheme: this._r.scheme, username: "", password: "", host: null, port: this._r.port };
      if (authority(String(v), t) !== null && t.host !== null) { this._r.host = t.host; this._r.port = t.port; }
    }
    get hostname() { return this._r.host === null ? "" : this._r.host; }
    set hostname(v) {
      if (this._r.opaque !== null) return;
      var h = parseHost(String(v), isSpecial(this._r.scheme));
      if (h !== null) this._r.host = h;
    }
    get port() { return this._r.port === null ? "" : String(this._r.port); }
    set port(v) {
      if (this._r.host === null || this._r.scheme === "file") return;
      var s = String(v);
      if (s === "") { this._r.port = null; return; }
      var m = /^[0-9]+/.exec(s);
      if (!m) return;
      var p = parseInt(m[0], 10);
      if (p > 65535) return;
      this._r.port = p === specialPorts[this._r.scheme] ? null : p;
    }
    get pathname() { return serializePath(this._r); }
    set pathname(v) {
      if (this._r.opaque !== null) return;
      setPath(this._r, String(v));
      if (isSpecial(this._r.scheme) && this._r.path.length === 0) this._r.path = [""];
    }
    get search() { return this._r.query === null || this._r.query === "" ? "" : "?" + this._r.query; }
    set search(v) {
      var s = String(v);
      if (s.charAt(0) === "?") s = s.slice(1);
      this._r.query = s === "" ? null : encodeSet(s, isSpecial(this._r.scheme) ? SPECIAL_QUERY_SET : QUERY_SET);
      if (this._params) this._params._parse(s);
    }
    get searchParams() {
      if (this._params === null) {
        this._params = new URLSearchParams(this._r.query || "");
        this._params._url = this;
      }
      return this._params;
    }
    get hash() { return this._r.fragment === null || this._r.fragment === "" ? "" : "#" + this._r.fragment; }
    set hash(v) {
      var s = String(v);
      if (s.charAt(0) === "#") s = s.slice(1);
      this._r.fragment = s === "" ? null : encodeSet(s, FRAGMENT_SET);
    }
    toString() { return this.href; }
    toJSON() { return this.href; }
  }
  Object.defineProperty(URL.prototype, Symbol.toStringTag, { value: "URL", configurable: true });

  var blobs = new Map();
  var blobCount = 0;
  URL.createObjectURL = function (blob) {
    var id = "blob:" + (global.location ? global.location.origin : "null") + "/" + (++blobCount).toString(16) + "-" + Date.now().toString(16);
    blobs.set(id, blob);
    return id;
  };
  URL.revokeObjectURL = function (id) { blobs.delete(String(id)); };
  define("URL", URL);
  define("webkitURL", URL);

  // ---- TextEncoder, TextDecoder ----

  // (UTF-8 both ways is PHI's: %utf8Encode and %utf8Decode in page/platform.phi. A string of
  // megabytes made into a Blob, as YouTube does, took longer than a script may run one byte at a
  // time here.)
  var utf8Encode = global["%utf8Encode"], utf8Decode = global["%utf8Decode"];
  delete global["%utf8Encode"]; delete global["%utf8Decode"];
  // where an unfinished sequence at the end of bytes (from at least from) starts, for a decoder
  // that's streaming to keep for next time: n if there's none, or what's there can't go on
  function utf8Tail(bytes, from, n) {
    for (var back = 1; back <= 3 && back <= n - from; back++) {
      var b = bytes[n - back];
      if ((b & 0xC0) === 0x80) continue;
      var need = b >= 0xC2 && b <= 0xDF ? 1 : b >= 0xE0 && b <= 0xEF ? 2 : b >= 0xF0 && b <= 0xF4 ? 3 : 0;
      if (need < back) return n;
      if (back > 1) {
        var x = bytes[n - back + 1];
        var lower = b === 0xE0 ? 0xA0 : b === 0xF0 ? 0x90 : 0x80, upper = b === 0xED ? 0x9F : b === 0xF4 ? 0x8F : 0xBF;
        if (x < lower || x > upper) return n;
      }
      return n - back;
    }
    return n;
  }
  class TextEncoder {
    get encoding() { return "utf-8"; }
    encode(s) {
      return new Uint8Array(utf8Encode(s === undefined ? "" : String(s)));
    }
    encodeInto(s, dest) {
      var bytes = this.encode(s);
      var n = Math.min(bytes.length, dest.length);
      // (whole characters only)
      while (n > 0 && n < bytes.length && (bytes[n] & 0xC0) === 0x80) n--;
      dest.set(bytes.subarray(0, n));
      var read = new TextDecoder().decode(bytes.subarray(0, n)).length;
      return { read: read, written: n };
    }
  }
  define("TextEncoder", TextEncoder);

  var labels = { "utf-8": "utf-8", "utf8": "utf-8", "unicode-1-1-utf-8": "utf-8", "utf-16le": "utf-16le", "utf-16": "utf-16le",
    "utf-16be": "utf-16be", "latin1": "windows-1252", "iso-8859-1": "windows-1252", "windows-1252": "windows-1252",
    "ascii": "windows-1252", "us-ascii": "windows-1252" };
  class TextDecoder {
    constructor(label, options) {
      var l = label === undefined ? "utf-8" : String(label).trim().toLowerCase();
      if (!labels[l]) throw new RangeError("The encoding '" + label + "' isn't known");
      hidden(this, "_enc", labels[l]);
      hidden(this, "_fatal", !!(options && options.fatal));
      hidden(this, "_bom", !!(options && options.ignoreBOM));
      hidden(this, "_pending", []);
    }
    get encoding() { return this._enc; }
    get fatal() { return this._fatal; }
    get ignoreBOM() { return this._bom; }
    decode(input, options) {
      var bytes;
      if (input === undefined) bytes = new Uint8Array(0);
      else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
      else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      else throw new TypeError("decode needs an ArrayBuffer or a view of one");
      var stream = !!(options && options.stream);
      if (this._pending.length) {
        var joined = new Uint8Array(this._pending.length + bytes.length);
        joined.set(this._pending);
        joined.set(bytes, this._pending.length);
        bytes = joined;
        this._pending = [];
      }
      var out = "", i = 0, n = bytes.length;
      if (this._enc === "windows-1252") {
        for (; i < n; i++) out += String.fromCharCode(bytes[i]);
        return out;
      }
      if (this._enc !== "utf-8") {
        var be = this._enc === "utf-16be";
        if (!this._bom && n >= 2 && ((!be && bytes[0] === 0xFF && bytes[1] === 0xFE) || (be && bytes[0] === 0xFE && bytes[1] === 0xFF))) i = 2;
        var units = [];
        for (; i + 1 < n; i += 2) units.push(be ? (bytes[i] << 8) | bytes[i + 1] : bytes[i] | (bytes[i + 1] << 8));
        if (i < n && stream) this._pending = [bytes[i]];
        for (var u = 0; u < units.length; u += 4096) out += String.fromCharCode.apply(null, units.slice(u, u + 4096));
        return out;
      }
      if (!this._bom && n >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) i = 3;
      var to = n;
      if (stream) {
        to = utf8Tail(bytes, i, n);
        if (to < n) this._pending = Array.prototype.slice.call(bytes, to);
      }
      var text = utf8Decode(bytes.buffer, bytes.byteOffset + i, bytes.byteOffset + to, this._fatal);
      if (text === null) throw new TypeError("The data isn't valid UTF-8");
      return text;
    }
  }
  define("TextDecoder", TextDecoder);

  // ---- AbortController, AbortSignal ----

  class AbortSignal extends EventTarget {
    constructor() {
      super();
      hidden(this, "_aborted", false);
      hidden(this, "_reason", undefined);
      this.onabort = null;
    }
    get aborted() { return this._aborted; }
    get reason() { return this._reason; }
    throwIfAborted() { if (this._aborted) throw this._reason; }
    _abort(reason) {
      if (this._aborted) return;
      this._aborted = true;
      this._reason = reason === undefined ? new DOMException("signal is aborted without reason", "AbortError") : reason;
      this.dispatchEvent(new Event("abort"));
    }
    static abort(reason) {
      var s = new AbortSignal();
      s._abort(reason);
      return s;
    }
    static timeout(ms) {
      var s = new AbortSignal();
      setTimeout(function () { s._abort(new DOMException("signal timed out", "TimeoutError")); }, ms);
      return s;
    }
    static any(signals) {
      var s = new AbortSignal();
      for (var x of signals) {
        if (x.aborted) { s._abort(x.reason); return s; }
      }
      for (var y of signals) {
        y.addEventListener("abort", function () { s._abort(this.reason); });
      }
      return s;
    }
  }
  define("AbortSignal", AbortSignal);
  class AbortController {
    constructor() { hidden(this, "_signal", new AbortSignal()); }
    get signal() { return this._signal; }
    abort(reason) { this._signal._abort(reason); }
  }
  define("AbortController", AbortController);

  // ---- Blob, File, FileReader, FormData ----

  function bytesOf(part) {
    if (part instanceof Blob) return part._bytes;
    if (part instanceof ArrayBuffer) return new Uint8Array(part.slice(0));
    if (ArrayBuffer.isView(part)) return new Uint8Array(part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength));
    return new TextEncoder().encode(String(part));
  }
  // ---- streams: ReadableStream, WritableStream, TransformStream, their readers, writers and
  // controllers, the queuing strategies, TextEncoderStream, TextDecoderStream, CompressionStream and
  // DecompressionStream (over %compress and %decompress). Not kept: byte streams' BYOB readers (a
  // "bytes" stream is read as a default one).
  var compressNative = global["%compress"], decompressNative = global["%decompress"];
  delete global["%compress"]; delete global["%decompress"];
  function settledPromise() {
    var p = {};
    p.promise = new Promise(function (res, rej) { p.resolve = res; p.reject = rej; });
    p.promise.catch(function () { });
    return p;
  }
  function sizeOf(strategy) {
    var f = strategy && strategy.size;
    return typeof f === "function" ? function (c) { return f.call(undefined, c); } : function () { return 1; };
  }
  function highWater(strategy, dflt) {
    if (!strategy || strategy.highWaterMark === undefined) return dflt;
    var h = Number(strategy.highWaterMark);
    if (h !== h || h < 0) throw new RangeError("highWaterMark must be a number that isn't negative");
    return h;
  }
  class CountQueuingStrategy {
    constructor(init) { hidden(this, "_hwm", Number(init.highWaterMark)); }
    get highWaterMark() { return this._hwm; }
    get size() { return function size() { return 1; }; }
  }
  class ByteLengthQueuingStrategy {
    constructor(init) { hidden(this, "_hwm", Number(init.highWaterMark)); }
    get highWaterMark() { return this._hwm; }
    get size() { return function size(chunk) { return chunk.byteLength; }; }
  }
  define("CountQueuingStrategy", CountQueuingStrategy);
  define("ByteLengthQueuingStrategy", ByteLengthQueuingStrategy);

  class ReadableStreamDefaultController {
    constructor(stream) { hidden(this, "_s", stream); }
    get desiredSize() {
      var s = this._s;
      if (s._state === "errored") return null;
      if (s._state === "closed") return 0;
      return s._hwm - s._queueSize;
    }
    enqueue(chunk) {
      var s = this._s;
      if (s._closeRequested || s._state !== "readable") throw new TypeError("The stream is closed or closing");
      if (s._reads.length > 0) {
        s._reads.shift().resolve({ value: chunk, done: false });
      } else {
        var size;
        try { size = s._size(chunk); } catch (e) { this.error(e); throw e; }
        s._queue.push({ value: chunk, size: size });
        s._queueSize += size;
      }
      s._pullIfNeeded();
    }
    close() {
      var s = this._s;
      if (s._closeRequested || s._state !== "readable") throw new TypeError("The stream is closed or closing");
      s._closeRequested = true;
      if (s._queue.length === 0) s._finish();
    }
    error(e) { this._s._error(e); }
  }
  define("ReadableStreamDefaultController", ReadableStreamDefaultController);

  class ReadableStream {
    constructor(source, strategy) {
      source = source || {};
      hidden(this, "_state", "readable");
      hidden(this, "_queue", []);
      hidden(this, "_queueSize", 0);
      hidden(this, "_reads", []);
      hidden(this, "_reader", null);
      hidden(this, "_closeRequested", false);
      hidden(this, "_started", false);
      hidden(this, "_pulling", false);
      hidden(this, "_pullAgain", false);
      hidden(this, "_disturbed", false);
      hidden(this, "_storedError", undefined);
      hidden(this, "_source", source);
      hidden(this, "_size", sizeOf(strategy));
      hidden(this, "_hwm", highWater(strategy, source.type === "bytes" ? 0 : 1));
      hidden(this, "_closedWait", settledPromise());
      var controller = new ReadableStreamDefaultController(this);
      hidden(this, "_controller", controller);
      var self = this;
      var started = typeof source.start === "function" ? source.start.call(source, controller) : undefined;
      Promise.resolve(started).then(function () { self._started = true; self._pullIfNeeded(); }, function (e) { self._error(e); });
    }
    _pullIfNeeded() {
      if (!this._started || this._state !== "readable" || this._closeRequested) return;
      if (this._reads.length === 0 && this._hwm - this._queueSize <= 0) return;
      if (typeof this._source.pull !== "function") return;
      if (this._pulling) { this._pullAgain = true; return; }
      this._pulling = true;
      var self = this;
      var r;
      try { r = this._source.pull.call(this._source, this._controller); } catch (e) { this._error(e); return; }
      Promise.resolve(r).then(function () {
        self._pulling = false;
        if (self._pullAgain) { self._pullAgain = false; self._pullIfNeeded(); }
      }, function (e) { self._error(e); });
    }
    _finish() {
      if (this._state !== "readable") return;
      this._state = "closed";
      while (this._reads.length) this._reads.shift().resolve({ value: undefined, done: true });
      this._closedWait.resolve(undefined);
    }
    _error(e) {
      if (this._state !== "readable") return;
      this._state = "errored";
      this._storedError = e;
      this._queue = [];
      this._queueSize = 0;
      while (this._reads.length) this._reads.shift().reject(e);
      this._closedWait.reject(e);
    }
    _read() {
      this._disturbed = true;
      if (this._queue.length > 0) {
        var item = this._queue.shift();
        this._queueSize -= item.size;
        if (this._queueSize < 0) this._queueSize = 0;
        if (this._closeRequested && this._queue.length === 0) this._finish();
        else this._pullIfNeeded();
        return Promise.resolve({ value: item.value, done: false });
      }
      if (this._state === "closed") return Promise.resolve({ value: undefined, done: true });
      if (this._state === "errored") return Promise.reject(this._storedError);
      var wait = settledPromise();
      this._reads.push(wait);
      this._pullIfNeeded();
      return wait.promise;
    }
    _cancel(reason) {
      this._disturbed = true;
      if (this._state === "closed") return Promise.resolve();
      if (this._state === "errored") return Promise.reject(this._storedError);
      this._queue = [];
      this._queueSize = 0;
      this._finish();
      var src = this._source;
      try { return Promise.resolve(typeof src.cancel === "function" ? src.cancel.call(src, reason) : undefined).then(function () { }); }
      catch (e) { return Promise.reject(e); }
    }
    get locked() { return this._reader !== null; }
    getReader(options) {
      if (options && options.mode !== undefined && String(options.mode) !== "byob") throw new TypeError("A reader's mode is \"byob\" or nothing");
      if (options && options.mode === "byob") throw new TypeError("BYOB readers aren't kept in this browser");
      return new ReadableStreamDefaultReader(this);
    }
    cancel(reason) {
      if (this._reader) return Promise.reject(new TypeError("The stream is locked to a reader"));
      return this._cancel(reason);
    }
    tee() {
      var reader = this.getReader(), c1, c2, cancelled = 0, reading = false;
      function pull() {
        if (reading) return Promise.resolve();
        reading = true;
        return reader.read().then(function (r) {
          reading = false;
          if (r.done) { try { c1.close(); } catch (e) { } try { c2.close(); } catch (e) { } return; }
          try { c1.enqueue(r.value); } catch (e) { }
          try { c2.enqueue(r.value); } catch (e) { }
        }, function (e) { reading = false; c1.error(e); c2.error(e); });
      }
      function cancel() { cancelled++; if (cancelled === 2) return reader.cancel(); }
      var a = new ReadableStream({ start: function (c) { c1 = c; }, pull: pull, cancel: cancel });
      var b = new ReadableStream({ start: function (c) { c2 = c; }, pull: pull, cancel: cancel });
      return [a, b];
    }
    pipeTo(dest, options) {
      options = options || {};
      if (!(dest instanceof WritableStream)) return Promise.reject(new TypeError("pipeTo needs a WritableStream"));
      if (this.locked) return Promise.reject(new TypeError("The stream is locked to a reader"));
      if (dest.locked) return Promise.reject(new TypeError("The writable stream is locked to a writer"));
      var reader = this.getReader(), writer = dest.getWriter();
      var signal = options.signal;
      return new Promise(function (resolve, reject) {
        var done = false;
        function release() { try { reader.releaseLock(); } catch (e) { } try { writer.releaseLock(); } catch (e) { } }
        function fail(e, fromSource) {
          if (done) return;
          done = true;
          if (fromSource) { if (!options.preventAbort) writer.abort(e); }
          else if (!options.preventCancel) reader.cancel(e);
          release();
          reject(e);
        }
        if (signal) {
          if (signal.aborted) { fail(signal.reason, true); if (!options.preventCancel) reader.cancel(signal.reason); return; }
          signal.addEventListener("abort", function () { if (!options.preventCancel) reader.cancel(signal.reason); fail(signal.reason, true); });
        }
        function step() {
          if (done) return;
          reader.read().then(function (r) {
            if (done) return;
            if (r.done) {
              var closing = options.preventClose ? Promise.resolve() : writer.close();
              closing.then(function () { if (!done) { done = true; release(); resolve(); } }, function (e) { fail(e, false); });
              return;
            }
            writer.ready.then(function () { return writer.write(r.value); }).then(step, function (e) { fail(e, false); });
          }, function (e) { fail(e, true); });
        }
        step();
      });
    }
    pipeThrough(pair, options) {
      if (!pair || !(pair.writable instanceof WritableStream) || !(pair.readable instanceof ReadableStream)) throw new TypeError("pipeThrough needs { writable, readable }");
      this.pipeTo(pair.writable, options).catch(function () { });
      return pair.readable;
    }
    values(options) {
      var reader = this.getReader();
      var keep = options && options.preventCancel;
      var it = {
        next: function () { return reader.read().then(function (r) { if (r.done) reader.releaseLock(); return r; }); },
        return: function (v) { var c = keep ? Promise.resolve() : reader.cancel(v); reader.releaseLock(); return c.then(function () { return { value: v, done: true }; }); }
      };
      it[Symbol.asyncIterator] = function () { return it; };
      return it;
    }
    [Symbol.asyncIterator](options) { return this.values(options); }
    static from(iterable) {
      if (iterable instanceof ReadableStream) return iterable;
      var it = iterable[Symbol.asyncIterator] ? iterable[Symbol.asyncIterator]() : iterable[Symbol.iterator]();
      return new ReadableStream({
        pull: function (c) {
          return Promise.resolve(it.next()).then(function (r) {
            if (r.done) c.close();
            else return Promise.resolve(r.value).then(function (v) { c.enqueue(v); });
          });
        },
        cancel: function (reason) { if (typeof it.return === "function") return it.return(reason); }
      }, { highWaterMark: 0 });
    }
  }
  Object.defineProperty(ReadableStream.prototype, Symbol.toStringTag, { value: "ReadableStream", configurable: true });
  define("ReadableStream", ReadableStream);

  class ReadableStreamDefaultReader {
    constructor(stream) {
      if (!(stream instanceof ReadableStream)) throw new TypeError("A reader needs a ReadableStream");
      if (stream._reader) throw new TypeError("The stream is locked to a reader");
      stream._reader = this;
      hidden(this, "_s", stream);
    }
    get closed() { return this._s ? this._s._closedWait.promise : Promise.reject(new TypeError("The reader is released")); }
    read() {
      if (!this._s) return Promise.reject(new TypeError("The reader is released"));
      return this._s._read();
    }
    cancel(reason) {
      if (!this._s) return Promise.reject(new TypeError("The reader is released"));
      return this._s._cancel(reason);
    }
    releaseLock() {
      var s = this._s;
      if (!s) return;
      var e = new TypeError("The reader was released");
      while (s._reads.length) s._reads.shift().reject(e);
      s._reader = null;
      this._s = null;
    }
  }
  define("ReadableStreamDefaultReader", ReadableStreamDefaultReader);

  class WritableStreamDefaultController {
    constructor(stream) { hidden(this, "_s", stream); hidden(this, "_abort", new AbortController()); }
    get signal() { return this._abort.signal; }
    error(e) { this._s._error(e); }
  }
  define("WritableStreamDefaultController", WritableStreamDefaultController);

  class WritableStream {
    constructor(sink, strategy) {
      sink = sink || {};
      hidden(this, "_sink", sink);
      hidden(this, "_state", "writable");
      hidden(this, "_writer", null);
      hidden(this, "_storedError", undefined);
      hidden(this, "_hwm", highWater(strategy, 1));
      hidden(this, "_size", sizeOf(strategy));
      hidden(this, "_pendingSize", 0);
      hidden(this, "_closedWait", settledPromise());
      var controller = new WritableStreamDefaultController(this);
      hidden(this, "_controller", controller);
      var self = this;
      var started = typeof sink.start === "function" ? sink.start.call(sink, controller) : undefined;
      // (each write and the close go one after another, after start)
      hidden(this, "_chain", Promise.resolve(started).catch(function (e) { self._error(e); }));
    }
    _error(e) {
      if (this._state === "errored" || this._state === "closed") return;
      this._state = "errored";
      this._storedError = e;
      this._closedWait.reject(e);
      this._controller._abort.abort(e);
    }
    _write(chunk) {
      var self = this, sink = this._sink;
      if (this._state !== "writable") return Promise.reject(this._state === "errored" ? this._storedError : new TypeError("The stream is closed or closing"));
      var size = 1;
      try { size = this._size(chunk); } catch (e) { this._error(e); return Promise.reject(e); }
      this._pendingSize += size;
      var p = this._chain.then(function () {
        if (self._state === "errored") throw self._storedError;
        return typeof sink.write === "function" ? sink.write.call(sink, chunk, self._controller) : undefined;
      }).then(function () { self._pendingSize -= size; }, function (e) { self._pendingSize -= size; self._error(e); throw e; });
      this._chain = p.catch(function () { });
      return p;
    }
    _close() {
      var self = this, sink = this._sink;
      if (this._state !== "writable") return Promise.reject(new TypeError("The stream is closed or closing"));
      this._state = "closing";
      var p = this._chain.then(function () {
        if (self._state === "errored") throw self._storedError;
        return typeof sink.close === "function" ? sink.close.call(sink) : undefined;
      }).then(function () { self._state = "closed"; self._closedWait.resolve(undefined); }, function (e) { self._state = "writable"; self._error(e); throw e; });
      this._chain = p.catch(function () { });
      return p;
    }
    _abortWith(reason) {
      if (this._state === "closed" || this._state === "errored") return Promise.resolve();
      var sink = this._sink;
      this._error(reason);
      try { return Promise.resolve(typeof sink.abort === "function" ? sink.abort.call(sink, reason) : undefined).then(function () { }); }
      catch (e) { return Promise.reject(e); }
    }
    get locked() { return this._writer !== null; }
    getWriter() { return new WritableStreamDefaultWriter(this); }
    abort(reason) {
      if (this._writer) return Promise.reject(new TypeError("The stream is locked to a writer"));
      return this._abortWith(reason);
    }
    close() {
      if (this._writer) return Promise.reject(new TypeError("The stream is locked to a writer"));
      return this._close();
    }
  }
  Object.defineProperty(WritableStream.prototype, Symbol.toStringTag, { value: "WritableStream", configurable: true });
  define("WritableStream", WritableStream);

  class WritableStreamDefaultWriter {
    constructor(stream) {
      if (!(stream instanceof WritableStream)) throw new TypeError("A writer needs a WritableStream");
      if (stream._writer) throw new TypeError("The stream is locked to a writer");
      stream._writer = this;
      hidden(this, "_s", stream);
    }
    get closed() { return this._s ? this._s._closedWait.promise : Promise.reject(new TypeError("The writer is released")); }
    get ready() { return this._s && this._s._state === "errored" ? Promise.reject(this._s._storedError) : Promise.resolve(undefined); }
    get desiredSize() {
      var s = this._s;
      if (!s) throw new TypeError("The writer is released");
      if (s._state === "errored") return null;
      if (s._state === "closed") return 0;
      return s._hwm - s._pendingSize;
    }
    write(chunk) { return this._s ? this._s._write(chunk) : Promise.reject(new TypeError("The writer is released")); }
    close() { return this._s ? this._s._close() : Promise.reject(new TypeError("The writer is released")); }
    abort(reason) { return this._s ? this._s._abortWith(reason) : Promise.reject(new TypeError("The writer is released")); }
    releaseLock() { if (this._s) { this._s._writer = null; this._s = null; } }
  }
  define("WritableStreamDefaultWriter", WritableStreamDefaultWriter);

  class TransformStreamDefaultController {
    constructor(t) { hidden(this, "_t", t); }
    get desiredSize() { return this._t._rc.desiredSize; }
    enqueue(chunk) { this._t._rc.enqueue(chunk); }
    error(e) { this._t._rc.error(e); this._t._writable._error(e); }
    terminate() { try { this._t._rc.close(); } catch (e) { } this._t._writable._error(new TypeError("The transform stream was terminated")); }
  }
  define("TransformStreamDefaultController", TransformStreamDefaultController);

  class TransformStream {
    constructor(transformer, writableStrategy, readableStrategy) {
      transformer = transformer || {};
      var self = this;
      var tc = new TransformStreamDefaultController(this);
      hidden(this, "_rc", null);
      hidden(this, "_readable", new ReadableStream({
        start: function (c) { self._rc = c; },
        cancel: function (reason) {
          if (typeof transformer.cancel === "function") return transformer.cancel.call(transformer, reason);
          self._writable._error(reason);
        }
      }, readableStrategy || { highWaterMark: 0 }));
      hidden(this, "_writable", new WritableStream({
        // (what the transformer throws, at once or later, errors the readable side too)
        write: function (chunk) {
          return new Promise(function (r) {
            if (typeof transformer.transform === "function") r(transformer.transform.call(transformer, chunk, tc));
            else { tc.enqueue(chunk); r(); }
          }).catch(function (e) { self._rc.error(e); throw e; });
        },
        close: function () {
          return new Promise(function (r) { r(typeof transformer.flush === "function" ? transformer.flush.call(transformer, tc) : undefined); }).then(function () {
            try { self._rc.close(); } catch (e) { }
          }, function (e) { self._rc.error(e); throw e; });
        },
        abort: function (reason) { self._rc.error(reason); }
      }, writableStrategy));
      if (typeof transformer.start === "function") transformer.start.call(transformer, tc);
    }
    get readable() { return this._readable; }
    get writable() { return this._writable; }
  }
  Object.defineProperty(TransformStream.prototype, Symbol.toStringTag, { value: "TransformStream", configurable: true });
  define("TransformStream", TransformStream);

  // the bytes of a chunk written to a byte stream: a view or an ArrayBuffer
  function chunkBytes(chunk) {
    if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
    if (ArrayBuffer.isView(chunk)) return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    throw new TypeError("The chunk isn't an ArrayBuffer or a view of one");
  }
  function joinBytes(parts, total) {
    var all = new Uint8Array(total), at = 0;
    for (var i = 0; i < parts.length; i++) { all.set(parts[i], at); at += parts[i].length; }
    return all;
  }
  // a stream's chunks, read to its end: the bytes
  function readAllBytes(stream) {
    var reader = stream.getReader(), parts = [], total = 0;
    return new Promise(function (resolve, reject) {
      function step() {
        reader.read().then(function (r) {
          if (r.done) { reader.releaseLock(); resolve(joinBytes(parts, total)); return; }
          var b = typeof r.value === "string" ? new TextEncoder().encode(r.value) : chunkBytes(r.value);
          parts.push(b.slice());
          total += b.length;
          step();
        }, reject);
      }
      step();
    });
  }

  class TextEncoderStream extends TransformStream {
    constructor() {
      var enc = new TextEncoder();
      super({ transform: function (chunk, c) { var s = String(chunk); if (s.length) c.enqueue(enc.encode(s)); } });
    }
    get encoding() { return "utf-8"; }
  }
  define("TextEncoderStream", TextEncoderStream);
  class TextDecoderStream extends TransformStream {
    constructor(label, options) {
      var dec = new TextDecoder(label, options);
      super({
        transform: function (chunk, c) { var s = dec.decode(chunkBytes(chunk), { stream: true }); if (s) c.enqueue(s); },
        flush: function (c) { var s = dec.decode(); if (s) c.enqueue(s); }
      });
      hidden(this, "_dec", dec);
    }
    get encoding() { return this._dec.encoding; }
    get fatal() { return this._dec.fatal; }
    get ignoreBOM() { return this._dec.ignoreBOM; }
  }
  define("TextDecoderStream", TextDecoderStream);

  // gzip, deflate (zlib's) and deflate-raw: what's written is packed (or unpacked) when the stream
  // is closed, and comes out as one chunk
  function packing(format, unpack) {
    format = String(format);
    if (format !== "gzip" && format !== "deflate" && format !== "deflate-raw") throw new TypeError("Unsupported compression format: '" + format + "'");
    var parts = [], total = 0;
    return {
      transform: function (chunk) { var b = chunkBytes(chunk); parts.push(b.slice()); total += b.length; },
      flush: function (c) {
        var all = joinBytes(parts, total);
        var out = (unpack ? decompressNative : compressNative)(format, all.buffer, all.length);
        if (out === null || out === undefined) throw new TypeError(unpack ? "The compressed data is invalid" : "Compression failed");
        if (out.byteLength > 0) c.enqueue(new Uint8Array(out));
      }
    };
  }
  if (typeof compressNative === "function") {
    class CompressionStream extends TransformStream { constructor(format) { super(packing(format, false)); } }
    class DecompressionStream extends TransformStream { constructor(format) { super(packing(format, true)); } }
    define("CompressionStream", CompressionStream);
    define("DecompressionStream", DecompressionStream);
  }

  class Blob {
    constructor(parts, options) {
      var chunks = [], total = 0;
      if (parts !== undefined) {
        for (var p of parts) { var b = bytesOf(p); chunks.push(b); total += b.length; }
      }
      var all = new Uint8Array(total), at = 0;
      for (var i = 0; i < chunks.length; i++) { all.set(chunks[i], at); at += chunks[i].length; }
      hidden(this, "_bytes", all);
      hidden(this, "_type", options && options.type !== undefined ? String(options.type).toLowerCase() : "");
    }
    get size() { return this._bytes.length; }
    get type() { return this._type; }
    slice(start, end, type) {
      var n = this._bytes.length;
      var s = start === undefined ? 0 : start < 0 ? Math.max(n + start, 0) : Math.min(start, n);
      var e = end === undefined ? n : end < 0 ? Math.max(n + end, 0) : Math.min(end, n);
      return new Blob([this._bytes.subarray(s, Math.max(s, e))], { type: type === undefined ? "" : type });
    }
    text() { return Promise.resolve(new TextDecoder().decode(this._bytes)); }
    arrayBuffer() { return Promise.resolve(this._bytes.slice().buffer); }
    bytes() { return Promise.resolve(this._bytes.slice()); }
    stream() {
      var bytes = this._bytes.slice();
      return new ReadableStream({ start: function (c) { if (bytes.length) c.enqueue(bytes); c.close(); } });
    }
  }
  Object.defineProperty(Blob.prototype, Symbol.toStringTag, { value: "Blob", configurable: true });
  define("Blob", Blob);
  class File extends Blob {
    constructor(parts, name, options) {
      super(parts, options);
      hidden(this, "_name", String(name));
      hidden(this, "_modified", options && options.lastModified !== undefined ? Number(options.lastModified) : Date.now());
    }
    get name() { return this._name; }
    get lastModified() { return this._modified; }
  }
  Object.defineProperty(File.prototype, Symbol.toStringTag, { value: "File", configurable: true });
  define("File", File);

  class FileReader extends EventTarget {
    constructor() {
      super();
      this.result = null;
      this.error = null;
      this.readyState = 0;
      this.onload = null; this.onloadend = null; this.onerror = null; this.onloadstart = null; this.onprogress = null; this.onabort = null;
    }
    _read(blob, how) {
      var self = this;
      this.readyState = 1;
      setTimeout(function () {
        var b = blob._bytes;
        if (how === "text") self.result = new TextDecoder().decode(b);
        else if (how === "buffer") self.result = b.slice().buffer;
        else if (how === "binary") { var s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); self.result = s; }
        else {
          var bin = "";
          for (var j = 0; j < b.length; j++) bin += String.fromCharCode(b[j]);
          self.result = "data:" + (blob.type || "application/octet-stream") + ";base64," + btoa(bin);
        }
        self.readyState = 2;
        self.dispatchEvent(new Event("load"));
        self.dispatchEvent(new Event("loadend"));
      }, 0);
    }
    readAsText(blob) { this._read(blob, "text"); }
    readAsArrayBuffer(blob) { this._read(blob, "buffer"); }
    readAsBinaryString(blob) { this._read(blob, "binary"); }
    readAsDataURL(blob) { this._read(blob, "url"); }
    abort() { }
  }
  FileReader.EMPTY = 0; FileReader.LOADING = 1; FileReader.DONE = 2;
  define("FileReader", FileReader);

  // whether f is in a disabled fieldset, and not in its first legend (which isn't disabled)
  var fieldsetOff = function (f) {
    for (var p = f.parentElement; p; p = p.parentElement) {
      if (p.localName !== "fieldset" || !p.hasAttribute("disabled")) continue;
      var first = null;
      for (var c = p.firstElementChild; c; c = c.nextElementSibling) if (c.localName === "legend") { first = c; break; }
      if (!first || !first.contains(f)) return true;
    }
    return false;
  };
  class FormData {
    constructor(form, submitter) {
      hidden(this, "_list", []);
      if (form && form.nodeType === 1 && form.querySelectorAll) {
        // (the HTML standard's entry list, as Chrome makes it: the form's own fields in tree
        // order, those elsewhere that name it with form="", not those inside it that name another;
        // none without a name, or disabled (or in a disabled fieldset, but for its first legend);
        // each chosen option of a select multiple; a file input's file, an empty one when none is
        // chosen; the submit button the form's sent with, where it is)
        var doc = form.ownerDocument || global.document;
        var fields = doc.querySelectorAll("input[name], select[name], textarea[name], button[name]");
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i];
          var name = f.getAttribute("name");
          if (!name) continue;
          if ("form" in f ? f.form !== form : !form.contains(f)) continue;
          if (f.disabled || fieldsetOff(f)) continue;
          var type = (f.getAttribute("type") || "").toLowerCase();
          if (f.localName === "button" || type === "submit" || type === "image") {
            if (f !== submitter) continue;
            if (type === "image") {
              this._list.push([name + ".x", "0"]);
              this._list.push([name + ".y", "0"]);
            }
            else this._list.push([name, String(f.value === undefined ? "" : f.value)]);
            continue;
          }
          if ((type === "checkbox" || type === "radio") && !f.checked) continue;
          if (type === "button" || type === "reset") continue;
          if (type === "file") {
            var files = f.files && f.files.length ? f.files : null;
            if (files) for (var k = 0; k < files.length; k++) this._list.push([name, files[k]]);
            else this._list.push([name, new File([], "", { type: "application/octet-stream" })]);
            continue;
          }
          if (f.localName === "select" && f.multiple) {
            var opts = f.options || f.querySelectorAll("option");
            for (var j = 0; j < opts.length; j++) {
              var o = opts[j];
              if (o.selected && !o.disabled) this._list.push([name, String(o.value)]);
            }
            continue;
          }
          this._list.push([name, String(f.value === undefined ? "" : f.value)]);
        }
      }
    }
    _value(v, filename) {
      if (v instanceof Blob) {
        if (!(v instanceof File) || filename !== undefined) return new File([v], filename === undefined ? "blob" : String(filename), { type: v.type });
        return v;
      }
      return String(v);
    }
    append(name, value, filename) { this._list.push([String(name), this._value(value, filename)]); }
    delete(name) { name = String(name); this._list = this._list.filter(function (p) { return p[0] !== name; }); }
    get(name) {
      name = String(name);
      for (var i = 0; i < this._list.length; i++) if (this._list[i][0] === name) return this._list[i][1];
      return null;
    }
    getAll(name) { name = String(name); return this._list.filter(function (p) { return p[0] === name; }).map(function (p) { return p[1]; }); }
    has(name) { name = String(name); return this._list.some(function (p) { return p[0] === name; }); }
    set(name, value, filename) {
      name = String(name);
      var v = this._value(value, filename), found = false, out = [];
      for (var i = 0; i < this._list.length; i++) {
        if (this._list[i][0] !== name) out.push(this._list[i]);
        else if (!found) { out.push([name, v]); found = true; }
      }
      if (!found) out.push([name, v]);
      this._list = out;
    }
    forEach(fn, thisArg) { for (var i = 0; i < this._list.length; i++) fn.call(thisArg, this._list[i][1], this._list[i][0], this); }
    *entries() { for (var i = 0; i < this._list.length; i++) yield [this._list[i][0], this._list[i][1]]; }
    *keys() { for (var i = 0; i < this._list.length; i++) yield this._list[i][0]; }
    *values() { for (var i = 0; i < this._list.length; i++) yield this._list[i][1]; }
    [Symbol.iterator]() { return this.entries(); }
  }
  define("FormData", FormData);

  // ---- Headers, Request, Response, and fetch through them ----

  class Headers {
    constructor(init) {
      hidden(this, "_list", []);
      if (init === undefined || init === null) return;
      if (init instanceof Headers) { this._list = init._list.map(function (p) { return p.slice(); }); return; }
      if (typeof init[Symbol.iterator] === "function") {
        for (var pair of init) { var p = Array.from(pair); this.append(p[0], p[1]); }
      } else {
        for (var key of Object.keys(init)) this.append(key, init[key]);
      }
    }
    append(name, value) { this._list.push([String(name).toLowerCase(), String(value).trim()]); }
    delete(name) { name = String(name).toLowerCase(); this._list = this._list.filter(function (p) { return p[0] !== name; }); }
    get(name) {
      name = String(name).toLowerCase();
      var found = this._list.filter(function (p) { return p[0] === name; }).map(function (p) { return p[1]; });
      return found.length ? found.join(", ") : null;
    }
    getSetCookie() { return this._list.filter(function (p) { return p[0] === "set-cookie"; }).map(function (p) { return p[1]; }); }
    has(name) { name = String(name).toLowerCase(); return this._list.some(function (p) { return p[0] === name; }); }
    set(name, value) { this.delete(name); this.append(name, value); }
    _sorted() {
      var names = [];
      this._list.forEach(function (p) { if (names.indexOf(p[0]) < 0) names.push(p[0]); });
      names.sort();
      var self = this;
      return names.map(function (n) { return [n, self.get(n)]; });
    }
    forEach(fn, thisArg) { var s = this._sorted(); for (var i = 0; i < s.length; i++) fn.call(thisArg, s[i][1], s[i][0], this); }
    *entries() { yield* this._sorted(); }
    *keys() { for (var p of this._sorted()) yield p[0]; }
    *values() { for (var p of this._sorted()) yield p[1]; }
    [Symbol.iterator]() { return this.entries(); }
  }
  Object.defineProperty(Headers.prototype, Symbol.toStringTag, { value: "Headers", configurable: true });
  define("Headers", Headers);

  // a body, as text or as bytes (a Uint8Array), with the Content-Type it brings (fetch's "extract a
  // body"); text goes as UTF-8
  function extract(body) {
    if (typeof body === "string") return { text: body, type: "text/plain;charset=UTF-8" };
    if (body instanceof URLSearchParams) return { text: body.toString(), type: "application/x-www-form-urlencoded;charset=UTF-8" };
    if (body instanceof FormData) {
      var boundary = "----formdata-phi-" + Math.random().toString(16).slice(2);
      var quoted = function (v) { return String(v).replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/"/g, "%22"); };
      var parts = [], text = "", binary = false;
      body._list.forEach(function (p) {
        text += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + quoted(p[0]) + "\"";
        if (p[1] instanceof Blob) {
          text += "; filename=\"" + quoted(p[1].name) + "\"\r\nContent-Type: " + (p[1].type || "application/octet-stream") + "\r\n\r\n";
          parts.push(text, p[1]._bytes);
          text = "\r\n";
          binary = true;
        } else {
          text += "\r\n\r\n" + p[1] + "\r\n";
        }
      });
      text += "--" + boundary + "--\r\n";
      var type = "multipart/form-data; boundary=" + boundary;
      if (!binary) return { text: text, type: type };
      parts.push(text);
      return { text: new Blob(parts)._bytes, type: type };
    }
    if (body instanceof Blob) return { text: body._bytes.slice(), type: body.type || null };
    if (body instanceof ReadableStream) {
      if (body.locked || body._disturbed) throw new TypeError("The stream is locked or has been read");
      return { text: { _stream: body }, type: null };
    }
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return { text: bytesOf(body), type: null };
    return { text: String(body), type: "text/plain;charset=UTF-8" };
  }
  function asText(body) { return typeof body === "string" ? body : new TextDecoder().decode(body); }
  function asBuffer(body) { return typeof body === "string" ? new TextEncoder().encode(body).buffer : body.slice().buffer; }
  // a body that's a stream ({ _stream }): read to its end first
  function bodyThen(body, f) {
    if (body && typeof body === "object" && body._stream) return readAllBytes(body._stream).then(f);
    return Promise.resolve(f(body));
  }
  // the body (text or bytes), and its Content-Type on the headers unless they say one
  function takeBody(body, headers) {
    if (body === undefined || body === null) return "";
    var e = extract(body);
    if (e.type && !headers.has("content-type")) headers.set("content-type", e.type);
    return e.text;
  }
  // what the browser says itself, or mustn't be told by a page (fetch's forbidden request headers)
  var forbidden = /^(accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|connection|content-length|cookie|cookie2|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|user-agent|via|proxy-.*|sec-.*)$/;
  function headerLines(headers) {
    var text = "";
    headers._list.forEach(function (p) {
      if (forbidden.test(p[0]) || /[\r\n]/.test(p[1])) return;
      text += p[0].replace(/(^|-)[a-z]/g, function (c) { return c.toUpperCase(); }) + ": " + p[1] + "\r\n";
    });
    return text;
  }
  // an answer's status line and header lines into its Headers (not its cookies, which are the
  // browser's): its status text
  function takeHead(text, headers) {
    var lines = String(text).split(/\r?\n/);
    var statusText = "";
    var start = 0;
    var m = /^HTTP\/[\d.]+\s+\d+\s*(.*)$/.exec(lines[0]);
    if (m) { statusText = m[1]; start = 1; }
    for (var i = start; i < lines.length; i++) {
      var colon = lines[i].indexOf(":");
      if (colon <= 0) continue;
      var name = lines[i].slice(0, colon).trim();
      if (/^set-cookie2?$/i.test(name)) continue;
      headers.append(name, lines[i].slice(colon + 1));
    }
    return statusText;
  }

  // the body's methods, shared by Request and Response: the body is text, or the native answer's
  var Body = {
    text: function () {
      if (this._used) return Promise.reject(new TypeError("The body has already been read"));
      this._used = true;
      if (this._native) return this._native.text();
      return bodyThen(this._text, asText);
    },
    json: function () { return this.text().then(JSON.parse); },
    arrayBuffer: function () {
      if (this._used) return Promise.reject(new TypeError("The body has already been read"));
      this._used = true;
      if (this._native) return this._native.arrayBuffer();
      return bodyThen(this._text, asBuffer);
    },
    bytes: function () { return this.arrayBuffer().then(function (b) { return new Uint8Array(b); }); },
    blob: function () {
      var type = this.headers.get("content-type") || "";
      return this.arrayBuffer().then(function (b) { return new Blob([b], { type: type }); });
    },
    formData: function () {
      return this.text().then(function (t) {
        var f = new FormData();
        new URLSearchParams(t).forEach(function (v, k) { f.append(k, v); });
        return f;
      });
    }
  };

  class Request {
    constructor(input, init) {
      init = init || {};
      // (one made from another is made from what that one holds, not what its getters say now: a
      // page may give a Request a url getter of its own, and fetch still asks for the one it was made with)
      var from = input instanceof Request ? input : null;
      var base = global.document ? documentBase(global.document) : global.location ? global.location.href : undefined;
      hidden(this, "_url", from ? from._url : new URL(String(input), base).href);
      var method = init.method !== undefined ? String(init.method) : from ? from._method : "GET";
      if (/^(delete|get|head|options|post|put)$/i.test(method)) method = method.toUpperCase();
      if (/^(connect|trace|track)$/i.test(method)) throw new TypeError("'" + method + "' HTTP method is unsupported.");
      hidden(this, "_method", method);
      hidden(this, "_headers", new Headers(init.headers || (from ? from._headers : undefined)));
      if ((this._method === "GET" || this._method === "HEAD") && init.body !== undefined && init.body !== null) {
        throw new TypeError("Request with GET/HEAD method cannot have body.");
      }
      hidden(this, "_text", init.body !== undefined ? takeBody(init.body, this._headers) : from ? from._text : "");
      hidden(this, "_signal", init.signal || (from ? from._signal : new AbortSignal()));
      hidden(this, "_used", false);
      hidden(this, "_native", null);
      hidden(this, "_credentials", init.credentials || (from ? from._credentials : "same-origin"));
      hidden(this, "_mode", init.mode || (from ? from._mode : "cors"));
      var policy = init.referrerPolicy !== undefined ? String(init.referrerPolicy) : from ? from._referrerPolicy : "";
      if (!/^(|no-referrer|no-referrer-when-downgrade|same-origin|origin|strict-origin|origin-when-cross-origin|strict-origin-when-cross-origin|unsafe-url)$/.test(policy)) throw new TypeError("Failed to construct 'Request': The provided value '" + policy + "' is not a valid enum value of type ReferrerPolicy.");
      hidden(this, "_referrerPolicy", policy);
    }
    get url() { return this._url; }
    get method() { return this._method; }
    get headers() { return this._headers; }
    get signal() { return this._signal; }
    get credentials() { return this._credentials; }
    get mode() { return this._mode; }
    get cache() { return "default"; }
    get redirect() { return "follow"; }
    get referrer() { return "about:client"; }
    get referrerPolicy() { return this._referrerPolicy; }
    get bodyUsed() { return this._used; }
    clone() { return new Request(this); }
  }
  Object.assign(Request.prototype, Body);
  Object.defineProperty(Request.prototype, Symbol.toStringTag, { value: "Request", configurable: true });
  define("Request", Request);

  class Response {
    constructor(body, init) {
      init = init || {};
      var status = init.status === undefined ? 200 : init.status | 0;
      if (status < 200 || status > 599) throw new RangeError("A Response's status must be from 200 to 599");
      hidden(this, "_status", status);
      hidden(this, "_statusText", init.statusText === undefined ? "" : String(init.statusText));
      hidden(this, "_headers", new Headers(init.headers));
      hidden(this, "_text", takeBody(body, this._headers));
      hidden(this, "_noBody", body === undefined || body === null);
      hidden(this, "_stream", null);
      hidden(this, "_url", "");
      hidden(this, "_type", "default");
      hidden(this, "_used", false);
      hidden(this, "_native", null);
      hidden(this, "_redirected", false);
    }
    get status() { return this._status; }
    get statusText() { return this._statusText; }
    get ok() { return this._status >= 200 && this._status < 300; }
    get headers() { return this._headers; }
    get url() { return this._url; }
    get type() { return this._type; }
    get redirected() { return this._redirected; }
    get bodyUsed() { return this._used || (this._stream !== null && this._stream._disturbed); }
    // its body as a stream: one chunk, once the answer's all come (none for a Response made without one)
    get body() {
      if (this._noBody && !this._native) return null;
      if (this._text && typeof this._text === "object" && this._text._stream) return this._text._stream;
      if (!this._stream) {
        var self = this;
        this._stream = new ReadableStream({
          pull: function (c) {
            return Body.arrayBuffer.call(self).then(function (b) { if (b.byteLength) c.enqueue(new Uint8Array(b)); c.close(); });
          }
        }, { highWaterMark: 0 });
      }
      return this._stream;
    }
    clone() {
      if (this._used) throw new TypeError("The body has already been read");
      var r = new Response(null, { status: this._status === 0 ? 200 : this._status, statusText: this._statusText, headers: this._headers });
      r._status = this._status;
      r._text = this._text;
      r._native = this._native;
      r._url = this._url;
      r._type = this._type;
      if (this._native) {
        // each reads the same answer: the native one can be read once, so both keep its bytes
        var shared = this._native.arrayBuffer();
        var me = this;
        me._native = {
          text: function () { return shared.then(function (b) { return new TextDecoder().decode(b); }); },
          arrayBuffer: function () { return shared.then(function (b) { return b.slice(0); }); }
        };
        r._native = me._native;
      }
      return r;
    }
    static error() { var r = new Response(null); r._status = 0; r._type = "error"; return r; }
    static redirect(url, status) {
      var r = new Response(null, { status: status === undefined ? 302 : status });
      r._headers.set("location", new URL(url, global.location ? global.location.href : undefined).href);
      return r;
    }
    static json(data, init) {
      var r = new Response(JSON.stringify(data), init);
      if (!r._headers.has("content-type")) r._headers.set("content-type", "application/json");
      return r;
    }
  }
  Object.assign(Response.prototype, Body);
  Object.defineProperty(Response.prototype, Symbol.toStringTag, { value: "Response", configurable: true });
  define("Response", Response);

  var nativeFetch = global.fetch;
  if (typeof nativeFetch === "function") {
    hidden(global, "fetch", function fetch(input, init) {
      var req;
      try { req = new Request(input, init); } catch (e) { return Promise.reject(e); }
      if (req._signal.aborted) return Promise.reject(req._signal.reason);
      if (req._url.slice(0, 5) === "blob:") {
        var blob = blobs.get(req._url);
        if (!blob) return Promise.reject(new TypeError("Failed to fetch"));
        var r = new Response(blob, { headers: { "content-type": blob.type } });
        r._native = { text: function () { return blob.text(); }, arrayBuffer: function () { return blob.arrayBuffer(); } };
        return Promise.resolve(r);
      }
      var bodied = req._method !== "GET" && req._method !== "HEAD";
      if (bodied && req._text && typeof req._text === "object" && req._text._stream) {
        // (a body that's a stream is read to its end, then sent)
        return readAllBytes(req._text._stream).then(function (bytes) { req._text = bytes; return global.fetch(req); });
      }
      var options = { method: req._method, referrerPolicy: req._referrerPolicy, headers: headerLines(req._headers), body: bodied ? (typeof req._text === "string" ? req._text : asBuffer(req._text)) : undefined };
      return new Promise(function (resolve, reject) {
        var settled = false;
        req._signal.addEventListener("abort", function () {
          if (!settled) { settled = true; reject(req._signal.reason); }
        });
        nativeFetch(req._url, options).then(function (n) {
          if (settled) return;
          settled = true;
          var r = new Response(null, { status: n.status >= 200 && n.status <= 599 ? n.status : 200 });
          r._statusText = takeHead(n.headers || "", r._headers);
          r._status = n.status;
          r._url = n.url;
          r._type = "basic";
          r._native = n;
          resolve(r);
        }, function (e) {
          if (!settled) { settled = true; reject(e); }
        });
      });
    });
  }

  // ---- events ----

  function eventClass(name, parentClass, fields) {
    if (typeof global[name] !== "undefined" || typeof parentClass !== "function") return;
    var C = class extends parentClass {
      constructor(type, init) {
        super(type, init);
        init = init || {};
        for (var key in fields) {
          Object.defineProperty(this, key, { value: init[key] === undefined ? fields[key] : init[key], enumerable: true, configurable: true });
        }
      }
    };
    Object.defineProperty(C, "name", { value: name });
    Object.defineProperty(C.prototype, Symbol.toStringTag, { value: name, configurable: true });
    hidden(global, name, C);
  }
  var mouse = global.MouseEvent || global.Event;
  eventClass("WheelEvent", mouse, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 });
  eventClass("PointerEvent", mouse, { pointerId: 0, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, pointerType: "mouse", isPrimary: false });
  eventClass("DragEvent", mouse, { dataTransfer: null });
  eventClass("ErrorEvent", global.Event, { message: "", filename: "", lineno: 0, colno: 0, error: undefined });
  eventClass("PromiseRejectionEvent", global.Event, { promise: undefined, reason: undefined });
  eventClass("HashChangeEvent", global.Event, { oldURL: "", newURL: "" });
  eventClass("PopStateEvent", global.Event, { state: null });
  eventClass("PageTransitionEvent", global.Event, { persisted: false });
  eventClass("ProgressEvent", global.Event, { lengthComputable: false, loaded: 0, total: 0 });
  eventClass("AnimationEvent", global.Event, { animationName: "", elapsedTime: 0, pseudoElement: "" });
  eventClass("TransitionEvent", global.Event, { propertyName: "", elapsedTime: 0, pseudoElement: "" });
  eventClass("SubmitEvent", global.Event, { submitter: null });
  eventClass("CloseEvent", global.Event, { code: 0, reason: "", wasClean: false });

  // ---- WebSocket: the host's connections (%wsOpen, %wsSend, %wsClose); what happens on them comes
  // back through %wsEvent(id, kind, data, code): 1 open (data the protocol), 2 text, 3 binary (an
  // ArrayBuffer), 4 error, 5 closed (code, data the reason)
  (function () {
    var wsOpen = global["%wsOpen"], wsSend = global["%wsSend"], wsClose = global["%wsClose"];
    delete global["%wsOpen"]; delete global["%wsSend"]; delete global["%wsClose"];
    if (!wsOpen) return;
    var sockets = {};
    // (EventTarget calls onopen and the rest itself)
    var fire = function (sock, ev) { sock.dispatchEvent(ev); };
    var failLater = function (sock) {
      setTimeout(function () {
        sock._state = 3;
        fire(sock, new global.Event("error"));
        fire(sock, new global.CloseEvent("close", { code: 1006, reason: "", wasClean: false }));
      }, 0);
    };
    class WebSocket extends global.EventTarget {
      constructor(url, protocols) {
        super();
        if (arguments.length < 1) throw new TypeError("Failed to construct 'WebSocket': 1 argument required");
        var u = new global.URL(String(url), (global.document && global.document.baseURI) || global.location.href);
        if (u.protocol === "http:") u.protocol = "ws:";
        else if (u.protocol === "https:") u.protocol = "wss:";
        if (u.protocol !== "ws:" && u.protocol !== "wss:") throw new global.DOMException("The URL's scheme must be either 'ws' or 'wss'.", "SyntaxError");
        if (u.hash) throw new global.DOMException("The URL contains a fragment identifier.", "SyntaxError");
        var list = protocols === undefined ? [] : (Array.isArray(protocols) ? protocols.map(String) : [String(protocols)]);
        hidden(this, "_url", u.href);
        hidden(this, "_state", 0);
        hidden(this, "_protocol", "");
        hidden(this, "_binaryType", "blob");
        this.onopen = null; this.onmessage = null; this.onerror = null; this.onclose = null;
        var id = wsOpen(u.href, list.join(", "));
        hidden(this, "_id", id);
        if (id) sockets[id] = this;
        else failLater(this);
      }
      get url() { return this._url; }
      get readyState() { return this._state; }
      get protocol() { return this._protocol; }
      get extensions() { return ""; }
      get bufferedAmount() { return 0; }
      get binaryType() { return this._binaryType; }
      set binaryType(v) { v = String(v); if (v === "blob" || v === "arraybuffer") this._binaryType = v; }
      send(data) {
        if (this._state === 0) throw new global.DOMException("Still in CONNECTING state.", "InvalidStateError");
        if (this._state !== 1) return;
        var id = this._id;
        if (typeof data === "string") { wsSend(id, data, false, 0); return; }
        if (data instanceof ArrayBuffer) { wsSend(id, data, true, data.byteLength); return; }
        if (ArrayBuffer.isView(data)) {
          var copy = new Uint8Array(data.byteLength);
          copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
          wsSend(id, copy.buffer, true, copy.byteLength);
          return;
        }
        if (global.Blob && data instanceof global.Blob) {
          data.arrayBuffer().then(function (b) { wsSend(id, b, true, b.byteLength); });
          return;
        }
        wsSend(id, String(data), false, 0);
      }
      close(code, reason) {
        if (code !== undefined) {
          code = Number(code);
          if (code !== 1000 && (code < 3000 || code > 4999)) throw new global.DOMException("The code must be either 1000, or between 3000 and 4999.", "InvalidAccessError");
        }
        if (this._state === 2 || this._state === 3) return;
        if (this._state === 0) { this._state = 3; delete sockets[this._id]; wsClose(this._id, 0, ""); failLater(this); return; }
        this._state = 2;
        wsClose(this._id, code === undefined ? 1000 : code, reason === undefined ? "" : String(reason));
      }
    }
    ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k, i) {
      Object.defineProperty(WebSocket, k, { value: i, enumerable: true });
      Object.defineProperty(WebSocket.prototype, k, { value: i, enumerable: true });
    });
    define("WebSocket", WebSocket);
    hidden(global, "%wsEvent", function (id, kind, data, code) {
      var sock = sockets[id];
      if (!sock) return;
      if (kind === 1) { sock._state = 1; sock._protocol = data || ""; fire(sock, new global.Event("open")); }
      else if (kind === 2 || kind === 3) {
        if (sock._state !== 1) return;
        var value = data;
        if (kind === 3 && sock._binaryType === "blob" && global.Blob) value = new global.Blob([data]);
        fire(sock, new global.MessageEvent("message", { data: value, origin: new global.URL(sock._url).origin }));
      }
      else if (kind === 4) fire(sock, new global.Event("error"));
      else if (kind === 5) {
        sock._state = 3;
        delete sockets[id];
        fire(sock, new global.CloseEvent("close", { code: code, reason: data || "", wasClean: code !== 1006 }));
      }
    });
  })();
  // ---- Worker ----
  // A dedicated worker is a page of its own (page/worker.phi): its own runtime, run by the page
  // that made it between that page's turns. %workerStart (below, run in the new page) makes its
  // global a DedicatedWorkerGlobalScope. Messages between the two are bytes: pack makes one
  // ArrayBuffer of a value's structured clone (JSON with tags for what JSON can't say, then the
  // bytes of its ArrayBuffers), unpack makes the value again on the other side, as Chrome's
  // structured clone does: Date, RegExp, Map, Set, ArrayBuffers and views (two views of one buffer
  // stay so), errors, wrappers, Blob, File, ImageData, cycles; a function, symbol or node can't be.
  // A transferred ArrayBuffer is detached once it's sent.
  (function () {
    var workerNew = global["%workerNew"], workerPost = global["%workerPost"], workerEnd = global["%workerEnd"];
    var toOwner = global["%toOwner"], closeSelf = global["%closeSelf"], importNow = global["%importNow"], runScript = global["%runScript"];
    ["%workerNew", "%workerPost", "%workerEnd", "%toOwner", "%closeSelf", "%importNow", "%runScript"].forEach(function (k) { delete global[k]; });
    if (!workerNew) return;
    var cannot = function (where, what) {
      return new global.DOMException("Failed to execute 'postMessage' on '" + where + "': " + what + " could not be cloned.", "DataCloneError");
    };
    var ERRORS = ["Error", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError"];
    var pack = function (value, transfer, where) {
      var seen = new Map(), bufs = [], count = 0;
      var buffer = function (b) {
        if (seen.has(b)) return ["r", seen.get(b)];
        if (b.detached) throw cannot(where, "An ArrayBuffer is detached and");
        var id = count++;
        seen.set(b, id);
        bufs.push(b);
        return ["B", id, bufs.length - 1];
      };
      var enc = function (v) {
        var t = typeof v;
        if (v === null || t === "boolean" || t === "string") return v;
        if (t === "number") {
          if (v !== v) return ["n", "NaN"];
          if (v === Infinity) return ["n", "Infinity"];
          if (v === -Infinity) return ["n", "-Infinity"];
          if (v === 0 && 1 / v < 0) return ["n", "-0"];
          return v;
        }
        if (t === "undefined") return ["u"];
        if (t === "bigint") return ["g", v.toString()];
        if (t === "symbol") throw cannot(where, String(v));
        if (t === "function") throw cannot(where, Function.prototype.toString.call(v));
        if (seen.has(v)) return ["r", seen.get(v)];
        if (v instanceof ArrayBuffer) return buffer(v);
        var id = count++, i, out;
        seen.set(v, id);
        if (Array.isArray(v)) {
          var keys = Object.keys(v);
          if (keys.length === v.length) {
            out = ["A", id];
            for (i = 0; i < v.length; i++) out.push(enc(v[i]));
            return out;
          }
          out = ["a", id, v.length];
          for (i = 0; i < keys.length; i++) out.push(keys[i], enc(v[keys[i]]));
          return out;
        }
        if (v instanceof Date) return ["D", id, enc(v.getTime())];
        if (v instanceof RegExp) return ["R", id, v.source, v.flags];
        if (v instanceof Map) { out = ["M", id]; v.forEach(function (val, key) { out.push(enc(key), enc(val)); }); return out; }
        if (v instanceof Set) { out = ["S", id]; v.forEach(function (val) { out.push(enc(val)); }); return out; }
        if (ArrayBuffer.isView(v)) {
          var dv = v instanceof DataView, kind = dv ? "DataView" : Object.prototype.toString.call(v).slice(8, -1);
          return ["T", id, kind, buffer(v.buffer), v.byteOffset, dv ? v.byteLength : v.length];
        }
        if (v instanceof Error) {
          var name = ERRORS.indexOf(v.name) >= 0 ? v.name : "Error";
          return ["E", id, name, v.message === undefined ? "" : String(v.message), v.stack === undefined ? null : String(v.stack)];
        }
        if (v instanceof Boolean) return ["b", id, v.valueOf()];
        if (v instanceof Number) return ["N", id, enc(v.valueOf())];
        if (v instanceof String) return ["Z", id, v.valueOf()];
        if (global.File && v instanceof global.File) return ["F", id, buffer(new Uint8Array(v._bytes).buffer), v.name, v.type, v.lastModified];
        if (global.Blob && v instanceof global.Blob) return ["L", id, buffer(new Uint8Array(v._bytes).buffer), v.type];
        if (global.ImageData && v instanceof global.ImageData) return ["I", id, v.width, v.height, enc(v.data)];
        if ((global.Node && v instanceof global.Node) || (global.EventTarget && v instanceof global.EventTarget) ||
            v instanceof WeakMap || v instanceof WeakSet || v instanceof Promise || v === global)
          throw cannot(where, Object.prototype.toString.call(v));
        out = ["o", id];
        var ks = Object.keys(v);
        for (i = 0; i < ks.length; i++) out.push(ks[i], enc(v[ks[i]]));
        return out;
      };
      // (what's to be transferred: ArrayBuffers, each once and not detached; a port isn't kept)
      for (var t = 0; t < transfer.length; t++) {
        var x = transfer[t];
        if (!(x instanceof ArrayBuffer)) {
          if (global.MessagePort && x instanceof global.MessagePort) continue;
          throw new TypeError("Failed to execute 'postMessage' on '" + where + "': Value at index " + t + " does not have a transferable type.");
        }
        if (transfer.indexOf(x) !== t) throw new global.DOMException("Failed to execute 'postMessage' on '" + where + "': ArrayBuffer at index " + t + " is a duplicate of an earlier ArrayBuffer.", "DataCloneError");
        if (x.detached) throw new global.DOMException("Failed to execute 'postMessage' on '" + where + "': ArrayBuffer at index " + t + " is already detached.", "DataCloneError");
      }
      var text = new TextEncoder().encode(JSON.stringify(enc(value)));
      var size = 8 + bufs.length * 4 + text.length, k;
      for (k = 0; k < bufs.length; k++) size += bufs[k].byteLength;
      var all = new Uint8Array(size), view = new DataView(all.buffer);
      view.setUint32(0, text.length, true);
      view.setUint32(4, bufs.length, true);
      for (k = 0; k < bufs.length; k++) view.setUint32(8 + k * 4, bufs[k].byteLength, true);
      var at = 8 + bufs.length * 4;
      all.set(text, at);
      at += text.length;
      for (k = 0; k < bufs.length; k++) { all.set(new Uint8Array(bufs[k]), at); at += bufs[k].byteLength; }
      return all.buffer;
    };
    var unpack = function (bytes) {
      var view = new DataView(bytes), n = view.getUint32(0, true), nb = view.getUint32(4, true), at = 8 + nb * 4, bufs = [], k;
      var json = new TextDecoder().decode(new Uint8Array(bytes, at, n));
      at += n;
      for (k = 0; k < nb; k++) {
        var len = view.getUint32(8 + k * 4, true);
        bufs.push(bytes.slice(at, at + len));
        at += len;
      }
      var refs = [];
      var put = function (o, key, val) {
        if (key === "__proto__") Object.defineProperty(o, key, { value: val, writable: true, enumerable: true, configurable: true });
        else o[key] = val;
      };
      var dec = function (x) {
        if (x === null || typeof x !== "object") return x;
        var id = x[1], out, i;
        switch (x[0]) {
          case "n": return Number(id);
          case "u": return undefined;
          case "g": return BigInt(id);
          case "r": return refs[id];
          case "B": return (refs[id] = bufs[x[2]]);
          case "A": out = refs[id] = []; for (i = 2; i < x.length; i++) out.push(dec(x[i])); return out;
          case "a": out = refs[id] = new Array(x[2]); for (i = 3; i < x.length; i += 2) put(out, x[i], dec(x[i + 1])); return out;
          case "o": out = refs[id] = {}; for (i = 2; i < x.length; i += 2) put(out, x[i], dec(x[i + 1])); return out;
          case "D": return (refs[id] = new Date(dec(x[2])));
          case "R": return (refs[id] = new RegExp(x[2], x[3]));
          case "M": out = refs[id] = new Map(); for (i = 2; i < x.length; i += 2) out.set(dec(x[i]), dec(x[i + 1])); return out;
          case "S": out = refs[id] = new Set(); for (i = 2; i < x.length; i++) out.add(dec(x[i])); return out;
          case "T": {
            var C = x[2] === "DataView" ? DataView : global[x[2]];
            var b = dec(x[3]);
            return (refs[id] = new C(b, x[4], x[5]));
          }
          case "E": {
            var E = global[x[2]] || Error;
            out = refs[id] = new E(x[3]);
            if (x[4] !== null) Object.defineProperty(out, "stack", { value: x[4], writable: true, configurable: true });
            return out;
          }
          case "b": return (refs[id] = new Boolean(x[2]));
          case "N": return (refs[id] = new Number(dec(x[2])));
          case "Z": return (refs[id] = new String(x[2]));
          case "L": return (refs[id] = new global.Blob([dec(x[2])], { type: x[3] }));
          case "F": return (refs[id] = new global.File([dec(x[2])], x[3], { type: x[4], lastModified: x[5] }));
          case "I": return (refs[id] = new global.ImageData(dec(x[4]), x[2], x[3]));
        }
        return undefined;
      };
      return dec(JSON.parse(json));
    };
    // postMessage(message, transfer) or postMessage(message, { transfer })
    var transferList = function (transfer) {
      if (transfer === undefined || transfer === null) return [];
      if (typeof transfer === "object" && !(Symbol.iterator in transfer)) transfer = transfer.transfer;
      return transfer === undefined || transfer === null ? [] : Array.from(transfer);
    };
    var detach = function (list) {
      for (var i = 0; i < list.length; i++) if (list[i] instanceof ArrayBuffer && !list[i].detached) list[i].transfer();
    };
    var message = function (target, bytes) {
      var data;
      try { data = unpack(bytes); } catch (e) { target.dispatchEvent(new global.MessageEvent("messageerror")); return; }
      target.dispatchEvent(new global.MessageEvent("message", { data: data }));
    };

    // the page's side
    var workers = {};
    class Worker extends global.EventTarget {
      constructor(url, options) {
        super();
        if (arguments.length < 1) throw new TypeError("Failed to construct 'Worker': 1 argument required, but only 0 present.");
        options = options === undefined || options === null ? {} : options;
        var base = (global.document && global.document.baseURI) || global.location.href, u;
        try { u = new global.URL(String(url), base); }
        catch (e) { throw new global.DOMException("Failed to construct 'Worker': The URL '" + url + "' is invalid.", "SyntaxError"); }
        var text = null;
        if (u.protocol === "blob:") {
          var blob = blobs.get(u.href);
          if (blob) text = new TextDecoder().decode(blob._bytes);
        }
        else if (u.protocol !== "data:" && global.location && global.location.origin !== "null" && u.origin !== global.location.origin)
          throw new global.DOMException("Failed to construct 'Worker': Script at '" + u.href + "' cannot be accessed from origin '" + global.location.origin + "'.", "SecurityError");
        hidden(this, "_id", workerNew(u.href, options.name === undefined ? "" : String(options.name), options.type === "module", text));
        this.onmessage = null;
        this.onmessageerror = null;
        this.onerror = null;
        if (this._id) workers[this._id] = this;
      }
      postMessage(message, transfer) {
        var list = transferList(transfer);
        var bytes = pack(message, list, "Worker");
        if (this._id) workerPost(this._id, bytes);
        detach(list);
      }
      terminate() {
        if (!this._id) return;
        workerEnd(this._id);
        delete workers[this._id];
        this._id = 0;
      }
    }
    Object.defineProperty(Worker.prototype, Symbol.toStringTag, { value: "Worker", configurable: true });
    define("Worker", Worker);
    // what a worker sent (page/worker.phi): a message, an uncaught error, or its script not had
    hidden(global, "%workerEvent", function (id, kind, bytes) {
      var w = workers[id];
      if (!w) return;
      if (kind === 1) message(w, bytes);
      else if (kind === 2) {
        var info = unpack(bytes);
        w.dispatchEvent(new global.ErrorEvent("error", { message: info.message, filename: info.filename, lineno: info.lineno, colno: info.colno, cancelable: true }));
      }
      else if (kind === 3) w.dispatchEvent(new global.Event("error"));
    });

    // the worker's side: the page made for it becomes a DedicatedWorkerGlobalScope, with no
    // window or document, and its script runs (fetched, or the text a blob: URL had)
    hidden(global, "%workerStart", function (url, name, module, text) {
      var g = global;
      ["window", "document", "localStorage", "sessionStorage", "alert", "confirm", "prompt", "print", "parent", "top",
       "frames", "opener", "frameElement", "customElements", "history", "getComputedStyle", "matchMedia", "focus", "blur",
       "innerWidth", "innerHeight", "outerWidth", "outerHeight", "screen", "scrollX", "scrollY", "pageXOffset", "pageYOffset",
       "scrollTo", "scrollBy", "scroll", "devicePixelRatio", "%workerStart"].forEach(function (k) {
        try { delete g[k]; } catch (e) { }
      });
      var illegal = function () { throw new TypeError("Illegal constructor"); };
      var WorkerGlobalScope = function WorkerGlobalScope() { illegal(); };
      var DedicatedWorkerGlobalScope = function DedicatedWorkerGlobalScope() { illegal(); };
      WorkerGlobalScope.prototype = Object.create(g.EventTarget.prototype);
      DedicatedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
      Object.setPrototypeOf(DedicatedWorkerGlobalScope, WorkerGlobalScope);
      hidden(WorkerGlobalScope.prototype, "constructor", WorkerGlobalScope);
      hidden(DedicatedWorkerGlobalScope.prototype, "constructor", DedicatedWorkerGlobalScope);
      Object.defineProperty(WorkerGlobalScope.prototype, Symbol.toStringTag, { value: "WorkerGlobalScope", configurable: true });
      Object.defineProperty(DedicatedWorkerGlobalScope.prototype, Symbol.toStringTag, { value: "DedicatedWorkerGlobalScope", configurable: true });
      hidden(g, "WorkerGlobalScope", WorkerGlobalScope);
      hidden(g, "DedicatedWorkerGlobalScope", DedicatedWorkerGlobalScope);
      Object.setPrototypeOf(g, DedicatedWorkerGlobalScope.prototype);
      Object.defineProperty(g, "self", { value: g, writable: true, enumerable: true, configurable: true });
      Object.defineProperty(g, "name", { value: name, writable: true, enumerable: true, configurable: true });
      g.onmessage = null;
      g.onmessageerror = null;
      g.onerror = null;
      hidden(g, "postMessage", function postMessage(message, transfer) {
        var list = transferList(transfer);
        var bytes = pack(message, list, "DedicatedWorkerGlobalScope");
        toOwner(1, bytes);
        detach(list);
      });
      hidden(g, "close", function close() { closeSelf(); });
      hidden(g, "importScripts", function importScripts() {
        var urls = [], i;
        for (i = 0; i < arguments.length; i++) urls.push(new g.URL(String(arguments[i]), g.location.href).href);
        for (i = 0; i < urls.length; i++) {
          var t = importNow(urls[i]);
          if (t === null) throw new g.DOMException("Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '" + urls[i] + "' failed to load.", "NetworkError");
          (0, eval)(t);
        }
      });
      hidden(g, "%ownerEvent", function (kind, bytes) { if (kind === 1) message(g, bytes); });
      // (an uncaught error, as the owner's error event has it: Page.ReportException)
      hidden(g, "%workerError", function (e) {
        var text;
        try { text = String(e); } catch (x) { text = "an error"; }
        var filename = "", lineno = 0, colno = 0, stack = "";
        try { stack = e && e.stack ? String(e.stack) : ""; } catch (x) { }
        var m = /at (?:[^\n(]*\()?(\S+?):(\d+)(?::(\d+))?\)?[ \t]*(?:\n|$)/.exec(stack);
        if (m) { filename = m[1]; lineno = +m[2]; colno = m[3] ? +m[3] : 0; }
        else filename = url;
        toOwner(2, pack({ message: "Uncaught " + text, filename: filename, lineno: lineno, colno: colno }, [], "Worker"));
      });
      if (text !== null) { runScript(text, url); return; }
      if (module) {
        import(url).catch(function (e) { if (e instanceof Error && !(e instanceof TypeError && /fetch|load/i.test(e.message))) g["%workerError"](e); else toOwner(3, null); });
        return;
      }
      g.fetch(url).then(function (r) {
        if (!r.ok) throw new Error("not found");
        return r.text();
      }).then(function (t) { runScript(t, url); }, function () { toOwner(3, null); });
    });
  })();
  eventClass("StorageEvent", global.Event, { key: null, oldValue: null, newValue: null, url: "", storageArea: null });
  eventClass("CompositionEvent", global.UIEvent || global.Event, { data: "" });
  eventClass("ClipboardEvent", global.Event, { clipboardData: null });
  eventClass("BeforeUnloadEvent", global.Event, { returnValue: "" });

  // ---- geometry ----

  class DOMRectReadOnly {
    constructor(x, y, width, height) {
      hidden(this, "_x", +x || 0); hidden(this, "_y", +y || 0);
      hidden(this, "_w", +width || 0); hidden(this, "_h", +height || 0);
    }
    static fromRect(r) { r = r || {}; return new this(r.x, r.y, r.width, r.height); }
    get x() { return this._x; }
    get y() { return this._y; }
    get width() { return this._w; }
    get height() { return this._h; }
    get left() { return Math.min(this._x, this._x + this._w); }
    get right() { return Math.max(this._x, this._x + this._w); }
    get top() { return Math.min(this._y, this._y + this._h); }
    get bottom() { return Math.max(this._y, this._y + this._h); }
    toJSON() { return { x: this.x, y: this.y, width: this.width, height: this.height, top: this.top, right: this.right, bottom: this.bottom, left: this.left }; }
  }
  class DOMRect extends DOMRectReadOnly {
    get x() { return this._x; } set x(v) { this._x = +v; }
    get y() { return this._y; } set y(v) { this._y = +v; }
    get width() { return this._w; } set width(v) { this._w = +v; }
    get height() { return this._h; } set height(v) { this._h = +v; }
  }
  define("DOMRectReadOnly", DOMRectReadOnly);
  define("DOMRect", DOMRect);

  class DOMPointReadOnly {
    constructor(x, y, z, w) {
      hidden(this, "_p", [+x || 0, +y || 0, +z || 0, w === undefined ? 1 : +w]);
    }
    static fromPoint(p) { p = p || {}; return new this(p.x, p.y, p.z, p.w); }
    get x() { return this._p[0]; }
    get y() { return this._p[1]; }
    get z() { return this._p[2]; }
    get w() { return this._p[3]; }
    matrixTransform(m) { return new DOMMatrix(m).transformPoint(this); }
    toJSON() { return { x: this.x, y: this.y, z: this.z, w: this.w }; }
  }
  class DOMPoint extends DOMPointReadOnly {
    get x() { return this._p[0]; } set x(v) { this._p[0] = +v; }
    get y() { return this._p[1]; } set y(v) { this._p[1] = +v; }
    get z() { return this._p[2]; } set z(v) { this._p[2] = +v; }
    get w() { return this._p[3]; } set w(v) { this._p[3] = +v; }
  }
  define("DOMPointReadOnly", DOMPointReadOnly);
  define("DOMPoint", DOMPoint);

  // a 2D matrix: a b c d e f, as CSS's matrix() has them
  class DOMMatrixReadOnly {
    constructor(init) {
      var m = [1, 0, 0, 1, 0, 0];
      if (Array.isArray(init) && init.length >= 6) m = init.slice(0, 6).map(Number);
      else if (init && typeof init === "object" && "a" in init) m = [init.a, init.b, init.c, init.d, init.e, init.f].map(Number);
      else if (typeof init === "string") {
        var found = /matrix\(([^)]*)\)/.exec(init);
        if (found) m = found[1].split(/[\s,]+/).map(Number);
      }
      hidden(this, "_m", m);
    }
    get a() { return this._m[0]; } get b() { return this._m[1]; } get c() { return this._m[2]; }
    get d() { return this._m[3]; } get e() { return this._m[4]; } get f() { return this._m[5]; }
    get m11() { return this._m[0]; } get m12() { return this._m[1]; } get m21() { return this._m[2]; }
    get m22() { return this._m[3]; } get m41() { return this._m[4]; } get m42() { return this._m[5]; }
    get is2D() { return true; }
    get isIdentity() { var m = this._m; return m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0; }
    multiply(o) {
      var a = this._m, b = new DOMMatrix(o)._m;
      return new DOMMatrix([a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]);
    }
    translate(x, y) { return this.multiply([1, 0, 0, 1, +x || 0, +y || 0]); }
    scale(sx, sy) { if (sy === undefined) sy = sx; return this.multiply([+sx, 0, 0, +sy, 0, 0]); }
    rotate(deg) { var r = (+deg || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return this.multiply([c, s, -s, c, 0, 0]); }
    inverse() {
      var m = this._m, det = m[0] * m[3] - m[1] * m[2];
      if (det === 0) return new DOMMatrix([NaN, NaN, NaN, NaN, NaN, NaN]);
      return new DOMMatrix([m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
        (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]);
    }
    transformPoint(p) {
      p = p || {};
      var m = this._m, x = +p.x || 0, y = +p.y || 0;
      return new DOMPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], +p.z || 0, p.w === undefined ? 1 : p.w);
    }
    toString() { return "matrix(" + this._m.join(", ") + ")"; }
    toJSON() { var m = this._m; return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5], is2D: true, isIdentity: this.isIdentity }; }
  }
  class DOMMatrix extends DOMMatrixReadOnly { }
  ["a", "b", "c", "d", "e", "f"].forEach(function (k, i) {
    Object.defineProperty(DOMMatrix.prototype, k, { get: function () { return this._m[i]; }, set: function (v) { this._m[i] = +v; }, configurable: true });
  });
  define("DOMMatrixReadOnly", DOMMatrixReadOnly);
  define("DOMMatrix", DOMMatrix);
  define("WebKitCSSMatrix", DOMMatrix);

  // ---- CSS, performance, idle callbacks, errors ----

  var cssEscapeRe = /[\0-\x1f\x7f]|^-?[0-9]|^-$|[^\x80-￿\w-]/g;
  var CSS = global.CSS || {};
  if (typeof CSS.escape !== "function") {
    CSS.escape = function (value) {
      var s = String(value), out = "";
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i), ch = s.charAt(i);
        if (c === 0) out += "�";
        else if ((c >= 1 && c <= 31) || c === 127 || (i === 0 && c >= 48 && c <= 57) || (i === 1 && c >= 48 && c <= 57 && s.charCodeAt(0) === 45)) out += "\\" + c.toString(16) + " ";
        else if (i === 0 && c === 45 && s.length === 1) out += "\\" + ch;
        else if (c >= 128 || c === 45 || c === 95 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) out += ch;
        else out += "\\" + ch;
      }
      return out;
    };
  }
  if (typeof CSS.supports !== "function") {
    var probe = null;
    CSS.supports = function (property, value) {
      var text = String(property);
      if (value === undefined) {
        var m = /^\s*selector\((.*)\)\s*$/.exec(text);
        if (m) { try { global.document.querySelector(m[1]); return true; } catch (e) { return false; } }
        m = /^\s*\(?\s*([\w-]+)\s*:\s*(.*?)\s*\)?\s*$/.exec(text);
        if (!m) return false;
        text = m[1]; value = m[2];
      }
      if (/^--/.test(text)) return true;
      if (probe === null) probe = global.document.createElement("div");
      probe.style.cssText = "";
      probe.style.setProperty(text, String(value));
      return probe.style.getPropertyValue(text) !== "";
    };
  }
  hidden(global, "CSS", CSS);

  class PerformanceEntry {
    constructor(name, type, start, duration) {
      hidden(this, "_v", [name, type, start, duration]);
    }
    get name() { return this._v[0]; }
    get entryType() { return this._v[1]; }
    get startTime() { return this._v[2]; }
    get duration() { return this._v[3]; }
    toJSON() { return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration }; }
  }
  define("PerformanceEntry", PerformanceEntry);
  // What's measured: the page's own load (one "navigation" entry) and the marks and measures a
  // script makes. A PerformanceObserver is told of new ones, and with buffered: true of those made
  // before it began, as the standard has it. (Wikipedia's banner code waits for the navigation
  // entry before it shows anything: an observer that took the request and never answered left
  // it waiting for good.) Not measured: resources, paints, long tasks. supportedEntryTypes says
  // so, and observing one of those does nothing, as in a browser that doesn't have it.
  var perf = global.performance;
  var perfEntries = [];
  var perfObservers = [];
  var navEntry = null;
  function navigationEntry() {
    if (!navEntry) {
      navEntry = new PerformanceEntry(String(global.location ? global.location.href : ""), "navigation", 0, perf ? perf.now() : 0);
      ["unloadEventStart", "unloadEventEnd", "redirectStart", "redirectEnd", "workerStart", "fetchStart", "domainLookupStart",
        "domainLookupEnd", "connectStart", "connectEnd", "secureConnectionStart", "requestStart", "responseStart", "responseEnd",
        "domInteractive", "domContentLoadedEventStart", "domContentLoadedEventEnd", "domComplete", "loadEventStart", "loadEventEnd",
        "transferSize", "encodedBodySize", "decodedBodySize", "redirectCount", "responseStatus"].forEach(function (k) {
        Object.defineProperty(navEntry, k, { value: 0, enumerable: true });
      });
      Object.defineProperty(navEntry, "type", { value: "navigate", enumerable: true });
      Object.defineProperty(navEntry, "initiatorType", { value: "navigation", enumerable: true });
      Object.defineProperty(navEntry, "nextHopProtocol", { value: "", enumerable: true });
      Object.defineProperty(navEntry, "serverTiming", { value: Object.freeze([]), enumerable: true });
    }
    return navEntry;
  }
  function entriesOf(type, name) {
    return [navigationEntry()].concat(perfEntries).filter(function (e) {
      return (type === undefined || e.entryType === type) && (name === undefined || e.name === name);
    });
  }
  function perfList(entries) {
    return {
      getEntries: function () { return entries.slice(); },
      getEntriesByType: function (type) { return entries.filter(function (e) { return e.entryType === String(type); }); },
      getEntriesByName: function (name, type) { return entries.filter(function (e) { return e.name === String(name) && (type === undefined || e.entryType === String(type)); }); }
    };
  }
  // the observer hears of these in a task of its own, all that came by then at once
  function perfQueue(observer, entries) {
    if (!entries.length) return;
    for (var i = 0; i < entries.length; i++) observer._queue.push(entries[i]);
    if (observer._pending) return;
    observer._pending = true;
    global.setTimeout(function () {
      observer._pending = false;
      var batch = observer._queue.splice(0);
      if (!batch.length) return;
      observer._callback.call(observer, perfList(batch), observer);
    }, 0);
  }
  function perfAdd(entry) {
    perfEntries.push(entry);
    if (perfEntries.length > 2000) perfEntries.shift();
    perfObservers.forEach(function (o) { if (o._types.indexOf(entry.entryType) >= 0) perfQueue(o, [entry]); });
  }
  function markTime(v, otherwise) {
    if (v === undefined) return otherwise;
    if (typeof v === "number") return v;
    var found = entriesOf("mark", String(v));
    if (found.length) return found[found.length - 1].startTime;
    // (or one of the moments of the page's own loading, by its name in performance.timing)
    var timing = perf && perf.timing;
    if (timing && typeof timing[v] === "number") return timing[v] - (timing.navigationStart || 0);
    throw new DOMException("The mark '" + v + "' does not exist.", "SyntaxError");
  }
  class PerformanceObserver {
    constructor(callback) {
      if (typeof callback !== "function") throw new TypeError("PerformanceObserver needs a function");
      hidden(this, "_callback", callback);
      hidden(this, "_types", []);
      hidden(this, "_queue", []);
      hidden(this, "_pending", false);
    }
    observe(options) {
      if (!options || (options.entryTypes === undefined && options.type === undefined)) throw new TypeError("observe needs entryTypes or a type");
      var asked = options.entryTypes !== undefined ? Array.from(options.entryTypes, String) : [String(options.type)];
      var types = asked.filter(function (t) { return PerformanceObserver.supportedEntryTypes.indexOf(t) >= 0; });
      if (!types.length) return;
      var me = this;
      types.forEach(function (t) { if (me._types.indexOf(t) < 0) me._types.push(t); });
      if (perfObservers.indexOf(this) < 0) perfObservers.push(this);
      if (options.buffered && options.type !== undefined) perfQueue(this, entriesOf(types[0]));
    }
    disconnect() {
      this._types.length = 0;
      this._queue.length = 0;
      var i = perfObservers.indexOf(this);
      if (i >= 0) perfObservers.splice(i, 1);
    }
    takeRecords() { return this._queue.splice(0); }
  }
  PerformanceObserver.supportedEntryTypes = Object.freeze(["mark", "measure", "navigation"]);
  if (perf) {
    hidden(perf, "mark", function mark(name, options) {
      if (arguments.length < 1) throw new TypeError("mark needs a name");
      var e = new PerformanceEntry(String(name), "mark", options && options.startTime !== undefined ? Number(options.startTime) : perf.now(), 0);
      Object.defineProperty(e, "detail", { value: options && options.detail !== undefined ? options.detail : null, enumerable: true });
      perfAdd(e);
      return e;
    });
    hidden(perf, "measure", function measure(name, a, b) {
      if (arguments.length < 1) throw new TypeError("measure needs a name");
      var start = 0, end = perf.now(), detail = null;
      if (a !== null && typeof a === "object") {
        if (a.start !== undefined) start = markTime(a.start, 0);
        if (a.end !== undefined) end = markTime(a.end, end);
        else if (a.duration !== undefined && a.start !== undefined) end = start + Number(a.duration);
        if (a.duration !== undefined && a.start === undefined && a.end !== undefined) start = end - Number(a.duration);
        if (a.detail !== undefined) detail = a.detail;
      } else {
        start = markTime(a === null ? undefined : a, 0);
        end = markTime(b, end);
      }
      var e = new PerformanceEntry(String(name), "measure", start, end - start);
      Object.defineProperty(e, "detail", { value: detail, enumerable: true });
      perfAdd(e);
      return e;
    });
    hidden(perf, "getEntries", function getEntries() { return entriesOf(); });
    hidden(perf, "getEntriesByType", function getEntriesByType(type) { return entriesOf(String(type)); });
    hidden(perf, "getEntriesByName", function getEntriesByName(name, type) { return entriesOf(type === undefined ? undefined : String(type), String(name)); });
    hidden(perf, "clearMarks", function clearMarks(name) {
      perfEntries = perfEntries.filter(function (e) { return e.entryType !== "mark" || (name !== undefined && e.name !== String(name)); });
    });
    hidden(perf, "clearMeasures", function clearMeasures(name) {
      perfEntries = perfEntries.filter(function (e) { return e.entryType !== "measure" || (name !== undefined && e.name !== String(name)); });
    });
  }
  define("PerformanceObserver", PerformanceObserver);

  var idleIds = 0;
  var idleTimers = new Map();
  define("requestIdleCallback", function requestIdleCallback(fn, options) {
    var id = ++idleIds;
    var started = Date.now();
    idleTimers.set(id, setTimeout(function () {
      idleTimers.delete(id);
      fn({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - started)); } });
    }, 1));
    return id;
  });
  define("cancelIdleCallback", function cancelIdleCallback(id) {
    if (idleTimers.has(id)) { clearTimeout(idleTimers.get(id)); idleTimers.delete(id); }
  });
  define("reportError", function reportError(e) { report(e); });

  // ---- crypto ----

  function getRandomValues(array) {
    if (!ArrayBuffer.isView(array) || array instanceof Float32Array || array instanceof Float64Array || array instanceof DataView) {
      throw new DOMException("getRandomValues needs an integer typed array", "TypeMismatchError");
    }
    if (array.byteLength > 65536) throw new DOMException("At most 65536 bytes at once", "QuotaExceededError");
    randomBytes(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    return array;
  }
  function randomUUID() {
    var b = getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  // crypto.subtle: digest, SHA-1, SHA-256, SHA-384 and SHA-512 (%digest: PHI's crypto). Not kept
  // yet: keys, signing and encryption.
  var digestNative = global["%digest"];
  delete global["%digest"];
  class SubtleCrypto {
    digest(algorithm, data) {
      var name = String(typeof algorithm === "object" && algorithm !== null ? algorithm.name : algorithm).toUpperCase();
      if (name !== "SHA-1" && name !== "SHA-256" && name !== "SHA-384" && name !== "SHA-512") {
        return Promise.reject(new DOMException("Unrecognized or unsupported algorithm: " + name, "NotSupportedError"));
      }
      var bytes;
      try { bytes = chunkBytes(data).slice(); } catch (e) { return Promise.reject(e); }
      return Promise.resolve(digestNative(name, bytes.buffer, bytes.length));
    }
  }
  define("SubtleCrypto", SubtleCrypto);
  var subtle = typeof digestNative === "function" ? new SubtleCrypto() : undefined;
  class Crypto {
    getRandomValues(a) { return getRandomValues(a); }
    randomUUID() { return randomUUID(); }
    get subtle() { return subtle; }
  }
  if (typeof global.crypto === "undefined" && typeof randomBytes === "function") {
    define("Crypto", Crypto);
    var crypto = new Crypto();
    Object.defineProperty(global, "crypto", { get: function () { return crypto; }, configurable: true, enumerable: true });
  }

  // ---- stylesheets: constructable ones, adoptedStyleSheets, and <style> and <link>'s ----
  // A CSSStyleSheet a script makes is parsed by the page once (%sheetSet), and styles each tree that
  // adopts it (%adopt): the document, or a shadow root. Its cssRules are the text of each rule.
  // A <style>'s sheet (style.sheet, document.styleSheets) has the rules its text has; once a script
  // changes them (insertRule, as styled-components and emotion do) they're what styles the page
  // (%styleText), until the element's text changes, which they're read from again. A <link>'s
  // rules are those of the sheet it brought (%linkText), none until it's come; one from another
  // origin that wasn't asked for by CORS can't be read (SecurityError). Rules a script puts in a
  // <link>'s sheet are kept in it but don't style the page here.

  var sheetNew = global["%sheetNew"], sheetSet = global["%sheetSet"], adopt = global["%adopt"];
  var styleText = global["%styleText"], linkText = global["%linkText"];
  delete global["%sheetNew"]; delete global["%sheetSet"]; delete global["%adopt"]; delete global["%styleText"];
  delete global["%linkText"];

  // a sheet's text, cut into its rules at the top level (strings and comments looked past)
  function splitRules(text) {
    var rules = [], depth = 0, start = 0, i = 0, n = text.length;
    while (i < n) {
      var c = text.charAt(i);
      if (c === "/" && text.charAt(i + 1) === "*") {
        var end = text.indexOf("*/", i + 2);
        i = end < 0 ? n : end + 2;
        // (a comment between rules is no rule's)
        if (depth === 0 && text.slice(start, i).replace(/\/\*[\s\S]*?(\*\/|$)/g, "").trim() === "") start = i;
        continue;
      }
      if (c === "\"" || c === "'") {
        i++;
        while (i < n && text.charAt(i) !== c) i += text.charAt(i) === "\\" ? 2 : 1;
        i++;
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) { var r = text.slice(start, i + 1).trim(); if (r) rules.push(r); start = i + 1; }
      } else if (c === ";" && depth === 0) {
        var at = text.slice(start, i + 1).trim();
        if (at) rules.push(at);
        start = i + 1;
      }
      i++;
    }
    return rules;
  }

  class CSSRule {
    constructor(text, sheet) { hidden(this, "_text", text); hidden(this, "_sheet", sheet); }
    get cssText() { return this._text; }
    get parentStyleSheet() { return this._sheet; }
    get selectorText() { var b = this._text.indexOf("{"); return b < 0 ? "" : this._text.slice(0, b).trim(); }
    get type() { return this._text.charAt(0) === "@" ? 0 : 1; }
  }
  class StyleSheet { }
  class CSSStyleSheet extends StyleSheet {
    constructor(options) {
      super();
      options = options || {};
      hidden(this, "_key", sheetNew());
      hidden(this, "_rules", []);
      hidden(this, "_media", options.media === undefined ? "" : String(options.media));
      hidden(this, "_disabled", !!options.disabled);
    }
    _set() {
      var text = this._disabled ? "" : this._rules.join("\n");
      if (!this._owner) sheetSet(this._key, text);
      else if (this._owner.localName === "style") styleText(this._owner, text);
    }
    // (a <style>'s: its text again if that's changed since its rules were read)
    _sync() {
      var el = this._owner;
      if (el && el.localName === "link") {
        // (read once it's come, from the sheet it brought; again if its href changes)
        var href = el.getAttribute("href");
        if (this._base !== null && this._href === href) return;
        var text = linkText(el);
        if (text === null) { this._rules = []; return; }
        this._href = href;
        this._base = "";
        this._cross = text === false;
        this._rules = text === false ? [] : splitRules(text);
        return;
      }
      if (!el || el.localName !== "style") return;
      var text = el.textContent;
      if (text !== this._base) {
        this._base = text;
        this._rules = splitRules(text);
      }
    }
    get cssRules() {
      this._sync();
      if (this._cross) throw new DOMException("Cannot access rules of a stylesheet from another origin", "SecurityError");
      var self = this;
      return this._rules.map(function (t) { return new CSSRule(t, self); });
    }
    get rules() { return this.cssRules; }
    get type() { return "text/css"; }
    get href() { return this._owner && this._owner.localName === "link" ? this._owner.href : null; }
    get ownerNode() { return this._owner || null; }
    get ownerRule() { return null; }
    get parentStyleSheet() { return null; }
    get title() { return null; }
    get media() {
      var m = this._owner ? (this._owner.getAttribute("media") || "") : this._media;
      return { mediaText: m, length: m ? 1 : 0 };
    }
    get disabled() { return this._disabled; }
    set disabled(v) { this._disabled = !!v; this._set(); }
    replaceSync(text) {
      if (this._owner) throw new DOMException("Only a sheet a script made can be replaced", "NotAllowedError");
      this._rules = splitRules(String(text)).filter(function (r) { return !/^@import\b/i.test(r); });
      this._set();
    }
    replace(text) {
      try { this.replaceSync(text); } catch (e) { return Promise.reject(e); }
      return Promise.resolve(this);
    }
    insertRule(rule, index) {
      this._sync();
      index = index === undefined ? 0 : index >>> 0;
      if (index > this._rules.length) throw new DOMException("The index is past the sheet's end", "IndexSizeError");
      var parts = splitRules(String(rule));
      if (parts.length !== 1) throw new DOMException("insertRule takes one rule", "SyntaxError");
      this._rules.splice(index, 0, parts[0]);
      this._set();
      return index;
    }
    deleteRule(index) {
      this._sync();
      index = index >>> 0;
      if (index >= this._rules.length) throw new DOMException("There's no rule there", "IndexSizeError");
      this._rules.splice(index, 1);
      this._set();
    }
    addRule(selector, style, index) {
      return this.insertRule(String(selector) + " { " + String(style === undefined ? "" : style) + " }", index === undefined ? this._rules.length : index);
    }
    removeRule(index) { this.deleteRule(index === undefined ? 0 : index); }
  }
  define("CSSRule", CSSRule);
  define("StyleSheet", StyleSheet);
  define("CSSStyleSheet", CSSStyleSheet);

  // a <style> or <link>'s sheet, the same one each time (none while it's out of the document)
  var ownSheets = new WeakMap();
  function ownSheet(el) {
    if (!el.isConnected) return null;
    if (el.localName === "link" && !/(^|\s)stylesheet(\s|$)/i.test(el.getAttribute("rel") || "")) return null;
    var sheet = ownSheets.get(el);
    if (!sheet) {
      sheet = Object.create(CSSStyleSheet.prototype);
      hidden(sheet, "_key", 0);
      hidden(sheet, "_rules", []);
      hidden(sheet, "_media", "");
      hidden(sheet, "_disabled", false);
      hidden(sheet, "_owner", el);
      hidden(sheet, "_base", null);
      hidden(sheet, "_href", null);
      hidden(sheet, "_cross", false);
      ownSheets.set(el, sheet);
    }
    return sheet;
  }
  ["HTMLStyleElement", "HTMLLinkElement"].forEach(function (name) {
    var ctor = global[name];
    if (ctor && !Object.getOwnPropertyDescriptor(ctor.prototype, "sheet")) {
      Object.defineProperty(ctor.prototype, "sheet", {
        get: function () { return ownSheet(this); }, enumerable: true, configurable: true
      });
    }
  });
  // document.styleSheets: the document's <style>s and stylesheet <link>s, in order (not its shadow
  // trees')
  class StyleSheetList {
    constructor(list) { for (var i = 0; i < list.length; i++) this[i] = list[i]; hidden(this, "_n", list.length); }
    get length() { return this._n; }
    item(i) { i = i >>> 0; return i < this._n ? this[i] : null; }
    [Symbol.iterator]() { return Array.prototype.slice.call(this, 0, this._n)[Symbol.iterator](); }
  }
  define("StyleSheetList", StyleSheetList);
  if (global.Document && !Object.getOwnPropertyDescriptor(global.Document.prototype, "styleSheets")) {
    Object.defineProperty(global.Document.prototype, "styleSheets", {
      get: function () {
        var found = [], els = this.querySelectorAll("style, link");
        for (var i = 0; i < els.length; i++) {
          var sheet = els[i].namespaceURI === "http://www.w3.org/1999/xhtml" ? ownSheet(els[i]) : null;
          if (sheet) found.push(sheet);
        }
        return new StyleSheetList(found);
      },
      enumerable: true, configurable: true
    });
  }

  var adopted = new WeakMap();
  function adoptedAccessor(proto) {
    if (!proto) return;
    Object.defineProperty(proto, "adoptedStyleSheets", {
      get: function () { return adopted.get(this) || []; },
      set: function (list) {
        var sheets = Array.from(list);
        for (var i = 0; i < sheets.length; i++) {
          if (!(sheets[i] instanceof CSSStyleSheet)) throw new TypeError("adoptedStyleSheets takes CSSStyleSheets");
        }
        adopted.set(this, sheets);
        adopt(this, sheets.map(function (s) { return s._key; }));
      },
      configurable: true, enumerable: true
    });
  }
  adoptedAccessor(global.Document && global.Document.prototype);
  adoptedAccessor(global.ShadowRoot && global.ShadowRoot.prototype);

  // ---- import maps: <script type=importmap>'s JSON, as the page keeps it (page/pmodules.phi) ----
  // [scope, specifier, address, ...]: scope "" for the top level; specifiers that are addresses, and
  // every address and scope, resolved against the page's; what isn't a string is left out

  hidden(global, "%importMap", function (text, base) {
    var map;
    try { map = JSON.parse(text); } catch (e) { throw new TypeError("An import map isn't JSON: " + e.message); }
    var out = [];
    function add(scope, imports) {
      if (!imports || typeof imports !== "object") return;
      for (var key of Object.keys(imports)) {
        var value = imports[key];
        if (typeof value !== "string") continue;
        var k = key;
        if (/^(\/|\.\/|\.\.\/)/.test(key) || URL.canParse(key)) k = new URL(key, base).href;
        var v = URL.parse(value, base);
        if (v !== null) out.push(scope, k, v.href);
      }
    }
    add("", map.imports);
    if (map.scopes && typeof map.scopes === "object") {
      for (var scope of Object.keys(map.scopes)) {
        var su = URL.parse(scope, base);
        if (su !== null) add(su.href, map.scopes[scope]);
      }
    }
    return out;
  });

  // ---- el.attributes: a NamedNodeMap (an array of Attrs, made by the page) ----

  if (global.NamedNodeMap) {
    var nnm = global.NamedNodeMap.prototype;
    var findAttr = function (map, name) {
      for (var i = 0; i < map.length; i++) if (map[i].name === name) return map[i];
      return null;
    };
    hidden(nnm, "item", function item(i) { return this[i] === undefined ? null : this[i]; });
    hidden(nnm, "getNamedItem", function getNamedItem(name) { return findAttr(this, String(name).toLowerCase()) || findAttr(this, String(name)); });
    hidden(nnm, "getNamedItemNS", function getNamedItemNS(ns, local) { return findAttr(this, String(local)); });
    hidden(nnm, "setNamedItem", function setNamedItem(attr) {
      var was = findAttr(this, attr.name);
      this["%owner"].setAttribute(attr.name, attr.value);
      return was;
    });
    hidden(nnm, "setNamedItemNS", nnm.setNamedItem);
    hidden(nnm, "removeNamedItem", function removeNamedItem(name) {
      var was = findAttr(this, String(name));
      if (!was) throw new DOMException("There's no attribute named " + name, "NotFoundError");
      this["%owner"].removeAttribute(name);
      return was;
    });
    hidden(nnm, "removeNamedItemNS", function removeNamedItemNS(ns, local) { return this.removeNamedItem(local); });
  }

  // ---- the window's own objects: their classes' names, and a few more ----

  function nameClass(name, object) {
    if (typeof global[name] !== "undefined" || object === undefined || object === null) return;
    var proto = Object.getPrototypeOf(object);
    if (proto === Object.prototype || proto === null) {
      proto = Object.create(Object.prototype);
      Object.setPrototypeOf(object, proto);
    }
    var C = function () { throw new TypeError("Illegal constructor"); };
    Object.defineProperty(C, "name", { value: name });
    C.prototype = proto;
    hidden(proto, "constructor", C);
    if (!Object.prototype.hasOwnProperty.call(proto, Symbol.toStringTag)) {
      Object.defineProperty(proto, Symbol.toStringTag, { value: name, configurable: true });
    }
    hidden(global, name, C);
  }
  nameClass("History", global.history);

  // ---- history: the page's own list of entries ----
  //
  // pushState adds one after the current (dropping any after it), replaceState changes the current;
  // each has its state (copied, as structuredClone copies) and its URL, which becomes the page's
  // without going there (another origin's is a SecurityError). back, forward and go move along the
  // list later, not at once: the page's URL becomes the entry's and popstate is fired with its
  // state (hashchange too, if only the hash changed). The methods are History.prototype's.
  (function () {
    var h = global.history;
    if (!h) return;
    var setURL = h["%setURL"];
    delete h["%setURL"];
    var proto = Object.getPrototypeOf(h);
    var entries = [{ state: null, url: String(global.location.href) }];
    var at = 0;
    function copy(v) {
      if (v === undefined) return null;
      return typeof global.structuredClone === "function" ? global.structuredClone(v) : v;
    }
    function change(state, url, push) {
      state = copy(state);
      var href = String(global.location.href);
      if (url !== undefined && url !== null) {
        var to = setURL(String(url));
        if (to === null) throw new DOMException("A history state object with URL '" + url + "' cannot be created in a document with origin '" + global.location.origin + "'.", "SecurityError");
        href = to;
      }
      if (push) {
        entries.length = at + 1;
        entries.push({ state: state, url: href });
        at++;
      } else {
        entries[at] = { state: state, url: href };
      }
    }
    function hashless(u) { var i = u.indexOf("#"); return i < 0 ? u : u.slice(0, i); }
    Object.defineProperty(proto, "state", { get: function () { return entries[at].state; }, enumerable: true, configurable: true });
    Object.defineProperty(proto, "length", { get: function () { return entries.length; }, enumerable: true, configurable: true });
    var restore = "auto";
    Object.defineProperty(proto, "scrollRestoration", {
      get: function () { return restore; },
      set: function (v) { v = String(v); if (v === "auto" || v === "manual") restore = v; },
      enumerable: true, configurable: true
    });
    hidden(proto, "pushState", function pushState(state, unused, url) { change(state, url, true); });
    hidden(proto, "replaceState", function replaceState(state, unused, url) { change(state, url, false); });
    hidden(proto, "go", function go(delta) {
      delta = Number(delta) | 0;
      if (delta === 0) return;
      setTimeout(function () {
        var to = at + delta;
        if (to < 0 || to >= entries.length) return;
        var was = String(global.location.href);
        at = to;
        var now = setURL(entries[to].url) || was;
        global.dispatchEvent(new PopStateEvent("popstate", { state: entries[to].state }));
        if (now !== was && hashless(now) === hashless(was)) {
          global.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: was, newURL: now }));
        }
      }, 0);
    });
    hidden(proto, "back", function back() { this.go(-1); });
    hidden(proto, "forward", function forward() { this.go(1); });
  })();
  // navigator.clipboard, text only: what's written goes to the browser's clipboard (PageHost's
  // clipboard_write); reading it isn't allowed. And document.execCommand("copy") and ("cut"): the
  // copy event, then what the page set or what's selected (%execCopy). YouTube's share dialog
  // copies its link with writeText.
  (function () {
    class Clipboard {
      writeText(text) {
        var t = String(text);
        return new Promise(function (resolve, reject) {
          if (clipboardWrite(t)) resolve();
          else reject(new DOMException("The clipboard can't be written here.", "NotAllowedError"));
        });
      }
      readText() {
        return Promise.reject(new DOMException("Reading the clipboard isn't allowed.", "NotAllowedError"));
      }
      read() {
        return Promise.reject(new DOMException("Reading the clipboard isn't allowed.", "NotAllowedError"));
      }
    }
    define("Clipboard", Clipboard);
    if (global.navigator && !("clipboard" in global.navigator)) {
      hidden(global.navigator, "clipboard", new Clipboard());
    }
    var docProto = global.document ? Object.getPrototypeOf(global.document) : null;
    if (docProto && typeof docProto.execCommand !== "function") {
      var copying = function (command) {
        var c = String(command).toLowerCase();
        return c === "copy" || c === "cut";
      };
      hidden(docProto, "execCommand", function execCommand(command) {
        return copying(command) ? execCopy(String(command).toLowerCase()) : false;
      });
      hidden(docProto, "queryCommandSupported", function queryCommandSupported(command) { return copying(command); });
      hidden(docProto, "queryCommandEnabled", function queryCommandEnabled(command) { return copying(command); });
    }
  })();
  // ---- what pages ask of a browser without looking first: each here, and saying what's so ----
  //
  // Scripts written for today's browsers read these as given: navigator.plugins.length,
  // navigator.sendBeacon(...), new XMLSerializer(). Missing, each was a TypeError that stopped the
  // script it was in. They're here now and tell the truth: there are no plugins, nothing may be
  // shown full screen, where the computer is isn't told, a notification is denied.
  (function () {
    var nav = global.navigator, doc = global.document;
    var has = function (o, name) { return o && name in o; };
    var listOf = function (className) {
      var list = Object.create({
        item: function () { return null; },
        namedItem: function () { return null; },
        refresh: function () { }
      });
      hidden(list, "length", 0);
      Object.defineProperty(Object.getPrototypeOf(list), Symbol.toStringTag, { value: className, configurable: true });
      Object.getPrototypeOf(list)[Symbol.iterator] = function () { return [][Symbol.iterator](); };
      return list;
    };
    var listeners = function (o) {
      var t = new global.EventTarget();
      hidden(o, "addEventListener", function (a, b, c) { t.addEventListener(a, b, c); });
      hidden(o, "removeEventListener", function (a, b, c) { t.removeEventListener(a, b, c); });
      hidden(o, "dispatchEvent", function (e) { return t.dispatchEvent(e); });
      return o;
    };
    var notSupported = function (what) {
      return Promise.reject(new global.DOMException(what + " is not supported.", "NotSupportedError"));
    };
    var notAllowed = function (what) {
      return Promise.reject(new global.DOMException(what + " is not allowed.", "NotAllowedError"));
    };
    if (nav) {
      if (!has(nav, "plugins")) hidden(nav, "plugins", listOf("PluginArray"));
      if (!has(nav, "mimeTypes")) hidden(nav, "mimeTypes", listOf("MimeTypeArray"));
      if (!has(nav, "pdfViewerEnabled")) hidden(nav, "pdfViewerEnabled", false);
      if (!has(nav, "javaEnabled")) hidden(nav, "javaEnabled", function javaEnabled() { return false; });
      if (!has(nav, "product")) hidden(nav, "product", "Gecko");
      if (!has(nav, "productSub")) hidden(nav, "productSub", "20030107");
      if (!has(nav, "webdriver")) hidden(nav, "webdriver", false);
      if (!has(nav, "doNotTrack")) hidden(nav, "doNotTrack", null);
      if (!has(nav, "maxTouchPoints")) hidden(nav, "maxTouchPoints", 0);
      if (!has(nav, "vibrate")) hidden(nav, "vibrate", function vibrate() { return false; });
      if (!has(nav, "share")) hidden(nav, "share", function share() { return notAllowed("Sharing"); });
      if (!has(nav, "canShare")) hidden(nav, "canShare", function canShare() { return false; });
      if (!has(nav, "sendBeacon") && typeof global.fetch === "function") {
        // a POST the page doesn't wait for
        hidden(nav, "sendBeacon", function sendBeacon(url, data) {
          if (arguments.length === 0) throw new TypeError("navigator.sendBeacon needs an address");
          var target = new global.URL(String(url), doc ? doc.baseURI : undefined);
          if (target.protocol !== "http:" && target.protocol !== "https:") throw new TypeError("Beacons are only supported over HTTP(S).");
          try {
            var sent = global.fetch(target.href, { method: "POST", body: data === undefined || data === null ? undefined : data, keepalive: true, credentials: "include" });
            if (sent && typeof sent.catch === "function") sent.catch(function () { });
          } catch (e) { return false; }
          return true;
        });
      }
      if (!has(nav, "permissions")) {
        hidden(nav, "permissions", {
          query: function query(descriptor) {
            if (!descriptor || typeof descriptor.name !== "string") return Promise.reject(new TypeError("A permission has a name"));
            return Promise.resolve(listeners({ name: descriptor.name, state: "denied", onchange: null }));
          }
        });
      }
      if (!has(nav, "geolocation")) {
        var refuse = function (success, error) {
          if (typeof success !== "function") throw new TypeError("A position needs a function to be given to");
          if (typeof error === "function") {
            setTimeout(function () { error({ code: 1, message: "Where this computer is isn't told.", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); }, 0);
          }
        };
        hidden(nav, "geolocation", {
          getCurrentPosition: function getCurrentPosition(success, error) { refuse(success, error); },
          watchPosition: function watchPosition(success, error) { refuse(success, error); return 0; },
          clearWatch: function clearWatch() { }
        });
      }
      if (!has(nav, "storage")) {
        hidden(nav, "storage", {
          estimate: function estimate() { return Promise.resolve({ quota: 0, usage: 0 }); },
          persist: function persist() { return Promise.resolve(false); },
          persisted: function persisted() { return Promise.resolve(false); }
        });
      }
      if (!has(nav, "mediaSession")) {
        hidden(nav, "mediaSession", { metadata: null, playbackState: "none", setActionHandler: function () { }, setPositionState: function () { } });
      }
    }
    if (global.screen) {
      if (!has(global.screen, "colorDepth")) hidden(global.screen, "colorDepth", 24);
      if (!has(global.screen, "pixelDepth")) hidden(global.screen, "pixelDepth", 24);
      if (!has(global.screen, "availLeft")) hidden(global.screen, "availLeft", 0);
      if (!has(global.screen, "availTop")) hidden(global.screen, "availTop", 0);
      if (!has(global.screen, "orientation")) {
        hidden(global.screen, "orientation", listeners({
          type: "landscape-primary", angle: 0, onchange: null,
          lock: function () { return notSupported("Locking the screen's orientation"); },
          unlock: function () { }
        }));
      }
    }
    if (doc) {
      var dp = Object.getPrototypeOf(doc);
      if (!has(doc, "contentType")) hidden(dp, "contentType", "text/html");
      if (!has(doc, "lastModified")) {
        // (a page with no date of its own: now, as a browser says, MM/DD/YYYY hh:mm:ss)
        Object.defineProperty(dp, "lastModified", {
          get: function () {
            var d = new Date(), two = function (n) { return (n < 10 ? "0" : "") + n; };
            return two(d.getMonth() + 1) + "/" + two(d.getDate()) + "/" + d.getFullYear() + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
          },
          configurable: true, enumerable: true
        });
      }
      if (!has(doc, "fullscreenEnabled")) hidden(dp, "fullscreenEnabled", false);
      if (!has(doc, "fullscreenElement")) hidden(dp, "fullscreenElement", null);
      if (!has(doc, "exitFullscreen")) hidden(dp, "exitFullscreen", function exitFullscreen() { return Promise.resolve(undefined); });
      if (!has(doc, "pictureInPictureEnabled")) hidden(dp, "pictureInPictureEnabled", false);
    }
    if (global.Element) {
      var ep = global.Element.prototype;
      if (!("requestFullscreen" in ep)) {
        hidden(ep, "requestFullscreen", function requestFullscreen() { return Promise.reject(new TypeError("Nothing may be shown full screen here.")); });
      }
      if (!("checkVisibility" in ep) && typeof global.getComputedStyle === "function") {
        // whether it has a box: it's in the page, and neither it nor anything round it is display: none
        hidden(ep, "checkVisibility", function checkVisibility() {
          if (!this.isConnected) return false;
          for (var e = this; e && e.nodeType === 1; e = e.parentElement) {
            if (global.getComputedStyle(e).display === "none") return false;
          }
          return true;
        });
      }
    }
    if (doc && typeof global.XMLSerializer === "undefined") {
      // (an HTML page's nodes, written as HTML writes them)
      class XMLSerializer {
        serializeToString(node) {
          if (!node || typeof node.nodeType !== "number") throw new TypeError("XMLSerializer.serializeToString needs a node");
          if (node.nodeType === 1) return node.outerHTML;
          if (node.nodeType === 3) return String(node.data).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          if (node.nodeType === 8) return "<!--" + node.data + "-->";
          if (node.nodeType === 9) return (node.doctype ? "<!DOCTYPE " + node.doctype.name + ">" : "") + (node.documentElement ? node.documentElement.outerHTML : "");
          if (node.nodeType === 10) return "<!DOCTYPE " + node.name + ">";
          if (node.nodeType === 11) {
            var out = "";
            for (var c = node.firstChild; c; c = c.nextSibling) out += this.serializeToString(c);
            return out;
          }
          return "";
        }
      }
      define("XMLSerializer", XMLSerializer);
    }
    if (doc) {
      define("print", function print() { });
      define("stop", function stop() { });
      // (no other windows are opened: as a browser that blocked the popup says)
      define("open", function open() { return null; });
      if (typeof global.HTMLDocument === "undefined" && typeof global.Document === "function") define("HTMLDocument", global.Document);
      if (typeof global.Notification === "undefined") {
        class Notification extends global.EventTarget {
          constructor(title) {
            super();
            if (arguments.length === 0) throw new TypeError("A notification has a title");
            hidden(this, "title", String(title));
            var self = this;
            setTimeout(function () { self.dispatchEvent(new global.Event("error")); }, 0);
          }
          close() { }
          static get permission() { return "denied"; }
          static requestPermission(callback) {
            if (typeof callback === "function") callback("denied");
            return Promise.resolve("denied");
          }
        }
        define("Notification", Notification);
      }
    }
    if (global.performance && !has(global.performance, "memory")) {
      hidden(global.performance, "memory", { jsHeapSizeLimit: 2147483648, totalJSHeapSize: 0, usedJSHeapSize: 0 });
    }
  })();

  // ---- the names of interfaces, for a page that asks `x instanceof SVGPathElement` ----
  //
  // Many kinds of thing here are one class (every SVG element is an SVGElement, every rule a CSSRule),
  // where the standards name one for each. A name that's missing is a ReferenceError the moment a
  // script says it, so each is here: a class nothing can construct, which knows its instances by what
  // they are (an SVGElement called path is an SVGPathElement). Only names a page tests against, never
  // ones whose being there says a feature is (AudioContext, indexedDB's, EventSource).
  (function () {
    var named = function (name, parent, test) {
      if (typeof global[name] !== "undefined") return;
      var C = function () { throw new TypeError("Illegal constructor"); };
      Object.defineProperty(C, "name", { value: name, configurable: true });
      C.prototype = Object.create(parent ? parent.prototype : Object.prototype, { constructor: { value: C, writable: true, configurable: true } });
      Object.defineProperty(C.prototype, Symbol.toStringTag, { value: name, configurable: true });
      if (parent) Object.setPrototypeOf(C, parent);
      Object.defineProperty(C, Symbol.hasInstance, {
        value: function (o) { try { return test ? !!test(o) : false; } catch (e) { return false; } }
      });
      hidden(global, name, C);
    };
    var called = function (parent, names) {
      var list = names.split(",");
      return function (o) { return o instanceof parent && list.indexOf(o.localName) >= 0; };
    };
    var S = global.SVGElement, H = global.HTMLElement;
    if (S) {
      named("SVGGraphicsElement", S, called(S, "svg,g,defs,use,image,switch,path,rect,circle,ellipse,line,polyline,polygon,text,tspan,textPath,foreignObject,a,symbol"));
      named("SVGGeometryElement", global.SVGGraphicsElement, called(S, "path,rect,circle,ellipse,line,polyline,polygon"));
      [["SVGSVGElement", "svg"], ["SVGGElement", "g"], ["SVGDefsElement", "defs"], ["SVGUseElement", "use"], ["SVGImageElement", "image"],
       ["SVGSymbolElement", "symbol"], ["SVGTextElement", "text"], ["SVGForeignObjectElement", "foreignObject"], ["SVGAElement", "a"]].forEach(function (p) {
        named(p[0], global.SVGGraphicsElement, called(S, p[1]));
      });
      [["SVGPathElement", "path"], ["SVGRectElement", "rect"], ["SVGCircleElement", "circle"], ["SVGEllipseElement", "ellipse"], ["SVGLineElement", "line"],
       ["SVGPolylineElement", "polyline"], ["SVGPolygonElement", "polygon"]].forEach(function (p) {
        named(p[0], global.SVGGeometryElement, called(S, p[1]));
      });
      [["SVGClipPathElement", "clipPath"], ["SVGLinearGradientElement", "linearGradient"], ["SVGRadialGradientElement", "radialGradient"], ["SVGStopElement", "stop"],
       ["SVGTitleElement", "title"], ["SVGMaskElement", "mask"], ["SVGPatternElement", "pattern"], ["SVGStyleElement", "style"], ["SVGScriptElement", "script"]].forEach(function (p) {
        named(p[0], S, called(S, p[1]));
      });
      named("SVGAnimatedLength", null, null);
    }
    if (H) {
      [["HTMLQuoteElement", "blockquote,q"], ["HTMLModElement", "ins,del"], ["HTMLTableCaptionElement", "caption"], ["HTMLTableColElement", "col,colgroup"],
       ["HTMLMapElement", "map"], ["HTMLMenuElement", "menu"], ["HTMLDataListElement", "datalist"], ["HTMLAreaElement", "area"], ["HTMLBaseElement", "base"],
       ["HTMLDListElement", "dl"], ["HTMLDataElement", "data"], ["HTMLDetailsElement", "details"], ["HTMLEmbedElement", "embed"], ["HTMLFieldSetElement", "fieldset"],
       ["HTMLLegendElement", "legend"], ["HTMLMeterElement", "meter"], ["HTMLObjectElement", "object"], ["HTMLOptGroupElement", "optgroup"], ["HTMLOutputElement", "output"],
       ["HTMLPictureElement", "picture"], ["HTMLProgressElement", "progress"], ["HTMLSourceElement", "source"], ["HTMLTimeElement", "time"], ["HTMLTrackElement", "track"]].forEach(function (p) {
        named(p[0], H, called(H, p[1]));
      });
    }
    var R = global.CSSRule;
    if (R) {
      var ruleOf = function (kinds) { return function (o) { return o instanceof R && kinds.indexOf(o.type) >= 0; }; };
      named("CSSStyleRule", R, ruleOf([1]));
      named("CSSImportRule", R, ruleOf([3]));
      named("CSSGroupingRule", R, ruleOf([4, 12]));
      named("CSSConditionRule", global.CSSGroupingRule, ruleOf([4, 12]));
      named("CSSMediaRule", global.CSSConditionRule, ruleOf([4]));
      named("CSSSupportsRule", global.CSSConditionRule, ruleOf([12]));
      named("CSSFontFaceRule", R, ruleOf([5]));
      named("CSSPageRule", R, ruleOf([6]));
      named("CSSKeyframesRule", R, ruleOf([7]));
      named("CSSKeyframeRule", R, ruleOf([8]));
      named("CSSNamespaceRule", R, ruleOf([10]));
    }
    named("CSSRuleList", null, null);
    named("MediaList", null, null);
    named("MediaQueryList", global.EventTarget, function (o) { return o && typeof o.media === "string" && typeof o.matches === "boolean" && typeof o.addListener === "function"; });
    named("FileList", null, function (o) { return o && typeof o.item === "function" && typeof o.length === "number" && global.File && (o.length === 0 ? "0" in o === false && !Array.isArray(o) && typeof o.namedItem === "undefined" && typeof o.forEach === "undefined" : o[0] instanceof global.File); });
    named("DOMRectList", null, null);
    named("DOMStringList", null, null);
    named("DataTransferItem", null, null);
    named("DataTransferItemList", null, null);
    named("HTMLOptionsCollection", global.HTMLCollection, null);
    named("ValidityState", null, function (o) { return o && typeof o.valueMissing === "boolean" && typeof o.valid === "boolean"; });
    named("VisualViewport", global.EventTarget, function (o) { return o && o === global.visualViewport; });
    named("XMLDocument", global.Document, null);
    named("IdleDeadline", null, function (o) { return o && typeof o.timeRemaining === "function" && typeof o.didTimeout === "boolean"; });
    var PE = global.PerformanceEntry;
    if (PE) {
      var entryOf = function (kind) { return function (o) { return o instanceof PE && o.entryType === kind; }; };
      named("PerformanceMark", PE, entryOf("mark"));
      named("PerformanceMeasure", PE, entryOf("measure"));
      named("PerformanceResourceTiming", PE, function (o) { return o instanceof PE && (o.entryType === "resource" || o.entryType === "navigation"); });
      named("PerformanceNavigationTiming", global.PerformanceResourceTiming, entryOf("navigation"));
      named("PerformancePaintTiming", PE, entryOf("paint"));
    }
    named("PerformanceObserverEntryList", null, null);
    if (typeof global.MediaQueryListEvent === "undefined" && global.Event) {
      class MediaQueryListEvent extends global.Event {
        constructor(type, init) {
          super(type, init);
          hidden(this, "media", init && init.media !== undefined ? String(init.media) : "");
          hidden(this, "matches", !!(init && init.matches));
        }
      }
      define("MediaQueryListEvent", MediaQueryListEvent);
    }
    if (typeof global.FormDataEvent === "undefined" && global.Event && global.FormData) {
      class FormDataEvent extends global.Event {
        constructor(type, init) {
          if (!init || !(init.formData instanceof global.FormData)) throw new TypeError("A FormDataEvent has a FormData");
          super(type, init);
          hidden(this, "formData", init.formData);
        }
      }
      define("FormDataEvent", FormDataEvent);
    }
  })();

  nameClass("Location", global.location);
  // navigator.credentials and PublicKeyCredential: here, and saying there's nothing to sign in with
  // (no passkeys, no stored passwords), which is what a page asks before it offers them. Pages
  // written for today's browsers ask without looking whether the classes are there.
  if (global.navigator && !("credentials" in global.navigator)) {
    var noCredentials = function () {
      return Promise.reject(new global.DOMException("The operation is not supported.", "NotSupportedError"));
    };
    class Credential {
      constructor() { throw new TypeError("Illegal constructor"); }
      static isConditionalMediationAvailable() { return Promise.resolve(false); }
    }
    class PublicKeyCredential extends Credential {
      static isUserVerifyingPlatformAuthenticatorAvailable() { return Promise.resolve(false); }
      static isConditionalMediationAvailable() { return Promise.resolve(false); }
      static getClientCapabilities() { return Promise.resolve({}); }
    }
    class CredentialsContainer {
      get() { return Promise.resolve(null); }
      create() { return noCredentials(); }
      store() { return noCredentials(); }
      preventSilentAccess() { return Promise.resolve(undefined); }
    }
    define("Credential", Credential);
    define("PublicKeyCredential", PublicKeyCredential);
    define("CredentialsContainer", CredentialsContainer);
    hidden(global.navigator, "credentials", new CredentialsContainer());
  }
  nameClass("Navigator", global.navigator);
  nameClass("Screen", global.screen);
  nameClass("Storage", global.localStorage);
  nameClass("Performance", global.performance);

  if (typeof global.Option === "undefined") {
    hidden(global, "Option", function Option(text, value, defaultSelected, selected) {
      var o = global.document.createElement("option");
      if (text !== undefined) o.textContent = String(text);
      if (value !== undefined) o.setAttribute("value", String(value));
      if (defaultSelected) o.setAttribute("selected", "");
      return o;
    });
    // (as Chrome's: Option.prototype is HTMLOptionElement's, so a new Option() is instanceof Option)
    if (global.HTMLOptionElement) global.Option.prototype = global.HTMLOptionElement.prototype;
  }
  // (and the native Image's is HTMLImageElement's)
  if (typeof global.Image === "function" && global.HTMLImageElement && !Object.prototype.hasOwnProperty.call(global.Image, "prototype"))
    Object.defineProperty(global.Image, "prototype", { value: global.HTMLImageElement.prototype });
  // (new Audio(src) is the media section's, below)
  if (typeof global.visualViewport === "undefined") {
    var vv = new EventTarget();
    Object.defineProperties(vv, {
      width: { get: function () { return global.innerWidth; }, enumerable: true },
      height: { get: function () { return global.innerHeight; }, enumerable: true },
      offsetLeft: { value: 0, enumerable: true }, offsetTop: { value: 0, enumerable: true },
      pageLeft: { get: function () { return global.scrollX || 0; }, enumerable: true },
      pageTop: { get: function () { return global.scrollY || 0; }, enumerable: true },
      scale: { value: 1, enumerable: true }
    });
    vv.onresize = null; vv.onscroll = null;
    hidden(global, "visualViewport", vv);
  }
  if (typeof global.BroadcastChannel === "undefined") {
    class BroadcastChannel extends EventTarget {
      constructor(name) { super(); hidden(this, "_name", String(name)); this.onmessage = null; this.onmessageerror = null; }
      get name() { return this._name; }
      postMessage() { }
      close() { }
    }
    define("BroadcastChannel", BroadcastChannel);
  }

  // ---- URLs in attributes ----
  // a.href, img.src and the others give the attribute as a whole URL, resolved against the
  // document's base (its first <base href>, else its own URL), or as written when it isn't one;
  // and <a> and <area> give the parts of theirs (protocol, host, pathname ...), which set the
  // attribute when they're set, as URL's do.

  function documentBase(d) {
    var url = d.URL || global.location.href;
    var head = d.head;
    var base = head ? head.querySelector("base[href]") : null;
    if (base) {
      try { return new global.URL(base.getAttribute("href"), url).href; } catch (e) { }
    }
    return url;
  }
  function resolved(el, attr) {
    var v = el.getAttribute(attr);
    if (v === null) return null;
    try { return new global.URL(v, documentBase(el.ownerDocument || global.document)); } catch (e) { return v; }
  }
  function urlProperty(proto, prop, attr, missing) {
    if (!proto) return;
    Object.defineProperty(proto, prop, {
      get: function () {
        var u = resolved(this, attr);
        if (u === null) return missing ? missing(this) : "";
        return typeof u === "string" ? u : u.href;
      },
      set: function (v) { this.setAttribute(attr, String(v)); },
      enumerable: true, configurable: true
    });
  }
  [["HTMLAnchorElement", "href"], ["HTMLAreaElement", "href"], ["HTMLLinkElement", "href"],
   ["HTMLScriptElement", "src"], ["HTMLImageElement", "src"], ["HTMLIFrameElement", "src"],
   ["HTMLInputElement", "src"], ["HTMLVideoElement", "src"], ["HTMLAudioElement", "src"],
   ["HTMLSourceElement", "src"], ["HTMLEmbedElement", "src"], ["HTMLTrackElement", "src"],
   ["HTMLVideoElement", "poster"], ["HTMLObjectElement", "data"],
   ["HTMLInputElement", "formAction", "formaction"], ["HTMLButtonElement", "formAction", "formaction"]
  ].forEach(function (r) {
    var C = global[r[0]];
    urlProperty(C && C.prototype, r[1], r[2] || r[1]);
  });
  // (a form without an action sends to its document's URL)
  if (global.HTMLFormElement) {
    urlProperty(global.HTMLFormElement.prototype, "action", "action", function (form) {
      return (form.ownerDocument || global.document).URL;
    });
  }

  // element.hasAttributeNS(namespace, name)
  if (global.Element && !global.Element.prototype.hasAttributeNS) {
    hidden(global.Element.prototype, "hasAttributeNS", function hasAttributeNS(ns, name) {
      return this.getAttributeNS(ns, name) !== null;
    });
  }

  // element.part, and a link's relList: DOMTokenLists of an attribute's words (classList is the
  // engine's own). Shoelace's icons mark their <svg> with part.add("svg") and stop if it's missing.
  if (global.Element && !Object.getOwnPropertyDescriptor(global.Element.prototype, "part")) {
    var attrWords = function (el, attr) {
      var v = el.getAttribute(attr), out = [];
      if (v) v.split(/[ \t\n\f\r]+/).forEach(function (w) { if (w && out.indexOf(w) < 0) out.push(w); });
      return out;
    };
    var tokenOf = function (t) {
      t = String(t);
      if (t === "") throw new DOMException("The token provided must not be empty.", "SyntaxError");
      if (/[ \t\n\f\r]/.test(t)) throw new DOMException("The token provided ('" + t + "') contains HTML space characters, which are not valid in tokens.", "InvalidCharacterError");
      return t;
    };
    var AttrTokens = function (el, attr) { hidden(this, "_el", el); hidden(this, "_attr", attr); };
    AttrTokens.prototype = Object.create(global.DOMTokenList ? global.DOMTokenList.prototype : Object.prototype);
    var tp = AttrTokens.prototype;
    var keep = function (self, list) { self._el.setAttribute(self._attr, list.join(" ")); };
    Object.defineProperty(tp, "length", { get: function () { return attrWords(this._el, this._attr).length; }, configurable: true });
    Object.defineProperty(tp, "value", {
      get: function () { var v = this._el.getAttribute(this._attr); return v === null ? "" : v; },
      set: function (v) { this._el.setAttribute(this._attr, String(v)); }, configurable: true
    });
    hidden(tp, "item", function (i) { var l = attrWords(this._el, this._attr); i = Math.floor(Number(i)); return i >= 0 && i < l.length ? l[i] : null; });
    hidden(tp, "contains", function (t) { return attrWords(this._el, this._attr).indexOf(String(t)) >= 0; });
    hidden(tp, "add", function () {
      var l = attrWords(this._el, this._attr);
      for (var i = 0; i < arguments.length; i++) { var t = tokenOf(arguments[i]); if (l.indexOf(t) < 0) l.push(t); }
      keep(this, l);
    });
    hidden(tp, "remove", function () {
      var l = attrWords(this._el, this._attr);
      for (var i = 0; i < arguments.length; i++) { var k = l.indexOf(tokenOf(arguments[i])); if (k >= 0) l.splice(k, 1); }
      keep(this, l);
    });
    hidden(tp, "toggle", function (t, force) {
      t = tokenOf(t);
      var has = this.contains(t);
      if (has && force !== true) { this.remove(t); return false; }
      if (!has && force !== false) { this.add(t); return true; }
      return has;
    });
    hidden(tp, "replace", function (a, b) {
      a = tokenOf(a); b = tokenOf(b);
      var l = attrWords(this._el, this._attr), k = l.indexOf(a);
      if (k < 0) return false;
      if (l.indexOf(b) >= 0 && l.indexOf(b) !== k) l.splice(k, 1); else l[k] = b;
      keep(this, l);
      return true;
    });
    hidden(tp, "supports", function () { return true; });
    hidden(tp, "toString", function () { return this.value; });
    hidden(tp, "forEach", function (fn, self) { var l = attrWords(this._el, this._attr); for (var i = 0; i < l.length; i++) fn.call(self, l[i], i, this); });
    hidden(tp, Symbol.iterator, function () { return attrWords(this._el, this._attr)[Symbol.iterator](); });
    var tokensOf = function (attr, key) {
      return {
        get: function () { if (!this[key]) hidden(this, key, new AttrTokens(this, attr)); return this[key]; },
        set: function (v) { this.setAttribute(attr, String(v)); }, configurable: true, enumerable: true
      };
    };
    Object.defineProperty(global.Element.prototype, "part", tokensOf("part", "_partList"));
    ["HTMLAnchorElement", "HTMLAreaElement", "HTMLLinkElement"].forEach(function (k) {
      if (global[k] && !Object.getOwnPropertyDescriptor(global[k].prototype, "relList")) Object.defineProperty(global[k].prototype, "relList", tokensOf("rel", "_relList"));
    });
  }

  // node.isEqualNode(other): the same kind of node, saying the same, with equal children
  if (global.Node && !global.Node.prototype.isEqualNode) {
    var equalNodes = function (a, b) {
      if (a.nodeType !== b.nodeType) return false;
      switch (a.nodeType) {
        case 1:
          if (a.namespaceURI !== b.namespaceURI || a.prefix !== b.prefix || a.localName !== b.localName) return false;
          if (a.attributes.length !== b.attributes.length) return false;
          for (var i = 0; i < a.attributes.length; i++) {
            var at = a.attributes[i];
            if (b.getAttributeNS(at.namespaceURI, at.localName) !== at.value) return false;
          }
          break;
        case 3: case 4: case 8:
          if (a.data !== b.data) return false;
          break;
        case 7:
          if (a.target !== b.target || a.data !== b.data) return false;
          break;
        case 10:
          if (a.name !== b.name || a.publicId !== b.publicId || a.systemId !== b.systemId) return false;
          break;
      }
      var ak = a.childNodes, bk = b.childNodes;
      if (ak.length !== bk.length) return false;
      for (var k = 0; k < ak.length; k++) if (!equalNodes(ak[k], bk[k])) return false;
      return true;
    };
    hidden(global.Node.prototype, "isEqualNode", function isEqualNode(other) {
      if (other === null || other === undefined) return false;
      if (!(other instanceof global.Node)) throw new TypeError("isEqualNode takes a Node");
      return equalNodes(this, other);
    });
  }

  // an <img>'s state, where page/bind.phi hasn't given it (complete, naturalWidth and naturalHeight
  // are its, from PageHost.picture): its picture is the browser's to draw, so as far as a script
  // can tell it has come once asked for (its load event says so), with no size of its own to report
  if (global.HTMLImageElement) {
    var imgProto = global.HTMLImageElement.prototype;
    [["complete", function () { return true; }], ["naturalWidth", function () { return 0; }],
     ["naturalHeight", function () { return 0; }], ["currentSrc", function () { return this.src; }]
    ].forEach(function (p) {
      if (!Object.getOwnPropertyDescriptor(imgProto, p[0])) {
        Object.defineProperty(imgProto, p[0], { get: p[1], enumerable: true, configurable: true });
      }
    });
    // decode(): once its picture's in (at once if it's complete); no src, or a picture that
    // couldn't be had, is an EncodingError, as in Chrome
    if (!imgProto.decode) hidden(imgProto, "decode", function decode() {
      var img = this;
      return new Promise(function (ok, no) {
        var bad = function () { no(new DOMException("The source image cannot be decoded.", "EncodingError")); };
        if (!img.getAttribute("src") && !img.getAttribute("srcset")) return bad();
        if (img.complete) return ok();
        var done = function (e) {
          img.removeEventListener("load", done);
          img.removeEventListener("error", done);
          if (e.type === "load") ok(); else bad();
        };
        img.addEventListener("load", done);
        img.addEventListener("error", done);
      });
    });
  }

  ["HTMLAnchorElement", "HTMLAreaElement"].forEach(function (name) {
    var C = global[name];
    if (!C) return;
    var proto = C.prototype;
    ["protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"].forEach(function (part) {
      Object.defineProperty(proto, part, {
        get: function () {
          var u = resolved(this, "href");
          if (u === null || typeof u === "string") return part === "protocol" ? ":" : "";
          return u[part];
        },
        set: function (v) {
          var u = resolved(this, "href");
          if (u === null || typeof u === "string") return;
          u[part] = v;
          this.setAttribute("href", u.href);
        },
        enumerable: true, configurable: true
      });
    });
    Object.defineProperty(proto, "origin", {
      get: function () {
        var u = resolved(this, "href");
        return u === null || typeof u === "string" ? "" : u.origin;
      },
      enumerable: true, configurable: true
    });
    hidden(proto, "toString", function toString() { return this.href; });
  });
  if (global.HTMLAnchorElement && !Object.getOwnPropertyDescriptor(global.HTMLAnchorElement.prototype, "text")) {
    Object.defineProperty(global.HTMLAnchorElement.prototype, "text", {
      get: function () { return this.textContent; },
      set: function (v) { this.textContent = v; },
      enumerable: true, configurable: true
    });
  }

  // A <script>'s text: what its text nodes hold, and setting it is setting its text. jQuery runs
  // every script it's handed this way (a page's HTML put in with .html() or .append(), a script it
  // fetched): script.text = code, then into the document. Without it nothing ran, silently.
  if (global.HTMLScriptElement) {
    if (!Object.getOwnPropertyDescriptor(global.HTMLScriptElement.prototype, "text")) {
      Object.defineProperty(global.HTMLScriptElement.prototype, "text", {
        get: function () {
          var out = "";
          for (var c = this.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) out += c.data;
          return out;
        },
        set: function (v) { this.textContent = v === null || v === undefined ? "" : String(v); },
        enumerable: true, configurable: true
      });
    }
    ["async", "defer", "noModule"].forEach(function (k) {
      if (Object.getOwnPropertyDescriptor(global.HTMLScriptElement.prototype, k)) return;
      var attr = k.toLowerCase();
      Object.defineProperty(global.HTMLScriptElement.prototype, k, {
        get: function () { return this.hasAttribute(attr); },
        set: function (v) { if (v) this.setAttribute(attr, ""); else this.removeAttribute(attr); },
        enumerable: true, configurable: true
      });
    });
  }
  if (global.HTMLTitleElement && !Object.getOwnPropertyDescriptor(global.HTMLTitleElement.prototype, "text")) {
    Object.defineProperty(global.HTMLTitleElement.prototype, "text", {
      get: function () { return this.textContent; },
      set: function (v) { this.textContent = v; },
      enumerable: true, configurable: true
    });
  }

  // ---- forms ----
  // A form's fields: form.elements (in order, and by name or id), form.length, and each field's
  // own .form. form.email is the field of that name too, before anything of the form's own: the
  // page's binding looks for it (PageBind.FormHookGet), and asks %radioList for the list when
  // several share the name. submit() and requestSubmit() send the form as its method and enctype
  // say (and its submitter's formaction, formmethod and formenctype): a GET to its address with the
  // fields after a ?, a POST through the host (%post) as application/x-www-form-urlencoded,
  // multipart/form-data or text/plain; reset() puts back what the page wrote. Not kept: files in a
  // multipart form, validation (checkValidity says yes), fields tied to a form by a form="id" attribute from outside it, and
  // a checkbox's or radio button's first state once a script has changed it (checked is its
  // attribute here, so reset() finds it as it is now).
  var LISTED = { BUTTON: 1, FIELDSET: 1, INPUT: 1, OBJECT: 1, OUTPUT: 1, SELECT: 1, TEXTAREA: 1 };
  function formControls(form) {
    var out = [], all = global.Element.prototype.getElementsByTagName.call(form, "*");
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (LISTED[e.tagName] && !(e.tagName === "INPUT" && (e.getAttribute("type") || "").toLowerCase() === "image")) out.push(e);
    }
    return out;
  }
  class RadioNodeList {
    get value() {
      for (var i = 0; i < this.length; i++) {
        var e = this[i];
        if (e.tagName === "INPUT" && (e.getAttribute("type") || "").toLowerCase() === "radio" && e.checked) return e.value === "" && !e.hasAttribute("value") ? "on" : e.value;
      }
      return "";
    }
    set value(v) {
      v = String(v);
      for (var i = 0; i < this.length; i++) {
        var e = this[i];
        if (e.tagName === "INPUT" && (e.getAttribute("type") || "").toLowerCase() === "radio" && (e.value === v || (v === "on" && !e.hasAttribute("value")))) { e.checked = true; return; }
      }
    }
    item(i) { return this[i] || null; }
    forEach(fn, me) { for (var i = 0; i < this.length; i++) fn.call(me, this[i], i, this); }
    [Symbol.iterator]() { return Array.prototype.slice.call(this)[Symbol.iterator](); }
  }
  define("RadioNodeList", RadioNodeList);
  class HTMLFormControlsCollection {
    item(i) { return this[i] || null; }
    namedItem(name) { return namedIn(Array.prototype.slice.call(this), String(name)); }
    [Symbol.iterator]() { return Array.prototype.slice.call(this)[Symbol.iterator](); }
  }
  define("HTMLFormControlsCollection", HTMLFormControlsCollection);
  function listOf(proto, items) {
    var list = Object.create(proto);
    for (var i = 0; i < items.length; i++) list[i] = items[i];
    hidden(list, "length", items.length);
    return list;
  }
  function namedIn(items, name) {
    var found = items.filter(function (e) { return e.id === name || e.getAttribute("name") === name; });
    if (!found.length) return null;
    return found.length === 1 ? found[0] : listOf(RadioNodeList.prototype, found);
  }
  hidden(global, "%radioList", function (form, name) { return namedIn(formControls(form), String(name)); });
  if (global.HTMLFormElement) {
    var formProto = global.HTMLFormElement.prototype;
    Object.defineProperty(formProto, "elements", {
      get: function () {
        var items = formControls(this), list = listOf(HTMLFormControlsCollection.prototype, items), seen = {};
        items.forEach(function (e) {
          [e.id, e.getAttribute("name")].forEach(function (k) {
            if (k && !seen[k] && !(k in list)) { seen[k] = 1; hidden(list, k, namedIn(items, k)); }
          });
        });
        return list;
      },
      enumerable: true, configurable: true
    });
    Object.defineProperty(formProto, "length", { get: function () { return formControls(this).length; }, enumerable: true, configurable: true });
    [["name", "name", ""], ["target", "target", ""], ["acceptCharset", "accept-charset", ""], ["autocomplete", "autocomplete", "on"],
      ["method", "method", "get"], ["enctype", "enctype", "application/x-www-form-urlencoded"], ["encoding", "enctype", "application/x-www-form-urlencoded"]].forEach(function (p) {
      // (method and enctype say what a form without them does, not nothing)
      if (p[2] === "" && Object.getOwnPropertyDescriptor(formProto, p[0])) return;
      Object.defineProperty(formProto, p[0], {
        get: function () { var v = this.getAttribute(p[1]); return v === null ? p[2] : p[0] === "method" ? (/^(post|dialog)$/i.test(v) ? v.toLowerCase() : "get") : v; },
        set: function (v) { this.setAttribute(p[1], String(v)); },
        enumerable: true, configurable: true
      });
    });
    Object.defineProperty(formProto, "noValidate", {
      get: function () { return this.hasAttribute("novalidate"); },
      set: function (v) { if (v) this.setAttribute("novalidate", ""); else this.removeAttribute("novalidate"); },
      enumerable: true, configurable: true
    });
    hidden(formProto, "checkValidity", function checkValidity() { return true; });
    hidden(formProto, "reportValidity", function reportValidity() { return true; });
    var postNative = global["%post"];
    delete global["%post"];
    var formAttr = function (form, submitter, name, own) {
      var v = submitter && submitter.getAttribute && submitter.getAttribute(name);
      if (v !== null && v !== undefined) return v;
      return form.getAttribute(own) || "";
    };
    var goForm = function (form, submitter) {
      var method = String(formAttr(form, submitter, "formmethod", "method") || "get").toLowerCase();
      if (method === "dialog") {
        var d = form.closest && form.closest("dialog");
        if (d && d.close) d.close(submitter && submitter.value !== undefined ? String(submitter.value) : undefined);
        return;
      }
      var to = new global.URL(formAttr(form, submitter, "formaction", "action"), global.document.baseURI || global.location.href);
      // (each entry's name and value, a file's as its name but in multipart, where it's a file)
      var list = [];
      new FormData(form, submitter).forEach(function (value, key) {
        if (typeof value === "string") list.push([key, value]);
        else list.push([key, String(value.name || ""), value]);
      });
      if (method !== "post") {
        var pairs = new global.URLSearchParams();
        list.forEach(function (kv) { pairs.append(kv[0], kv[1]); });
        to.search = pairs.toString();
        global.location.href = to.href;
        return;
      }
      var enctype = String(formAttr(form, submitter, "formenctype", "enctype")).toLowerCase();
      var type, body;
      if (enctype === "multipart/form-data") {
        var boundary = "----PhiFormBoundary" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        var esc = function (s) { return String(s).replace(/\r\n|\r|\n/g, "%0D%0A").replace(/"/g, "%22"); };
        body = "";
        list.forEach(function (kv) {
          if (kv[2]) {
            // (a file's bytes as UTF-8 text, as the body is one; an empty one, none chosen, as Chrome sends it)
            var file = kv[2];
            var bytes = file._bytes && file._bytes.length ? new TextDecoder().decode(file._bytes) : "";
            body += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + esc(kv[0]) + "\"; filename=\"" + esc(kv[1]) + "\"\r\nContent-Type: " + (file.type || "application/octet-stream") + "\r\n\r\n" + bytes + "\r\n";
            return;
          }
          body += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + esc(kv[0]) + "\"\r\n\r\n" + String(kv[1]).replace(/\r\n|\r|\n/g, "\r\n") + "\r\n";
        });
        body += "--" + boundary + "--\r\n";
        type = "multipart/form-data; boundary=" + boundary;
      } else if (enctype === "text/plain") {
        body = list.map(function (kv) { return kv[0] + "=" + kv[1] + "\r\n"; }).join("");
        type = "text/plain";
      } else {
        var form_pairs = new global.URLSearchParams();
        list.forEach(function (kv) { form_pairs.append(kv[0], kv[1]); });
        body = form_pairs.toString();
        type = "application/x-www-form-urlencoded";
      }
      if (!postNative || !postNative(to.href, type, body)) {
        if (global.console) global.console.warn("form.submit(): this browser can't send a POST");
      }
    };
    hidden(formProto, "submit", function submit() { goForm(this, null); });
    hidden(formProto, "requestSubmit", function requestSubmit(submitter) {
      var Ev = global.SubmitEvent || global.Event;
      if (this.dispatchEvent(new Ev("submit", { bubbles: true, cancelable: true, submitter: submitter || null }))) goForm(this, submitter || null);
    });
    hidden(formProto, "reset", function reset() {
      if (!this.dispatchEvent(new global.Event("reset", { bubbles: true, cancelable: true }))) return;
      formControls(this).forEach(function (e) {
        if (e.tagName === "INPUT") {
          var type = (e.getAttribute("type") || "").toLowerCase();
          if (type === "checkbox" || type === "radio") e.checked = e.hasAttribute("checked");
          else if (type !== "submit" && type !== "button" && type !== "reset" && type !== "hidden" && type !== "file") e.value = e.getAttribute("value") || "";
        } else if (e.tagName === "TEXTAREA") {
          e.value = e.textContent;
        } else if (e.tagName === "SELECT" && e.options) {
          for (var i = 0; i < e.options.length; i++) e.options[i].selected = e.options[i].hasAttribute("selected");
        }
      });
    });
  }
  ["HTMLInputElement", "HTMLSelectElement", "HTMLTextAreaElement", "HTMLButtonElement", "HTMLFieldSetElement", "HTMLOutputElement",
    "HTMLOptionElement", "HTMLLabelElement", "HTMLObjectElement", "HTMLLegendElement"].forEach(function (name) {
    var C = global[name];
    if (!C || Object.getOwnPropertyDescriptor(C.prototype, "form")) return;
    Object.defineProperty(C.prototype, "form", {
      get: function () {
        var id = this.getAttribute("form");
        if (id !== null && name !== "HTMLOptionElement" && name !== "HTMLLabelElement" && name !== "HTMLLegendElement") {
          var f = global.document.getElementById(id);
          return f && f.tagName === "FORM" ? f : null;
        }
        return this.closest ? this.closest("form") : null;
      },
      enumerable: true, configurable: true
    });
  });

  // ---- document.domain ----
  // its URL's host (none for a document with an opaque origin); setting it to the host or one of
  // the domains above it is taken, as it was when that relaxed the same-origin rule, and else refused
  if (global.Document && !Object.getOwnPropertyDescriptor(global.Document.prototype, "domain")) {
    Object.defineProperty(global.Document.prototype, "domain", {
      get: function () {
        if (this._domain !== undefined) return this._domain;
        try {
          var u = new global.URL(this.URL);
          return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "file:" ? u.hostname : "";
        } catch (e) { return ""; }
      },
      set: function (v) {
        v = String(v).toLowerCase();
        var now = this.domain;
        if (now === "" || !(v === now || now.slice(-(v.length + 1)) === "." + v)) {
          throw new DOMException("'" + v + "' is not a suffix of '" + now + "'.", "SecurityError");
        }
        if (v !== now && v.indexOf(".") < 0) {
          throw new DOMException("'" + v + "' is a top-level domain.", "SecurityError");
        }
        hidden(this, "_domain", v);
      },
      enumerable: true, configurable: true
    });
  }

  // ---- XMLHttpRequest, made of fetch ----
  // Its states and events as the standard has them, its request headers and body, and its answer
  // as text, JSON, an ArrayBuffer, a Blob or a document. Not kept: waiting for the answer
  // (open(method, url, false) answers later all the same), and progress events while sending.

  var xhrEvents = ["readystatechange", "loadstart", "progress", "abort", "error", "load", "timeout", "loadend"];
  class XMLHttpRequestEventTarget extends EventTarget {
    constructor() {
      super();
      if (new.target === XMLHttpRequestEventTarget) throw new TypeError("Illegal constructor");
    }
  }
  class XMLHttpRequestUpload extends XMLHttpRequestEventTarget {
    constructor(key) {
      if (key !== xhrEvents) throw new TypeError("Illegal constructor");
      super();
      for (var i = 1; i < xhrEvents.length; i++) this["on" + xhrEvents[i]] = null;
    }
  }
  function xhrState(name) {
    return new DOMException("Failed to execute '" + name + "' on 'XMLHttpRequest': the object's state must be OPENED.", "InvalidStateError");
  }
  class XMLHttpRequest extends XMLHttpRequestEventTarget {
    constructor() {
      super();
      for (var i = 0; i < xhrEvents.length; i++) this["on" + xhrEvents[i]] = null;
      hidden(this, "_x", {
        state: 0, sent: false, method: "GET", url: "", headers: new Headers(), status: 0, statusText: "",
        answer: new Headers(), responseURL: "", type: "", text: "", buffer: null, parsed: undefined,
        timeout: 0, credentials: false, control: null, turn: 0, upload: new XMLHttpRequestUpload(xhrEvents)
      });
    }
    get readyState() { return this._x.state; }
    get status() { return this._x.status; }
    get statusText() { return this._x.statusText; }
    get responseURL() { return this._x.responseURL; }
    get upload() { return this._x.upload; }
    get timeout() { return this._x.timeout; }
    set timeout(v) { this._x.timeout = Math.max(0, Number(v) || 0); }
    get withCredentials() { return this._x.credentials; }
    set withCredentials(v) { this._x.credentials = !!v; }
    get responseType() { return this._x.type; }
    set responseType(v) {
      v = String(v);
      if (["", "arraybuffer", "blob", "document", "json", "text"].indexOf(v) < 0) return;
      if (this._x.state === 3 || this._x.state === 4) {
        throw new DOMException("The response type can't be set once loading has started.", "InvalidStateError");
      }
      this._x.type = v;
    }
    get responseText() {
      var x = this._x;
      if (x.type !== "" && x.type !== "text") {
        throw new DOMException("responseText is only there when responseType is '' or 'text' (it is '" + x.type + "')", "InvalidStateError");
      }
      return x.state === 3 || x.state === 4 ? x.text : "";
    }
    get response() {
      var x = this._x;
      if (x.type === "" || x.type === "text") return x.state === 3 || x.state === 4 ? x.text : "";
      if (x.state !== 4 || x.status === 0) return null;
      if (x.parsed === undefined) {
        if (x.type === "json") {
          try { x.parsed = JSON.parse(x.text); } catch (e) { x.parsed = null; }
        } else if (x.type === "arraybuffer") {
          x.parsed = x.buffer;
        } else if (x.type === "blob") {
          x.parsed = new Blob([x.buffer], { type: x.answer.get("content-type") || "" });
        } else {
          x.parsed = this._document();
        }
      }
      return x.parsed;
    }
    get responseXML() {
      var x = this._x;
      if (x.type !== "" && x.type !== "document") {
        throw new DOMException("responseXML is only there when responseType is '' or 'document'", "InvalidStateError");
      }
      if (x.state !== 4 || x.status === 0) return null;
      if (x.parsed === undefined) x.parsed = this._document();
      return x.parsed;
    }
    _document() {
      var kind = (this._x.answer.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (kind !== "text/html" && kind !== "text/xml" && kind !== "application/xml" && !/\+xml$/.test(kind)) {
        return null;
      }
      try { return new DOMParser().parseFromString(this._x.text, kind === "text/html" ? "text/html" : "application/xml"); } catch (e) { return null; }
    }
    open(method, url) {
      if (arguments.length < 2) throw new TypeError("Failed to execute 'open' on 'XMLHttpRequest': 2 arguments required.");
      method = String(method);
      var upper = method.toUpperCase();
      if (["DELETE", "GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH"].indexOf(upper) >= 0) method = upper;
      if (upper === "CONNECT" || upper === "TRACE" || upper === "TRACK") {
        throw new DOMException("'" + method + "' HTTP method is unsupported.", "SecurityError");
      }
      var full;
      try { full = new URL(String(url), documentBase(global.document)).href; } catch (e) {
        throw new DOMException("Failed to execute 'open' on 'XMLHttpRequest': Invalid URL", "SyntaxError");
      }
      var x = this._x;
      if (x.control) x.control.abort();
      x.control = null;
      x.turn++;
      x.method = method; x.url = full; x.headers = new Headers(); x.sent = false;
      x.status = 0; x.statusText = ""; x.answer = new Headers(); x.responseURL = "";
      x.text = ""; x.buffer = null; x.parsed = undefined;
      if (x.state !== 1) {
        x.state = 1;
        this._fire("readystatechange");
      }
    }
    setRequestHeader(name, value) {
      var x = this._x;
      if (x.state !== 1 || x.sent) throw xhrState("setRequestHeader");
      x.headers.append(name, value);
    }
    getResponseHeader(name) {
      if (this._x.state < 2) return null;
      return this._x.answer.get(name);
    }
    getAllResponseHeaders() {
      if (this._x.state < 2) return "";
      var text = "";
      this._x.answer.forEach(function (v, k) { text += k + ": " + v + "\r\n"; });
      return text;
    }
    overrideMimeType(type) {
      if (this._x.state === 3 || this._x.state === 4) throw new DOMException("overrideMimeType must come before the answer", "InvalidStateError");
    }
    send(body) {
      var x = this._x;
      if (x.state !== 1 || x.sent) throw xhrState("send");
      var init = { method: x.method, headers: x.headers, credentials: x.credentials ? "include" : "same-origin" };
      if (x.method !== "GET" && x.method !== "HEAD" && body !== undefined && body !== null) {
        if (body instanceof global.Document) {
          body = body.documentElement ? body.documentElement.outerHTML : "";
          if (!x.headers.has("content-type")) x.headers.set("content-type", "application/xml;charset=UTF-8");
        }
        init.body = body;
      }
      x.sent = true;
      var control = new AbortController();
      x.control = control;
      init.signal = control.signal;
      var turn = x.turn;
      var self = this;
      this._fire("loadstart", 0, 0, false);
      if (x.timeout > 0) {
        setTimeout(function () {
          if (x.turn !== turn || x.state === 4) return;
          control.abort();
          self._failed("timeout");
        }, x.timeout);
      }
      var binary = x.type === "arraybuffer" || x.type === "blob";
      fetch(x.url, init).then(function (r) {
        if (x.turn !== turn) return;
        x.status = r.status; x.statusText = r.statusText; x.answer = r.headers; x.responseURL = r.url;
        x.state = 2;
        self._fire("readystatechange");
        return (binary ? r.arrayBuffer() : r.text()).then(function (v) {
          if (x.turn !== turn) return;
          var n;
          if (binary) { x.buffer = v; n = v.byteLength; } else { x.text = v; n = v.length; }
          x.state = 3;
          self._fire("readystatechange");
          self._fire("progress", n, n, true);
          x.state = 4;
          x.sent = false;
          x.control = null;
          self._fire("readystatechange");
          self._fire("load", n, n, true);
          self._fire("loadend", n, n, true);
        });
      }).catch(function (e) {
        if (x.turn !== turn) return;
        self._failed("error");
      });
    }
    abort() {
      var x = this._x;
      if (x.control) x.control.abort();
      x.control = null;
      var busy = (x.state === 1 && x.sent) || x.state === 2 || x.state === 3;
      x.turn++;
      if (busy) this._failed("abort");
      if (x.state === 4) {
        x.state = 0;
        x.status = 0; x.statusText = "";
      }
    }
    _failed(type) {
      var x = this._x;
      x.turn++;
      x.state = 4; x.sent = false; x.control = null;
      x.status = 0; x.statusText = ""; x.answer = new Headers(); x.text = ""; x.buffer = null; x.parsed = undefined;
      this._fire("readystatechange");
      this._fire(type, 0, 0, false);
      this._fire("loadend", 0, 0, false);
    }
    _fire(type, loaded, total, computable) {
      var e = type === "readystatechange" ? new Event(type)
        : new ProgressEvent(type, { loaded: loaded || 0, total: total || 0, lengthComputable: !!computable });
      this.dispatchEvent(e);
    }
  }
  ["UNSENT", "OPENED", "HEADERS_RECEIVED", "LOADING", "DONE"].forEach(function (name, i) {
    Object.defineProperty(XMLHttpRequest, name, { value: i, enumerable: true });
    Object.defineProperty(XMLHttpRequest.prototype, name, { value: i, enumerable: true });
  });
  hidden(global, "XMLHttpRequestEventTarget", XMLHttpRequestEventTarget);
  hidden(global, "XMLHttpRequestUpload", XMLHttpRequestUpload);
  hidden(global, "XMLHttpRequest", XMLHttpRequest);

  // ---- Web Animations: element.animate(), getAnimations() ----
  // Nothing on the page moves here: an animation keeps time all the same, so what a script waits
  // for comes when it would. It runs for its delay, duration times iterations and endDelay, then
  // is finished: its finished promise resolves and finish fires (one that repeats for ever never
  // is); cancel() rejects the promise (marked handled) and fires cancel. Its keyframes are kept for
  // getKeyframes, and commitStyles writes the last into its element's style. Component libraries
  // (Shoelace, Web Awesome, Material) wait on these before they show a dialog or a menu.

  var running = [];
  function now() { return global.performance ? global.performance.now() : Date.now(); }
  class AnimationPlaybackEvent extends Event {
    constructor(type, init) {
      super(type, init);
      init = init || {};
      hidden(this, "_current", init.currentTime === undefined ? null : init.currentTime);
      hidden(this, "_timeline", init.timelineTime === undefined ? null : init.timelineTime);
    }
    get currentTime() { return this._current; }
    get timelineTime() { return this._timeline; }
  }
  function timingOf(options) {
    var t = { delay: 0, endDelay: 0, fill: "auto", iterationStart: 0, iterations: 1, duration: "auto",
      direction: "normal", easing: "linear" };
    if (typeof options === "number") t.duration = options;
    else if (options && typeof options === "object") {
      for (var k in t) if (options[k] !== undefined) t[k] = options[k];
    }
    if (typeof t.duration === "number" && (t.duration < 0 || t.duration !== t.duration)) throw new TypeError("An animation's duration can't be negative");
    if (t.iterations < 0 || t.iterations !== t.iterations) throw new TypeError("An animation's iterations can't be negative");
    return t;
  }
  // keyframes as a list of them, from a list or from { property: [values] }
  function framesOf(keyframes) {
    if (keyframes === null || keyframes === undefined) return [];
    if (typeof keyframes[Symbol.iterator] === "function") {
      return Array.from(keyframes, function (f) { return Object.assign({}, f); });
    }
    var names = Object.keys(keyframes), most = 0, out = [];
    names.forEach(function (k) { var v = keyframes[k]; most = Math.max(most, Array.isArray(v) ? v.length : 1); });
    for (var i = 0; i < most; i++) {
      var f = {};
      names.forEach(function (k) {
        var v = keyframes[k];
        if (Array.isArray(v)) { if (i < v.length) f[k] = v[i]; }
        else if (i === most - 1) f[k] = v;
      });
      out.push(f);
    }
    return out;
  }
  class AnimationEffect {
    getTiming() { return Object.assign({}, this._timing); }
    getComputedTiming() {
      var t = this._timing, d = typeof t.duration === "number" ? t.duration : 0;
      var active = d * t.iterations;
      return Object.assign({}, t, { duration: d, activeDuration: active, endTime: Math.max(t.delay + active + t.endDelay, 0),
        localTime: null, progress: null, currentIteration: null });
    }
    updateTiming(options) { this._timing = timingOf(Object.assign(this.getTiming(), options || {})); }
  }
  class KeyframeEffect extends AnimationEffect {
    constructor(target, keyframes, options) {
      super();
      if (target instanceof KeyframeEffect) {
        hidden(this, "_target", target._target);
        hidden(this, "_frames", target._frames.slice());
        hidden(this, "_timing", Object.assign({}, target._timing));
        return;
      }
      hidden(this, "_target", target || null);
      hidden(this, "_frames", framesOf(keyframes));
      hidden(this, "_timing", timingOf(options));
    }
    get target() { return this._target; }
    set target(t) { this._target = t; }
    get pseudoElement() { return null; }
    get composite() { return "replace"; }
    getKeyframes() {
      var n = this._frames.length;
      return this._frames.map(function (f, i) {
        return Object.assign({ offset: f.offset === undefined ? null : f.offset,
          computedOffset: f.offset !== undefined ? f.offset : (n > 1 ? i / (n - 1) : 1), easing: "linear", composite: "auto" }, f);
      });
    }
    setKeyframes(keyframes) { this._frames = framesOf(keyframes); }
  }
  class Animation extends EventTarget {
    constructor(effect, timeline) {
      super();
      hidden(this, "_effect", effect || null);
      hidden(this, "_state", "idle");
      hidden(this, "_timer", 0);
      hidden(this, "_began", 0);
      hidden(this, "_held", 0);
      hidden(this, "_rate", 1);
      hidden(this, "_resolve", null);
      hidden(this, "_reject", null);
      hidden(this, "_finished", null);
      this._promise();
      this.id = "";
      this.onfinish = null;
      this.oncancel = null;
      this.onremove = null;
    }
    _promise() {
      var self = this;
      this._finished = new Promise(function (resolve, reject) { self._resolve = resolve; self._reject = reject; });
      this._finished.catch(function () {});
    }
    // how long it runs, in ms: Infinity if it repeats for ever
    _length() {
      if (!this._effect || !this._effect._timing) return 0;
      var t = this._effect.getComputedTiming();
      return t.endTime;
    }
    _elapsed() {
      if (this._state === "running") return (now() - this._began) * Math.abs(this._rate);
      return this._held;
    }
    _schedule() {
      var self = this, left = this._length() - this._elapsed();
      clearTimeout(this._timer);
      if (left === Infinity) return;
      this._timer = setTimeout(function () { self._done(); }, Math.max(0, left / Math.max(Math.abs(this._rate), 0.0001)));
    }
    _listed(on) {
      var i = running.indexOf(this);
      if (on && i < 0) running.push(this);
      else if (!on && i >= 0) running.splice(i, 1);
    }
    _done() {
      clearTimeout(this._timer);
      this._held = this._length();
      this._state = "finished";
      this._listed(false);
      this._resolve(this);
      var self = this, at = this._held;
      setTimeout(function () { self.dispatchEvent(new AnimationPlaybackEvent("finish", { currentTime: at, timelineTime: now() })); }, 0);
    }
    get effect() { return this._effect; }
    set effect(e) { this._effect = e; }
    get timeline() { return global.document ? global.document.timeline : null; }
    get playState() { return this._state; }
    get pending() { return false; }
    get replaceState() { return "active"; }
    get ready() { return Promise.resolve(this); }
    get finished() { return this._finished; }
    get playbackRate() { return this._rate; }
    set playbackRate(r) { this._rate = +r; if (this._state === "running") this._schedule(); }
    updatePlaybackRate(r) { this.playbackRate = r; }
    get startTime() { return this._state === "running" ? this._began : null; }
    set startTime(t) { if (t !== null) { this._began = +t; if (this._state === "running") this._schedule(); } }
    get currentTime() { return this._state === "idle" ? null : this._elapsed(); }
    set currentTime(t) {
      t = +t;
      if (this._state === "running") { this._began = now() - t; this._schedule(); }
      else { this._held = t; if (this._state === "idle") this._state = "paused"; }
    }
    play() {
      if (this._state === "running") return;
      if (this._state === "finished" || this._state === "idle") {
        if (this._state === "finished") this._promise();
        this._held = 0;
      }
      this._state = "running";
      this._began = now() - this._held;
      this._listed(true);
      this._schedule();
    }
    pause() {
      if (this._state === "paused" || this._state === "finished") return;
      this._held = this._elapsed();
      clearTimeout(this._timer);
      this._state = "paused";
      this._listed(true);
    }
    finish() {
      if (this._length() === Infinity) throw new DOMException("An animation that repeats for ever can't be finished", "InvalidStateError");
      if (this._state !== "finished") this._done();
    }
    cancel() {
      if (this._state === "idle") return;
      clearTimeout(this._timer);
      this._state = "idle";
      this._held = 0;
      this._listed(false);
      this._reject(new DOMException("The animation was canceled", "AbortError"));
      this._promise();
      var self = this;
      setTimeout(function () { self.dispatchEvent(new AnimationPlaybackEvent("cancel", { timelineTime: now() })); }, 0);
    }
    reverse() { this._rate = -this._rate; this._held = 0; if (this._state === "finished") this._promise(); this._state = "idle"; this.play(); }
    persist() {}
    commitStyles() {
      var effect = this._effect, target = effect && effect._target;
      if (!target || !target.style || !effect._frames.length) return;
      var last = effect._frames[effect._frames.length - 1];
      for (var k in last) {
        if (k === "offset" || k === "easing" || k === "composite") continue;
        try { target.style[k] = last[k]; } catch (e) { }
      }
    }
  }
  class AnimationTimeline {
    get currentTime() { return now(); }
  }
  class DocumentTimeline extends AnimationTimeline {
    constructor() { super(); }
  }
  define("AnimationPlaybackEvent", AnimationPlaybackEvent);
  define("AnimationEffect", AnimationEffect);
  define("KeyframeEffect", KeyframeEffect);
  define("Animation", Animation);
  define("AnimationTimeline", AnimationTimeline);
  define("DocumentTimeline", DocumentTimeline);
  if (global.Element && !global.Element.prototype.animate) {
    hidden(global.Element.prototype, "animate", function animate(keyframes, options) {
      var a = new Animation(new KeyframeEffect(this, keyframes, options));
      if (options && typeof options === "object" && options.id !== undefined) a.id = String(options.id);
      a.play();
      return a;
    });
    hidden(global.Element.prototype, "getAnimations", function getAnimations(options) {
      var el = this, deep = !!(options && options.subtree);
      return running.filter(function (a) {
        var t = a._effect && a._effect._target;
        return t === el || (deep && t && el.contains(t));
      });
    });
  }
  if (global.Document && !global.Document.prototype.getAnimations) {
    var timeline = new DocumentTimeline();
    hidden(global.Document.prototype, "getAnimations", function getAnimations() { return running.slice(); });
    Object.defineProperty(global.Document.prototype, "timeline", { get: function () { return timeline; }, configurable: true, enumerable: true });
  }

  // ---- document.fonts (a FontFaceSet) and FontFace ----
  // The faces are the page's @font-face rules, through %fontFaces() (each [family, lowest weight,
  // highest weight, style]), and any a script adds. A face is taken as loaded: the host fetches a
  // rule's font when text is drawn in it, and a FontFace a script makes isn't drawn with (yet).
  // What pages ask of it is mostly document.fonts.load(font).then(faces => ...) and
  // document.fonts.ready, to know when to show text in a web font (FontFaceObserver).

  var facesNative = global["%fontFaces"];
  delete global["%fontFaces"];
  if (facesNative && global.Document && !("fonts" in global.Document.prototype)) {
    var FontFace = function FontFace(family, source, descriptors) {
      if (!(this instanceof FontFace)) throw new TypeError("Failed to construct 'FontFace': Please use the 'new' operator");
      if (arguments.length < 2) throw new TypeError("Failed to construct 'FontFace': 2 arguments required, but only " + arguments.length + " present.");
      var d = descriptors || {};
      hidden(this, "_family", String(family).replace(/^\s*["']|["']\s*$/g, ""));
      hidden(this, "_style", d.style !== undefined ? String(d.style) : "normal");
      hidden(this, "_weight", d.weight !== undefined ? String(d.weight) : "normal");
      hidden(this, "_stretch", d.stretch !== undefined ? String(d.stretch) : "normal");
      hidden(this, "_unicodeRange", d.unicodeRange !== undefined ? String(d.unicodeRange) : "U+0-10FFFF");
      hidden(this, "_display", d.display !== undefined ? String(d.display) : "auto");
      var self = this;
      hidden(this, "_status", "unloaded");
      hidden(this, "_loaded", new Promise(function (resolve) { hidden(self, "_resolve", resolve); }));
      if (typeof source !== "string") this.load();
    };
    ["family", "style", "weight", "stretch", "unicodeRange", "display"].forEach(function (k) {
      Object.defineProperty(FontFace.prototype, k, {
        get: function () { return this["_" + k]; },
        set: function (v) { this["_" + k] = String(v); },
        configurable: true, enumerable: true
      });
    });
    ["featureSettings", "variationSettings"].forEach(function (k) {
      Object.defineProperty(FontFace.prototype, k, { get: function () { return "normal"; }, set: function () {}, configurable: true, enumerable: true });
    });
    Object.defineProperty(FontFace.prototype, "status", { get: function () { return this._status; }, configurable: true, enumerable: true });
    Object.defineProperty(FontFace.prototype, "loaded", { get: function () { return this._loaded; }, configurable: true, enumerable: true });
    hidden(FontFace.prototype, "load", function load() {
      if (this._status !== "loaded") {
        this._status = "loaded";
        this._resolve(this);
      }
      return this._loaded;
    });
    hidden(global, "FontFace", FontFace);

    // the page's rules as faces: the same object for the same rule each time it's asked
    var ruleFaces = {};
    var fromRules = function () {
      var list = facesNative() || [];
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        var weight = r[1] === r[2] ? String(r[1]) : r[1] + " " + r[2];
        var key = r[0] + "|" + weight + "|" + r[3];
        var face = ruleFaces[key];
        if (!face) {
          face = new FontFace(r[0], "local()", { weight: weight, style: r[3] });
          face.load();
          ruleFaces[key] = face;
        }
        out.push(face);
      }
      return out;
    };
    var added = [];
    var all = function () { return fromRules().concat(added); };
    // the families a CSS font shorthand names ("bold 16px 'Noto Sans', serif"), lower case
    var families = function (font) {
      var m = /(?:^|\s)(?:[\d.]+(?:px|pt|pc|em|rem|ex|ch|%|vw|vh|vmin|vmax|in|cm|mm|q)|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(String(font).trim());
      if (!m) throw new DOMException("Could not resolve '" + font + "' as a font.", "SyntaxError");
      return m[1].split(",").map(function (s) { return s.trim().replace(/^["']|["']$/g, "").toLowerCase(); });
    };
    var matching = function (font) {
      var names = families(font);
      return all().filter(function (f) { return names.indexOf(f.family.toLowerCase()) >= 0; });
    };

    var FontFaceSet = function FontFaceSet() { throw new TypeError("Illegal constructor"); };
    var fonts = new EventTarget();
    Object.setPrototypeOf(FontFaceSet.prototype, EventTarget.prototype);
    Object.setPrototypeOf(fonts, FontFaceSet.prototype);
    hidden(global, "FontFaceSet", FontFaceSet);
    var ready = Promise.resolve(fonts);
    Object.defineProperty(FontFaceSet.prototype, "ready", { get: function () { return ready; }, configurable: true, enumerable: true });
    Object.defineProperty(FontFaceSet.prototype, "status", { get: function () { return "loaded"; }, configurable: true, enumerable: true });
    Object.defineProperty(FontFaceSet.prototype, "size", { get: function () { return all().length; }, configurable: true, enumerable: true });
    ["onloading", "onloadingdone", "onloadingerror"].forEach(function (k) {
      var store = null;
      Object.defineProperty(FontFaceSet.prototype, k, { get: function () { return store; }, set: function (v) { store = v; }, configurable: true, enumerable: true });
    });
    hidden(FontFaceSet.prototype, "load", function load(font, text) {
      try {
        var faces = matching(font);
        return Promise.all(faces.map(function (f) { return f.load(); }));
      } catch (e) {
        return Promise.reject(e);
      }
    });
    hidden(FontFaceSet.prototype, "check", function check(font, text) {
      var faces = matching(font);
      for (var i = 0; i < faces.length; i++) if (faces[i].status !== "loaded") return false;
      return true;
    });
    hidden(FontFaceSet.prototype, "add", function add(face) {
      if (!(face instanceof FontFace)) throw new TypeError("Failed to execute 'add' on 'FontFaceSet': parameter 1 is not of type 'FontFace'.");
      if (added.indexOf(face) < 0) added.push(face);
      return this;
    });
    hidden(FontFaceSet.prototype, "delete", function (face) {
      var i = added.indexOf(face);
      if (i < 0) return false;
      added.splice(i, 1);
      return true;
    });
    hidden(FontFaceSet.prototype, "has", function has(face) { return all().indexOf(face) >= 0; });
    hidden(FontFaceSet.prototype, "clear", function clear() { added.length = 0; });
    hidden(FontFaceSet.prototype, "forEach", function forEach(fn, that) {
      var list = all();
      for (var i = 0; i < list.length; i++) fn.call(that, list[i], list[i], this);
    });
    hidden(FontFaceSet.prototype, "values", function values() { return all()[Symbol.iterator](); });
    hidden(FontFaceSet.prototype, "keys", FontFaceSet.prototype.values);
    hidden(FontFaceSet.prototype, "entries", function entries() { return all().map(function (f) { return [f, f]; })[Symbol.iterator](); });
    hidden(FontFaceSet.prototype, Symbol.iterator, FontFaceSet.prototype.values);
    Object.defineProperty(global.Document.prototype, "fonts", { get: function () { return fonts; }, configurable: true, enumerable: true });
  }

  // ---- TimeRanges ----
  // (a media element's buffered, seekable and played, and a SourceBuffer's buffered: start and end
  // times in a list, [start, end, start, end ...])
  var rangesKey = {};
  class TimeRanges {
    constructor(key, list) {
      if (key !== rangesKey) throw new TypeError("Illegal constructor");
      hidden(this, "_r", list || []);
    }
    get length() { return this._r.length >> 1; }
    start(i) {
      i = Number(i);
      if (!(i >= 0 && i < this._r.length >> 1)) throw new DOMException("The index provided (" + i + ") is greater than or equal to the maximum bound (" + (this._r.length >> 1) + ").", "IndexSizeError");
      return this._r[(i | 0) * 2];
    }
    end(i) {
      i = Number(i);
      if (!(i >= 0 && i < this._r.length >> 1)) throw new DOMException("The index provided (" + i + ") is greater than or equal to the maximum bound (" + (this._r.length >> 1) + ").", "IndexSizeError");
      return this._r[(i | 0) * 2 + 1];
    }
  }
  Object.defineProperty(TimeRanges.prototype, Symbol.toStringTag, { value: "TimeRanges", configurable: true });
  define("TimeRanges", TimeRanges);
  var timeRanges = function (list) { return new TimeRanges(rangesKey, list); };

  // ---- <video> and <audio> ----
  // HTMLMediaElement, under both, as the standard has it. What's playing, its clock and its events
  // are the page's own (page/media.phi), asked through %media(element, what, value): 0 the state
  // as a list, 1 load(), 2 play() (an error code, 0 for none), 3 pause(), 4 seek to a time, 5 the
  // volume, 6 muted, 7 the rate, 8 canPlayType's answer (0 "", 1 "maybe", 2 "probably").

  var Media = global.HTMLMediaElement;
  var mediaNative = global["%media"];
  delete global["%media"];
  var mseNative = global["%mse"];
  delete global["%mse"];
  if (Media && mediaNative) {
    ["HTMLVideoElement", "HTMLAudioElement"].forEach(function (name) {
      var C = global[name];
      if (!C || C.prototype instanceof Media) return;
      Object.setPrototypeOf(C.prototype, Media.prototype);
      Object.setPrototypeOf(C, Media);
    });
    var mediaProto = Media.prototype;
    ["NETWORK_EMPTY", "NETWORK_IDLE", "NETWORK_LOADING", "NETWORK_NO_SOURCE"].forEach(function (k, i) {
      Object.defineProperty(Media, k, { value: i, enumerable: true });
      Object.defineProperty(mediaProto, k, { value: i, enumerable: true });
    });
    ["HAVE_NOTHING", "HAVE_METADATA", "HAVE_CURRENT_DATA", "HAVE_FUTURE_DATA", "HAVE_ENOUGH_DATA"].forEach(function (k, i) {
      Object.defineProperty(Media, k, { value: i, enumerable: true });
      Object.defineProperty(mediaProto, k, { value: i, enumerable: true });
    });
    // the state: paused, ended, seeking, readyState, networkState, error, duration, currentTime,
    // videoWidth, videoHeight, currentSrc, volume, muted, playbackRate
    var state = function (el) { return mediaNative(el, 0); };
    var errors = [null];
    var MediaError = function MediaError(code) {
      hidden(this, "_code", code);
    };
    Object.defineProperty(MediaError.prototype, "code", { get: function () { return this._code; }, enumerable: true, configurable: true });
    Object.defineProperty(MediaError.prototype, "message", { get: function () {
      return ["", "The fetching process was aborted", "A network error made it fail", "It couldn't be decoded",
        "Its format isn't one this browser plays"][this._code] || "";
    }, enumerable: true, configurable: true });
    ["MEDIA_ERR_ABORTED", "MEDIA_ERR_NETWORK", "MEDIA_ERR_DECODE", "MEDIA_ERR_SRC_NOT_SUPPORTED"].forEach(function (k, i) {
      Object.defineProperty(MediaError, k, { value: i + 1, enumerable: true });
      Object.defineProperty(MediaError.prototype, k, { value: i + 1, enumerable: true });
    });
    define("MediaError", MediaError);
    var ranges = function (end) { return timeRanges(end > 0 ? [0, end] : []); };
    var mediaProps = {
      paused: function () { return state(this)[0]; },
      ended: function () { return state(this)[1]; },
      seeking: function () { return state(this)[2]; },
      readyState: function () { return state(this)[3]; },
      networkState: function () { return state(this)[4]; },
      error: function () { var c = state(this)[5]; return c ? new MediaError(c) : null; },
      duration: function () { var s = state(this); return s[3] > 0 ? s[6] : NaN; },
      currentSrc: function () { return state(this)[10]; },
      videoWidth: function () { return state(this)[8]; },
      videoHeight: function () { return state(this)[9]; },
      buffered: function () {
        var s = state(this);
        if (s[14] && mseNative) return timeRanges(mseNative(13, s[14]));
        return ranges(s[3] > 0 ? s[6] : 0);
      },
      seekable: function () {
        var s = state(this);
        if (s[14] && mseNative) {
          // (a MediaSource: to its duration, or what's there if it hasn't one)
          if (s[3] > 0 && s[6] !== Infinity && s[6] === s[6]) return ranges(s[6]);
          var b = mseNative(13, s[14]);
          return timeRanges(b.length ? [b[0], b[b.length - 1]] : []);
        }
        return ranges(s[3] > 0 ? s[6] : 0);
      },
      played: function () { return ranges(0); },
      textTracks: function () { return []; },
      srcObject: function () { return null; }
    };
    Object.keys(mediaProps).forEach(function (k) {
      Object.defineProperty(mediaProto, k, { get: mediaProps[k], enumerable: true, configurable: true });
    });
    Object.defineProperty(mediaProto, "currentTime", {
      get: function () { return state(this)[7]; },
      set: function (v) { v = Number(v); if (v === v) mediaNative(this, 4, v); },
      enumerable: true, configurable: true
    });
    Object.defineProperty(mediaProto, "volume", {
      get: function () { return state(this)[11]; },
      set: function (v) {
        v = Number(v);
        if (!(v >= 0 && v <= 1)) throw new DOMException("The volume provided (" + v + ") is outside the range [0, 1].", "IndexSizeError");
        mediaNative(this, 5, v);
      },
      enumerable: true, configurable: true
    });
    Object.defineProperty(mediaProto, "muted", {
      get: function () { return state(this)[12]; },
      set: function (v) { mediaNative(this, 6, !!v); },
      enumerable: true, configurable: true
    });
    Object.defineProperty(mediaProto, "playbackRate", {
      get: function () { return state(this)[13]; },
      set: function (v) { mediaNative(this, 7, Number(v)); },
      enumerable: true, configurable: true
    });
    Object.defineProperty(mediaProto, "defaultPlaybackRate", {
      get: function () { return this._defaultRate === undefined ? 1 : this._defaultRate; },
      set: function (v) { hidden(this, "_defaultRate", Number(v)); },
      enumerable: true, configurable: true
    });
    ["autoplay", "loop", "controls", "playsInline", "defaultMuted"].forEach(function (k) {
      var attr = k === "playsInline" ? "playsinline" : k === "defaultMuted" ? "muted" : k;
      Object.defineProperty(mediaProto, k, {
        get: function () { return this.hasAttribute(attr); },
        set: function (v) { if (v) this.setAttribute(attr, ""); else this.removeAttribute(attr); },
        enumerable: true, configurable: true
      });
    });
    Object.defineProperty(mediaProto, "preload", {
      get: function () { var v = (this.getAttribute("preload") || "").toLowerCase(); return v === "none" || v === "metadata" ? v : "auto"; },
      set: function (v) { this.setAttribute("preload", String(v)); },
      enumerable: true, configurable: true
    });
    hidden(mediaProto, "load", function load() { mediaNative(this, 1); });
    hidden(mediaProto, "play", function play() {
      var el = this;
      if (mediaNative(el, 2)) {
        return Promise.reject(new DOMException("The element has no supported sources.", "NotSupportedError"));
      }
      var s = state(el);
      if (!s[0] && s[3] >= 2) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var done = function () {
          el.removeEventListener("playing", ok);
          el.removeEventListener("error", bad);
          el.removeEventListener("pause", stopped);
        };
        var ok = function () { done(); resolve(); };
        var bad = function () { done(); reject(new DOMException("Failed to load because no supported source was found.", "NotSupportedError")); };
        var stopped = function () { done(); reject(new DOMException("The play() request was interrupted by a call to pause().", "AbortError")); };
        el.addEventListener("playing", ok);
        el.addEventListener("error", bad);
        el.addEventListener("pause", stopped);
      });
    });
    hidden(mediaProto, "pause", function pause() { mediaNative(this, 3); });
    hidden(mediaProto, "canPlayType", function canPlayType(type) { return ["", "maybe", "probably"][mediaNative(this, 8, String(type))] || ""; });
    hidden(mediaProto, "fastSeek", function fastSeek(t) { this.currentTime = t; });
    hidden(mediaProto, "addTextTrack", function addTextTrack(kind, label, language) {
      return { kind: String(kind), label: label === undefined ? "" : String(label), language: language === undefined ? "" : String(language), mode: "hidden", cues: [], addCue: function () { }, removeCue: function () { } };
    });
    // new Audio(src): an <audio> with preload auto
    if (global.HTMLAudioElement && typeof global.Audio === "undefined") {
      var Audio = function Audio(src) {
        var a = document.createElement("audio");
        a.setAttribute("preload", "auto");
        if (src !== undefined) a.setAttribute("src", String(src));
        return a;
      };
      Audio.prototype = global.HTMLAudioElement.prototype;
      define("Audio", Audio);
    }
  }

  // ---- Media Source Extensions ----
  // MediaSource, SourceBuffer and SourceBufferList, as the standard has them. What they hold, and
  // the element playing it, are the page's own (page/mse.phi, through %mse(what, ...): see there);
  // the events it starts (sourceopen when an element takes the MediaSource's URL, sourceclose when
  // it lets it go) come back through %mseEvent. isTypeSupported says yes to what's played:
  // fragmented MP4, H.264 and AAC. Appending and removing finish later, as the standard has them
  // (updatestart, then update or error, then updateend).
  if (mseNative) {
    var mseKey = {};
    var mediaSources = new Map();
    var mseFire = function (target, name) { target.dispatchEvent(new Event(name)); };
    class SourceBufferList extends EventTarget {
      constructor(key) {
        if (key !== mseKey) throw new TypeError("Illegal constructor");
        super();
        hidden(this, "_list", []);
        this.onaddsourcebuffer = null; this.onremovesourcebuffer = null;
      }
      get length() { return this._list.length; }
      _add(sb) {
        var i = this._list.length;
        this._list.push(sb);
        Object.defineProperty(this, i, { get: function () { return this._list[i]; }, configurable: true, enumerable: true });
        mseFire(this, "addsourcebuffer");
      }
      _remove(sb) {
        var i = this._list.indexOf(sb);
        if (i < 0) return;
        this._list.splice(i, 1);
        delete this[this._list.length];
        mseFire(this, "removesourcebuffer");
      }
      [Symbol.iterator]() { return this._list[Symbol.iterator](); }
    }
    class SourceBuffer extends EventTarget {
      constructor(key, ms, id, type) {
        if (key !== mseKey) throw new TypeError("Illegal constructor");
        super();
        hidden(this, "_ms", ms);
        hidden(this, "_id", id);
        hidden(this, "_type", type);
        hidden(this, "_updating", false);
        hidden(this, "_offset", 0);
        hidden(this, "_mode", "segments");
        hidden(this, "_windowStart", 0);
        hidden(this, "_windowEnd", Infinity);
        hidden(this, "_turn", 0);
        this.onupdatestart = null; this.onupdate = null; this.onupdateend = null; this.onerror = null; this.onabort = null;
      }
      get updating() { return this._updating; }
      get mode() { return this._mode; }
      set mode(v) {
        v = String(v);
        if (v !== "segments" && v !== "sequence") return;
        this._check();
        this._mode = v;
      }
      get timestampOffset() { return this._offset; }
      set timestampOffset(v) {
        this._check();
        this._offset = Number(v);
        mseNative(6, this._id, this._offset);
      }
      get appendWindowStart() { return this._windowStart; }
      set appendWindowStart(v) {
        this._check();
        v = Number(v);
        if (!(v >= 0) || v >= this._windowEnd) throw new TypeError("The appendWindowStart provided is out of range.");
        this._windowStart = v;
      }
      get appendWindowEnd() { return this._windowEnd; }
      set appendWindowEnd(v) {
        this._check();
        v = Number(v);
        if (v !== v || v <= this._windowStart) throw new TypeError("The appendWindowEnd provided is out of range.");
        this._windowEnd = v;
      }
      get buffered() {
        if (this._ms._buffers._list.indexOf(this) < 0) throw new DOMException("This SourceBuffer has been removed from the parent media source.", "InvalidStateError");
        return timeRanges(mseNative(5, this._id));
      }
      get audioTracks() { return []; }
      get videoTracks() { return []; }
      get textTracks() { return []; }
      _check() {
        if (this._ms._buffers._list.indexOf(this) < 0) throw new DOMException("This SourceBuffer has been removed from the parent media source.", "InvalidStateError");
        if (this._updating) throw new DOMException("This SourceBuffer is still processing an 'appendBuffer' or 'remove' operation.", "InvalidStateError");
      }
      appendBuffer(data) {
        this._check();
        var bytes;
        if (data instanceof ArrayBuffer) bytes = data.slice(0);
        else if (ArrayBuffer.isView(data)) bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        else throw new TypeError("Failed to execute 'appendBuffer' on 'SourceBuffer': The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
        var ms = this._ms;
        if (ms._state === "ended") ms._reopen();
        var self = this, turn = ++this._turn;
        this._updating = true;
        setTimeout(function () {
          if (self._turn !== turn) return;
          mseFire(self, "updatestart");
          if (self._turn !== turn) return;
          var ok = mseNative(4, self._id, bytes);
          self._updating = false;
          if (!ok) {
            mseFire(self, "error");
            mseFire(self, "updateend");
            ms.endOfStream("decode");
            return;
          }
          mseFire(self, "update");
          mseFire(self, "updateend");
        }, 0);
      }
      abort() {
        if (this._ms._buffers._list.indexOf(this) < 0 || this._ms._state !== "open") throw new DOMException("The MediaSource's readyState is not 'open'.", "InvalidStateError");
        mseNative(7, this._id);
        if (this._updating) {
          this._turn++;
          this._updating = false;
          mseFire(this, "abort");
          mseFire(this, "updateend");
        }
        this._windowStart = 0;
        this._windowEnd = Infinity;
      }
      remove(start, end) {
        this._check();
        start = Number(start); end = Number(end);
        var d = this._ms.duration;
        if (!(start >= 0) || (d === d && start > d)) throw new TypeError("The start provided (" + start + ") is outside the range (0, " + d + ").");
        if (!(end > start)) throw new TypeError("The end value provided (" + end + ") must be greater than the start value provided (" + start + ").");
        var ms = this._ms;
        if (ms._state === "ended") ms._reopen();
        var self = this, turn = ++this._turn;
        this._updating = true;
        setTimeout(function () {
          if (self._turn !== turn) return;
          mseFire(self, "updatestart");
          mseNative(8, self._id, start, end);
          self._updating = false;
          mseFire(self, "update");
          mseFire(self, "updateend");
        }, 0);
      }
      changeType(type) {
        type = String(type);
        if (!type) throw new TypeError("The type provided is empty.");
        this._check();
        if (!mseNative(1, type)) throw new DOMException("Failed to execute 'changeType' on 'SourceBuffer': The type provided ('" + type + "') is not supported.", "NotSupportedError");
        this._type = type;
      }
    }
    class MediaSource extends EventTarget {
      constructor() {
        super();
        var id = mseNative(0);
        if (!id) throw new DOMException("Too many MediaSources", "QuotaExceededError");
        hidden(this, "_id", id);
        hidden(this, "_state", "closed");
        hidden(this, "_duration", NaN);
        hidden(this, "_buffers", new SourceBufferList(mseKey));
        hidden(this, "_url", null);
        this.onsourceopen = null; this.onsourceended = null; this.onsourceclose = null;
        mediaSources.set(id, this);
      }
      static isTypeSupported(type) { return !!mseNative(1, String(type)); }
      static get canConstructInDedicatedWorker() { return false; }
      get readyState() { return this._state; }
      get sourceBuffers() { return this._buffers; }
      get activeSourceBuffers() { return this._buffers; }
      get handle() { return undefined; }
      get duration() { return this._state === "closed" ? NaN : mseNative(16, this._id); }
      set duration(v) {
        v = Number(v);
        if (v !== v || v < 0) throw new TypeError("The value provided (" + v + ") is outside the range [0, Infinity].");
        if (this._state !== "open") throw new DOMException("The MediaSource's readyState is not 'open'.", "InvalidStateError");
        for (var i = 0; i < this._buffers._list.length; i++) {
          if (this._buffers._list[i]._updating) throw new DOMException("The 'updating' attribute is true on one or more of this MediaSource's SourceBuffers.", "InvalidStateError");
        }
        this._setDuration(v);
      }
      _setDuration(v) {
        if (v === mseNative(16, this._id)) return;
        mseNative(10, this._id, v);
      }
      addSourceBuffer(type) {
        type = String(type);
        if (!type) throw new TypeError("Failed to execute 'addSourceBuffer' on 'MediaSource': The type provided is empty.");
        if (!mseNative(1, type)) throw new DOMException("Failed to execute 'addSourceBuffer' on 'MediaSource': The type provided ('" + type + "') is unsupported.", "NotSupportedError");
        if (this._state !== "open") throw new DOMException("Failed to execute 'addSourceBuffer' on 'MediaSource': The MediaSource's readyState is not 'open'.", "InvalidStateError");
        var id = mseNative(2, this._id, type);
        if (!id) throw new DOMException("Failed to execute 'addSourceBuffer' on 'MediaSource': This MediaSource has reached the limit of SourceBuffer objects it can handle.", "QuotaExceededError");
        var sb = new SourceBuffer(mseKey, this, id, type);
        this._buffers._add(sb);
        return sb;
      }
      removeSourceBuffer(sb) {
        if (!(sb instanceof SourceBuffer) || this._buffers._list.indexOf(sb) < 0) throw new DOMException("The SourceBuffer provided is not contained in this MediaSource.", "NotFoundError");
        if (sb._updating) {
          sb._turn++;
          sb._updating = false;
          mseFire(sb, "abort");
          mseFire(sb, "updateend");
        }
        mseNative(11, sb._id);
        this._buffers._remove(sb);
      }
      endOfStream(error) {
        if (this._state !== "open") throw new DOMException("Failed to execute 'endOfStream' on 'MediaSource': The MediaSource's readyState is not 'open'.", "InvalidStateError");
        for (var i = 0; i < this._buffers._list.length; i++) {
          if (this._buffers._list[i]._updating) throw new DOMException("Failed to execute 'endOfStream' on 'MediaSource': The 'updating' attribute is true on one or more of this MediaSource's SourceBuffers.", "InvalidStateError");
        }
        if (error !== undefined && error !== "network" && error !== "decode") throw new TypeError("The provided value '" + error + "' is not a valid enum value of type EndOfStreamError.");
        this._state = "ended";
        mseNative(3, this._id);
        if (error === undefined) {
          // (the duration becomes the end of what's there)
          var b = this._buffers._list.length ? mseNative(13, this._id) : [];
          if (b.length) this._setDuration(b[b.length - 1]);
        }
        var self = this;
        setTimeout(function () {
          mseFire(self, "sourceended");
          if (error !== undefined) mseNative(17, self._id, error);
        }, 0);
      }
      // (an ended one that's given more: open again, sourceopen after)
      _reopen() {
        this._state = "open";
        mseNative(15, this._id);
        var self = this;
        setTimeout(function () { mseFire(self, "sourceopen"); }, 0);
      }
      setLiveSeekableRange(start, end) {
        if (this._state !== "open") throw new DOMException("The MediaSource's readyState is not 'open'.", "InvalidStateError");
      }
      clearLiveSeekableRange() {
        if (this._state !== "open") throw new DOMException("The MediaSource's readyState is not 'open'.", "InvalidStateError");
      }
    }
    [SourceBufferList, SourceBuffer, MediaSource].forEach(function (C) {
      Object.defineProperty(C.prototype, Symbol.toStringTag, { value: C.name, configurable: true });
    });
    define("MediaSource", MediaSource);
    define("SourceBuffer", SourceBuffer);
    define("SourceBufferList", SourceBufferList);
    // a MediaSource's URL: the element that's given it takes it (page/media.phi)
    var objectURL = URL.createObjectURL, revokeURL = URL.revokeObjectURL;
    URL.createObjectURL = function createObjectURL(o) {
      var id = objectURL(o);
      if (o instanceof MediaSource) {
        if (o._url) mseNative(12, o._id);
        o._url = id;
        mseNative(9, o._id, id);
      }
      return id;
    };
    URL.revokeObjectURL = function revokeObjectURL(id) {
      id = String(id);
      mediaSources.forEach(function (ms) {
        if (ms._url === id) { ms._url = null; mseNative(12, ms._id); }
      });
      revokeURL(id);
    };
    hidden(global, "%mseEvent", function (id, name) {
      var ms = mediaSources.get(id);
      if (!ms) return;
      if (name === "sourceopen") ms._state = "open";
      if (name === "sourceclose") {
        ms._state = "closed";
        ms._duration = NaN;
        ms._buffers._list.slice().forEach(function (sb) {
          if (sb._updating) { sb._turn++; sb._updating = false; mseFire(sb, "abort"); mseFire(sb, "updateend"); }
          mseNative(11, sb._id);
          ms._buffers._remove(sb);
        });
      }
      mseFire(ms, name);
    });
  }

  // ---- popovers ----
  // An element with a popover attribute is hidden until it's shown (css/ua.phi:
  // [popover]:not(:popover-open)); showPopover, hidePopover and togglePopover say which, with the
  // beforetoggle and toggle events the standard has. Not kept: light dismiss (a click outside
  // closing an "auto" one), and closing other auto popovers when one opens.
  if (global.HTMLElement && !global.HTMLElement.prototype.showPopover) {
    if (typeof global.ToggleEvent === "undefined") {
      class ToggleEvent extends Event {
        constructor(type, init) {
          super(type, init);
          init = init || {};
          hidden(this, "_old", String(init.oldState || ""));
          hidden(this, "_new", String(init.newState || ""));
        }
        get oldState() { return this._old; }
        get newState() { return this._new; }
      }
      define("ToggleEvent", ToggleEvent);
    }
    var openPopovers = new WeakSet();
    var settle = function (el, open, force) {
      if (!el.hasAttribute("popover")) {
        throw new DOMException("Not supported on elements that do not have a valid value for the 'popover' attribute.", "NotSupportedError");
      }
      var was = openPopovers.has(el);
      if (was === open) return was;
      var before = new global.ToggleEvent("beforetoggle", { cancelable: open, oldState: was ? "open" : "closed", newState: open ? "open" : "closed" });
      if (!el.dispatchEvent(before) && open) return was;
      if (open) openPopovers.add(el); else openPopovers.delete(el);
      popoverNative(el, open);
      var after = new global.ToggleEvent("toggle", { oldState: was ? "open" : "closed", newState: open ? "open" : "closed" });
      setTimeout(function () { el.dispatchEvent(after); }, 0);
      return open;
    };
    var hp = global.HTMLElement.prototype;
    hidden(hp, "showPopover", function showPopover() { settle(this, true); });
    hidden(hp, "hidePopover", function hidePopover() { settle(this, false); });
    hidden(hp, "togglePopover", function togglePopover(force) {
      var open = force === undefined ? !openPopovers.has(this) : !!force;
      return settle(this, open);
    });
  }

  // ---- <dialog> ----
  // show() and showModal() open a dialog (its open attribute) and give the focus to what's in it
  // (what has autofocus, else the first that takes it); a modal one is in the top layer (%dialog:
  // CSS's :modal, the browser paints it over the page with its ::backdrop). close(value) shuts it,
  // gives the focus back and fires close, which Chrome sends at the next animation frame; Escape
  // (Page.KeyDefault through %dialogHook) and requestClose fire cancel first. A cancel from Escape
  // can be canceled only if the user has pressed a key or the mouse since it was shown (or since
  // the last one that could), as in Chrome. What's outside the modal dialog on top is inert
  // (%blocking: Page.Inert), as is what's in an element with the inert attribute. Not kept:
  // closedby="any"'s light dismiss.
  // ---- <iframe>: contentWindow and contentDocument, and the window's own frame properties ----
  //
  // A frame's page is another page, which the host draws and this page's scripts can't reach. So:
  // a frame with an address of its own has a window that only takes messages, and no document to
  // give (contentDocument is null and contentWindow.document throws, as a frame from another site's
  // does in any browser). A frame with no address (none, or about:blank) has an empty document made
  // here and a window that is this page's with that document for its own: enough for a script that
  // makes one to take a clean copy of the builtins from, or to write a snippet into, to go on
  // (what's written into it doesn't run).
  define("opener", null);
  define("frameElement", null);
  if (typeof global.length === "undefined" && global.document) {
    // (how many frames the page has)
    Object.defineProperty(global, "length", {
      get: function () { return global.document.getElementsByTagName("iframe").length; },
      set: function (v) { Object.defineProperty(global, "length", { value: v, writable: true, configurable: true, enumerable: true }); },
      configurable: true, enumerable: true
    });
  }
  if (global.HTMLIFrameElement && !("contentWindow" in global.HTMLIFrameElement.prototype)) {
    var frameStates = new WeakMap();
    var frameOf = function (el) {
      var st = frameStates.get(el);
      if (st) return st;
      var src = el.getAttribute("src");
      var blank = (src === null || src === "" || /^about:blank/i.test(src)) && !el.hasAttribute("srcdoc");
      var doc = blank ? global.document.implementation.createHTMLDocument("") : null;
      var win = Object.create(global);
      var events = new global.EventTarget();
      hidden(win, "window", win);
      hidden(win, "self", win);
      hidden(win, "frames", win);
      hidden(win, "globalThis", win);
      hidden(win, "parent", global);
      hidden(win, "top", global.top || global);
      hidden(win, "frameElement", el);
      hidden(win, "opener", null);
      hidden(win, "length", 0);
      hidden(win, "closed", false);
      hidden(win, "name", el.getAttribute("name") || "");
      if (doc) {
        hidden(win, "document", doc);
        var origin0 = global.location ? global.location.origin : "null";
        hidden(win, "location", {
          href: "about:blank", protocol: "about:", origin: origin0, host: "", hostname: "", port: "", pathname: "blank", search: "", hash: "",
          assign: function () { }, replace: function () { }, reload: function () { },
          toString: function () { return "about:blank"; }
        });
      }
      else {
        Object.defineProperty(win, "document", {
          get: function () { throw new global.DOMException("Blocked a frame from accessing a cross-origin frame.", "SecurityError"); },
          configurable: true
        });
      }
      hidden(win, "addEventListener", function (type, listener, options) { events.addEventListener(type, listener, options); });
      hidden(win, "removeEventListener", function (type, listener, options) { events.removeEventListener(type, listener, options); });
      hidden(win, "dispatchEvent", function (event) { return events.dispatchEvent(event); });
      hidden(win, "postMessage", function (message) {
        if (!doc) return;       // (another page: nothing here hears it)
        var origin = global.location ? global.location.origin : "null";
        setTimeout(function () { events.dispatchEvent(new global.MessageEvent("message", { data: message, origin: origin, source: global })); }, 0);
      });
      hidden(win, "focus", function () { });
      hidden(win, "blur", function () { });
      hidden(win, "close", function () { });
      if (doc) {
        try { Object.defineProperty(doc, "defaultView", { get: function () { return win; }, configurable: true }); } catch (e) { }
      }
      st = { win: win, doc: doc };
      frameStates.set(el, st);
      return st;
    };
    Object.defineProperty(global.HTMLIFrameElement.prototype, "contentWindow", {
      get: function () { return this.isConnected ? frameOf(this).win : null; },
      configurable: true, enumerable: true
    });
    Object.defineProperty(global.HTMLIFrameElement.prototype, "contentDocument", {
      get: function () { return this.isConnected ? frameOf(this).doc : null; },
      configurable: true, enumerable: true
    });
  }

  var dialogNative = global["%dialog"], dialogHook = global["%dialogHook"], activations = global["%activations"], blocking = global["%blocking"];
  delete global["%dialog"]; delete global["%dialogHook"]; delete global["%activations"]; delete global["%blocking"];
  if (global.HTMLDialogElement && !global.HTMLDialogElement.prototype.showModal) {
    var dlp = global.HTMLDialogElement.prototype;
    var dialogState = new WeakMap();
    var modals = [];
    var stateOf = function (d) {
      var st = dialogState.get(d);
      if (!st) { st = { modal: false, before: null, rv: "", acts: 0 }; dialogState.set(d, st); }
      return st;
    };
    var focusDelegate = function (d) {
      var all = d.querySelectorAll("*");
      for (var i = 0; i < all.length; i++) if (all[i].hasAttribute("autofocus")) return all[i];
      for (var j = 0; j < all.length; j++) {
        var e = all[j], t = e.localName;
        if (e.hasAttribute("disabled") && /^(button|input|select|textarea)$/.test(t)) continue;
        if (t === "input" && String(e.getAttribute("type")).toLowerCase() === "hidden") continue;
        if (/^(button|input|select|textarea|iframe)$/.test(t) || ((t === "a" || t === "area") && e.hasAttribute("href")) ||
            (e.hasAttribute("tabindex") && !isNaN(parseInt(e.getAttribute("tabindex"), 10))) ||
            (e.hasAttribute("contenteditable") && e.getAttribute("contenteditable") !== "false")) return e;
      }
      return null;
    };
    var opened = function (d, modal) {
      var st = stateOf(d);
      st.before = global.document.activeElement;
      st.modal = modal;
      st.acts = activations();
      if (!d.hasAttribute("open")) d.setAttribute("open", "");
      if (modal) { modals.push(d); dialogNative(d, true); block(); }
      var to = focusDelegate(d) || d;
      if (to.focus) to.focus();
    };
    var stopModal = function (d) {
      var i = modals.indexOf(d);
      if (i >= 0) modals.splice(i, 1);
      dialogNative(d, false);
      block();
    };
    // (the modal dialog on top: the last still in the document)
    var block = function () {
      for (var i = modals.length - 1; i >= 0; i--) if (modals[i].isConnected) return blocking(modals[i]);
      blocking(null);
    };
    var later = global.requestAnimationFrame ? function (f) { global.requestAnimationFrame(f); } : function (f) { setTimeout(f, 0); };
    var closeDialog = function (d, result) {
      if (!d.hasAttribute("open")) return;
      var st = stateOf(d), was = st.modal;
      if (result !== undefined && result !== null) st.rv = String(result);
      d.removeAttribute("open");
      if (st.modal) { st.modal = false; stopModal(d); }
      var before = st.before;
      st.before = null;
      var act = global.document.activeElement;
      if (before && before.isConnected && before.focus && (was || (act && d.contains(act)))) before.focus();
      later(function () { d.dispatchEvent(new Event("close")); });
    };
    // (cancel, then close if it isn't canceled; cancelable says whether it can be)
    var requestClose = function (d, result, cancelable) {
      if (!d.hasAttribute("open")) return;
      if (!d.dispatchEvent(new Event("cancel", { cancelable: cancelable })) && cancelable) return;
      closeDialog(d, result);
    };
    hidden(dlp, "show", function show() {
      if (this.hasAttribute("open")) {
        if (stateOf(this).modal) throw new DOMException("The dialog is already open as a modal dialog, and therefore cannot be opened as a non-modal one.", "InvalidStateError");
        return;
      }
      opened(this, false);
    });
    hidden(dlp, "showModal", function showModal() {
      var st = stateOf(this);
      if (this.hasAttribute("open")) {
        if (st.modal && this.isConnected) return;
        throw new DOMException("The element already has an 'open' attribute, and therefore cannot be opened modally.", "InvalidStateError");
      }
      if (!this.isConnected) throw new DOMException("The element is not in a Document.", "InvalidStateError");
      opened(this, true);
    });
    hidden(dlp, "close", function close(result) { closeDialog(this, result); });
    hidden(dlp, "requestClose", function requestClose_(result) { requestClose(this, result, true); });
    Object.defineProperty(dlp, "returnValue", {
      get: function () { return stateOf(this).rv; },
      set: function (v) { stateOf(this).rv = String(v); },
      enumerable: true, configurable: true
    });
    Object.defineProperty(dlp, "closedBy", {
      get: function () {
        var v = String(this.getAttribute("closedby") || "").toLowerCase();
        if (v === "any" || v === "closerequest" || v === "none") return v;
        return stateOf(this).modal ? "closerequest" : "none";
      },
      set: function (v) { this.setAttribute("closedby", String(v)); },
      enumerable: true, configurable: true
    });
    // Escape: the last modal dialog still in the document (and showing) gets a close request
    dialogHook(function () {
      for (var i = modals.length - 1; i >= 0; i--) {
        var d = modals[i];
        if (!d.isConnected || !d.hasAttribute("open")) continue;
        if (d.closedBy === "none") return true;
        // (one that can be canceled uses up the user's press: the next Escape closes it)
        var st = stateOf(d), can = activations() > st.acts;
        if (can) st.acts = activations();
        requestClose(d, undefined, can);
        return true;
      }
      return false;
    });
  }

  // ---- <select> and <option> ----
  // What scripts build and read menus with. Which options are selected is their selected attributes
  // (what the browser shows is the first of them); a single select with none selected shows its
  // first option, and says so.
  if (global.HTMLSelectElement && !global.HTMLSelectElement.prototype.add) {
    var sp = global.HTMLSelectElement.prototype, op = global.HTMLOptionElement.prototype;
    var optionsOf = function (sel) {
      var list = [];
      for (var c = sel.firstElementChild; c; c = c.nextElementSibling) {
        if (c.localName === "option") list.push(c);
        else if (c.localName === "optgroup") {
          for (var g = c.firstElementChild; g; g = g.nextElementSibling) if (g.localName === "option") list.push(g);
        }
      }
      return list;
    };
    var selectOf = function (opt) {
      var p = opt.parentElement;
      if (p && p.localName === "optgroup") p = p.parentElement;
      return p && p.localName === "select" ? p : null;
    };
    var chosen = function (sel) {
      var list = optionsOf(sel);
      for (var i = 0; i < list.length; i++) if (list[i].hasAttribute("selected")) return i;
      return list.length && !sel.multiple ? 0 : -1;
    };
    var choose = function (sel, index) {
      var list = optionsOf(sel);
      for (var i = 0; i < list.length; i++) {
        if (i === index) list[i].setAttribute("selected", "");
        else if (!sel.multiple || index < 0) list[i].removeAttribute("selected");
      }
    };
    var collection = function (sel) {
      var list = optionsOf(sel);
      list.item = function (i) { return list[i] || null; };
      list.namedItem = function (n) { return list.find(function (o) { return o.id === n || o.getAttribute("name") === n; }) || null; };
      list.add = function (el, before) { sel.add(el, before); };
      list.remove = function (i) { sel.remove(i); };
      Object.defineProperty(list, "selectedIndex", { get: function () { return sel.selectedIndex; }, set: function (v) { sel.selectedIndex = v; } });
      return list;
    };
    Object.defineProperties(sp, {
      options: { get: function () { return collection(this); }, configurable: true, enumerable: true },
      length: {
        get: function () { return optionsOf(this).length; },
        set: function (n) {
          var list = optionsOf(this);
          n = Math.max(0, n >>> 0);
          while (list.length > n) list.pop().remove();
          for (var i = list.length; i < n; i++) this.appendChild(global.document.createElement("option"));
        },
        configurable: true, enumerable: true
      },
      selectedIndex: {
        get: function () { return chosen(this); },
        set: function (i) { choose(this, i | 0); },
        configurable: true, enumerable: true
      },
      value: {
        get: function () { var i = chosen(this); return i < 0 ? "" : optionsOf(this)[i].value; },
        set: function (v) {
          v = String(v);
          var list = optionsOf(this), at = -1;
          for (var i = 0; i < list.length; i++) if (list[i].value === v) { at = i; break; }
          choose(this, at);
        },
        configurable: true, enumerable: true
      },
      selectedOptions: {
        get: function () { var self = this, i = chosen(this); return optionsOf(this).filter(function (o, k) { return o.hasAttribute("selected") || (k === i && !self.multiple); }); },
        configurable: true, enumerable: true
      },
      type: { get: function () { return this.multiple ? "select-multiple" : "select-one"; }, configurable: true, enumerable: true }
    });
    hidden(sp, "add", function add(el, before) {
      var ref = typeof before === "number" ? (optionsOf(this)[before] || null) : (before || null);
      if (ref) ref.parentNode.insertBefore(el, ref); else this.appendChild(el);
    });
    hidden(sp, "item", function item(i) { return optionsOf(this)[i] || null; });
    hidden(sp, "namedItem", function namedItem(n) { return collection(this).namedItem(n); });
    var removeSelf = global.Element.prototype.remove;
    hidden(sp, "remove", function remove(index) {
      if (arguments.length === 0) return removeSelf.call(this);
      var o = optionsOf(this)[index];
      if (o) o.remove();
    });
    Object.defineProperties(op, {
      text: {
        get: function () { return this.textContent.replace(/[ \t\n\f\r]+/g, " ").trim(); },
        set: function (v) { this.textContent = String(v); },
        configurable: true, enumerable: true
      },
      index: {
        get: function () { var sel = selectOf(this); return sel ? optionsOf(sel).indexOf(this) : 0; },
        configurable: true, enumerable: true
      },
      selected: {
        get: function () { var sel = selectOf(this); return this.hasAttribute("selected") || (!!sel && !sel.multiple && chosen(sel) === optionsOf(sel).indexOf(this)); },
        set: function (v) {
          var sel = selectOf(this);
          if (v && sel && !sel.multiple) choose(sel, optionsOf(sel).indexOf(this));
          else if (v) this.setAttribute("selected", "");
          else this.removeAttribute("selected");
        },
        configurable: true, enumerable: true
      },
      // (an option with no value attribute has its text for its value)
      value: {
        get: function () { var v = this.getAttribute("value"); return v === null ? this.text : v; },
        set: function (v) { this.setAttribute("value", String(v)); },
        configurable: true, enumerable: true
      },
      defaultSelected: {
        get: function () { return this.hasAttribute("selected"); },
        set: function (v) { if (v) this.setAttribute("selected", ""); else this.removeAttribute("selected"); },
        configurable: true, enumerable: true
      },
      label: {
        get: function () { return this.hasAttribute("label") ? this.getAttribute("label") : this.text; },
        set: function (v) { this.setAttribute("label", String(v)); },
        configurable: true, enumerable: true
      }
    });
  }
  // A text field's selection (selectionStart, selectionEnd, selectionDirection, setSelectionRange,
  // select, setRangeText), kept on the element as %ss, %se and %sd, which the page's typing keeps
  // too (Page.Edit, in UTF-16 units as here). A field starts with the caret at 0 (as Chrome's);
  // a new value puts it at the end. A change from these queues a select event, as Chrome does.
  (function () {
  var notText = ["hidden", "email", "date", "month", "week", "time", "datetime-local", "number", "range", "color", "checkbox", "radio", "file", "submit", "image", "reset", "button"];
  var selectable = function (e) {
  if (e.localName === "textarea") return true;
  return notText.indexOf(String(e.type).toLowerCase()) < 0;
  };
  var selOf = function (e) {
  var n = String(e.value).length;
  var s = e["%ss"], f = e["%se"];
  if (typeof s !== "number" || typeof f !== "number") { s = 0; f = 0; }
  if (f > n) f = n;
  if (s > f) s = f;
  var d = e["%sd"];
  return [s, f, d === "forward" || d === "backward" ? d : "none"];
  };
  // (before: what to measure a change from, if not the selection now)
  var setSel = function (e, s, f, d, before) {
  var n = String(e.value).length;
  s = Number(s) >>> 0; f = Number(f) >>> 0;
  if (f > n) f = n;
  if (s > f) s = f;
  d = d === "forward" || d === "backward" ? d : "none";
  var was = before || selOf(e);
  hidden(e, "%ss", s);
  hidden(e, "%se", f);
  hidden(e, "%sd", d);
  if (was[0] !== s || was[1] !== f || was[2] !== d) global.setTimeout(function () { e.dispatchEvent(new global.Event("select", { bubbles: true })); }, 0);
  };
  [["HTMLInputElement", "input"], ["HTMLTextAreaElement", "textarea"]].forEach(function (k) {
  var C = global[k[0]];
  if (!C) return;
  var refuse = function (e, how) {
  return new global.DOMException("Failed to " + how + " on '" + k[0] + "': The input element's type ('" + e.type + "') does not support selection.", "InvalidStateError");
  };
  Object.defineProperties(C.prototype, {
  selectionStart: {
  get: function () { return selectable(this) ? selOf(this)[0] : null; },
  set: function (v) {
  if (!selectable(this)) throw refuse(this, "set the 'selectionStart' property");
  var c = selOf(this);
  v = Number(v) >>> 0;
  setSel(this, v, Math.max(v, c[1]), c[2]);
  },
  configurable: true, enumerable: true
  },
  selectionEnd: {
  get: function () { return selectable(this) ? selOf(this)[1] : null; },
  set: function (v) {
  if (!selectable(this)) throw refuse(this, "set the 'selectionEnd' property");
  var c = selOf(this);
  setSel(this, c[0], v, c[2]);
  },
  configurable: true, enumerable: true
  },
  selectionDirection: {
  get: function () { return selectable(this) ? selOf(this)[2] : null; },
  set: function (v) {
  if (!selectable(this)) throw refuse(this, "set the 'selectionDirection' property");
  var c = selOf(this);
  setSel(this, c[0], c[1], String(v));
  },
  configurable: true, enumerable: true
  }
  });
  hidden(C.prototype, "setSelectionRange", function setSelectionRange(start, end, direction) {
  if (!selectable(this)) throw refuse(this, "execute 'setSelectionRange'");
  if (arguments.length < 2) throw new TypeError("Failed to execute 'setSelectionRange' on '" + k[0] + "': 2 arguments required, but only " + arguments.length + " present.");
  setSel(this, start, end, direction === undefined ? "none" : String(direction));
  });
  hidden(C.prototype, "select", function select() {
  if (!selectable(this)) return;
  setSel(this, 0, String(this.value).length, "none");
  });
  hidden(C.prototype, "setRangeText", function setRangeText(replacement, start, end, mode) {
  if (!selectable(this)) throw refuse(this, "execute 'setRangeText'");
  if (arguments.length < 1) throw new TypeError("Failed to execute 'setRangeText' on '" + k[0] + "': 1 argument required, but only 0 present.");
  var v = String(this.value), c = selOf(this);
  replacement = String(replacement);
  if (arguments.length < 3) { start = c[0]; end = c[1]; }
  else {
  start = Number(start) >>> 0; end = Number(end) >>> 0;
  if (start > end) throw new global.DOMException("Failed to execute 'setRangeText' on '" + k[0] + "': The provided start value (" + start + ") is larger than the provided end value (" + end + ").", "IndexSizeError");
  }
  if (start > v.length) start = v.length;
  if (end > v.length) end = v.length;
  var ss = c[0], se = c[1], d = c[2];
  this.value = v.slice(0, start) + replacement + v.slice(end);
  var newEnd = start + replacement.length;
  mode = mode === undefined ? "preserve" : String(mode);
  if (mode === "select") { ss = start; se = newEnd; }
  else if (mode === "start") { ss = start; se = start; }
  else if (mode === "end") { ss = newEnd; se = newEnd; }
  else {
  var delta = replacement.length - (end - start);
  if (ss > end) ss += delta; else if (ss > start) ss = start;
  if (se > end) se += delta; else if (se > start) se = newEnd;
  }
  setSel(this, ss, se, d, c);
  });
  });
  })();
  // DataTransfer, text only, as a clipboard event's clipboardData has it: paste's to read (what's on
  // the clipboard), copy's and cut's to write what goes there instead (with preventDefault). The
  // browser makes the event (Page.Clipboard) through %clipboardEvent.
  if (typeof global.DataTransfer === "undefined") {
    var dtType = function (t) {
      t = String(t).toLowerCase();
      if (t === "text") return "text/plain";
      if (t === "url") return "text/uri-list";
      return t;
    };
    class DataTransfer {
      constructor() {
        hidden(this, "_data", new Map());
        hidden(this, "_writes", true);
        this.dropEffect = "none";
        this.effectAllowed = "none";
      }
      get types() { return Array.from(this._data.keys()); }
      get files() { return []; }
      get items() {
        var self = this;
        return this.types.map(function (t) {
          return {
            kind: "string", type: t,
            getAsString: function (fn) { if (typeof fn === "function") global.setTimeout(function () { fn(self._data.get(t)); }, 0); },
            getAsFile: function () { return null; }
          };
        });
      }
      getData(type) {
        if (arguments.length < 1) throw new TypeError("Failed to execute 'getData' on 'DataTransfer': 1 argument required, but only 0 present.");
        var t = dtType(type);
        return this._data.has(t) ? this._data.get(t) : "";
      }
      setData(type, value) {
        if (arguments.length < 2) throw new TypeError("Failed to execute 'setData' on 'DataTransfer': 2 arguments required, but only " + arguments.length + " present.");
        if (this._writes) this._data.set(dtType(type), String(value));
      }
      clearData(type) {
        if (!this._writes) return;
        if (type === undefined) this._data.clear();
        else this._data.delete(dtType(type));
      }
      setDragImage() { }
    }
    hidden(global, "DataTransfer", DataTransfer);
  }
  hidden(global, "%clipboardEvent", function (type, text) {
    var dt = new global.DataTransfer();
    if (type === "paste") {
      if (text) dt._data.set("text/plain", String(text));
      dt._writes = false;
    }
    return new global.ClipboardEvent(type, { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
  });
  // ---- every interface's name ----
  // In Chrome each Web API class's prototype has its own Symbol.toStringTag, so
  // Object.prototype.toString says "[object FormData]", "[object Event]" ... (libraries test
  // for types that way). Those of ours that haven't one get theirs here; JS's own (which mostly
  // haven't one in Chrome either), the old aliases (webkit..., Image, Audio, Option) and what
  // takes its prototype from another are left as they are.
  (function () {
    var own = /^(Object|Function|Array|Number|Boolean|String|Symbol|BigInt|Date|RegExp|Promise|Proxy|Map|Set|WeakMap|WeakSet|WeakRef|FinalizationRegistry|Iterator|ArrayBuffer|SharedArrayBuffer|DataView|DisposableStack|AsyncDisposableStack|Image|Audio|Option|Error|AggregateError|EvalError|RangeError|ReferenceError|SyntaxError|TypeError|URIError|SuppressedError|InternalError|.*Array|WebKit.*)$/;
    Object.getOwnPropertyNames(global).forEach(function (k) {
      if (!/^[A-Z]/.test(k) || own.test(k)) return;
      var d = Object.getOwnPropertyDescriptor(global, k), C = d && d.value;
      if (typeof C !== "function") return;
      var P = C.prototype;
      if (!P || typeof P !== "object" || Object.prototype.hasOwnProperty.call(P, Symbol.toStringTag)) return;
      if (Object.prototype.hasOwnProperty.call(P, "constructor") && P.constructor !== C) return;
      Object.defineProperty(P, Symbol.toStringTag, { value: k, configurable: true });
    });
  })();
})(this);
