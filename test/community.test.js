"use strict";
const assert = require("assert");
const C = require("../lib/community");

const NOW = Date.parse("2026-12-10T12:00:00Z");
const good = () => ({
  opened: NOW - 60000,
  ratings: { battery: 4, camera: 3, performance: 5, gaming: 4 },
  recommend: true,
  usedDays: 180,
  title: "موبايل ممتاز للسعر",
  text: "استخدمته ستة شهور والبطارية بتعدي اليوم كامل بسهولة والأداء ممتاز في الألعاب والكاميرا مقبولة بالليل.",
  issues: ["heating"],
  issuesText: "بيسخن شوية مع الشحن",
});

// ---- تجربة سليمة
let r = C.validateExperience(good(), NOW);
assert.ok(r.doc, r.error);
assert.strictEqual(r.doc.overall, 4);
assert.deepStrictEqual(r.doc.issues, ["heating"]);
assert.strictEqual(r.doc.usedDays, 180);

// ---- حقل مخفي ضد الروبوتات
assert.strictEqual(C.validateExperience({ ...good(), website: "x" }, NOW).spam, true);
// ---- وقت التعبئة: أسرع من اللازم / قديم جدًا / مفقود
assert.ok(C.validateExperience({ ...good(), opened: NOW - 1000 }, NOW).error);
assert.ok(C.validateExperience({ ...good(), opened: NOW - 25 * 3600 * 1000 }, NOW).error);
assert.ok(C.validateExperience({ ...good(), opened: undefined }, NOW).error);
// ---- التقييمات
assert.ok(C.validateExperience({ ...good(), ratings: { battery: 4, camera: 3 } }, NOW).error, "3 جوانب على الأقل");
assert.ok(C.validateExperience({ ...good(), ratings: { battery: 6, camera: 3, performance: 4 } }, NOW).error);
assert.ok(C.validateExperience({ ...good(), ratings: { battery: 2.5, camera: 3, performance: 4 } }, NOW).error);
assert.ok(C.validateExperience({ ...good(), ratings: { battery: "x", camera: 3, performance: 4 } }, NOW).error);
assert.strictEqual(C.validateExperience({ ...good(), ratings: { battery: 5, camera: 5, performance: 5, evil: 1 } }, NOW).doc.ratings.evil, undefined, "جانب غريب بيتتجاهل");
// ---- التوصية والمدة
assert.ok(C.validateExperience({ ...good(), recommend: "yes" }, NOW).error);
assert.ok(C.validateExperience({ ...good(), usedDays: 0 }, NOW).error);
assert.ok(C.validateExperience({ ...good(), usedDays: 99999 }, NOW).error);
assert.ok(C.validateExperience({ ...good(), usedDays: 3.5 }, NOW).error);
// ---- النص
assert.ok(C.validateExperience({ ...good(), text: "قصير" }, NOW).error);
assert.ok(C.validateExperience({ ...good(), text: "ا".repeat(2001) + " كلام" }, NOW).error);
assert.ok(C.validateExperience({ ...good(), issues: ["nope"] }, NOW).error);
assert.ok(C.validateExperience({ ...good(), issues: ["heating", "lag", "network", "other", "speaker", "software", "build_quality"] }, NOW).error);

// ---- سبام: روابط، أرقام، إيميل، تكرار، إعلان
const bad = (t) => C.validateExperience({ ...good(), text: t }, NOW).error;
assert.ok(bad("الموبايل حلو جدا وبنصح بيه وكمان زوروا موقعنا https://spam.example/x للمزيد من العروض"));
assert.ok(bad("الموبايل ممتاز جدا للتصوير وكلمني واتساب على 01012345678 عشان تشتري بسعر أحسن"));
assert.ok(bad("الموبايل ممتاز جدا للتصوير وكلمني على ٠١٠١٢٣٤٥٦٧٨ عشان تشتري بسعر أحسن مني"));
assert.ok(bad("الموبايل ممتاز جدا وبعتلي على 0 1 0 1 2 3 4 5 6 7 8 عشان نتفق على السعر"));
assert.ok(bad("ابعتلي على test@example.com وهرد عليك بكل التفاصيل عن الموبايل ده وسعره"));
assert.ok(bad("حلووووووووووو جداااااا والبطارية كويسة جدا والكاميرا كمان حلوة والأداء تمام"));
assert.ok(bad("جيد جيد جيد جيد جيد جيد جيد جيد جيد جيد جيد جيد الموبايل جيد جدا"));
assert.ok(bad("عرض خاص للبيع النهارده بس وفي خصم كبير على الموبايل ده لو اشتريته من عندنا"));
assert.ok(bad("زوروا shop.example.com للتفاصيل الكاملة عن الموبايل ده والعروض المتاحة دلوقتي"));
// أرقام عادية (سعر، بطارية، ميجابكسل) مش سبام
assert.ok(C.validateExperience({ ...good(), text: "اشتريته بـ 15000 جنيه والبطارية 5000 مللي أمبير والكاميرا 50 ميجابكسل وكله تمام الحمد لله" }, NOW).doc);
assert.strictEqual(C.spamReason("اشتريته بـ 15,500 جنيه من فرع القاهرة"), "");

// ---- رموز خفية و XSS: بتتخزّن كنص (العرض بـ textContent) والرموز الخفية بتتشال
r = C.validateExperience({ ...good(), text: "تجربة ممتازة <script>alert(1)</script> والموبايل سريع جدا وبيشتغل كويس\u202e\u200b في كل التطبيقات" }, NOW);
assert.ok(r.doc);
assert.ok(!/[\u202e\u200b]/.test(r.doc.text));
assert.ok(r.doc.text.includes("<script>"), "النص بيتخزن زي ما هو، والواجهة بتعرضه كنص عادي مش HTML");
assert.strictEqual(C.cleanLine("a\u0000b\n\tc", 10), "a b c");

