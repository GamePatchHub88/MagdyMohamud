"use strict";
const assert = require("assert");
const L = require("../lib/linkcheck");

for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.255.255", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"]) assert.ok(L.isPrivateIp(ip), ip);
for (const ip of ["8.8.8.8", "172.32.0.1", "1.1.1.1", "2606:4700:4700::1111"]) assert.ok(!L.isPrivateIp(ip), ip);
assert.ok(L.isPrivateIp("not-an-ip"));
assert.strictEqual(L.classify(200), "ok"); assert.strictEqual(L.classify(404), "broken"); assert.strictEqual(L.classify(410), "broken");
assert.strictEqual(L.classify(403), "unverified"); assert.strictEqual(L.classify(429), "unverified"); assert.strictEqual(L.classify(503), "unverified"); assert.strictEqual(L.classify(451), "broken");

const stub = (map) => async (u, { method }) => { const r = map[u.href + "|" + method] || map[u.href]; if (r instanceof Error) throw r; return r; };
(async () => {
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 200, headers: {} } }) })).state, "ok");
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 404, headers: {} } }) })).state, "broken");
  // HEAD مرفوض (405) فبنجرب GET
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x|HEAD": { status: 405, headers: {} }, "https://a.com/x|GET": { status: 200, headers: {} } }) })).state, "ok");
  // تحويل ثم نجاح
  const red = await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 301, headers: { location: "/y" } }, "https://a.com/y": { status: 200, headers: {} } }) });
  assert.strictEqual(red.state, "ok");
  // حلقة تحويلات
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 302, headers: { location: "https://a.com/x" } } }) })).state, "broken");
  // تحويل لعنوان داخلي (SSRF) أو http
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 302, headers: { location: "https://127.0.0.1/admin" } } }) })).state, "unverified");
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 302, headers: { location: "http://a.com/z" } } }) })).state, "broken");
  assert.strictEqual((await L.checkUrl("https://[::1]/x", { request: stub({}) })).state, "unverified");
  // 403 = حظر روبوتات: مش بنقول مكسور
  assert.strictEqual((await L.checkUrl("https://a.com/x", { request: stub({ "https://a.com/x": { status: 403, headers: {} } }) })).state, "unverified");
  // أخطاء الشبكة
  assert.strictEqual((await L.checkUrl("https://nope.invalid/", { request: stub({ "https://nope.invalid/": Object.assign(new Error("x"), { code: "ENOTFOUND" }) }) })).state, "broken");
  assert.strictEqual((await L.checkUrl("https://a.com/", { request: stub({ "https://a.com/": Object.assign(new Error("x"), { code: "ETIMEDOUT" }) }) })).reason, "المهلة انتهت");
  assert.strictEqual((await L.checkUrl("https://a.com/", { request: stub({ "https://a.com/": Object.assign(new Error("x"), { code: "EPRIVATE" }) }) })).state, "unverified");
  assert.strictEqual((await L.checkUrl("ftp://a.com/")).state, "broken");
  assert.strictEqual((await L.checkUrl("not a url")).state, "broken");
  // lookup الحقيقي بيرفض localhost (من غير شبكة خارجية)
  const r = await L.checkUrl("https://localhost/");
  assert.strictEqual(r.state, "unverified"); assert.ok(/داخلي/.test(r.reason));
  // مجموعة
  const many = await L.checkMany([{ id: 1, url: "https://a.com/1" }, { id: 2, url: "https://a.com/2" }, { id: 3, url: "https://a.com/3" }], { concurrency: 2, request: stub({ "https://a.com/1": { status: 200, headers: {} }, "https://a.com/2": { status: 404, headers: {} }, "https://a.com/3": { status: 200, headers: {} } }) });
  assert.deepStrictEqual(many.sort((a, b) => a.id - b.id).map((x) => x.state), ["ok", "broken", "ok"]);
  console.log("linkcheck tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
