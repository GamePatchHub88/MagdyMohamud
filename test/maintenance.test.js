"use strict";
const assert = require("assert");
const m = require("../lib/maintenance");

const NOW = new Date("2026-12-08T10:00:00Z");
const inHours = (h) => new Date(NOW.getTime() + h * 3600 * 1000);

// ---- التحقق من الإعدادات
let r = m.normalizeSettings({ on: true, title: "  صيانة  ", message: "سطر 1\r\n\r\n\r\n\r\nسطر 2", returnAt: inHours(2).toISOString(), autoEnd: true }, NOW);
assert.ok(!r.error);
assert.strictEqual(r.doc.title, "صيانة");
assert.strictEqual(r.doc.message, "سطر 1\n\nسطر 2");
assert.strictEqual(r.doc.on, true);
assert.strictEqual(r.doc.autoEnd, true);
assert.ok(r.doc.returnAt instanceof Date);

// «إنهاء تلقائي» من غير موعد عودة بيتتجاهل
r = m.normalizeSettings({ on: true, autoEnd: true }, NOW);
assert.strictEqual(r.doc.autoEnd, false);
assert.strictEqual(r.doc.returnAt, null);

// رفض: موعد في الماضي وهي شغّالة، موعد مش تاريخ، نص طويل
assert.match(m.normalizeSettings({ on: true, returnAt: inHours(-1).toISOString() }, NOW).error, /المستقبل/);
assert.ok(!m.normalizeSettings({ on: false, returnAt: inHours(-1).toISOString() }, NOW).error); // وهي مقفولة مفيش مشكلة
assert.match(m.normalizeSettings({ on: true, returnAt: "abc" }, NOW).error, /غير صالح/);
assert.match(m.normalizeSettings({ on: true, message: "ا".repeat(501) }, NOW).error, /500/);
assert.match(m.normalizeSettings({ on: true, title: "ا".repeat(81) }, NOW).error, /80/);
assert.match(m.normalizeSettings({ on: true, returnAt: new Date(NOW.getTime() + 400 * 864e5).toISOString() }, NOW).error, /بعيد/);

// ---- الحالة الفعلية والإنهاء التلقائي
assert.strictEqual(m.isActive(null, NOW), false);
assert.strictEqual(m.isActive({ on: false }, NOW), false);
assert.strictEqual(m.isActive({ on: true }, NOW), true);
assert.strictEqual(m.isActive({ on: true, returnAt: inHours(-1), autoEnd: true }, NOW), false);
assert.strictEqual(m.isActive({ on: true, returnAt: inHours(-1), autoEnd: false }, NOW), true);
assert.strictEqual(m.isActive({ on: true, returnAt: inHours(1), autoEnd: true }, NOW), true);

// ---- العرض العام والـ Retry-After
let v = m.publicView({ on: true }, NOW);
assert.strictEqual(v.title, m.DEFAULT_TITLE);
assert.strictEqual(v.message, m.DEFAULT_MESSAGE);
assert.strictEqual(v.returnAt, null);
v = m.publicView({ on: true, title: "ت", message: "م", returnAt: inHours(3) }, NOW);
assert.deepStrictEqual([v.title, v.message, v.returnAt], ["ت", "م", inHours(3).toISOString()]);
assert.strictEqual(m.retryAfter({ returnAt: inHours(1) }, NOW), 3600);
assert.strictEqual(m.retryAfter({ returnAt: inHours(100) }, NOW), 86400);
assert.strictEqual(m.retryAfter({}, NOW), 1800);

// ---- المسارات المستثناة
["/admin", "/admin.html", "/api/admin/login", "/api/admin/phones/1/history", "/api/maintenance", "/robots.txt", "/style.css", "/maintenance.js", "/favicon.ico", "/og-image.png", "/images.json"]
  .forEach((p) => assert.ok(m.isExempt(p), p));
