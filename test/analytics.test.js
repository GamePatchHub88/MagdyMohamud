"use strict";
const assert = require("assert");
const { bucketOf, eventUpdate, summarize, phoneHash, dayKey } = require("../lib/analytics");

assert.strictEqual(bucketOf(9000), 10000);
assert.strictEqual(bucketOf(20000), 20000);
assert.strictEqual(bucketOf(20001), 25000);
assert.strictEqual(bucketOf(999999), 150000);
assert.strictEqual(bucketOf("abc"), null);
assert.strictEqual(bucketOf(10), null);

const key = "سامسونج|galaxy a17|8|256";
const exists = (k) => (k === key ? { brand: "سامسونج", name: "Galaxy A17" } : null);
const noon = new Date("2026-12-09T10:00:00Z"); // 12:00 بتوقيت القاهرة (شتاءً UTC+2)
assert.deepStrictEqual(eventUpdate({ t: "visit" }, null, noon).inc, { visits: 1, "hr.12": 1 });
assert.deepStrictEqual(eventUpdate({ t: "visit", d: 1 }, null, noon).inc, { visits: 1, uv: 1, "hr.12": 1 });
assert.deepStrictEqual(eventUpdate({ t: "visit", n: 1, d: 1 }, null, noon).inc, { visits: 1, uv: 1, nv: 1, "hr.12": 1 });
assert.deepStrictEqual(eventUpdate({ t: "visit", n: 1 }, null, noon).inc, { visits: 1, uv: 1, nv: 1, "hr.12": 1 }, "الجديد دايمًا بيتعدّ فريد");
assert.strictEqual(eventUpdate({ t: "visit", n: "x", d: "1" }, null, noon).inc.uv, undefined, "قيم غريبة بتتتجاهل");
assert.strictEqual(eventUpdate({ t: "hack" }), null);
assert.strictEqual(eventUpdate({ t: "search", b: "abc" }), null);
let u = eventUpdate({ t: "search", b: 18000, u: "price-asc" });
assert.deepStrictEqual(u.inc, { searches: 1, "bk.20000": 1, "us.price_asc": 1 });
assert.deepStrictEqual(eventUpdate({ t: "search", b: 18000, u: "<script>" }).inc, { searches: 1, "bk.20000": 1 });
const h = phoneHash(key);
u = eventUpdate({ t: "cmp", k: key.toUpperCase() }, exists);
assert.deepStrictEqual(u.inc, { cmp: 1, [`ph.${h}.cmp`]: 1 });
assert.strictEqual(u.set[`pn.${h}`], "سامسونج Galaxy A17");
assert.strictEqual(eventUpdate({ t: "fav", k: "غير|موجود|1|2" }, exists), null, "موبايل مش موجود");
assert.ok(!/[.$]/.test(h), "الهاش آمن كاسم حقل");

// التلخيص
const today = new Date("2026-12-09T10:00:00Z");
const d1 = dayKey(today), d0 = dayKey(new Date(today - 864e5));
const docs = [
  { _id: d1, visits: 10, searches: 4, cmp: 2, bk: { 20000: 3, 30000: 1 }, us: { gaming: 2 }, ph: { [h]: { cmp: 2, fav: 1 } }, pn: { [h]: "سامسونج Galaxy A17" } },
  { _id: d0, visits: 5, searches: 1, cmp: 1, bk: { 20000: 1 }, ph: { [h]: { share: 1 } }, pn: { [h]: "سامسونج Galaxy A17" } },
  { _id: "2020-01-01", visits: 999 },
];
const s = summarize(docs, 7, today);
assert.strictEqual(s.series.length, 7);
assert.strictEqual(s.series[6].day, d1);
assert.strictEqual(s.totals.visits, 15, "الأيام القديمة برّه المدى ما بتتحسبش");
assert.strictEqual(s.totals.cmp, 3);
assert.deepStrictEqual(s.budgets[0], { budget: 20000, n: 4 });
assert.deepStrictEqual(s.usage, [{ usage: "gaming", n: 2 }]);
assert.strictEqual(s.phones[0].score, 2 * 3 + 1 * 2 + 1 * 2);
assert.strictEqual(summarize([], 3, today).totals.visits, 0);
// الزوار: فريد/جديد/راجع + مقارنة بالفترة اللي قبلها + ساعات الذروة
const vd = [
  { _id: d1, visits: 10, uv: 6, nv: 2, hr: { 12: 5, 20: 5 } },
  { _id: d0, visits: 8, uv: 5, nv: 4, hr: { 12: 8 } },
  { _id: dayKey(new Date(today - 2 * 864e5)), visits: 3, uv: 3, nv: 1 },
];
const v = summarize(vd, 2, today);
assert.deepStrictEqual(v.visitors, { uv: 11, nv: 6, ret: 5 });
assert.deepStrictEqual(v.prev, { visits: 3, uv: 3, nv: 1 });
assert.strictEqual(v.hours[12], 13);
assert.strictEqual(v.series[1].uv, 6);
console.log("analytics tests passed");

