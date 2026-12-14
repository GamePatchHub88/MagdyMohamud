"use strict";
const assert = require("assert");
const { parseFile, parsePrice, parseGb, parseMp } = require("../lib/parse");
const { chipScore } = require("../lib/chipsets");

// أرقام عربية وفواصل آلاف
assert.strictEqual(parsePrice("١٢٬٥٠٠ جنيه"), 12500);
assert.strictEqual(parsePrice("19,850 EGP"), 19850);
assert.strictEqual(parsePrice("9.700"), 9700);
assert.ok(Number.isNaN(parsePrice("غير متاح")));
assert.strictEqual(parseGb("8 GB"), 8);
assert.strictEqual(parseGb("1 TB"), 1024);
assert.strictEqual(parseGb("٦ جيجا"), 6);

// CSV إنجليزي مع رام وتخزين من الرابط ومن الأعمدة
const csv = [
  "brand,name,price,ram,storage,url,date",
  'samsung,"Galaxy A17 5G",19850,8,256,https://mobilemasr.com/en/products/show/samsung-galaxy-a17-5g-ram-8-gb-256-gb-blue-new-sn002114,2026-12-06',
  "xiaomi,Redmi A7,\"8,000\",,,https://mobilemasr.com/en/products/show/xiaomi-redmi-a7-ram-3-gb-64-gb-black-new-sn002168,",
  "oppo,Oppo Find X9 Ultra Chinese Edition,76000,16,512,,2026-12-07",
  "vivo,,9000,4,64,,",
  "honor,Honor X5c,abc,4,128,,",
  "honor,Honor Bad Link,9000,4,128,http://insecure.example,",
].join("\n");
const a = parseFile(Buffer.from(csv), "p.csv", "2026-12-07");
assert.strictEqual(a.rows.length, 3);
assert.strictEqual(a.rejected.length, 3);
assert.strictEqual(a.rows[0].g5, true);
assert.strictEqual(a.rows[1].ram, 3);          // من الرابط
assert.strictEqual(a.rows[1].storage, 64);
assert.strictEqual(a.rows[1].price, 8000);
assert.strictEqual(a.rows[1].priceDate, "2026-12-07"); // التاريخ الافتراضي
assert.strictEqual(a.rows[2].cn, true);

// عناوين عربية وفاصلة منقوطة
const ar = "الشركة;الموديل;السعر;الرام;التخزين\nسامسونج;A07;٩٧٠٠;4;64\n";
const b = parseFile(Buffer.from(ar), "p.csv", "2026-12-07");
assert.strictEqual(b.rows.length, 1);
assert.strictEqual(b.rows[0].price, 9700);

// JSON
const js = JSON.stringify([{ Brand: "samsung", Name: "A07", Price: 9700, RAM: "4 GB", Storage: "64 GB" }]);
assert.strictEqual(parseFile(Buffer.from(js), "p.json", "2026-12-07").rows.length, 1);

// أعمدة ناقصة
assert.throws(() => parseFile(Buffer.from("brand,ram\nx,4\n"), "p.csv", "2026-12-07"), /الأعمدة المطلوبة/);

// تصحيح الأسماء تلقائيًا
const { prettyName } = require("../lib/normalize");
const cases = {
  "Iphone 11": "iPhone 11",
  "Apple Iphone 17 Pro Max": "Apple iPhone 17 Pro Max",
  "Samsung Galaxy A17 5g": "Samsung Galaxy A17 5G",
  "Samsung Galaxy A07s": "Samsung Galaxy A07s",
  "Oppo Reno15 F5g": "Oppo Reno15 F5G",
  "Xiaomi Redmi 15c 4g": "Xiaomi Redmi 15C 4G",
  "Xiaomi 17t Pro": "Xiaomi 17T Pro",
  "Xiaomi Poco C85 4g": "Xiaomi POCO C85 4G",
  "Infinix Gt 30 Pro": "Infinix GT 30 Pro",
  "Oneplus 15 Chinese Version": "OnePlus 15 Chinese Version",
  "Realme Note 60x": "Realme Note 60x",
  "Honor X7e Plus 5g": "Honor X7E Plus 5G".replace("X7E", "X7e"),
  "Y11d": "Y11d",
  "Samsung  Galaxy   S26": "Samsung Galaxy S26",
};
for (const [from, to] of Object.entries(cases)) assert.strictEqual(prettyName(from), to, from);