["/", "/index.html", "/api/phones", "/api/site", "/api/report", "/phone/x", "/brand/y", "/budget/20000", "/sitemap.xml", "/api/owner-photo", "/phone/a.js", "/administrator"]
  .forEach((p) => assert.ok(!m.isExempt(p), p));

// ---- الصفحة: بتهرّب HTML ومفيهاش سكربت أو ستايل داخلي (الـ CSP بيمنعهم)
const html = m.maintenancePage({ title: '<b>"x"</b>', message: "سطر<script>alert(1)</script>\nسطر تاني", returnAt: inHours(1).toISOString() });
assert.ok(!/<script>alert/.test(html) && html.includes("&lt;script&gt;"));
assert.ok(html.includes("<br>") && html.includes("&lt;b&gt;&quot;x&quot;&lt;/b&gt;"));
assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), "ممنوع سكربت داخلي");
assert.ok(!/<style|\sstyle=/i.test(html), "ممنوع ستايل داخلي");
assert.ok(html.includes('data-return="' + inHours(1).toISOString() + '"') && html.includes('data-preview="0"'));
assert.ok(m.maintenancePage({ title: "a", message: "b" }, { preview: true }).includes("mt-preview"));
const pv = m.previewView({ title: "", message: "رسالة", returnAt: inHours(-5).toISOString() }, NOW);
assert.deepStrictEqual([pv.title, pv.message, pv.returnAt], [m.DEFAULT_TITLE, "رسالة", null]);

// ---- البوّابة
function run({ doc, admin = false, path = "/", dbDown = false }) {
  const calls = { expired: 0 };
  const res = { headers: {}, status(c) { this.code = c; return this; }, setHeader(k, v) { this.headers[k] = v; }, type(t) { this.ct = t; return this; }, send(b) { this.body = b; this.sent = true; }, json(b) { this.body = b; this.sent = true; this.ct = "json"; } };
  const gate = m.createGate({
    getDoc: async () => { if (dbDown) throw new Error("down"); return doc; },
    isAdmin: async () => admin, onExpire: () => calls.expired++, now: () => NOW,
  });
  return gate({ path }, res, () => { res.passed = true; }).then(() => ({ res, calls }));
}
(async () => {
  const on = { on: true, title: "صيانة", message: "رجعنا قريب" };
  let o = await run({ doc: on });
  assert.strictEqual(o.res.code, 503);
  assert.strictEqual(o.res.headers["Cache-Control"], "no-store");
  assert.strictEqual(o.res.headers["Retry-After"], "1800");
  assert.ok(/noindex/.test(o.res.headers["X-Robots-Tag"]) && o.res.body.includes("رجعنا قريب") && !o.res.passed);

  o = await run({ doc: on, path: "/api/phones" });
  assert.strictEqual(o.res.code, 503);
  assert.strictEqual(o.res.body.maintenance, true);

  assert.ok((await run({ doc: on, admin: true })).res.passed, "المدير يعدّي");
  assert.ok((await run({ doc: on, path: "/api/admin/me" })).res.passed, "لوحة المدير تفضل شغّالة");
  assert.ok((await run({ doc: on, path: "/style.css" })).res.passed, "ملفات الواجهة تفضل شغّالة");
  assert.ok((await run({ doc: { on: false } })).res.passed);
  assert.ok((await run({ doc: null })).res.passed);
  assert.ok((await run({ doc: on, dbDown: true })).res.passed, "لو القاعدة وقعت الموقع ما يتوقفش زيادة");

  o = await run({ doc: { on: true, returnAt: inHours(-1), autoEnd: true } });
  assert.ok(o.res.passed && o.calls.expired === 1, "الإنهاء التلقائي بيقفل الصيانة");
  o = await run({ doc: { on: true, returnAt: inHours(1), autoEnd: true } });
  assert.strictEqual(o.res.headers["Retry-After"], "3600");
  console.log("maintenance tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
