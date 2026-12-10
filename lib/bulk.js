"use strict";
// تعديل أسعار جماعي بنسبة مئوية (مثلًا بعد تغيّر سعر الدولار). دوال نقيّة من غير قاعدة بيانات عشان تتختبر لوحدها.

const MIN_PRICE = 500;
const MAX_PRICE = 1000000;
const ROUNDS = [1, 10, 50, 100];
const MAX_PERCENT = 50;

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d)).replace(/[٫]/g, ".").replace(/[٬,\s]/g, "");

// تقريب لأقرب مضاعف (1 = من غير تقريب)
const roundTo = (n, step) => (step > 1 ? Math.round(n / step) * step : Math.round(n));

// بيتحقق من إعدادات العملية: { percent, round, brand, touchDate }
function normalizeOptions(body) {
  body = body || {};
  const percent = Number(latin(body.percent));
  if (!Number.isFinite(percent) || percent === 0) return { error: "اكتب نسبة التغيير (مثلًا 3 للزيادة أو -5 للتخفيض)" };
  if (Math.abs(percent) > MAX_PERCENT) return { error: `النسبة لازم تكون بين -${MAX_PERCENT}% و +${MAX_PERCENT}%` };
  const step = Number(body.round ?? 50);
  if (!ROUNDS.includes(step)) return { error: "طريقة التقريب غير صالحة" };
  const brand = String(body.brand ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return { opts: { percent: Math.round(percent * 100) / 100, round: step, brand, touchDate: body.touchDate === true } };
}

// بيحسب السعر الجديد لكل موبايل مطابق. بيرجّع { items: [{key, brand, name, old, next}], skipped }
// skipped = موبايلات السعر الجديد فيها خارج الحدود المنطقية أو ما اتغيّرش بعد التقريب
function planAdjust(list, opts) {
  const items = [];
  let skipped = 0;
  for (const p of list || []) {
    if (!p || !p.key || !Number.isFinite(p.price)) continue;
    if (opts.brand && p.brand !== opts.brand) continue;
    const next = roundTo(p.price * (1 + opts.percent / 100), opts.round);
    if (!Number.isFinite(next) || next < MIN_PRICE || next > MAX_PRICE || next === p.price) { skipped++; continue; }
    items.push({ key: p.key, brand: p.brand, name: p.name, old: p.price, next });
  }
  return { items, skipped };
}

module.exports = { MIN_PRICE, MAX_PRICE, ROUNDS, MAX_PERCENT, roundTo, normalizeOptions, planAdjust };