// المعالج والكاميرا
assert.strictEqual(parseMp("50MP"), 50);
assert.strictEqual(parseMp("٥٠ ميجا"), 50);
assert.strictEqual(parseMp("50+8+2"), 50);
assert.ok(Number.isNaN(parseMp("")));
assert.ok(Number.isNaN(parseMp("1000")));
assert.ok(chipScore("Snapdragon 8 Elite") > chipScore("Snapdragon 8 Gen 3"));
assert.ok(chipScore("Dimensity 9400") > chipScore("Dimensity 7300"));
assert.ok(chipScore("Qualcomm Snapdragon 8s Gen 3") === 80);
assert.ok(chipScore("Helio G99") > chipScore("Helio G36"));
assert.strictEqual(chipScore("Apple A18 Pro"), 95);
assert.strictEqual(chipScore("معالج غير معروف"), null);
assert.strictEqual(chipScore(""), null);

const withSpecs = "brand,name,price,ram,storage,cpu,camera\nsamsung,A17,19850,8,256,Exynos 1330,50MP\nxiaomi,Redmi X,9000,4,128,,\n";
const c = parseFile(Buffer.from(withSpecs), "p.csv", "2026-12-07");
assert.strictEqual(c.rows[0].cpu, "Exynos 1330");
assert.strictEqual(c.rows[0].camera, 50);
assert.ok(!("cpu" in c.rows[1]) && !("camera" in c.rows[1])); // فاضيين: مش بيتخزّنوا، فمايمسحوش بيانات قديمة

console.log("كل الاختبارات نجحت");

// عمود البطارية (اختياري): بيقبل "5,000 mAh" أو "٥٠٠٠"، وأي قيمة برّه 1000–20000 بتتجاهل من غير ما ترفض الصف
{
  const { rows, rejected } = parseFile(Buffer.from('brand,name,price,ram,storage,battery\nسامسونج,A15,9000,6,128,"5,000 mAh"\nشاومي,Note 13,8000,8,256,500\n'), "a.csv", "2026-12-10");
  assert.strictEqual(rejected.length, 0);
  assert.strictEqual(rows[0].battery, 5000);
  assert.ok(!("battery" in rows[1]));
}

// ---- حقول الشاشة الاختيارية
{
  const { toRows, parseInch, parseHz } = require("../lib/parse");
  assert.strictEqual(parseInch("6.7 inch"), 6.7); assert.strictEqual(parseInch("٦٫٥"), 6.5); assert.ok(Number.isNaN(parseInch("60"))); assert.ok(Number.isNaN(parseInch("")));
  assert.strictEqual(parseHz("120Hz"), 120); assert.ok(Number.isNaN(parseHz("5"))); assert.ok(Number.isNaN(parseHz("999")));
  const r = toRows([{ brand: "x", name: "A1", price: "9000", ram: "4", storage: "64", screenSize: "6.6", refreshRate: "90 Hz", panel: "  AMOLED " }, { brand: "x", name: "A2", price: "9000", ram: "4", storage: "64", screenSize: "abc" }], "2026-12-01").rows;
  assert.strictEqual(r[0].screenSize, 6.6); assert.strictEqual(r[0].refreshRate, 90); assert.strictEqual(r[0].panel, "AMOLED");
  assert.ok(!("screenSize" in r[1]) && !("panel" in r[1]), "من غير قيم = مفيش حقول (ما بيمسحش القديم)");
  console.log("parse screen fields ok");
}