// الفترة السابقة (للمقارنة على الرسم): نفس طول الفترة ومرتبة من الأقدم للأحدث
{
  const { summarize } = require("../lib/analytics");
  const today = new Date("2026-12-10T12:00:00Z");
  const key = (i) => new Date(today.getTime() - i * 864e5).toISOString().slice(0, 10);
  const s = summarize([{ _id: key(0), uv: 5 }, { _id: key(7), uv: 3 }, { _id: key(8), uv: 4 }], 7, today);
  assert.strictEqual(s.prevUv.length, 7);
  assert.strictEqual(s.prevUv[6], 3);   // آخر يوم في الفترة السابقة = قبل 7 أيام
  assert.strictEqual(s.prevUv[5], 4);
  assert.strictEqual(s.prevUv[0], 0);
  console.log("analytics prevUv ok");
}

// ---- أحداث المركز الاستخباراتي (إضافات متوافقة مع القديم)
const brandOf = (b) => (b === "سامسونج" ? "سامسونج" : null);
u = eventUpdate({ t: "search", b: 18000, u: "best", n: 0, br: "سامسونج" }, null, noon, brandOf);
const bh = phoneHash("brand|سامسونج");
assert.deepStrictEqual(u.inc, { searches: 1, "bk.20000": 1, "us.best": 1, "bz.20000": 1, [`bn.${bh}`]: 1, [`bnz.${bh}`]: 1 });
assert.strictEqual(u.set[`bnn.${bh}`], "سامسونج");
assert.deepStrictEqual(eventUpdate({ t: "search", b: 18000, n: 2 }, null, noon, brandOf).inc, { searches: 1, "bk.20000": 1, "bl.20000": 1 });
assert.deepStrictEqual(eventUpdate({ t: "search", b: 18000, n: 50, br: "<x>" }, null, noon, brandOf).inc, { searches: 1, "bk.20000": 1 }, "شركة مش معروفة بتتتجاهل");
u = eventUpdate({ t: "view", k: key }, exists);
assert.deepStrictEqual(u.inc, { view: 1, [`ph.${h}.view`]: 1 });
assert.strictEqual(eventUpdate({ t: "view", k: "x|y|1|2" }, exists), null);
u = eventUpdate({ t: "adv", b: 15000, u: "gaming", p: "battery", m: 40, nr: 3 });
assert.deepStrictEqual(u.inc, { adv: 1, "ab.15000": 1, "au.gaming": 1, "ap.battery": 1, "apl.battery": 1, "al.15000": 1 });
assert.deepStrictEqual(eventUpdate({ t: "adv", b: 15000, u: "<x>", p: "zzz", m: 90, nr: 5 }).inc, { adv: 1, "ab.15000": 1 });
assert.strictEqual(eventUpdate({ t: "adv", b: "abc" }), null);
// summarize القديم ما اتأثرش بالمشاهدات
const sdoc = { _id: dayKey(new Date()), ph: { [h]: { view: 50, cmp: 1 } }, pn: { [h]: "x y" } };
assert.strictEqual(summarize([sdoc], 7).phones[0].score, 3);
console.log("analytics extension ok");
