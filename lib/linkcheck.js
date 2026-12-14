"use strict";
// فحص روابط المصدر فعليًا (من لوحة المدير فقط). بيحمي من SSRF: https بس، ويرفض العناوين الداخلية،
// والاتصال بيتثبّت على نفس العنوان اللي اتحقق منه (lookup مخصص) عشان ما يحصلش DNS rebinding.
// حالات النتيجة: ok (شغال)، broken (مكسور: 404/410 أو دومين مش موجود)، unverified (مش متأكدين: حظر روبوتات، 403/429/5xx، مهلة).

const https = require("https");
const dns = require("dns");
const net = require("net");

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPrivateIp(m[1]);
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith("ff");
  }
  return true; // مش IP صالح
}

// lookup آمن: بيرفض أي عنوان داخلي
function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, ...(typeof options === "object" ? options : {}) }, (err, addrs) => {
    if (err) return cb(err);
    const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: 4 }];
    const ok = list.filter((a) => !isPrivateIp(a.address));
    if (!ok.length) { const e = new Error("blocked-private"); e.code = "EPRIVATE"; return cb(e); }
    if (options && options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function defaultRequest(u, { method, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const req = https.request(u, { method, timeout: timeoutMs, lookup: safeLookup, headers: { "user-agent": "Mozilla/5.0 (compatible; BsaarakLinkCheck/1.0)", accept: "text/html,*/*;q=0.8", ...(method === "GET" ? { range: "bytes=0-0" } : {}) } }, (res) => {
      res.destroy(); // مش محتاجين الجسم
      resolve({ status: res.statusCode, headers: res.headers });
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

const classify = (s) => (s >= 200 && s < 300 ? "ok" : s === 404 || s === 410 ? "broken" : s === 401 || s === 403 || s === 429 || s >= 500 || s === 408 ? "unverified" : s >= 400 ? "broken" : "unverified");

async function checkUrl(url, opts = {}) {
  const t0 = Date.now();
  const request = opts.request || defaultRequest;
  const timeoutMs = opts.timeoutMs || 6000, max = opts.maxRedirects ?? 3;
  const done = (state, code, reason) => ({ state, code: code || null, reason: reason || "", ms: Date.now() - t0 });
  let cur;
  try { cur = new URL(String(url)); } catch { return done("broken", null, "رابط غير صالح"); }
  for (let hop = 0; hop <= max; hop++) {
    if (cur.protocol !== "https:") return done("broken", null, "الرابط لازم يكون https");
    if (net.isIP(cur.hostname.replace(/^\[|\]$/g, "")) && isPrivateIp(cur.hostname.replace(/^\[|\]$/g, ""))) return done("unverified", null, "عنوان داخلي ممنوع فحصه");
    try {
      let r = await request(cur, { method: "HEAD", timeoutMs });
      if ([400, 403, 404, 405, 501].includes(r.status)) r = await request(cur, { method: "GET", timeoutMs }); // بعض السيرفرات ما بتدعمش HEAD
      if (r.status >= 300 && r.status < 400 && r.headers && r.headers.location) {
        try { cur = new URL(r.headers.location, cur); } catch { return done("broken", r.status, "تحويل لرابط غير صالح"); }
        continue;
      }
      const st = classify(r.status);
      return done(st, r.status, st === "unverified" ? "الموقع رفض الفحص الآلي أو مؤقتًا غير متاح" : st === "broken" ? "الصفحة مش موجودة" : "");
    } catch (e) {
      if (e && e.code === "EPRIVATE") return done("unverified", null, "عنوان داخلي ممنوع فحصه");
      if (e && e.code === "ENOTFOUND") return done("broken", null, "الدومين مش موجود");
      return done("unverified", null, e && e.code === "ETIMEDOUT" ? "المهلة انتهت" : "تعذّر الاتصال");
    }
  }
  return done("broken", null, "تحويلات كتير أوي");
}

// بيفحص مجموعة بتوازي محدود
async function checkMany(items, opts = {}) {
  const out = [], conc = opts.concurrency || 5;
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(conc, items.length) }, async () => {
    while (i < items.length) { const it = items[i++]; out.push({ ...it, ...(await checkUrl(it.url, opts)) }); }
  }));
  return out;
}

module.exports = { isPrivateIp, classify, checkUrl, checkMany };
