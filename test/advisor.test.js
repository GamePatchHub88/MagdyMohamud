"use strict";
const assert = require("assert");
const A = require("../public/advisor-engine");

const NOW = Date.parse("2026-12-10T12:00:00Z");
const ph = (o) => ({ brand: "سامسونج", name: "X", price: 10000, ram: 8, storage: 128, g5: true, cn: false, priceDate: "2026-12-05", ...o });
const PHONES = [
  ph({ name: "Basic A1", price: 8000, ram: 4, storage: 128, cpu: "Helio G36", cpuScore: 14, camera: 13, battery: 5000, g5: false }),
  ph({ name: "Gamer G9", brand: "شاومي", price: 18000, ram: 12, storage: 256, cpu: "Snapdragon 8s Gen 3", cpuScore: 80, camera: 50, battery: 5000, refreshRate: 144, panel: "AMOLED", screenSize: 6.67 }),
  ph({ name: "Shot S5", brand: "أوبو", price: 19000, ram: 8, storage: 256, cpu: "Dimensity 7300", cpuScore: 52, camera: 200, battery: 4500, refreshRate: 120, panel: "AMOLED" }),
  ph({ name: "Power P7", brand: "ريلمي", price: 15000, ram: 8, storage: 256, cpu: "Dimensity 7300", cpuScore: 52, camera: 50, battery: 7000, refreshRate: 90, panel: "IPS LCD" }),
  ph({ name: "Mystery M", brand: "تكنو", price: 12000, ram: 8, storage: 256 }), // مفيش معالج ولا كاميرا ولا بطارية ولا شاشة
  ph({ name: "China C", brand: "شاومي", price: 9000, cn: true, cpu: "Snapdragon 8 Gen 3", cpuScore: 90, camera: 50, battery: 5500 }),
  ph({ name: "Rich R", brand: "آبل", price: 60000, ram: 8, storage: 256, cpu: "A18 Pro", cpuScore: 95, camera: 48, battery: 3500 }),
];
const top = (ans, opts) => A.recommend(PHONES, ans, { now: NOW, ...opts });
const base = { budget: 20000 };

// ---- تنظيف الإجابات
assert.ok(A.normalizeAnswers({}).error);
assert.ok(A.normalizeAnswers({ budget: "abc" }).error);
assert.ok(A.normalizeAnswers({ budget: 500 }).error);
assert.ok(A.normalizeAnswers({ budget: 9e9 }).error);
let n = A.normalizeAnswers({ budget: "15000.4", flex: 0.15, use: "hack", importance: { camera: 9, gaming: "x", battery: 5, evil: 1 }, ranking: ["battery", "battery", "zzz", "camera"], brands: [" آبل ", "", "آبل"], brandMode: "only", must: ["g5", "nope", "g5"], limit: 99 });
assert.strictEqual(n.budget, 15000); assert.strictEqual(n.flex, 0); assert.strictEqual(n.use, "general");
assert.strictEqual(n.importance.camera, 3, "قيمة برّه 0-5 بتتتجاهل"); assert.strictEqual(n.importance.battery, 5);
assert.deepStrictEqual(n.ranking, ["battery", "camera"]); assert.deepStrictEqual(n.brands, ["آبل"]);
assert.strictEqual(n.brandMode, "only"); assert.deepStrictEqual(n.must, ["g5"]); assert.strictEqual(n.limit, 5); assert.strictEqual(n.allowCn, false);

// ---- الأوزان
const wsum = (w) => Object.values(w).reduce((a, b) => a + b, 0);
let w = A.weights(A.normalizeAnswers({ ...base, use: "gaming" }));
assert.ok(Math.abs(wsum(w) - 1) < 1e-9);
assert.ok(w.gaming > w.camera && w.gaming > w.battery, "الاستخدام ألعاب = وزن الألعاب الأعلى");
w = A.weights(A.normalizeAnswers({ ...base, importance: { camera: 5, gaming: 0, battery: 0, performance: 0, screen: 0 } }));
assert.ok(w.camera > 0.6 && w.gaming < 0.06);
const wr1 = A.weights(A.normalizeAnswers({ ...base, ranking: ["battery", "camera", "screen", "performance", "gaming"] }));
const wr2 = A.weights(A.normalizeAnswers({ ...base, ranking: ["gaming", "performance", "screen", "camera", "battery"] }));
assert.ok(wr1.battery > wr2.battery && wr2.gaming > wr1.gaming, "الترتيب بيغيّر الأوزان");

