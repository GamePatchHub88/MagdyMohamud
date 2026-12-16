"use strict";
const assert = require("assert");
const { chipScore } = require("../lib/chipsets");

// كل المعالجات دي كانت «غير معرّفة» في ملف الهواتف الفعلي. لازم كلها تطلع درجة.
const NEW = ["MediaTek Helio P35", "Snapdragon 855", "MediaTek Helio P22", "Snapdragon 660", "Snapdragon 665", "Snapdragon 720G", "MediaTek Helio G80", "Exynos 9610", "MediaTek Helio A22", "Snapdragon 662", "Snapdragon 855 Plus", "Snapdragon 865", "MediaTek Helio G70", "Snapdragon 730G", "Snapdragon 888", "MediaTek Helio G95", "Snapdragon 439", "Exynos 850", "Exynos 9611", "Kirin 810", "MediaTek Helio G90T", "MediaTek Helio P70", "Snapdragon 450", "Snapdragon 732G", "Unisoc SC9863A", "Exynos 7885", "Kirin 980", "Kirin 990", "MediaTek Helio P65", "MediaTek Helio P95", "Snapdragon 675", "Snapdragon 712", "Snapdragon 765G", "Kirin 990 5G", "MediaTek Dimensity 6020", "MediaTek Dimensity 6360 Max", "MediaTek Dimensity 800U 5G", "MediaTek Helio P90", "Qualcomm Snapdragon®685 Mobile Platform", "Snapdragon 6s Gen 1", "Snapdragon 710", "Snapdragon 730", "Snapdragon 870 5G", "Snapdragon 888 4G", "Exynos 7884", "Exynos 7884B", "Exynos 9810", "Exynos 9825", "JLQ JR510", "Kirin 820 5G", "Kirin 820E", "Kirin 985 5G", "MediaTek Helio A25", "MediaTek Helio P23", "MediaTek MT6739", "MediaTek MT6739W", "Snapdragon 215", "Snapdragon 636", "Snapdragon 678", "Snapdragon 7+ Gen 2", "Snapdragon 750G", "Snapdragon 860", "Snapdragon 865 Plus", "Unisoc SC7331E", "Unisoc SC7731E"];
for (const n of NEW) { const s = chipScore(n); assert.ok(Number.isInteger(s) && s >= 0 && s <= 100, n + " → " + s); }

// ترتيب منطقي داخل كل عيلة (الأحدث/الأقوى أعلى)
const order = (...names) => { const v = names.map(chipScore); for (let i = 1; i < v.length; i++) assert.ok(v[i - 1] > v[i], names[i - 1] + " (" + v[i - 1] + ") لازم أعلى من " + names[i] + " (" + v[i] + ")"); };
order("Snapdragon 888 5G", "Snapdragon 870", "Snapdragon 865", "Snapdragon 855", "Snapdragon 730G", "Snapdragon 665", "Snapdragon 450", "Snapdragon 215");
order("Snapdragon 888 Plus", "Snapdragon 888 4G");
order("Snapdragon 865 Plus", "Snapdragon 865"); order("Snapdragon 855 Plus", "Snapdragon 855");
order("Kirin 990 5G", "Kirin 990", "Kirin 985 5G", "Kirin 980", "Kirin 810");
order("Exynos 9825", "Exynos 9810", "Exynos 9611", "Exynos 7885", "Exynos 850");
order("Helio G95", "Helio G80", "Helio G70", "Helio P35", "Helio A25", "Helio A22");
order("Dimensity 6020", "Snapdragon 662");
// تظبيط الأسماء بالأشكال المختلفة
assert.strictEqual(chipScore("Snapdragon 865+"), chipScore("Snapdragon 865 Plus"));
assert.strictEqual(chipScore("Snapdragon®685"), chipScore("Snapdragon 685"));
assert.strictEqual(chipScore("Qualcomm Snapdragon 855+"), 58);
// ما اتأثرتش المعالجات القديمة في الجدول
assert.strictEqual(chipScore("Snapdragon 8 Gen 3"), 90); assert.strictEqual(chipScore("Snapdragon 7 Gen 3"), 66);
assert.strictEqual(chipScore("Dimensity 7300"), 52); assert.strictEqual(chipScore("Helio G99"), 40); assert.strictEqual(chipScore("Exynos 1330"), 38);
assert.strictEqual(chipScore("Apple A17 Pro"), 90); assert.strictEqual(chipScore("Snapdragon 6s Gen 3"), 46); assert.strictEqual(chipScore("Snapdragon 6s 4G Gen 1"), 38);
assert.strictEqual(chipScore("Snapdragon 7s Gen 2"), 56); assert.strictEqual(chipScore("Snapdragon 480"), 30);
// الأوصاف اللي مش أسماء معالجات لازم تفضل null (مفيش رقم بيتخمّن)
for (const n of ["Octa-core", "Quad-core 1.3 GHz", "Octa-core up to 1.6 GHz", "-", "'-", "", null, undefined]) assert.strictEqual(chipScore(n), null, String(n));
console.log("chipsets tests passed");
