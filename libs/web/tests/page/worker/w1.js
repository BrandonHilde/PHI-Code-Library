var times=0;
self.onmessage=function(e){
 var d=e.data;
 if(d==="ping"){postMessage("pong");return;}
 if(d==="time"){var t0=Date.now();setTimeout(function(){postMessage("fired "+(Date.now()-t0>=40));},50);return;}
 if(d==="fetch"){fetch("data.txt").then(function(r){return r.text();}).then(function(t){postMessage(t.trim());});return;}
 if(d&&d.ab){postMessage(d.ab instanceof ArrayBuffer?"ab "+d.ab.byteLength:"no ab");return;}
 postMessage([Object.prototype.toString.call(e), e.origin===""?"no origin":e.origin, typeof d.d, d.d instanceof Date, d.d.getTime(), d.m instanceof Map, d.m.get(1), d.set.has(2), d.buf instanceof Uint8Array, Array.from(d.buf).join("."), typeof d.big, String(d.big), d.nan, Object.is(d.neg0,-0), "u" in d, d.u, d.re.source+d.re.flags, d.err instanceof TypeError, d.err.message, d.s, d.arr[2].x, d.cyc.self===d.cyc, d.f32[0], d.dv.byteLength, typeof d.bool, d.bool.valueOf(), 1 in d.sparse, d.sparse.length].join(" | "));
};
postMessage("ready "+[typeof window, typeof document, self===globalThis, typeof importScripts, self instanceof DedicatedWorkerGlobalScope, location.pathname.split("/").pop(), self.name, typeof self.close, Object.getPrototypeOf(self)===DedicatedWorkerGlobalScope.prototype].join(" "));
