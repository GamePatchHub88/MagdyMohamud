"use strict";
const assert = require("assert");
const { validateReport, createLimiter, REASONS } = require("../lib/reports");

const key = "سامسونج|galaxy a17 5g|8|256";
let r = validateReport({ key, reason: "price", suggestedPrice: "١٨٬٩٠٠", note: "  السعر  أقل   " });
assert.ok(!r.error && !r.spam);
assert.deepStrictEqual(r.doc, { key, reason: "price", note: "السعر أقل", suggestedPrice: 18900 });

// السعر المقترح بيتتجاهل لو السبب مش السعر
r = validateReport({ key, reason: "link", suggestedPrice: "5000" });
assert.strictEqual(r.doc.suggestedPrice, null);

// الحقل المخفي (روبوت) ورفض القيم الغلط
assert.strictEqual(validateReport({ key, reason: "price", website: "http://spam" }).spam, true);
assert.match(validateReport({ key: "abc", reason: "price" }).error, /غير صالحة/);
assert.match(validateReport({ key, reason: "hack" }).error, /سبب/);
assert.match(validateReport({ key, reason: "other", note: "" }).error, /ملاحظة/);
assert.match(validateReport({ key, reason: "price", suggestedPrice: "5" }).error, /السعر/);
assert.match(validateReport({ key, reason: "specs", note: "ا".repeat(301) }).error, /300/);
assert.ok(validateReport(null).error);
Object.keys(REASONS).forEach((k) => assert.ok(!validateReport({ key, reason: k, note: "تفاصيل" }).error, k));

// الحد: 3 بلاغات في النافذة، وبعدها بيتفتح تاني
const allow = createLimiter(3, 1000);
assert.ok(allow("a", 0) && allow("a", 1) && allow("a", 2));
assert.ok(!allow("a", 3));
assert.ok(allow("b", 3), "عنوان تاني مش متأثر");
assert.ok(allow("a", 1001), "النافذة خلصت");
console.log("reports tests passed");