// ---- الترشيح حسب الأولوية
let r = top({ ...base, use: "gaming", importance: { camera: 1, gaming: 5, battery: 2, performance: 5, screen: 3 } });
assert.strictEqual(r.results[0].phone.name, "Gamer G9");
r = top({ ...base, use: "photo", importance: { camera: 5, gaming: 1, battery: 2, performance: 2, screen: 3 } });
assert.strictEqual(r.results[0].phone.name, "Shot S5");
r = top({ ...base, use: "seniors", importance: { camera: 1, gaming: 0, battery: 5, performance: 1, screen: 3 } });
assert.strictEqual(r.results[0].phone.name, "Power P7");
for (const x of r.results) { assert.ok(x.match >= 0 && x.match <= 99); assert.ok(x.phone.price <= 20000); assert.ok(!x.phone.cn); }
assert.ok(r.results.length <= 5 && r.results.length >= 3);
assert.strictEqual(r.results.map((x) => x.phone.name).includes("Rich R"), false, "أغلى من الميزانية");
assert.strictEqual(r.excluded.overBudget, 1); assert.strictEqual(r.excluded.chinese, 1);
// مرتبة تنازليًا بالتوافق
for (let i = 1; i < r.results.length; i++) assert.ok(r.results[i - 1].match >= r.results[i].match);

// ---- نسبة التوافق: موبايل أحسن في كل حاجة = نسبة أعلى
r = top({ ...base, use: "gaming" });
const byName = Object.fromEntries(r.results.map((x) => [x.phone.name, x]));
assert.ok(byName["Gamer G9"].match > byName["Basic A1"].match + 10);

// ---- بيانات ناقصة: ما بنخمّنش، ونقول إنها ناقصة وبتنزّل الثقة
const myst = top({ ...base, importance: { camera: 4, gaming: 3, battery: 4, performance: 3, screen: 4 } }).results.find((x) => x.phone.name === "Mystery M");
assert.ok(myst, "موبايل بمواصفات ناقصة بيظهر");
assert.strictEqual(myst.criteria.camera.score, null); assert.strictEqual(myst.criteria.battery.score, null); assert.strictEqual(myst.criteria.screen.score, null);
assert.ok(myst.coverage < 70 && myst.confidence !== "high");
assert.ok(myst.missing.some((m) => /البطارية/.test(m)) && myst.missing.some((m) => /الكاميرا/.test(m)) && myst.missing.some((m) => /الشاشة/.test(m)));
assert.ok(myst.missing.some((m) => /المعالج/.test(m)), "المعالج غير مسجّل");
assert.ok(!myst.criteria.camera.score && myst.criteria.performance.score !== null, "الأداء بيتحسب من الرام والتخزين");

// ---- الميزانية والمرونة
r = top({ budget: 14000 });
assert.ok(r.results.every((x) => x.phone.price <= 14000));
r = top({ budget: 14000, flex: 0.2 });
const withFlex = r.results.find((x) => x.phone.name === "Power P7");
assert.ok(withFlex && withFlex.overBudget && withFlex.cons.some((c) => /أغلى من ميزانيتك/.test(c)));
assert.ok(A.budgetScore(14500, 14000, 0.1) < A.budgetScore(14000, 14000, 0.1));
assert.strictEqual(A.budgetScore(20000, 14000, 0.1), 0);
assert.ok(A.budgetScore(5000, 20000, 0) > A.budgetScore(20000, 20000, 0), "الأرخص أفضل");

// ---- «مش هتنازل عنه»
r = top({ ...base, must: ["g5"] });
assert.ok(r.results.every((x) => x.phone.g5), "5G إجباري");
assert.ok(r.excluded.must.g5 >= 1);
r = top({ ...base, must: ["battery5000"] });
assert.ok(r.results.every((x) => x.phone.name !== "Shot S5"), "4500 مللي أمبير أقل من 5000");
const unk = r.results.find((x) => x.phone.name === "Mystery M");
assert.ok(unk && unk.missing.some((m) => /مش متأكدين/.test(m)), "بيان ناقص: نسمح بس ونحذّر");
r = top({ ...base, must: ["hz120", "amoled"] });
assert.deepStrictEqual(r.results.map((x) => x.phone.name).sort(), ["Basic A1", "Gamer G9", "Mystery M", "Shot S5"].sort()); // الغير معروفين بيعدّوا بتحذير، والمعروف إنه فاشل (Power P7: IPS 90Hz) بيتشال
const unkLower = r.results.find((x) => x.phone.name === "Mystery M"), known = r.results.find((x) => x.phone.name === "Shot S5");
assert.ok(unkLower.match < known.match, "غير المؤكد بياخد خصم");

// ---- الشركات
r = top({ ...base, brands: ["ريلمي"], brandMode: "only" });
assert.deepStrictEqual(r.results.map((x) => x.phone.name), ["Power P7"]);
const noPref = top({ ...base }).results.find((x) => x.phone.name === "Power P7").match;
const pref = top({ ...base, brands: ["ريلمي"], brandMode: "prefer" }).results.find((x) => x.phone.name === "Power P7").match;
assert.ok(pref > noPref, "الشركة المفضلة بتزوّد النسبة");
assert.strictEqual(top({ ...base, brands: ["ريلمي"], brandMode: "prefer" }).results.length > 1, true, "المفضلة مش فلتر");
// النسخة الصينية
assert.ok(top({ ...base, allowCn: true }).results.some((x) => x.phone.name === "China C"));

