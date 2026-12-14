"use strict";
const assert = require("assert");
const { validatePhoneEdit } = require("../lib/phoneEdit");

const cur = { brand: "سامسونج", name: "Galaxy A17 5G", price: 19850, ram: 8, storage: 256, cpu: "Exynos 1330", camera: 50, g5: true, cn: false, url: null, priceDate: "2026-12-01" };
const ok = { brand: "سامسونج", name: "Galaxy A17 5G", price: "19850", ram: "8", storage: "256", cpu: "Exynos 1330", camera: "50", g5: true, cn: false, url: "", image: "", priceDate: "2026-12-01" };
const T = "2026-12-07";

// تعديل سليم من غير تغيير السعر: التاريخ يفضل زي ما هو
let r = validatePhoneEdit(ok, cur, T);
assert.ok(!r.error);
assert.strictEqual(r.set.priceDate, "2026-12-01");
assert.strictEqual(r.set.key, "سامسونج|galaxy a17 5g|8|256");
assert.deepStrictEqual(Object.keys(r.unset).sort(), ["battery", "image", "panel", "refreshRate", "screenSize"]);

// البطارية اختيارية: قيمة سليمة بتتخزّن، وقيمة برّه 1000–20000 بتترفض
r = validatePhoneEdit({ ...ok, battery: "5000" }, cur, T);
assert.strictEqual(r.set.battery, 5000);
assert.ok(!("battery" in r.unset));
assert.match(validatePhoneEdit({ ...ok, battery: "50" }, cur, T).error, /البطارية/);
assert.match(validatePhoneEdit({ ...ok, battery: "abc" }, cur, T).error, /البطارية/);

// تغيير السعر مع بقاء التاريخ القديم: التاريخ يبقى النهارده
r = validatePhoneEdit({ ...ok, price: "18,900" }, cur, T);
assert.strictEqual(r.set.price, 18900);
assert.strictEqual(r.set.priceDate, T);

// أرقام عربية، وتصحيح الاسم، وتحويل الشركة
r = validatePhoneEdit({ ...ok, price: "٢٠٬٥٠٠", name: "galaxy  a17   5g", brand: "samsung" }, cur, T, (b) => (b === "samsung" ? "سامسونج" : b));
assert.strictEqual(r.set.price, 20500);
assert.strictEqual(r.set.name, "Galaxy A17 5G");
assert.strictEqual(r.set.brand, "سامسونج");

// المعالج والكاميرا الفاضيين يتشالوا (unset)، والصورة تتحفظ لو https
r = validatePhoneEdit({ ...ok, cpu: "", camera: "", image: "https://example.com/a.jpg" }, cur, T);
assert.ok("cpu" in r.unset && "camera" in r.unset && !("image" in r.unset));
assert.strictEqual(r.set.image, "https://example.com/a.jpg");
assert.ok(!("cpu" in r.set) && !("camera" in r.set));

// تغيير الرام أو التخزين يغيّر المفتاح
r = validatePhoneEdit({ ...ok, ram: "6", storage: "128" }, cur, T);
assert.strictEqual(r.set.key, "سامسونج|galaxy a17 5g|6|128");

// رفض القيم الغلط
const bad = (patch, re) => { const x = validatePhoneEdit({ ...ok, ...patch }, cur, T); assert.ok(x.error && re.test(x.error), JSON.stringify(patch) + " -> " + x.error); };
bad({ price: "abc" }, /السعر/);
bad({ price: "100" }, /السعر/);
bad({ price: "2000000" }, /السعر/);
bad({ ram: "0" }, /الرام/);
bad({ ram: "128" }, /الرام/);
bad({ storage: "" }, /التخزين/);
bad({ name: "   " }, /اسم/);
bad({ brand: "" }, /الشركة/);
bad({ camera: "1" }, /الكاميرا/);
bad({ camera: "x" }, /الكاميرا/);
bad({ url: "http://insecure.example" }, /الرابط/);
bad({ image: "javascript:alert(1)" }, /الصورة/);
bad({ priceDate: "7/12/2026" }, /تاريخ/);
bad({ cpu: "x".repeat(61) }, /المعالج/);

console.log("phoneEdit tests ok");

// ---- حقول الشاشة
{
  const base = { brand: "x", name: "A1", price: 9000, ram: 4, storage: 64 };
  let r = validatePhoneEdit({ ...base, screenSize: "6.7", refreshRate: "120", panel: "AMOLED" }, {}, "2026-12-07");
  assert.strictEqual(r.set.screenSize, 6.7); assert.strictEqual(r.set.refreshRate, 120); assert.strictEqual(r.set.panel, "AMOLED");
  r = validatePhoneEdit(base, { screenSize: 6.7 }, "2026-12-07");
  assert.ok(r.unset.screenSize === "" && r.unset.refreshRate === "" && r.unset.panel === "", "الفاضي بيتشال");
  assert.ok(validatePhoneEdit({ ...base, screenSize: "20" }, {}, "2026-12-07").error);
  assert.ok(validatePhoneEdit({ ...base, refreshRate: "5" }, {}, "2026-12-07").error);
  assert.ok(validatePhoneEdit({ ...base, panel: "x".repeat(31) }, {}, "2026-12-07").error);
  console.log("phoneEdit screen ok");
}
