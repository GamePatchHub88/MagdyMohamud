"use strict";
const assert = require("assert");
const { normalizeOptions, planAdjust, roundTo } = require("../lib/bulk");

assert.strictEqual(roundTo(10123, 50), 10100);
assert.strictEqual(roundTo(10130, 50), 10150);
assert.strictEqual(roundTo(10123.4, 1), 10123);

// التحقق من الإعدادات
assert.match(normalizeOptions({ percent: "0" }).error, /نسبة/);
assert.match(normalizeOptions({ percent: "abc" }).error, /نسبة/);
assert.match(normalizeOptions({ percent: "80" }).error, /50/);
assert.match(normalizeOptions({ percent: "5", round: 7 }).error, /التقريب/);
let o = normalizeOptions({ percent: "٣٫٥", round: 100, brand: "  آبل ", touchDate: true });
assert.deepStrictEqual(o.opts, { percent: 3.5, round: 100, brand: "آبل", touchDate: true });
assert.strictEqual(normalizeOptions({ percent: -5 }).opts.round, 50, "التقريب الافتراضي 50");

// الخطة: الشركة، التقريب، وتخطّي اللي ما اتغيّرش أو خرج عن الحدود
const list = [
  { key: "a", brand: "آبل", name: "iPhone 15", price: 40000 },
  { key: "b", brand: "سامسونج", name: "A07", price: 5000 },
  { key: "c", brand: "آبل", name: "SE", price: 520 },
  { key: "d", brand: "آبل", name: "Old", price: "x" },
];
let r = planAdjust(list, { percent: 5, round: 50, brand: "آبل" });
assert.deepStrictEqual(r.items, [{ key: "a", brand: "آبل", name: "iPhone 15", old: 40000, next: 42000 }, { key: "c", brand: "آبل", name: "SE", old: 520, next: 550 }]);
r = planAdjust(list, { percent: -10, round: 1, brand: "" });
assert.strictEqual(r.items.length, 2, "الموبايل اللي هيبقى أقل من 500 بيتخطّى");
assert.strictEqual(r.skipped, 1);
assert.deepStrictEqual(r.items.map((x) => x.next), [36000, 4500]);
assert.strictEqual(planAdjust(list, { percent: 0.01, round: 100, brand: "سامسونج" }).items.length, 0, "التقريب بيلغي تغيير صغير");
console.log("bulk tests passed");