// ---- لو مفيش نتيجة: اقتراحات واضحة
r = top({ budget: 3000 });
assert.strictEqual(r.results.length, 0);
assert.ok(r.suggestions.some((s) => s.type === "budget" && s.budget === 8000));
r = top({ ...base, must: ["ram12", "g5", "storage256", "hz120"], brands: ["ريلمي"], brandMode: "only" });
assert.strictEqual(r.results.length, 0);
assert.ok(r.suggestions.length >= 1);
assert.deepStrictEqual(A.recommend([], base).results, []);
assert.ok(A.recommend(PHONES, {}).error);

// ---- نفس الموديل بسعات مختلفة: واحد بس
const dup = [...PHONES, ph({ name: "Gamer G9", brand: "شاومي", price: 16000, ram: 8, storage: 128, cpu: "Snapdragon 8s Gen 3", cpuScore: 80, camera: 50, battery: 5000, refreshRate: 144, panel: "AMOLED" })];
r = A.recommend(dup, { ...base, use: "gaming" }, { now: NOW });
assert.strictEqual(r.results.filter((x) => x.phone.name === "Gamer G9").length, 1);
assert.strictEqual(r.results.find((x) => x.phone.name === "Gamer G9").variants, 1);

// ---- تجارب المستخدمين: بتتمزج مع المواصفات وبتدخل في الثقة (3 تجارب فأكتر)
const k = A.keyOf(PHONES[3]); // Power P7
const labels = { heating: "سخونة" };
const mk = (c) => ({ [k]: c });
const noC = top({ ...base, use: "seniors" }).results.find((x) => x.phone.name === "Power P7");
const goodC = top({ ...base, use: "seniors" }, { community: mk({ n: 12, avg: 4.6, rec: 0.92, asp: { battery: { avg: 4.9, n: 12 }, screen: { avg: 4.5, n: 8 } }, issues: {} }), labels }).results.find((x) => x.phone.name === "Power P7");
const badC = top({ ...base, use: "seniors" }, { community: mk({ n: 12, avg: 2.0, rec: 0.2, asp: { battery: { avg: 1.5, n: 12 } }, issues: { heating: 6 } }), labels }).results.find((x) => x.phone.name === "Power P7");
assert.ok(goodC.match > noC.match && badC.match < noC.match);
assert.ok(goodC.pros.some((p) => /بينصحوا بيه/.test(p)));
assert.ok(badC.cons.some((c) => /سخونة/.test(c)) && badC.cons.some((c) => /مش بينصحوا/.test(c)));
assert.strictEqual(goodC.criteria.battery.src, "mixed");
assert.strictEqual(top({ ...base, use: "seniors" }, { community: mk({ n: 2, avg: 5, rec: 1, asp: {}, issues: {} }) }).results.find((x) => x.phone.name === "Power P7").community.n, 2);
assert.ok(noC.missing.some((m) => /تجارب مستخدمين/.test(m)));
// تقييم الشاشة من المستخدمين لموبايل ما عندوش بيانات شاشة
const km = A.keyOf(PHONES[4]);
const mc = top({ ...base, importance: { camera: 1, gaming: 1, battery: 1, performance: 1, screen: 5 } }, { community: { [km]: { n: 5, avg: 4, rec: 0.8, asp: { screen: { avg: 4.8, n: 5 } }, issues: {} } } }).results.find((x) => x.phone.name === "Mystery M");
assert.strictEqual(mc.criteria.screen.src, "community"); assert.ok(mc.criteria.screen.score >= 90);

// ---- ملاحظات عن نقص البيانات في المجموعة
const noScreen = top({ ...base, importance: { camera: 1, gaming: 1, battery: 1, performance: 1, screen: 5 } });
assert.ok(noScreen.notes.length >= 0);
const onlyBare = A.recommend([ph({ name: "B1" }), ph({ name: "B2", price: 9000 })], { ...base, importance: { camera: 3, gaming: 3, battery: 3, performance: 3, screen: 5 } }, { now: NOW });
assert.ok(onlyBare.notes.some((x) => /الشاشة/.test(x)), "بنقول إن بيانات الشاشة ناقصة");

// ---- سعر قديم
const stale = A.recommend([ph({ name: "Old", priceDate: "2026-09-01", cpu: "x", cpuScore: 50 })], base, { now: NOW }).results[0];
assert.ok(stale.missing.some((m) => /السعر اتحدّث من/.test(m)));
// ---- ضعيف
assert.strictEqual(A.recommend([ph({ name: "Weak", ram: 2, storage: 32, cpuScore: 5, cpu: "x", g5: false, camera: 8, battery: 3500, price: 19900 })], { ...base, use: "gaming" }, { now: NOW }).results[0].weak, true);
// ---- تحمّل بيانات غريبة
assert.doesNotThrow(() => A.recommend([null, {}, ph({ name: "ok" }), { price: "x" }], base));

console.log("advisor tests passed");