// ---- الاسم
assert.strictEqual(C.validateName("  أحمد   علي ").name, "أحمد علي");
assert.ok(C.validateName("ا").error);
assert.ok(C.validateName("x".repeat(31)).error);
assert.ok(C.validateName("visit www.spam.com").error);

// ---- الردود والبلاغات
assert.strictEqual(C.validateReply({ text: "  شكرًا على التجربة  " }).text, "شكرًا على التجربة");
assert.ok(C.validateReply({ text: "" }).error);
assert.ok(C.validateReply({ text: "ا".repeat(601) }).error);
assert.ok(C.validateReply({ text: "كلمني 01012345678 يا باشا" }).error);
assert.strictEqual(C.validateReply({ text: "ok ok", website: "bot" }).spam, true);
assert.ok(C.validateReport({ type: "exp", reason: "spam" }).type === "exp");
assert.ok(C.validateReport({ type: "x", reason: "spam" }).error);
assert.ok(C.validateReport({ type: "exp", reason: "nope" }).error);
assert.ok(C.validateReport({ type: "exp", reason: "other" }).error, "سبب تاني لازم ملاحظة");
assert.ok(C.validateReport({ type: "reply", reason: "other", note: "مسيء جدا" }).note);

// ---- تكرار النصوص
const t1 = "البطارية بتعدي اليوم كامل والأداء ممتاز في الألعاب والكاميرا مقبولة بالليل";
assert.strictEqual(C.fingerprint(t1), C.fingerprint("  " + t1 + "!!  "));
assert.strictEqual(C.fingerprint("الموبايل ده"), C.fingerprint("المُوبَايل ده"), "التشكيل مش بيفرق");
assert.notStrictEqual(C.fingerprint(t1), C.fingerprint(t1 + " وكمان الشحن سريع"));
assert.ok(C.similarity(t1, t1 + " جدا") > 0.8);
assert.ok(C.similarity(t1, "جهاز تاني خالص بمواصفات مختلفة تماما وسعر مختلف وتجربة مختلفة") < 0.1);
assert.strictEqual(C.similarity("", "x y z"), 0);

// ---- الحداثة
assert.strictEqual(C.ageClass(NOW - 10 * 864e5, NOW), "new");
assert.strictEqual(C.ageClass(NOW - 200 * 864e5, NOW), "mid");
assert.strictEqual(C.ageClass(NOW - 400 * 864e5, NOW), "old");
assert.strictEqual(C.usedLabel(7), "أقل من أسبوعين");
assert.strictEqual(C.usedLabel(90), "3 شهور");
assert.strictEqual(C.usedLabel(365), "سنة تقريبًا");
assert.ok(C.usedLabel(1200).startsWith("أكتر من"));

// ---- الملخص
const day = 864e5;
const items = [
  { overall: 5, ratings: { battery: 5, camera: 4, performance: 5 }, recommend: true, verified: true, at: NOW - 5 * day, issues: [], usedDays: 30 },
  { overall: 4, ratings: { battery: 4, camera: 4, performance: 4 }, recommend: true, verified: false, at: NOW - 40 * day, issues: ["heating"], usedDays: 90 },
  { overall: 2, ratings: { battery: 1, camera: 2, performance: 3 }, recommend: false, verified: false, at: NOW - 500 * day, issues: ["heating", "battery_drain"], usedDays: 400 },
];
const s = C.summarize(items, NOW);
assert.strictEqual(s.n, 3);
assert.strictEqual(s.avg, 3.7);
assert.deepStrictEqual(s.dist, [0, 1, 0, 1, 1]);
assert.strictEqual(s.recommendPct, 67);
assert.strictEqual(s.verified, 1);
assert.deepStrictEqual(s.recent, { n: 2, avg: 4.5 });
assert.ok(s.weightedAvg > s.avg, "التجارب الحديثة أوزن، فالمتوسط الموزون أعلى هنا");
assert.strictEqual(s.aspects.battery.avg, 3.3);
assert.deepStrictEqual(s.issues.map((i) => [i.tag, i.count, i.pct]), [["heating", 2, 67], ["battery_drain", 1, 33]]);
assert.strictEqual(s.usedMedianDays, 90);
const empty = C.summarize([], NOW);
assert.strictEqual(empty.n, 0); assert.strictEqual(empty.avg, null); assert.strictEqual(empty.recommendPct, null);
const b = C.brief(s);
assert.strictEqual(b.rec, 0.67); assert.strictEqual(b.issues.heating, 2);

// ---- الثقة والاشتباه
assert.strictEqual(C.isTrusted({ status: "active", n: { appr: 2, rej: 0, rep: 0 } }), true);
assert.strictEqual(C.isTrusted({ status: "active", n: { appr: 1 } }), false);
assert.strictEqual(C.isTrusted({ status: "active", n: { appr: 5, rej: 1 } }), false);
assert.strictEqual(C.isTrusted({ status: "blocked", n: { appr: 5 } }), false);
assert.strictEqual(C.isTrusted(null), false);
let sp = C.suspicion({ n: { exp: 4, rej: 3, rep: 4, dup: 1 } }, { sameIp: 3, burst: 3 });
assert.deepStrictEqual(sp.signals.map((x) => x.id).sort(), ["burst", "dup", "ip", "rejected", "reported"]);
assert.ok(sp.score >= 10);
assert.strictEqual(C.suspicion({ n: { exp: 1 } }).score, 0);
assert.strictEqual(C.escapeRegex("a.b*c"), "a\\.b\\*c");

console.log("community tests passed");
