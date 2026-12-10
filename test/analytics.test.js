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
assert.deepStrictEqual(eventUpdate({ t: "visit" }).inc, { visits: 1 });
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
console.log("analytics tests passed");
